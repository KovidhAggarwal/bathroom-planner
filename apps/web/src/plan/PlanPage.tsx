import { useEffect, useMemo, useState } from "react";
import { Category } from "@bp/catalog-schema";
import {
  ROOM_LIMITS,
  addOpening,
  addPartition,
  groupOf,
  removeGroup,
  unjoin,
  canChangeHeight,
  itemElevation,
  raiseItem,
  removePartition,
  setElevation,
  suggestedElevation,
  updatePartition,
  addProduct,
  addShowerArea,
  nameOf,
  nudgeItem,
  removeItem,
  removeOpening,
  resizeShowerArea,
  rotateItem,
  runChecks,
  setItemPosition,
  updateOpening,
  updateRoom,
  WALLS,
  type Plan,
  type WallSide,
} from "@bp/planner-core";
import { applyFilters, NO_FILTERS } from "../filters";
import { CATEGORY_NAMES } from "../labels";
import { useProducts } from "../useProducts";
import { useBrandProducts } from "../brand";
import { NumberField } from "./NumberField";
import { ChooseProduct } from "./ChooseProduct";
import { PhotoView } from "./PhotoView";
import { PlanSvg } from "./PlanSvg";
import { SinkBuilder } from "./SinkBuilder";
import { Room3D, type ViewMode } from "./Room3D";
import { ReportButton } from "./ReportButton";
import { startPlanStore, usePlanStore } from "./store";
import { formatLength, formatSize, lengthsInText, useUnits } from "../units";

const btn =
  "rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-sm hover:bg-neutral-100 disabled:opacity-40";
const h3 = "mb-1.5 text-xs font-semibold tracking-wide text-neutral-500 uppercase";
const WALL_NAMES: Record<WallSide, string> = {
  top: "Top",
  right: "Right",
  bottom: "Bottom",
  left: "Left",
};
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

