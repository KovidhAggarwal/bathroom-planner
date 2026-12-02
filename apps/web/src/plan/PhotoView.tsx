import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { PhotoMeasure, PhotoPt, ProjectPhoto, WallSide } from "@bp/planner-core";
import {
  applyH,
  measurePhoto,
  measureWall,
  planFromPhotos,
  solveFloor,
  solveWall,
} from "@bp/photo-measure";
import { usePlanStore } from "./store";
import { formatLength, useUnits } from "../units";

/**
 * Photo → rough plan. The user marks the photo (later the detector pre-fills these marks):
 *   1. 4 corners of a block of floor tiles of known size (gives the scale)
 *   2. the floor corners of the room (far-left, far-right[, near-right, near-left])
 *   3. WC, basin, shower area, door, window, drain, soil pipe
 * then "Build plan" turns it into the design. Photos stay on this PC.
 */

type Mode = "calib" | "corners" | "ends" | keyof PhotoMeasure["marks"];

const MARKS: {
  key: keyof PhotoMeasure["marks"];
  label: string;
  n: number;
  color: string;
  hint: string;
  /** what to tap in wall mode; missing = not used on wall photos */
  wallHint?: string;
}[] = [
  {
    key: "wc",
    label: "WC",
    n: 1,
    color: "#f59e0b",
    hint: "Tap the middle of the WC where it meets the floor.",
    wallHint: "Tap where the WC touches the wall, at the floor, in its middle.",
  },
  {
    key: "basin",
    label: "Basin",
    n: 1,
    color: "#22c55e",
    hint: "Tap the floor right under the middle of the basin.",
    wallHint:
      "Tap the top of the basin rim where it touches the wall, in its middle (gives its height).",
  },
  {
    key: "shower",
    label: "Shower area",
    n: 2,
    color: "#38bdf8",
    hint: "Tap two opposite corners of the shower area on the floor.",
    wallHint: "Tap the two ends of the shower area along the bottom of this wall.",
  },
  {
    key: "door",
    label: "Door",
    n: 2,
    color: "#a78bfa",
    hint: "Tap both sides of the door where they meet the floor.",
    wallHint: "Tap the door's bottom-left corner, then its top-right corner.",
  },
  {
    key: "window",
    label: "Window",
    n: 2,
    color: "#60a5fa",
    hint: "Tap the wall-floor line under the left and right edges of the window.",
    wallHint: "Tap the window's bottom-left corner, then its top-right corner.",
  },
  {
    key: "drain",
    label: "Floor drain",
    n: 1,
    color: "#e5e7eb",
    hint: "Tap the floor drain (fixed: it can't move).",
  },
  {
    key: "soil",
    label: "Soil pipe",
    n: 1,
    color: "#b45309",
    hint: "Tap where the soil pipe is (fixed). If you skip it, it goes behind the WC.",
    wallHint:
      "Tap the soil pipe at the bottom of this wall (fixed). If you skip it, it goes behind the WC.",
  },
];

const WALL_TILES: [string, number, number][] = [
  ["300 × 450 (wide × high)", 300, 450],
  ["450 × 300 (wide × high)", 450, 300],
  ["300 × 600", 300, 600],
  ["600 × 300", 600, 300],
  ["250 × 375", 250, 375],
  ["600 × 1200", 600, 1200],
  ["300 × 300 (mosaic block)", 300, 300],
];
const TILES: [string, number, number][] = [
  ["300 × 300", 300, 300],
  ["600 × 600", 600, 600],
  ["600 × 1200", 600, 1200],
  ["1200 × 600", 1200, 600],
  ["800 × 800", 800, 800],
  ["400 × 400", 400, 400],
];

export const emptyMeasure = (mode: PhotoMeasure["mode"] = "floor"): PhotoMeasure => ({
  mode,
  wallEnds: [],
  tile: mode === "wall" ? { w: 300, h: 600 } : { w: 600, h: 600 },
  nx: 1,
  ny: 1,
  calib: [],
  corners: [],
  nearVisible: false,
  lengthMm: 2400,
  marks: {},
});

const btn =
  "rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-sm hover:bg-neutral-100 disabled:opacity-40";
const h3 = "mb-1.5 text-xs font-semibold tracking-wide text-neutral-500 uppercase";

