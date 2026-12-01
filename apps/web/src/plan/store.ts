import { create } from "zustand";
import {
  Project,
  ProjectSummary,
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

export type SaveState = "saved" | "unsaved" | "saving" | "error";
type Meta = Omit<Project, "plan">;

interface PlanStore {
  meta: Meta | null;
  history: History<Plan> | null;
  selectedId: string | null;
  saveState: SaveState;
  saveError: string | null;
  projects: ProjectSummary[];
  /** Plan as it was when a drag started (so the whole drag is one undo step). */
  dragBase: Plan | null;

  /** Make a change that can be undone. */
  edit: (fn: (p: Plan) => Plan) => void;
  dragStart: () => void;
  dragMove: (fn: (p: Plan) => Plan) => void;
  dragEnd: (fn?: (p: Plan) => Plan) => void;
  undo: () => void;
  redo: () => void;
  select: (id: string | null) => void;
  setMeta: (patch: Partial<Pick<Meta, "name" | "customer" | "notes">>) => void;

  refreshList: () => Promise<void>;
  open: (id: string) => Promise<void>;
  create: (name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  save: () => Promise<void>;
}

const LAST_KEY = "bp.lastProject";
const now = () => new Date().toISOString();

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Server answered ${r.status}`);
  }
  return (await r.json()) as T;
}

export const usePlanStore = create<PlanStore>((set, get) => {
  const changed = (history: History<Plan>) => set({ history, saveState: "unsaved" });

  return {
    meta: null,
    history: null,
    selectedId: null,
    saveState: "saved",
    saveError: null,
    projects: [],
    dragBase: null,

    edit: (fn) => {
      const h = get().history;
      if (!h) return;
      const next = fn(h.present);
      if (next !== h.present) changed(push(h, next));
    },
    dragStart: () => set({ dragBase: get().history?.present ?? null }),
    dragMove: (fn) => {
      const h = get().history;
      if (h) set({ history: replace(h, fn(h.present)) });
    },
    dragEnd: (fn) => {
      const { history: h, dragBase } = get();
      if (!h) return;
      const final = fn ? fn(h.present) : h.present;
      set({ dragBase: null });
      if (!dragBase || JSON.stringify(final) === JSON.stringify(dragBase)) {
        set({ history: replace(h, dragBase ?? final) });
        return;
      }
      changed(push(replace(h, dragBase), final));
    },
    undo: () => {
      const h = get().history;
      if (h && canUndo(h)) changed(undo(h));
    },
    redo: () => {
      const h = get().history;
      if (h && canRedo(h)) changed(redo(h));
    },
    select: (id) => set({ selectedId: id }),
    setMeta: (patch) => {
      const m = get().meta;
      if (m) set({ meta: { ...m, ...patch }, saveState: "unsaved" });
    },

    refreshList: async () => {
      set({ projects: ProjectSummary.array().parse(await api("/api/projects")) });
    },
    open: async (id) => {
      const p = Project.parse(await api(`/api/projects/${encodeURIComponent(id)}`));
      const { plan, ...meta } = p;
      set({
        meta,
        history: createHistory(plan),
        selectedId: null,
        saveState: "saved",
        saveError: null,
      });
      localStorage.setItem(LAST_KEY, id);
    },
    create: async (name) => {
      const p = newProject(crypto.randomUUID(), name);
      await api(`/api/projects/${p.id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(p),
      });
      const { plan, ...meta } = p;
      set({ meta, history: createHistory(plan), selectedId: null, saveState: "saved" });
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
    save: async () => {
      const { meta, history } = get();
      if (!meta || !history) return;
      const project: Project = { ...meta, plan: history.present, updatedAt: now() };
      set({ saveState: "saving" });
      try {
        await api(`/api/projects/${meta.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(project),
        });
        // Only mark saved if nothing changed while saving.
        if (get().history?.present === history.present && get().meta === meta)
          set({
            saveState: "saved",
            saveError: null,
            meta: { ...meta, updatedAt: project.updatedAt },
          });
        void get().refreshList();
      } catch (e) {
        set({ saveState: "error", saveError: e instanceof Error ? e.message : String(e) });
      }
    },
  };
});

/**
 * Open the last design (or make a first one) when the page loads.
 * Runs once even if the screen mounts twice (React dev mode does that), so we never make two first designs.
 */
let starting: Promise<void> | null = null;
export function startPlanStore(): Promise<void> {
  starting ??= doStart().catch((e: unknown) => {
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
