import { useRef, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import {
  bbox,
  clearZone,
  doorSwing,
  dropItem,
  inward,
  isHorizontal,
  moveDrainTo,
  moveItem,
  moveOpeningTo,
  movePartitionTo,
  moveSoilTo,
  partitionRect,
  openingSpan,
  soilPoint,
  toWorld,
  wallPoint,
  type CheckResult,
  type Opening,
  type PlacedItem,
  type Plan,
  type Vec,
} from "@bp/planner-core";
import { usePlanStore } from "./store";
import { formatLength, useUnits } from "../units";

/** Plan labels: feet and inches, or plain mm numbers (the plan says "sizes in mm"). */
const lengthLabel = (mm: number) =>
  useUnits.getState().units === "mm" ? String(Math.round(mm)) : formatLength(mm);

/** What is being dragged. Items keep the grab offset so they don't jump to the pointer. */
type Drag =
  | { kind: "item"; id: string; dx: number; dy: number }
  | { kind: "opening"; id: string }
  | { kind: "partition"; id: string }
  | { kind: "soil" }
  | { kind: "drain" };

const PAD = 450;

/** Short label that fits on the plan. */
function shortName(it: PlacedItem): string {
  if (it.kind === "shower-area") return "SHOWER";
  const n = it.name.replace(/\(.*?\)/g, "").trim();
  return n.length > 18 ? n.slice(0, 17) + "…" : n;
}

function ItemShape({ it }: { it: PlacedItem }) {
  const hw = it.w / 2;
  const hd = it.d / 2;
  if (it.kind === "shower-area") {
    return (
      <>
        <rect
          className="fill-sky-100/80 stroke-sky-500"
          x={-hw}
          y={-hd}
          width={it.w}
          height={it.d}
          strokeWidth={12}
        />
        <line className="stroke-sky-400" x1={-hw} y1={-hd} x2={hw} y2={hd} strokeWidth={6} />
        <line className="stroke-sky-400" x1={hw} y1={-hd} x2={-hw} y2={hd} strokeWidth={6} />
      </>
    );
  }
  const body = "fill-white stroke-neutral-700";
  const line = "fill-none stroke-neutral-400";
  switch (it.category) {
    case "wc": {
      const ch = it.mount === "wall" ? Math.min(60, it.d * 0.15) : Math.min(170, it.d * 0.3);
      const ry = (it.d - ch) / 2 - 4;
      return (
        <>
          <rect
            className={body}
            x={-hw}
            y={-hd}
            width={it.w}
            height={ch}
            rx={20}
            strokeWidth={10}
          />
          <ellipse
            className={body}
            cx={0}
            cy={-hd + ch + (it.d - ch) / 2}
            rx={Math.max(20, hw - 20)}
            ry={Math.max(20, ry)}
            strokeWidth={10}
          />
          <ellipse
            className={line}
            cx={0}
            cy={-hd + ch + (it.d - ch) / 2 + 15}
            rx={Math.max(15, hw - 75)}
            ry={Math.max(15, ry - 65)}
            strokeWidth={8}
          />
        </>
      );
    }
    case "basin":
      return (
        <>
          <rect
            className={body}
            x={-hw}
            y={-hd}
            width={it.w}
            height={it.d}
            rx={Math.min(40, hw / 2)}
            strokeWidth={10}
          />
          <ellipse
            className={line}
            cx={0}
            cy={hd * 0.12}
            rx={it.w * 0.32}
            ry={it.d * 0.3}
            strokeWidth={8}
          />
        </>
      );
    case "bathtub":
      return (
        <>
          <rect
            className={body}
            x={-hw}
            y={-hd}
            width={it.w}
            height={it.d}
            rx={40}
            strokeWidth={10}
          />
          <rect
            className={line}
            x={-hw + 70}
            y={-hd + 70}
            width={Math.max(10, it.w - 140)}
            height={Math.max(10, it.d - 140)}
            rx={Math.min(it.w, it.d) * 0.3}
            strokeWidth={8}
          />
        </>
      );
    case "vanity":
      return (
        <>
          <rect
            className="fill-amber-50 stroke-amber-800"
            x={-hw}
            y={-hd}
            width={it.w}
            height={it.d}
            strokeWidth={10}
          />
          <line className="stroke-amber-700" x1={0} y1={-hd} x2={0} y2={hd} strokeWidth={6} />
        </>
      );
    default:
      // taps, showers, diverters, accessories: small wall or deck items
      return (
        <rect
          className="fill-neutral-200 stroke-neutral-600"
          x={-hw}
          y={-hd}
          width={it.w}
          height={it.d}
          rx={8}
          strokeWidth={8}
        />
      );
  }
}

function OpeningShape({ plan, o }: { plan: Plan; o: Opening }) {
  const T = plan.room.wallThickness;
  const [a, b] = openingSpan(o);
  const p0 = wallPoint(plan.room, o.wall, a);
  const p1 = wallPoint(plan.room, o.wall, b);
  const n = inward(o.wall);
  // gap in the wall: from the inside face outwards by T
  const gx = Math.min(p0[0], p1[0], p0[0] - n[0] * T);
  const gy = Math.min(p0[1], p1[1], p0[1] - n[1] * T);
  const gw = isHorizontal(o.wall) ? b - a : T;
  const gh = isHorizontal(o.wall) ? T : b - a;
  const parts: ReactNode[] = [
    // wide invisible strip centred on the wall, so it is easy to grab
    isHorizontal(o.wall) ? (
      <rect
        key="hit"
        className="fill-transparent"
        x={a}
        y={p0[1] - n[1] * T * 0.5 - T * 1.5}
        width={b - a}
        height={T * 3}
      />
    ) : (
      <rect
        key="hit"
        className="fill-transparent"
        x={p0[0] - n[0] * T * 0.5 - T * 1.5}
        y={a}
        width={T * 3}
        height={b - a}
      />
    ),
    <rect key="gap" className="fill-white" x={gx} y={gy} width={gw} height={gh} />,
  ];
  if (o.type === "window") {
    for (const k of [0.33, 0.66])
      parts.push(
        <line
          key={k}
          className="stroke-sky-600"
          strokeWidth={10}
          x1={p0[0] - n[0] * T * k}
          y1={p0[1] - n[1] * T * k}
          x2={p1[0] - n[0] * T * k}
          y2={p1[1] - n[1] * T * k}
        />,
      );
  } else {
    const d = doorSwing(plan.room, o);
    const open: Vec = [d.H[0] + d.n[0] * d.w, d.H[1] + d.n[1] * d.w];
    const closed: Vec = [d.H[0] + d.a[0] * d.w, d.H[1] + d.a[1] * d.w];
    const sweep = d.a[0] * d.n[1] - d.a[1] * d.n[0] > 0 ? 1 : 0;
    parts.push(
      <path
        key="arc"
        className="fill-none stroke-neutral-500"
        strokeWidth={8}
        strokeDasharray="30 25"
        d={`M${closed[0]},${closed[1]} A${d.w},${d.w} 0 0 ${sweep} ${open[0]},${open[1]}`}
      />,
      <line
        key="leaf"
        className="stroke-neutral-800"
        strokeWidth={20}
        x1={d.H[0]}
        y1={d.H[1]}
        x2={open[0]}
        y2={open[1]}
      />,
    );
  }
  return <>{parts}</>;
}

export function PlanSvg({ plan, result }: { plan: Plan; result: CheckResult }) {
  useUnits((u) => u.units); // redraw when feet / mm is switched
  const svgRef = useRef<SVGSVGElement>(null);
  const layerRef = useRef<SVGGElement>(null);
  const drag = useRef<Drag | null>(null);
  const { selectedId, selection, select, dragStart, dragMove, dragEnd } = usePlanStore();
  const { room } = plan;
  const T = room.wallThickness;

  const toPlan = (e: RPointerEvent): Vec => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(layerRef.current!.getScreenCTM()!.inverse());
    return [p.x, p.y];
  };

  const begin = (e: RPointerEvent, d: Drag, id: string | null) => {
    e.stopPropagation();
    e.preventDefault();
    svgRef.current!.focus({ preventScroll: true });
    // Shift or Ctrl + click: add to the selection (for "Line up"), no dragging
    if (id && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      select(id, true);
      return;
    }
    select(id);
    const st = usePlanStore.getState();
    if (st.meta?.locked) return; // locked: select only
    try {
      svgRef.current!.setPointerCapture(e.pointerId); // keep getting moves even off the plan
    } catch {
      /* pointer already gone; the drag still works while over the plan */
    }
    drag.current = d;
    dragStart();
  };

  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toPlan(e);
    if (d.kind === "item") dragMove((pl) => moveItem(pl, d.id, p[0] - d.dx, p[1] - d.dy));
    else if (d.kind === "opening") dragMove((pl) => moveOpeningTo(pl, d.id, p));
    else if (d.kind === "partition") dragMove((pl) => movePartitionTo(pl, d.id, p));
    else if (d.kind === "soil") dragMove((pl) => moveSoilTo(pl, p));
    else dragMove((pl) => moveDrainTo(pl, p));
  };

  const onUp = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    dragEnd(d.kind === "item" ? (pl) => dropItem(pl, d.id) : undefined);
  };

  // drawing order: shower area, vanity, floor items, wall items, then small fittings on top
  // (so a tap stays visible on its basin, and a basin on its pedestal)
  const SMALL = ["faucet", "shower", "diverter", "accessory"];
  const ORDER = (it: PlacedItem) =>
    it.kind === "shower-area"
      ? 0
      : it.category === "vanity"
        ? 1
        : SMALL.includes(it.category)
          ? 4
          : it.mount === "wall" || it.mount === "counter"
            ? 3
            : 2;
  const items = [...plan.items].sort((a, b) => ORDER(a) - ORDER(b));
  const sel = plan.items.find((i) => i.id === selectedId);
  const sp = soilPoint(plan);
  const selCls = (id: string) =>
    selection.includes(id) ? "outline-sel" : result.bad.has(id) ? "outline-bad" : "";

  return (
    <svg
      ref={svgRef}
      tabIndex={0}
      className="h-full w-full touch-none select-none outline-none"
      viewBox={`${-PAD} ${-PAD} ${room.width + 2 * PAD} ${room.length + 2 * PAD}`}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerDown={() => select(null)}
    >
      <style>{`
        .outline-sel > * { stroke: #2563eb !important; }
        .outline-bad > * { stroke: #dc2626 !important; }
        .lbl { font: 600 64px system-ui, sans-serif; fill: var(--color-neutral-800); text-anchor: middle; dominant-baseline: central; pointer-events: none; }
        .lbl-s { font: 600 48px system-ui, sans-serif; fill: var(--color-neutral-600); text-anchor: middle; dominant-baseline: central; pointer-events: none; }
        .dim { stroke: var(--color-neutral-500); stroke-width: 6; }
        .dim-t { font: 600 70px system-ui, sans-serif; fill: var(--color-neutral-600); text-anchor: middle; }
      `}</style>
      <g ref={layerRef}>
        {/* floor with a 100 mm grid and 1 m lines */}
        <defs>
          <pattern id="g100" width={100} height={100} patternUnits="userSpaceOnUse">
            <path d="M100,0 L0,0 0,100" fill="none" stroke="var(--plan-grid)" strokeWidth={3} />
          </pattern>
          <pattern id="g1000" width={1000} height={1000} patternUnits="userSpaceOnUse">
            <rect width={1000} height={1000} fill="url(#g100)" />
            <path d="M1000,0 L0,0 0,1000" fill="none" stroke="var(--plan-grid2)" strokeWidth={6} />
          </pattern>
        </defs>
        <rect x={0} y={0} width={room.width} height={room.length} fill="var(--plan-floor)" />
        <rect x={0} y={0} width={room.width} height={room.length} fill="url(#g1000)" />
        {/* walls */}
        <g className="fill-neutral-700">
          <rect x={-T} y={-T} width={room.width + 2 * T} height={T} />
          <rect x={-T} y={room.length} width={room.width + 2 * T} height={T} />
          <rect x={-T} y={0} width={T} height={room.length} />
          <rect x={room.width} y={0} width={T} height={room.length} />
        </g>

        {/* free floor in front of WC / basin */}
        {plan.items.map((it) => {
          const z = clearZone(it);
          if (!z) return null;
          const badZ = result.badZones.has(it.id);
          return (
            <rect
              key={`cz-${it.id}`}
              x={z.x0}
              y={z.y0}
              width={z.x1 - z.x0}
              height={z.y1 - z.y0}
              fill={badZ ? "rgba(220,38,38,.08)" : "rgba(34,197,94,.07)"}
              stroke={badZ ? "#dc2626" : "#22c55e"}
              strokeWidth={5}
              strokeDasharray="25 20"
              pointerEvents="none"
            />
          );
        })}

        {/* doors and windows */}
        {plan.openings.map((o) => (
          <g
            key={o.id}
            className={`cursor-move ${selCls(o.id)}`}
            onPointerDown={(e) => begin(e, { kind: "opening", id: o.id }, o.id)}
          >
            <OpeningShape plan={plan} o={o} />
          </g>
        ))}

        {/* drain and soil pipe */}
        {plan.drain && (
          <g
            className={`cursor-move ${selCls("drain")}`}
            onPointerDown={(e) => begin(e, { kind: "drain" }, "drain")}
          >
            <circle cx={plan.drain.x} cy={plan.drain.y} r={140} fill="transparent" />
            <circle
              cx={plan.drain.x}
              cy={plan.drain.y}
              r={75}
              className="fill-neutral-100 stroke-neutral-600"
              strokeWidth={10}
            />
            {[-35, 0, 35].map((k) => (
              <line
                key={k}
                className="stroke-neutral-500"
                strokeWidth={8}
                x1={plan.drain!.x + k}
                y1={plan.drain!.y - 50}
                x2={plan.drain!.x + k}
                y2={plan.drain!.y + 50}
              />
            ))}
          </g>
        )}
        {plan.drain && (
          <text className="lbl-s" x={plan.drain.x} y={plan.drain.y + 125}>
            DRAIN
          </text>
        )}

        {/* items */}
        {items.map((it) => (
          <g
            key={it.id}
            className={`cursor-move ${selCls(it.id)}`}
            transform={`translate(${it.x} ${it.y}) rotate(${it.rot})`}
            onPointerDown={(e) => {
              const p = toPlan(e);
              begin(e, { kind: "item", id: it.id, dx: p[0] - it.x, dy: p[1] - it.y }, it.id);
            }}
          >
            <ItemShape it={it} />
          </g>
        ))}
        {items.map((it) => {
          const big = Math.min(it.w, it.d) >= 250;
          if (!big && selectedId !== it.id) return null;
          const [lx, ly] =
            it.kind === "shower-area"
              ? [it.x, it.y]
              : toWorld(it, 0, big ? it.d * 0.12 : it.d / 2 + 80);
          return (
            <text key={`l-${it.id}`} className="lbl" x={lx} y={ly}>
              {shortName(it)}
            </text>
          );
        })}

        {/* glass screens and dividing walls */}
        {plan.partitions.map((pt) => {
          const r = partitionRect(room, pt);
          const glass = pt.kind === "glass";
          const half = pt.height < room.height - 10;
          return (
            <g
              key={pt.id}
              className={`cursor-move ${selCls(pt.id)}`}
              onPointerDown={(e) => begin(e, { kind: "partition", id: pt.id }, pt.id)}
            >
              <rect
                x={r.x0 - 60}
                y={r.y0 - 60}
                width={r.x1 - r.x0 + 120}
                height={r.y1 - r.y0 + 120}
                fill="transparent"
              />
              <rect
                x={r.x0}
                y={r.y0}
                width={Math.max(r.x1 - r.x0, glass ? 20 : 0)}
                height={Math.max(r.y1 - r.y0, glass ? 20 : 0)}
                className={
                  glass
                    ? "fill-sky-300 stroke-sky-600"
                    : half
                      ? "fill-neutral-400 stroke-neutral-600"
                      : "fill-neutral-600 stroke-neutral-800"
                }
                strokeWidth={glass ? 6 : 8}
              />
            </g>
          );
        })}

        {sp && (
          <g
            className={`cursor-move ${selCls("soil")}`}
            onPointerDown={(e) => begin(e, { kind: "soil" }, "soil")}
          >
            <circle cx={sp[0]} cy={sp[1]} r={150} fill="transparent" />
            <circle
              cx={sp[0]}
              cy={sp[1]}
              r={55}
              className="fill-amber-700 stroke-amber-900"
              strokeWidth={8}
            />
          </g>
        )}
        {sp && plan.soil && (
          <text
            className="lbl-s"
            x={sp[0] + inward(plan.soil.wall)[0] * 170}
            y={sp[1] + inward(plan.soil.wall)[1] * 170}
          >
            SOIL
          </text>
        )}

        {/* room size */}
        <g pointerEvents="none">
          <line className="dim" x1={0} y1={-T - 170} x2={room.width} y2={-T - 170} />
          <text className="dim-t" x={room.width / 2} y={-T - 200}>
            {lengthLabel(room.width)}
          </text>
          <line className="dim" x1={-T - 170} y1={0} x2={-T - 170} y2={room.length} />
          <text
            className="dim-t"
            x={-T - 200}
            y={room.length / 2}
            transform={`rotate(-90 ${-T - 200} ${room.length / 2})`}
          >
            {lengthLabel(room.length)}
          </text>
        </g>

        {/* distances from the selected item to the nearest walls */}
        {sel && <SelectedDims plan={plan} it={sel} />}
      </g>
    </svg>
  );
}