export function PlanPage() {
  useUnits((u) => u.units); // redraw when feet / mm is switched
  const s = usePlanStore();
  const noDesign = s.meta === null;
  const [startError, setStartError] = useState<string | null>(null);
  const [view, setView] = useState<"2d" | "3d" | "both" | "photo">(
    () => (localStorage.getItem("bp.view") as "2d" | "3d" | "both" | "photo" | null) ?? "both",
  );
  const [mode, setMode] = useState<ViewMode>("orbit");
  const products = useProducts();
  const productMap = useMemo(
    () => new Map(products.state === "ok" ? products.list.map((p) => [p.id, p]) : []),
    [products],
  );
  const changeView = (v: "2d" | "3d" | "both" | "photo") => {
    setView(v);
    localStorage.setItem("bp.view", v);
    if (v === "2d") setMode("orbit");
  };

  useEffect(() => {
    // runs again if the design was dropped (e.g. after a live code reload), so it never gets stuck
    if (noDesign)
      startPlanStore().catch((e: unknown) =>
        setStartError(e instanceof Error ? e.message : String(e)),
      );
  }, [noDesign]);

  // Keyboard: Ctrl+Z / Ctrl+Y, R rotate, Delete, arrows nudge (Shift = 100 mm), Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Leave typing in boxes alone
      const t = e.target;
      if (t instanceof Element && t.closest("input, textarea, select")) return;
      const st = usePlanStore.getState();
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z") {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === "y") {
        e.preventDefault();
        st.redo();
        return;
      }
      const id = st.selectedId;
      if (!id || !st.history) return;
      const isItem = st.history.present.items.some((i) => i.id === id);
      const isOpening = st.history.present.openings.some((o) => o.id === id);
      const isPartition = st.history.present.partitions.some((pt) => pt.id === id);
      const step = e.shiftKey ? 100 : 10;
      const mv = {
        arrowleft: [-step, 0],
        arrowright: [step, 0],
        arrowup: [0, -step],
        arrowdown: [0, step],
      }[k];
      if (k === "escape") st.select(null);
      else if (isItem && k === "r") st.edit((p) => rotateItem(p, id, e.shiftKey ? -90 : 90));
      else if (isItem && (k === "delete" || k === "backspace")) {
        const g = groupOf(st.history.present, id);
        st.edit((p) => (g ? removeGroup(p, g.id) : removeItem(p, id)));
        st.select(null);
      } else if (isOpening && (k === "delete" || k === "backspace")) {
        st.edit((p) => removeOpening(p, id));
        st.select(null);
      } else if (isPartition && (k === "delete" || k === "backspace")) {
        st.edit((p) => removePartition(p, id));
        st.select(null);
      } else if (isItem && (k === "pageup" || k === "pagedown"))
        st.edit((p) => raiseItem(p, id, k === "pageup" ? 50 : -50));
      else if (isItem && mv) st.edit((p) => nudgeItem(p, id, mv[0]!, mv[1]!));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const plan = s.history?.present;
  const locked = !!s.meta?.locked;
  const result = useMemo(() => (plan ? runChecks(plan) : null), [plan]);

  if (startError)
    return (
      <div className="p-6">
        <h1 className="text-lg font-semibold">Cannot reach the local server</h1>
        <p className="mt-2 text-sm text-neutral-600">
          {startError}. Start everything with <code>pnpm dev</code>.
        </p>
      </div>
    );
  if (!plan || !s.meta || !result) return <div className="p-6">Opening your design…</div>;

  const errors = result.checks.filter((c) => c.level === "error").length;
  const warns = result.checks.filter((c) => c.level === "warn").length;

  return (
    <div className="flex h-full">
      {/* left: design, room, add things */}
      {view !== "photo" && (
        <aside className="w-80 shrink-0 space-y-5 overflow-y-auto border-r border-neutral-200 bg-white p-3.5">
          <DesignPanel />
          {/* a locked design can't be changed: everything below is switched off */}
          <fieldset disabled={locked} className={`space-y-5 ${locked ? "opacity-50" : ""}`}>
            <section>
              <h3 className={h3}>Room (inside size)</h3>
              <div className="space-y-1.5">
                <NumberField
                  label="Width (left to right)"
                  value={plan.room.width}
                  min={ROOM_LIMITS.width[0]}
                  max={ROOM_LIMITS.width[1]}
                  onCommit={(v) => s.edit((p) => updateRoom(p, { width: v }))}
                />
                <NumberField
                  label="Length (top to bottom)"
                  value={plan.room.length}
                  min={ROOM_LIMITS.length[0]}
                  max={ROOM_LIMITS.length[1]}
                  onCommit={(v) => s.edit((p) => updateRoom(p, { length: v }))}
                />
                <NumberField
                  label="Ceiling height"
                  value={plan.room.height}
                  min={ROOM_LIMITS.height[0]}
                  max={ROOM_LIMITS.height[1]}
                  onCommit={(v) => s.edit((p) => updateRoom(p, { height: v }))}
                />
                <NumberField
                  label="Wall thickness"
                  value={plan.room.wallThickness}
                  min={ROOM_LIMITS.wallThickness[0]}
                  max={ROOM_LIMITS.wallThickness[1]}
                  onCommit={(v) => s.edit((p) => updateRoom(p, { wallThickness: v }))}
                />
              </div>
            </section>
            <section>
              <h3 className={h3}>Add to the room</h3>
              <div className="flex flex-wrap gap-1.5">
                <button
                  className={btn}
                  onClick={() => addAndSelect((p, id) => addOpening(p, "door", id), "door")}
                >
                  + Door
                </button>
                <button
                  className={btn}
                  onClick={() => addAndSelect((p, id) => addOpening(p, "window", id), "window")}
                >
                  + Window
                </button>
                <button
                  className={btn}
                  onClick={() => addAndSelect((p, id) => addShowerArea(p, id), "shower")}
                >
                  + Shower area
                </button>
                <button
                  className={btn}
                  onClick={() => addAndSelect((p, id) => addPartition(p, "glass", id), "glass")}
                >
                  + Glass screen
                </button>
                <button
                  className={btn}
                  onClick={() => addAndSelect((p, id) => addPartition(p, "wall", id), "wall")}
                >
                  + Dividing wall
                </button>
                <button
                  className={btn}
                  onClick={() => addAndSelect((p, id) => addPartition(p, "wall", id, 1200), "wall")}
                >
                  + Half wall
                </button>
                {!plan.soil && (
                  <button
                    className={btn}
                    onClick={() =>
                      s.edit((p) => ({ ...p, soil: { wall: "left", pos: p.room.length / 2 } }))
                    }
                  >
                    + Soil pipe
                  </button>
                )}
                {!plan.drain && (
                  <button
                    className={btn}
                    onClick={() =>
                      s.edit((p) => ({
                        ...p,
                        drain: { x: p.room.width / 2, y: p.room.length / 2 },
                      }))
                    }
                  >
                    + Floor drain
                  </button>
                )}
              </div>
            </section>
            <SinkSection />
            <ProductPicker />
          </fieldset>
        </aside>
      )}

      {/* centre: the plan */}
      <main className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-neutral-200 bg-white px-3 py-1.5">
          <button
            className={btn}
            disabled={!s.history?.past.length}
            onClick={s.undo}
            title="Ctrl+Z"
          >
            ↶ Undo
          </button>
          <button
            className={btn}
            disabled={!s.history?.future.length}
            onClick={s.redo}
            title="Ctrl+Y"
          >
            ↷ Redo
          </button>
          <button
            className={`${btn} ${locked ? "border-amber-500 bg-amber-500 text-white hover:bg-amber-600" : ""}`}
            onClick={() => {
              s.setMeta({ locked: !locked });
              s.showNotice(
                locked
                  ? "Unlocked: you can change the design again."
                  : "Locked: the design can be looked at in 2D, 3D and walk inside, but not changed.",
              );
            }}
            title={locked ? "Click to allow changes again" : "Stop any changes to this design"}
          >
            {locked ? "🔒 Locked" : "🔓 Lock design"}
          </button>
          <ReportButton plan={plan} result={result} products={productMap} className={btn} />
          <div className="ml-3 flex overflow-hidden rounded-md border border-neutral-300">
            {(
              [
                ["2d", "2D plan"],
                ["3d", "3D room"],
                ["both", "Both"],
                ["photo", "📷 Photo"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                onClick={() => changeView(v)}
                className={`px-2.5 py-1 text-sm ${view === v ? "bg-neutral-800 text-white" : "bg-white hover:bg-neutral-100"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {view !== "2d" && view !== "photo" && (
            <button
              className={`${btn} ${mode === "walk" ? "bg-blue-600 text-white hover:bg-blue-700" : ""}`}
              onClick={() => {
                if (mode === "orbit") s.select(null); // arrows walk instead of moving an item
                setMode(mode === "walk" ? "orbit" : "walk");
              }}
            >
              {mode === "walk" ? "◀ Back to overview" : "🚶 Walk inside"}
            </button>
          )}
          <span className="ml-auto min-w-0 truncate text-xs text-neutral-500">
            {mode === "walk"
              ? "W A S D or arrows to walk · drag to look · click a door to open or close it"
              : "Drag to move · R turns · PgUp/PgDn raise/lower · Delete removes · click a door in 3D to open it"}
          </span>
        </div>
        <ConflictBar />
        <div className="flex min-h-0 flex-1">
          {view === "photo" && (
            <div className="min-h-0 flex-1">
              <PhotoView onBuilt={() => changeView("both")} />
            </div>
          )}
          {view !== "3d" && view !== "photo" && (
            <div
              className={`min-h-0 bg-neutral-100 ${view === "both" ? "w-1/2 border-r border-neutral-200" : "flex-1"}`}
            >
              <PlanSvg plan={plan} result={result} />
            </div>
          )}
          {view !== "2d" && view !== "photo" && (
            <div className={`relative min-h-0 ${view === "both" ? "w-1/2" : "flex-1"}`}>
              <Room3D plan={plan} result={result} products={productMap} mode={mode} />
            </div>
          )}
        </div>
      </main>

      {/* right: selected thing + checks */}
      {view !== "photo" && (
        <aside className="w-80 shrink-0 space-y-5 overflow-y-auto border-l border-neutral-200 bg-white p-3.5">
          <fieldset disabled={locked}>
            <SelectedPanel plan={plan} />
          </fieldset>
          <section>
            <h3 className={h3}>
              Layout checks{" "}
              <span
                className={errors ? "text-red-600" : warns ? "text-amber-600" : "text-green-600"}
              >
                ·{" "}
                {errors
                  ? `${errors} problem${errors > 1 ? "s" : ""}`
                  : warns
                    ? `${warns} to look at`
                    : "all good"}
              </span>
            </h3>
            <ul className="space-y-1">
              {result.checks
                .slice()
                .sort((a, b) => order(a.level) - order(b.level))
                .map((c, i) => (
                  <li
                    key={i}
                    onClick={() => c.ids[0] && s.select(c.ids[0])}
                    className={`flex gap-2 rounded px-1.5 py-1 text-[13px] ${c.ids.length ? "cursor-pointer hover:bg-neutral-50" : ""}`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${c.level === "error" ? "bg-red-600" : c.level === "warn" ? "bg-amber-500" : "bg-green-500"}`}
                    />
                    {lengthsInText(c.text)}
                  </li>
                ))}
            </ul>
            <p className="mt-2 text-[11px] text-neutral-400">Rules of thumb, not building code.</p>
          </section>
        </aside>
      )}
    </div>
  );
}

