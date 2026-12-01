import { create } from "zustand";
import {
  Project,
  ProjectSummary,
  alignItems,
  applyGroups,
  groupOf,
  joinItems,
  canRedo,
  canUndo,
  createHistory,
  newProject,
  push,
  redo,
  replace,
  undo,
  type History,
  type Plan,
} from "@bp/planner-core";

export type SaveState = "saved" | "unsaved" | "saving" | "error" | "conflict";
type Meta = Omit<Project, "plan">;

interface PlanStore {
  meta: Meta | null;
  history: History<Plan> | null;
  /** The main selected thing (the last one clicked). */
  selectedId: string | null;
  /** Everything selected (Shift/Ctrl+click adds more), for "Line up". */
  selection: string[];
  saveState: SaveState;
  saveError: string | null;
  projects: ProjectSummary[];
  /** Plan as it was when a drag started (so the whole drag is one undo step). */
  dragBase: Plan | null;
  /** Server version (updatedAt) this screen's design is based on. Sent with every save. */
  version: string | null;
  /** Someone else's newer version, when a save was refused because of it. */
  conflict: Project | null;
  /** Short message shown for a few seconds (e.g. "updated from another window"). */
  notice: string | null;
  /** Soil pipe and floor drain are fixed in real life; this switch allows correcting their position. */
  pipesUnlocked: boolean;
  setPipesUnlocked: (on: boolean) => void;

  /** Make a change that can be undone. */
  edit: (fn: (p: Plan) => Plan) => void;
  dragStart: () => void;
  dragMove: (fn: (p: Plan) => Plan) => void;
  dragEnd: (fn?: (p: Plan) => Plan) => void;
  undo: () => void;
  redo: () => void;
  /** additive = Shift/Ctrl+click: add to / remove from the selection. */
  select: (id: string | null, additive?: boolean) => void;
  setMeta: (
    patch: Partial<Pick<Meta, "name" | "customer" | "notes" | "locked" | "photos">>,
  ) => void;
  /** Line up the selected products (pedestal + basin + tap, WC + health faucet...). */
  alignSelected: () => void;
  showNotice: (msg: string) => void;