/** Load a file's pixel size (so marks are stored in the photo's own pixels). */
function imageSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((ok, bad) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      ok({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => bad(new Error(`Can't read ${file.name}`));
    img.src = url;
  });
}

export function PhotoView({ onBuilt }: { onBuilt: () => void }) {
  useUnits((u) => u.units); // redraw when feet / mm is switched
  const { meta, setMeta, edit, showNotice, history } = usePlanStore();
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("calib");
  const [busy, setBusy] = useState<string | null>(null);
  const photos = meta?.photos ?? [];
  const photo = photos.find((p) => p.id === photoId) ?? photos[0];
  const m = photo?.measure ?? emptyMeasure();
  const locked = !!meta?.locked;

  const setMeasure = (next: PhotoMeasure) => {
    if (!photo) return;
    setMeta({ photos: photos.map((p) => (p.id === photo.id ? { ...p, measure: next } : p)) });
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length || !meta) return;
    setBusy("Saving photos…");
    const added: ProjectPhoto[] = [];
    try {
      for (const f of Array.from(files)) {
        const size = await imageSize(f);
        const r = await fetch(`/api/projects/${meta.id}/photos`, {
          method: "POST",
          headers: { "content-type": f.type || "image/jpeg" },
          body: f,
        });
        if (!r.ok)
          throw new Error(
            ((await r.json().catch(() => ({}))) as { error?: string }).error ??
              `Upload failed (${r.status})`,
          );
        const { file } = (await r.json()) as { file: string };
        added.push({
          id: file.split(".")[0]!,
          file,
          name: f.name,
          ...size,
          addedAt: new Date().toISOString(),
        });
      }
      setMeta({ photos: [...(usePlanStore.getState().meta?.photos ?? []), ...added] });
      if (added[0]) setPhotoId(added[0].id);
      setMode("calib");
    } catch (e) {
      showNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const removePhoto = async (p: ProjectPhoto) => {
    if (!meta || !confirm(`Remove photo "${p.name}"?`)) return;
    await fetch(`/api/projects/${meta.id}/photos/${p.file}`, { method: "DELETE" });
    setMeta({ photos: photos.filter((x) => x.id !== p.id) });
    setPhotoId(null);
  };

  const wallMode = m.mode === "wall";
  const result = useMemo(
    () =>
      photo && !wallMode ? measurePhoto(m, { width: photo.width, height: photo.height }) : null,
    [m, photo, wallMode],
  );
  const wallRes = useMemo(() => (wallMode ? measureWall(m) : null), [m, wallMode]);
  // room sizes used when no photo measures that side
  const [fallback, setFallback] = useState(() => ({
    width: history?.present.room.width ?? 1800,
    length: history?.present.room.length ?? 2400,
  }));
  const measuredCount = photos.filter(
    (p) =>
      p.measure &&
      (p.measure.mode === "wall"
        ? measureWall(p.measure)
        : measurePhoto(p.measure, { width: p.width, height: p.height })),
  ).length;

  const build = () => {
    const short = () => crypto.randomUUID().slice(0, 8);
    const usable = photos.filter((p) => p.measure);
    const plan = planFromPhotos(
      {
        measures: usable.map((p) => p.measure!),
        imageSizes: usable.map((p) => ({ width: p.width, height: p.height })),
        fallback,
        height: history?.present.room.height,
      },
      (k) => `${k}-${short()}`,
    );
    if (!plan) return;
    const hasThings = (history?.present.items.length ?? 0) > 0;
    if (
      hasThings &&
      !confirm(
        "Build a new plan from the photos? It replaces the current room plan (Undo can bring it back).",
      )
    )
      return;
    edit(() => plan);
    showNotice(
      `Plan built from ${measuredCount} photo${measuredCount > 1 ? "s" : ""}: room ${formatLength(plan.room.width)} × ${formatLength(plan.room.length)}. WC and basin are stand-ins: click them to choose the real products.`,
    );
    onBuilt();
  };

  if (!meta) return null;

  return (
    <div className="flex h-full min-h-0">
      {/* steps */}
      <div className="w-72 shrink-0 space-y-4 overflow-y-auto border-r border-neutral-200 bg-white p-3">
        <section>
          <h3 className={h3}>Customer photos</h3>
          <label
            className={`${btn} inline-block cursor-pointer ${locked ? "pointer-events-none opacity-40" : ""}`}
          >
            📷 Add photos
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              onChange={(e) => void upload(e.target.files)}
            />
          </label>
          {busy && <p className="mt-1 text-xs text-neutral-500">{busy}</p>}
          <p className="mt-1 text-[11px] text-neutral-500">
            Best: a photo from the door showing the floor tiles and the far wall. Photos stay on
            this PC.
          </p>
        </section>

        {photo && (
          <fieldset disabled={locked} className="space-y-4">
            <section>
              <h3 className={h3}>This photo shows</h3>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    ["floor", "The room from the door (floor tiles)"],
                    ["wall", "One wall, close up (wall tiles)"],
                  ] as const
                ).map(([md, label]) => (
                  <button
                    key={md}
                    onClick={() => {
                      if (m.mode === md) return;
                      setMeasure({
                        ...emptyMeasure(md),
                        wall: md === "wall" ? (m.wall ?? "top") : undefined,
                      });
                      setMode("calib");
                    }}
                    className={`rounded-md border px-2 py-1 text-left text-[12px] ${m.mode === md ? "border-blue-500 bg-blue-50" : "border-neutral-300 bg-white hover:bg-neutral-100"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {wallMode && (
                <label className="mt-1.5 flex items-center justify-between text-sm">
                  <span className="text-neutral-600">Which wall?</span>
                  <select
                    className="rounded border border-neutral-300 px-1.5 py-0.5 text-sm"
                    value={m.wall ?? "top"}
                    onChange={(e) => setMeasure({ ...m, wall: e.target.value as WallSide })}
                  >
                    <option value="top">Far wall (top of plan)</option>
                    <option value="right">Right wall</option>
                    <option value="bottom">Door-side wall (bottom)</option>
                    <option value="left">Left wall</option>
                  </select>
                </label>
              )}
            </section>
            <section>
              <h3 className={h3}>1 · {wallMode ? "Wall tiles" : "Floor tiles"} (gives the size)</h3>
              <label className="flex items-center justify-between text-sm">
                <span className="text-neutral-600">Tile size (mm)</span>
                <select
                  className="rounded border border-neutral-300 px-1.5 py-0.5 text-sm"
                  value={`${m.tile.w}x${m.tile.h}`}
                  onChange={(e) => {
                    const [w, h] = e.target.value.split("x").map(Number);
                    setMeasure({ ...m, tile: { w: w!, h: h! } });
                  }}
                >
                  {(wallMode ? WALL_TILES : TILES).map(([label, w, h]) => (
                    <option key={label} value={`${w}x${h}`}>
                      {label}
                    </option>
                  ))}
                  {!(wallMode ? WALL_TILES : TILES).some(
                    ([, w, h]) => w === m.tile.w && h === m.tile.h,
                  ) && (
                    <option value={`${m.tile.w}x${m.tile.h}`}>{`${m.tile.w} × ${m.tile.h}`}</option>
                  )}
                </select>
              </label>
              <div className="mt-1 flex items-center gap-2 text-sm">
                <span className="text-neutral-600">Block of</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  className="w-12 rounded border border-neutral-300 px-1 text-right"
                  value={m.nx}
                  onChange={(e) =>
                    setMeasure({ ...m, nx: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })
                  }
                />
                <span>×</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  className="w-12 rounded border border-neutral-300 px-1 text-right"
                  value={m.ny}
                  onChange={(e) =>
                    setMeasure({ ...m, ny: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })
                  }
                />
                <span className="text-neutral-600">tiles</span>
              </div>
              <StepButton mode="calib" cur={mode} setMode={setMode} done={m.calib.length === 4}>
                {wallMode
                  ? "Tap 4 corners: top-left, top-right, bottom-right, bottom-left"
                  : "Tap 4 corners of that block, going round"}
              </StepButton>
            </section>

            {wallMode ? (
              <section>
                <h3 className={h3}>2 · Ends of the wall</h3>
                <StepButton mode="ends" cur={mode} setMode={setMode} done={m.wallEnds.length === 2}>
                  Tap the wall&apos;s left end, then its right end, where it meets the floor
                </StepButton>
              </section>
            ) : (
              <section>
                <h3 className={h3}>2 · Room corners on the floor</h3>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={m.nearVisible}
                    onChange={(e) =>
                      setMeasure({
                        ...m,
                        nearVisible: e.target.checked,
                        corners: m.corners.slice(0, e.target.checked ? 4 : 2),
                      })
                    }
                  />
                  The 2 near corners are in the photo too
                </label>
                {!m.nearVisible && (
                  <label className="mt-1 flex items-center justify-between text-sm">
                    <span className="text-neutral-600">Room length (far wall → door wall)</span>
                    <input
                      type="number"
                      step={10}
                      className="w-20 rounded border border-neutral-300 px-1 text-right"
                      value={m.lengthMm}
                      onChange={(e) =>
                        setMeasure({
                          ...m,
                          lengthMm: Math.max(800, Math.min(8000, Number(e.target.value) || 2400)),
                        })
                      }
                    />
                  </label>
                )}
                <StepButton
                  mode="corners"
                  cur={mode}
                  setMode={setMode}
                  done={m.corners.length === (m.nearVisible ? 4 : 2)}
                >
                  {m.nearVisible
                    ? "Tap far-left, far-right, near-right, near-left"
                    : "Tap far-left, then far-right floor corner"}
                </StepButton>
              </section>
            )}

            <section>
              <h3 className={h3}>3 · Mark what is in the bathroom</h3>
              <div className="grid grid-cols-2 gap-1">
                {MARKS.filter((k) => !wallMode || k.wallHint).map((k) => (
                  <StepButton
                    key={k.key}
                    mode={k.key}
                    cur={mode}
                    setMode={setMode}
                    done={(m.marks[k.key]?.length ?? 0) >= k.n}
                    color={k.color}
                  >
                    {k.label}
                  </StepButton>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-neutral-500">
                {(wallMode
                  ? MARKS.find((k) => k.key === mode)?.wallHint
                  : MARKS.find((k) => k.key === mode)?.hint) ??
                  "Pick a thing, then tap it on the photo. Drag a dot to fix it."}
              </p>
            </section>

            <section>
              <h3 className={h3}>4 · Result</h3>
              {result && (
                <p className="text-sm">
                  Room ≈{" "}
                  <b>
                    {formatLength(result.room.width)} × {formatLength(result.room.length)}
                  </b>
                </p>
              )}
              {wallRes && (
                <div className="text-sm">
                  This wall ≈ <b>{formatLength(wallRes.width)}</b> wide
                  <ul className="mt-0.5 text-[12px] text-neutral-600">
                    {wallRes.basin && <li>Basin rim at {formatLength(wallRes.basin.rim)}</li>}
                    {wallRes.window && (
                      <li>
                        Window {Math.round(wallRes.window.a1 - wallRes.window.a0)} wide, sill{" "}
                        {formatLength(wallRes.window.sill)}
                      </li>
                    )}
                    {wallRes.door && (
                      <li>Door {formatLength(wallRes.door.a1 - wallRes.door.a0)} wide</li>
                    )}
                  </ul>
                </div>
              )}
              {!result && !wallRes && (
                <p className="text-sm text-neutral-500">
                  {wallMode
                    ? "Mark the wall tiles and the wall ends first."
                    : "Mark the tiles and room corners first."}
                </p>
              )}
              <p className="mt-2 text-[11px] text-neutral-500">
                Sizes not measured by any photo (e.g. one wall photo only):
              </p>
              <div className="flex items-center gap-1 text-sm">
                <input
                  type="number"
                  step={10}
                  className="w-16 rounded border border-neutral-300 px-1 text-right"
                  value={fallback.width}
                  onChange={(e) =>
                    setFallback({ ...fallback, width: Number(e.target.value) || 1800 })
                  }
                />
                <span>×</span>
                <input
                  type="number"
                  step={10}
                  className="w-16 rounded border border-neutral-300 px-1 text-right"
                  value={fallback.length}
                  onChange={(e) =>
                    setFallback({ ...fallback, length: Number(e.target.value) || 2400 })
                  }
                />
                <span className="text-neutral-500">mm (width × length)</span>
              </div>
              <button
                className="mt-2 w-full rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                disabled={!measuredCount}
                onClick={build}
              >
                Build plan from {measuredCount > 1 ? `all ${measuredCount} photos` : "the photo"}
              </button>
              <div className="mt-2 flex gap-2">
                <button
                  className="text-xs text-neutral-500 underline"
                  onClick={() => setMeasure({ ...emptyMeasure(m.mode), wall: m.wall })}
                >
                  Clear all marks
                </button>
                <button
                  className="text-xs text-red-600 underline"
                  onClick={() => void removePhoto(photo)}
                >
                  Remove photo
                </button>
              </div>
            </section>
          </fieldset>
        )}
      </div>

      {/* photo */}
      <div className="flex min-w-0 flex-1 flex-col bg-neutral-100">
        {photos.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto border-b border-neutral-200 p-1.5">
            {photos.map((p) => (
              <button
                key={p.id}
                onClick={() => setPhotoId(p.id)}
                className={`h-14 shrink-0 overflow-hidden rounded border-2 ${p.id === photo?.id ? "border-blue-500" : "border-transparent"}`}
              >
                <img src={`/project-photos/${meta.id}/${p.file}`} alt={p.name} className="h-full" />
              </button>
            ))}
          </div>
        )}
        <div className="min-h-0 flex-1">
          {photo ? (
            <PhotoCanvas
              key={photo.id}
              projectId={meta.id}
              photo={photo}
              m={m}
              mode={mode}
              locked={locked}
              onChange={setMeasure}
            />
          ) : (
            <div className="flex h-full items-center justify-center p-6 text-center text-sm text-neutral-500">
              Add the customer&apos;s bathroom photos to measure the room from them.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StepButton({
  mode,
  cur,
  setMode,
  done,
  color,
  children,
}: {
  mode: Mode;
  cur: Mode;
  setMode: (m: Mode) => void;
  done: boolean;
  color?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={() => setMode(mode)}
      className={`mt-1 flex w-full items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[13px] ${cur === mode ? "border-blue-500 bg-blue-50" : "border-neutral-300 bg-white hover:bg-neutral-100"}`}
    >
      {color && (
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
      )}
      <span className="flex-1">{children}</span>
      {done && <span className="text-green-600">✓</span>}
    </button>
  );
}

/** The photo with the marks drawn over it, in the photo's own pixels. Tap to add, drag to move. */
function PhotoCanvas({
  projectId,
  photo,
  m,
  mode,
  locked,
  onChange,
}: {
  projectId: string;
  photo: ProjectPhoto;
  m: PhotoMeasure;
  mode: Mode;
  locked: boolean;
  onChange: (m: PhotoMeasure) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ list: Mode; i: number } | null>(null);
  const r = Math.max(photo.width, photo.height) * 0.009; // dot size
  const sw = r * 0.35;

  const toImg = (e: RPointerEvent): PhotoPt => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return [Math.round(p.x), Math.round(p.y)];
  };
  const limit = (k: Mode) =>
    k === "calib"
      ? 4
      : k === "ends"
        ? 2
        : k === "corners"
          ? m.nearVisible
            ? 4
            : 2
          : (MARKS.find((x) => x.key === k)?.n ?? 1);
  const get = (k: Mode): PhotoPt[] =>
    k === "calib"
      ? m.calib
      : k === "ends"
        ? m.wallEnds
        : k === "corners"
          ? m.corners
          : (m.marks[k] ?? []);
  const put = (k: Mode, pts: PhotoPt[]): PhotoMeasure =>
    k === "calib"
      ? { ...m, calib: pts }
      : k === "ends"
        ? { ...m, wallEnds: pts }
        : k === "corners"
          ? { ...m, corners: pts }
          : { ...m, marks: { ...m.marks, [k]: pts } };

  const onDown = (e: RPointerEvent) => {
    if (locked) return;
    const p = toImg(e);
    const cur = get(mode);
    const next = cur.length >= limit(mode) ? [p] : [...cur, p]; // full: start this one again
    onChange(put(mode, next));
  };
  const onDotDown = (e: RPointerEvent, list: Mode, i: number) => {
    e.stopPropagation();
    if (locked) return;
    drag.current = { list, i };
    try {
      svgRef.current!.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const pts = [...get(d.list)];
    pts[d.i] = toImg(e);
    onChange(put(d.list, pts));
  };

  // tile grid drawn back onto the photo, to check the calibration by eye
  const grid = useMemo(() => {
    const f = m.mode === "wall" ? solveWall(m) : solveFloor(m);
    if (!f) return [];
    const lines: [PhotoPt, PhotoPt][] = [];
    const n = 8;
    // points behind the camera flip sign: skip those lines
    const ref = Math.sign(applyH(f.Hi, [(m.tile.w * m.nx) / 2, (m.tile.h * m.ny) / 2])[2]) || 1;
    const toPx = (x: number, y: number): PhotoPt | null => {
      const q = applyH(f.Hi, [x, y]);
      return q[2] * ref > 0 ? [q[0], q[1]] : null;
    };
    for (let k = -n; k <= n + m.nx; k++) {
      const a = toPx(k * m.tile.w, -n * m.tile.h);
      const b = toPx(k * m.tile.w, (n + m.ny) * m.tile.h);
      if (a && b) lines.push([a, b]);
    }
    for (let k = -n; k <= n + m.ny; k++) {
      const a = toPx(-n * m.tile.w, k * m.tile.h);
      const b = toPx((n + m.nx) * m.tile.w, k * m.tile.h);
      if (a && b) lines.push([a, b]);
    }
    return lines;
  }, [m]);

  const poly = (pts: PhotoPt[]) => pts.map((p) => p.join(",")).join(" ");
  const dots = (list: Mode, pts: PhotoPt[], color: string, labels?: string[]) =>
    pts.map((p, i) => (
      <g key={`${list}${i}`} onPointerDown={(e) => onDotDown(e, list, i)} className="cursor-move">
        <circle cx={p[0]} cy={p[1]} r={r} fill={color} stroke="#000" strokeWidth={sw * 0.6} />
        <text
          x={p[0] + r * 1.3}
          y={p[1] - r * 1.1}
          fontSize={r * 2.2}
          fontWeight={700}
          fill={color}
          stroke="#000"
          strokeWidth={sw * 0.5}
          paintOrder="stroke"
        >
          {labels?.[i] ?? ""}
        </text>
      </g>
    ));

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${photo.width} ${photo.height}`}
      preserveAspectRatio="xMidYMid meet"
      className={`h-full w-full touch-none select-none ${locked ? "" : "cursor-crosshair"}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={() => (drag.current = null)}
    >
      <image
        href={`/project-photos/${projectId}/${photo.file}`}
        width={photo.width}
        height={photo.height}
      />
      <clipPath id="photo-clip">
        <rect width={photo.width} height={photo.height} />
      </clipPath>
      <g clipPath="url(#photo-clip)" pointerEvents="none">
        {grid.map(([a, b], i) => (
          <line
            key={i}
            x1={a[0]}
            y1={a[1]}
            x2={b[0]}
            y2={b[1]}
            stroke="#22c55e"
            strokeOpacity={0.45}
            strokeWidth={sw * 0.6}
          />
        ))}
        {m.calib.length >= 2 && (
          <polygon
            points={poly(m.calib)}
            fill="rgba(34,197,94,.18)"
            stroke="#22c55e"
            strokeWidth={sw}
          />
        )}
        {m.corners.length >= 2 && (
          <polyline
            points={poly(
              m.nearVisible && m.corners.length === 4 ? [...m.corners, m.corners[0]!] : m.corners,
            )}
            fill="none"
            stroke="#f97316"
            strokeWidth={sw * 1.4}
          />
        )}
        {(m.marks.shower?.length ?? 0) === 2 && (
          <line
            x1={m.marks.shower![0]![0]}
            y1={m.marks.shower![0]![1]}
            x2={m.marks.shower![1]![0]}
            y2={m.marks.shower![1]![1]}
            stroke="#38bdf8"
            strokeWidth={sw}
            strokeDasharray={`${r} ${r}`}
          />
        )}
      </g>
      {dots(
        "calib",
        m.calib,
        "#22c55e",
        m.mode === "wall" ? ["TL", "TR", "BR", "BL"] : ["1", "2", "3", "4"],
      )}
      {dots("corners", m.corners, "#f97316", ["far L", "far R", "near R", "near L"])}
      {dots("ends", m.wallEnds, "#f97316", ["left end", "right end"])}
      {m.wallEnds.length === 2 && (
        <line
          x1={m.wallEnds[0]![0]}
          y1={m.wallEnds[0]![1]}
          x2={m.wallEnds[1]![0]}
          y2={m.wallEnds[1]![1]}
          stroke="#f97316"
          strokeWidth={sw * 1.4}
          pointerEvents="none"
        />
      )}
      {MARKS.map((k) =>
        dots(
          k.key,
          m.marks[k.key] ?? [],
          k.color,
          (m.marks[k.key] ?? []).map(() => k.label),
        ),
      )}
    </svg>
  );
}