const order = (l: string) => (l === "error" ? 0 : l === "warn" ? 1 : 2);

function addAndSelect(fn: (p: Plan, id: string) => Plan, prefix: string) {
  const id = newId(prefix);
  const st = usePlanStore.getState();
  st.edit((p) => fn(p, id));
  st.select(id);
}

function DesignPanel() {
  const { meta, projects, saveState, saveError, setMeta, open, create, remove, save } =
    usePlanStore();
  if (!meta) return null;
  const status = {
    saved: "Saved",
    unsaved: "Not saved yet…",
    saving: "Saving…",
    error: `Not saved: ${saveError}`,
    conflict: "Not saved: changed in another window",
  }[saveState];
  return (
    <section>
      <h3 className={h3}>Design</h3>
      <div className="space-y-1.5">
        <input
          className="w-full rounded border border-neutral-300 px-2 py-1 text-sm font-semibold"
          value={meta.name}
          placeholder="Design name"
          onChange={(e) => setMeta({ name: e.target.value || " " })}
        />
        <input
          className="w-full rounded border border-neutral-300 px-2 py-1 text-sm"
          value={meta.customer}
          placeholder="Customer name / phone"
          onChange={(e) => setMeta({ customer: e.target.value })}
        />
        <div className="flex items-center gap-1.5">
          <span
            className={`flex-1 text-xs ${saveState === "error" ? "text-red-600" : "text-neutral-500"}`}
          >
            {status}
          </span>
          {saveState === "error" && (
            <button className={btn} onClick={() => void save()}>
              Retry
            </button>
          )}
        </div>
        <div className="flex gap-1.5">
          <select
            className="min-w-0 flex-1 rounded border border-neutral-300 px-1.5 py-1 text-sm"
            value={meta.id}
            onChange={(e) => void open(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.customer ? ` · ${p.customer}` : ""}
              </option>
            ))}
          </select>
          <button className={btn} onClick={() => void create(`Design ${projects.length + 1}`)}>
            New
          </button>
        </div>
        <button
          className="text-xs text-red-600 underline"
          onClick={() => {
            if (confirm(`Delete "${meta.name}"? This cannot be undone.`))
              void remove(meta.id).then(
                () =>
                  usePlanStore.getState().projects[0] &&
                  open(usePlanStore.getState().projects[0]!.id),
              );
          }}
        >
          Delete this design
        </button>
      </div>
    </section>
  );
}