  refreshList: () => Promise<void>;
  open: (id: string) => Promise<void>;
  create: (name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Save now. `force` = no version check (used for "keep my version"). */
  save: (force?: boolean) => Promise<void>;
  /** After a conflict: take the other window's version, or keep mine (overwrites theirs). */
  resolveConflict: (keep: "theirs" | "mine") => Promise<void>;
  /** When the window comes back into view: pick up changes saved by another window. */
  checkForOutsideChanges: () => Promise<void>;
}

const LAST_KEY = "bp.lastProject";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Server answered ${r.status}`);
  }
  return (await r.json()) as T;
}

export const usePlanStore = create<PlanStore>((set, get) => {
  // While a conflict is waiting for an answer, keep showing it (edits still work, saving waits).
  const changed = (history: History<Plan>) =>
    set({ history, saveState: get().saveState === "conflict" ? "conflict" : "unsaved" });
  const load = (p: Project, extra: Partial<PlanStore> = {}) => {
    const { plan, ...meta } = p;
    set({
      meta,
      history: createHistory(plan),
      version: p.updatedAt,
      selectedId: null,
      selection: [],
      saveState: "saved",
      saveError: null,
      conflict: null,
      ...extra,
    });
  };
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const notify = (notice: string) => {
    clearTimeout(noticeTimer);
    set({ notice });
    noticeTimer = setTimeout(() => set({ notice: null }), 6000);
  };

  return {
    meta: null,
    history: null,
    selectedId: null,
    selection: [],
    saveState: "saved",
    saveError: null,
    projects: [],
    dragBase: null,
    version: null,
    conflict: null,
    notice: null,
    pipesUnlocked: false,
    setPipesUnlocked: (on) => set({ pipesUnlocked: on }),

    edit: (fn) => {
      const h = get().history;
      if (!h || get().meta?.locked) return; // locked designs can't change
      // joined units (a sink...) move together and stay fitted
      const next = applyGroups(h.present, fn(h.present));
      if (next !== h.present) changed(push(h, next));
    },
    dragStart: () => {
      if (!get().meta?.locked) set({ dragBase: get().history?.present ?? null });
    },
    dragMove: (fn) => {
      const h = get().history;
      if (h && get().dragBase) set({ history: replace(h, applyGroups(h.present, fn(h.present))) });
    },
    dragEnd: (fn) => {
      const { history: h, dragBase } = get();
      if (!h) return;
      if (!dragBase) return; // no drag was started (e.g. the design is locked)
      const final = fn ? applyGroups(h.present, fn(h.present)) : h.present;
      set({ dragBase: null });
      if (JSON.stringify(final) === JSON.stringify(dragBase)) {
        set({ history: replace(h, dragBase) });
        return;
      }
      changed(push(replace(h, dragBase), final));
    },
    undo: () => {
      const h = get().history;
      if (h && canUndo(h) && !get().meta?.locked) changed(undo(h));
    },
    redo: () => {
      const h = get().history;
      if (h && canRedo(h) && !get().meta?.locked) changed(redo(h));
    },
    select: (id, additive = false) => {
      if (id === null) return set({ selectedId: null, selection: [] });
      if (!additive) {
        // clicking any part of a joined unit selects the whole unit
        const g = get().history ? groupOf(get().history!.present, id) : undefined;
        return set({ selectedId: id, selection: g ? [...g.ids] : [id] });
      }
      const cur = get().selection;
      const selection = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      set({ selection, selectedId: selection[selection.length - 1] ?? null });
    },
    alignSelected: () => {
      const { history, selection } = get();
      if (!history) return;
      // line up AND join, so they keep fitting together when moved later
      const r = alignItems(history.present, selection);
      get().edit((p) => joinItems(p, selection, crypto.randomUUID()));
      notify(`${r.message} They are now joined and move together.`);
    },
    showNotice: (msg) => notify(msg),
    setMeta: (patch) => {
      const m = get().meta;
      if (m)
        set({
          meta: { ...m, ...patch },
          saveState: get().saveState === "conflict" ? "conflict" : "unsaved",
        });
    },

    refreshList: async () => {
      set({ projects: ProjectSummary.array().parse(await api("/api/projects")) });
    },
    open: async (id) => {
      load(Project.parse(await api(`/api/projects/${encodeURIComponent(id)}`)));
      localStorage.setItem(LAST_KEY, id);
    },
    create: async (name) => {
      const p = newProject(crypto.randomUUID(), name);
      const saved = Project.parse(
        await api(`/api/projects/${p.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(p),
        }),
      );
      load(saved);
      localStorage.setItem(LAST_KEY, p.id);
      await get().refreshList();
    },
    remove: async (id) => {
      await api(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (get().meta?.id === id) {
        set({ meta: null, history: null, selectedId: null });
        localStorage.removeItem(LAST_KEY);
      }
      await get().refreshList();
    },
    save: async (force = false) => {
      const { meta, history, version } = get();
      if (!meta || !history) return;
      const project: Project = { ...meta, plan: history.present };
      set({ saveState: "saving" });
      try {
        const r = await fetch(`/api/projects/${meta.id}`, {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            // optimistic locking: "I started from this version"
            ...(version && !force ? { "if-match": version } : {}),
          },
          body: JSON.stringify(project),
        });
        if (r.status === 409) {
          const body = (await r.json()) as { current: unknown };
          set({ saveState: "conflict", conflict: Project.parse(body.current), saveError: null });
          return;
        }
        if (!r.ok) {
          const body = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? `Server answered ${r.status}`);
        }
        const saved = Project.parse(await r.json());
        // Always move to the new version; only say "saved" if nothing changed while saving.
        const unchanged = get().history?.present === history.present && get().meta === meta;
        const m = get().meta;
        set({
          version: saved.updatedAt,
          meta: unchanged
            ? { ...meta, updatedAt: saved.updatedAt }
            : m && { ...m, updatedAt: saved.updatedAt },
          saveState: unchanged ? "saved" : "unsaved",
          saveError: null,
        });
        void get().refreshList();
      } catch (e) {
        set({ saveState: "error", saveError: e instanceof Error ? e.message : String(e) });
      }
    },
    resolveConflict: async (keep) => {
      const theirs = get().conflict;
      if (!theirs) return;
      if (keep === "theirs") {
        load(theirs);
        notify("Showing the version from the other window.");
        void get().refreshList();
      } else {
        set({ conflict: null, version: theirs.updatedAt });
        await get().save(true);
        if (get().saveState === "saved") notify("Your version is saved.");
      }
    },
    checkForOutsideChanges: async () => {
      const { meta, saveState, version } = get();
      if (!meta || saveState !== "saved") return; // unsaved edits: the next save will catch it
      const r = await fetch(`/api/projects/${encodeURIComponent(meta.id)}`);
      if (r.status === 404) {
        notify("This design was deleted in another window.");
        return;
      }
      if (!r.ok) return;
      const p = Project.parse(await r.json());
      if (p.updatedAt !== version && get().saveState === "saved" && get().meta?.id === p.id) {
        load(p);
        notify("Updated with changes saved in another window.");
      }
    },
  };
});

/**
 * Open the last design (or make a first one) when the page loads.
 * Runs once even if the screen mounts twice (React dev mode does that), so we never make two first designs.
 */
let starting: Promise<void> | null = null;
let startDone = false;
export function startPlanStore(): Promise<void> {
  // a finished start can run again if the design went away (e.g. the last one was deleted)
  if (startDone && !usePlanStore.getState().meta) {
    starting = null;
    startDone = false;
  }
  starting ??= doStart()
    .then(() => {
      startDone = true;
    })
    .catch((e: unknown) => {
      starting = null; // allow a retry
      throw e;
    });
  return starting;
}
async function doStart() {
  const s = usePlanStore.getState();
  if (s.meta) return;
  await s.refreshList();
  const last = localStorage.getItem(LAST_KEY);
  const list = usePlanStore.getState().projects;
  const pick = list.find((p) => p.id === last) ?? list[0];
  if (pick) await s.open(pick.id);
  else await s.create("First design");
}

// Autosave: about a second after the last change (not while dragging).
let timer: ReturnType<typeof setTimeout> | undefined;
usePlanStore.subscribe((s, prev) => {
  if (s.saveState !== "unsaved" || s.dragBase) return;
  if (
    s.history === prev.history &&
    s.meta === prev.meta &&
    prev.saveState === "unsaved" &&
    !prev.dragBase
  )
    return;
  clearTimeout(timer);
  timer = setTimeout(() => void usePlanStore.getState().save(), 900);
});

// Coming back to this window (from Brave in another window, another tab...): pick up outside changes.
if (typeof window !== "undefined") {
  const check = () =>
    void usePlanStore
      .getState()
      .checkForOutsideChanges()
      .catch(() => {});
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
}