function SelectedDims({ plan, it }: { plan: Plan; it: PlacedItem }) {
  useUnits((u) => u.units); // redraw when feet / mm is switched
  const b = bbox(it);
  const { width: w, length: l } = plan.room;
  const out: ReactNode[] = [];
  const left = b.x0;
  const right = w - b.x1;
  const top = b.y0;
  const bottom = l - b.y1;
  const cls = "stroke-blue-600";
  const txt = { font: "700 64px system-ui", fill: "#2563eb" } as const;
  if (Math.min(left, right) > 20) {
    const [x0, x1] = left <= right ? [0, b.x0] : [b.x1, w];
    out.push(
      <line key="h" className={cls} strokeWidth={6} x1={x0} y1={it.y} x2={x1} y2={it.y} />,
      <text key="ht" style={txt} textAnchor="middle" x={(x0 + x1) / 2} y={it.y - 25}>
        {lengthLabel(x1 - x0)}
      </text>,
    );
  }
  if (Math.min(top, bottom) > 20) {
    const [y0, y1] = top <= bottom ? [0, b.y0] : [b.y1, l];
    out.push(
      <line key="v" className={cls} strokeWidth={6} x1={it.x} y1={y0} x2={it.x} y2={y1} />,
      <text key="vt" style={txt} x={it.x + 25} y={(y0 + y1) / 2} dominantBaseline="central">
        {lengthLabel(y1 - y0)}
      </text>,
    );
  }
  return <g pointerEvents="none">{out}</g>;
}