function ProductPicker() {
  useUnits((u) => u.units); // redraw when feet / mm is switched
  const load = useBrandProducts();
  const [text, setText] = useState("");
  const [cat, setCat] = useState<Category | "">("");
  const list = useMemo(
    () =>
      load.state === "ok"
        ? applyFilters(load.list, { ...NO_FILTERS, text, categories: cat ? [cat] : [] })
        : [],
    [load, text, cat],
  );
  return (
    <section>
      <h3 className={h3}>Add a product</h3>
      <div className="space-y-1.5">
        <input
          className="w-full rounded border border-neutral-300 px-2 py-1 text-sm"
          placeholder="Search name or code…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <select
          className="w-full rounded border border-neutral-300 px-1.5 py-1 text-sm"
          value={cat}
          onChange={(e) => setCat(e.target.value as Category | "")}
        >
          <option value="">All types</option>
          {Category.options.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_NAMES[c]}
            </option>
          ))}
        </select>
      </div>
      {load.state === "loading" && <p className="mt-2 text-xs text-neutral-500">Loading…</p>}
      {load.state === "error" && <p className="mt-2 text-xs text-red-600">{load.message}</p>}
      <p className="mt-2 text-[11px] text-neutral-500">Click a picture to add it to the room.</p>
      <div className="mt-1 grid max-h-[28rem] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
        {list.slice(0, 80).map((p) => (
          <button
            key={p.id}
            title={`${p.name} (${p.brand} ${p.code})`}
            onClick={() => addAndSelect((pl, id) => addProduct(pl, p, id), p.category)}
            className="group flex flex-col overflow-hidden rounded-md border border-neutral-200 bg-neutral-50 text-left hover:border-blue-500"
          >
            <div className="flex h-24 items-center justify-center bg-[#f4f4f2] p-1">
              {p.photo ? (
                <img
                  src={`/photos/${p.photo}`}
                  alt=""
                  loading="lazy"
                  className="max-h-full max-w-full object-contain mix-blend-multiply"
                />
              ) : (
                <span className="text-[11px] text-neutral-400">No photo</span>
              )}
            </div>
            <div className="px-1.5 py-1">
              <div className="line-clamp-2 text-[12px] leading-tight font-medium">{p.name}</div>
              <div className="mt-0.5 text-[10px] text-neutral-500">
                {p.brand} · {formatSize([p.sizeMm.w, p.sizeMm.d])}
              </div>
            </div>
          </button>
        ))}
      </div>
      {list.length > 80 && (
        <p className="mt-1 text-[11px] text-neutral-500">
          {list.length - 80} more: search or pick a type
        </p>
      )}
      {load.state === "ok" && !list.length && (
        <p className="mt-1 text-xs text-neutral-500">Nothing matches.</p>
      )}
    </section>
  );
}

function SelectedPanel({ plan }: { plan: Plan }) {
  const { selectedId, selection, edit, select, alignSelected } = usePlanStore();
  const item = plan.items.find((i) => i.id === selectedId);
  const picked = plan.items.filter((i) => selection.includes(i.id) && i.kind === "product");
  const units = useUnits((u) => u.units);
  const nudge = units === "mm" ? 50 : 50.8; // 5 cm, or 2 inches
  const nudgeText = units === "mm" ? "5 cm" : "2 in";

  const group = selectedId ? groupOf(plan, selectedId) : undefined;
  if (
    group &&
    group.ids.every((id) => selection.includes(id)) &&
    selection.length === group.ids.length
  )
    return (
      <section>
        <h3 className={h3}>
          {group.kind === "sink" ? "Sink" : "Joined unit"} · {group.ids.length} parts
        </h3>
        <ul className="mb-2 space-y-0.5 text-[13px]">
          {plan.items
            .filter((i) => group.ids.includes(i.id))
            .map((i) => (
              <li key={i.id} className="truncate">
                • {nameOf(i)}
              </li>
            ))}
        </ul>
        <p className="mb-2 text-[11px] text-neutral-500">
          The parts are joined: drag or turn any part (in 2D or 3D) and the whole unit moves, still
          fitted together.
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button className={btn} onClick={() => edit((p) => rotateItem(p, selectedId!, -90))}>
            ⟲ Turn left
          </button>
          <button className={btn} onClick={() => edit((p) => rotateItem(p, selectedId!, 90))}>
            ⟳ Turn right
          </button>
          <button
            className={btn}
            onClick={() => {
              edit((p) => unjoin(p, group.id));
              select(selectedId);
            }}
          >
            Unjoin
          </button>
          <button
            className={`${btn} text-red-600`}
            onClick={() => {
              edit((p) => removeGroup(p, group.id));
              select(null);
            }}
          >
            Remove {group.kind === "sink" ? "sink" : "all"}
          </button>
        </div>
      </section>
    );

  if (selection.length >= 2)
    return (
      <section>
        <h3 className={h3}>{selection.length} selected</h3>
        <ul className="mb-2 space-y-0.5 text-[13px]">
          {plan.items
            .filter((i) => selection.includes(i.id))
            .map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{nameOf(i)}</span>
                <button
                  className="text-xs text-neutral-500 underline"
                  onClick={() => select(i.id, true)}
                >
                  untick
                </button>
              </li>
            ))}
        </ul>
        <button
          className="w-full rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
          disabled={picked.length < 2}
          onClick={alignSelected}
        >
          ⇅ Line up and join these {picked.length}
        </button>
        <p className="mt-1.5 text-[11px] text-neutral-500">
          Puts them on one wall, centred together, at matching heights: basin on the pedestal or
          vanity, tap on the basin, health faucet beside the WC. You can still move each one after.
        </p>
        <button className="mt-2 text-xs text-neutral-500 underline" onClick={() => select(null)}>
          Clear selection
        </button>
      </section>
    );
  const opening = plan.openings.find((o) => o.id === selectedId);

  if (item)
    return (
      <section>
        <h3 className={h3}>Selected</h3>
        <div className="text-[15px] font-semibold">{nameOf(item)}</div>
        <p className="text-[11px] text-neutral-500">
          Tip: Shift+click more items (e.g. pedestal, basin, tap), then &quot;Line up&quot;.
        </p>
        {item.kind === "product" && <SwapBox item={item} />}
        {item.kind === "product" && (
          <div className="text-xs text-neutral-500">
            {item.code} · {CATEGORY_NAMES[item.category]} · {item.mount} ·{" "}
            {formatSize([item.w, item.d])} (W × D)
          </div>
        )}
        <div className="mt-2 space-y-1.5">
          <NumberField
            label="Centre from left wall"
            value={item.x}
            onCommit={(v) => edit((p) => setItemPosition(p, item.id, v, item.y))}
          />
          <NumberField
            label="Centre from top wall"
            value={item.y}
            onCommit={(v) => edit((p) => setItemPosition(p, item.id, item.x, v))}
          />
          {canChangeHeight(item) && (
            <div className="rounded-md bg-neutral-50 p-2">
              <NumberField
                label="Height above floor"
                value={itemElevation(item)}
                min={-500}
                max={plan.room.height}
                onCommit={(v) => edit((p) => setElevation(p, item.id, v))}
              />
              <div className="mt-1.5 flex items-center gap-1.5">
                <button className={btn} onClick={() => edit((p) => raiseItem(p, item.id, nudge))}>
                  ▲ Up {nudgeText}
                </button>
                <button className={btn} onClick={() => edit((p) => raiseItem(p, item.id, -nudge))}>
                  ▼ Down {nudgeText}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-neutral-500">
                {item.elevation === null ? (
                  <>Suggested height, not yet approved by the shop.</>
                ) : (
                  <>
                    Your height. Suggested: {formatLength(suggestedElevation(item))}.{" "}
                    <button
                      className="underline"
                      onClick={() => edit((p) => setElevation(p, item.id, null))}
                    >
                      Use suggested
                    </button>
                  </>
                )}
              </p>
            </div>
          )}
          {item.kind === "shower-area" && (
            <>
              <NumberField
                label="Width"
                value={item.w}
                min={600}
                max={3000}
                onCommit={(v) => edit((p) => resizeShowerArea(p, item.id, v, item.d))}
              />
              <NumberField
                label="Depth"
                value={item.d}
                min={600}
                max={3000}
                onCommit={(v) => edit((p) => resizeShowerArea(p, item.id, item.w, v))}
              />
            </>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button className={btn} onClick={() => edit((p) => rotateItem(p, item.id, -90))}>
            ⟲ Turn left
          </button>
          <button className={btn} onClick={() => edit((p) => rotateItem(p, item.id, 90))}>
            ⟳ Turn right
          </button>
          <button
            className={`${btn} text-red-600`}
            onClick={() => {
              edit((p) => removeItem(p, item.id));
              select(null);
            }}
          >
            Remove
          </button>
        </div>
      </section>
    );

  const partition = plan.partitions.find((pt) => pt.id === selectedId);
  if (partition)
    return (
      <section>
        <h3 className={h3}>Selected</h3>
        <div className="text-[15px] font-semibold">
          {partition.kind === "glass" ? "Glass screen" : "Dividing wall"}
        </div>
        <p className="text-xs text-neutral-500">Drag it along any wall on the plan.</p>
        <div className="mt-2 space-y-1.5">
          <label className="flex items-center justify-between text-sm">
            <span className="text-neutral-600">From wall</span>
            <select
              className="rounded border border-neutral-300 px-1.5 py-0.5 text-sm"
              value={partition.wall}
              onChange={(e) =>
                edit((p) => updatePartition(p, partition.id, { wall: e.target.value as WallSide }))
              }
            >
              {WALLS.map((w) => (
                <option key={w} value={w}>
                  {WALL_NAMES[w]}
                </option>
              ))}
            </select>
          </label>
          <NumberField
            label="Position along wall"
            value={partition.pos}
            onCommit={(v) => edit((p) => updatePartition(p, partition.id, { pos: v }))}
          />
          <NumberField
            label="Length into room"
            value={partition.length}
            min={200}
            onCommit={(v) => edit((p) => updatePartition(p, partition.id, { length: v }))}
          />
          <NumberField
            label="Height"
            value={partition.height}
            min={300}
            max={plan.room.height}
            onCommit={(v) => edit((p) => updatePartition(p, partition.id, { height: v }))}
          />
        </div>
        {partition.kind === "wall" && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[
              ["Full", plan.room.height],
              ["Half (1.2 m)", 1200],
              ["Low (0.9 m)", 900],
            ].map(([label, h]) => (
              <button
                key={label}
                className={btn}
                onClick={() => edit((p) => updatePartition(p, partition.id, { height: Number(h) }))}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <button
          className={`${btn} mt-2 text-red-600`}
          onClick={() => {
            edit((p) => removePartition(p, partition.id));
            select(null);
          }}
        >
          Remove {partition.kind === "glass" ? "glass" : "wall"}
        </button>
      </section>
    );

  if (opening)
    return (
      <section>
        <h3 className={h3}>Selected</h3>
        <div className="text-[15px] font-semibold">
          {opening.type === "door" ? "Door" : "Window"}
        </div>
        <div className="mt-2 space-y-1.5">
          <label className="flex items-center justify-between text-sm">
            <span className="text-neutral-600">Wall</span>
            <select
              className="rounded border border-neutral-300 px-1.5 py-0.5 text-sm"
              value={opening.wall}
              onChange={(e) =>
                edit((p) => updateOpening(p, opening.id, { wall: e.target.value as WallSide }))
              }
            >
              {WALLS.map((w) => (
                <option key={w} value={w}>
                  {WALL_NAMES[w]}
                </option>
              ))}
            </select>
          </label>
          <NumberField
            label="Centre along wall"
            value={opening.pos}
            onCommit={(v) => edit((p) => updateOpening(p, opening.id, { pos: v }))}
          />
          <NumberField
            label="Width"
            value={opening.width}
            min={300}
            max={3000}
            onCommit={(v) => edit((p) => updateOpening(p, opening.id, { width: v }))}
          />
          <NumberField
            label="Height"
            value={opening.height}
            min={300}
            max={3000}
            onCommit={(v) => edit((p) => updateOpening(p, opening.id, { height: v }))}
          />
          {opening.type === "window" && (
            <NumberField
              label="Sill height"
              value={opening.sill}
              min={0}
              max={3000}
              onCommit={(v) => edit((p) => updateOpening(p, opening.id, { sill: v }))}
            />
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {opening.type === "door" && (
            <button
              className={btn}
              onClick={() =>
                edit((p) =>
                  updateOpening(p, opening.id, {
                    hinge: opening.hinge === "start" ? "end" : "start",
                  }),
                )
              }
            >
              Flip hinge side
            </button>
          )}
          <button
            className={`${btn} text-red-600`}
            onClick={() => {
              edit((p) => removeOpening(p, opening.id));
              select(null);
            }}
          >
            Remove
          </button>
        </div>
      </section>
    );

  if (selectedId === "soil" || selectedId === "drain") return <PipePanel which={selectedId} />;
  return (
    <section>
      <h3 className={h3}>Selected</h3>
      <p className="text-sm text-neutral-500">
        Click anything on the plan to move, turn or change it.
      </p>
    </section>
  );
}

/** Shown when a save was refused because another window saved this design first. */
function ConflictBar() {
  const { conflict, notice, resolveConflict } = usePlanStore();
  if (conflict) {
    const when = new Date(conflict.updatedAt).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    return (
      <div className="flex flex-wrap items-center gap-2 border-b border-amber-300 bg-amber-50 px-3 py-2 text-sm">
        <span className="font-semibold text-amber-900">
          This design was changed in another window (saved at {when}).
        </span>
        <span className="text-amber-800">
          Your latest changes are not saved yet. Which one to keep?
        </span>
        <button
          className="rounded-md border border-amber-400 bg-white px-2.5 py-1 hover:bg-amber-100"
          onClick={() => void resolveConflict("theirs")}
        >
          Use the other window&apos;s version
        </button>
        <button
          className="rounded-md bg-amber-600 px-2.5 py-1 text-white hover:bg-amber-700"
          onClick={() => {
            if (
              confirm("Keep your version? The changes made in the other window will be replaced.")
            )
              void resolveConflict("mine");
          }}
        >
          Keep my version
        </button>
      </div>
    );
  }
  if (notice)
    return (
      <div className="border-b border-blue-200 bg-blue-50 px-3 py-1.5 text-sm text-blue-900">
        {notice}
      </div>
    );
  return null;
}

function SinkSection() {
  const [open, setOpen] = useState(false);
  if (open) return <SinkBuilder onClose={() => setOpen(false)} />;
  return (
    <section>
      <button
        className="w-full rounded-md border border-blue-500/60 bg-blue-50 px-3 py-2 text-left text-sm hover:bg-blue-100"
        onClick={() => setOpen(true)}
      >
        <div className="font-semibold">🚰 Build a sink</div>
        <div className="text-[11px] text-neutral-500">
          Pick a pedestal or vanity, a basin and a tap from pictures. They are added fitted together
          and move as one.
        </div>
      </button>
    </section>
  );
}

/** The existing soil pipe / floor drain: drag it on the plan to where it really is. */
function PipePanel({ which }: { which: "soil" | "drain" }) {
  const { edit, select } = usePlanStore();
  return (
    <section>
      <h3 className={h3}>Selected</h3>
      <div className="text-[15px] font-semibold">
        {which === "soil" ? "Existing soil pipe" : "Existing floor drain"}
      </div>
      <p className="mt-1 text-xs text-neutral-500">
        Drag it on the plan to where it is in the bathroom. The checks use it to judge plumbing work
        when the WC or shower is placed away from it.
      </p>
      <button
        className={`${btn} mt-2 text-red-600`}
        onClick={() => {
          edit((p) => (which === "soil" ? { ...p, soil: null } : { ...p, drain: null }));
          select(null);
        }}
      >
        Remove
      </button>
    </section>
  );
}

/** Stand-ins from a photo ask for the real product; any product can be swapped in place. */
function SwapBox({ item }: { item: import("@bp/planner-core").ProductItem }) {
  const [open, setOpen] = useState(false);
  if (item.placeholder)
    return (
      <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2">
        <div className="text-[13px] font-semibold text-amber-900">
          Stand-in from the photo: choose the real product
        </div>
        <ChooseProduct itemId={item.id} category={item.category} />
      </div>
    );
  return (
    <div className="mt-2">
      <button className="text-xs text-blue-600 underline" onClick={() => setOpen((v) => !v)}>
        {open ? "Close" : "Swap for another product (same spot)"}
      </button>
      {open && (
        <ChooseProduct itemId={item.id} category={item.category} onDone={() => setOpen(false)} />
      )}
    </div>
  );
}
