import { useEffect, useRef, useState } from "react";
import type { PublicProduct } from "@bp/catalog-schema";
import type { CheckResult, Plan } from "@bp/planner-core";
import { PlanSvg } from "./PlanSvg";
import { RoomSnapshots } from "./Room3D";
import { usePlanStore } from "./store";
import { buildReport, reportFileName, type Picture } from "./report";

// Styles that decide how the plan looks; copied onto each shape so the picture needs no CSS.
const STYLE_PROPS = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "text-anchor",
  "dominant-baseline",
  "visibility",
];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error(`cannot load ${src}`));
    img.src = src;
  });
}

/** The 2D plan (an SVG on screen) as a PNG picture. */
async function planPicture(svg: SVGSVGElement, width: number): Promise<Picture> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const from = [svg, ...svg.querySelectorAll("*")];
  const to = [clone, ...clone.querySelectorAll("*")];
  from.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const d = to[i] as Element;
    d.removeAttribute("class");
    d.setAttribute("style", STYLE_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";"));
  });
  clone.querySelectorAll("style").forEach((s) => s.remove());
  const vb = svg.viewBox.baseVal;
  const height = Math.round((width * vb.height) / vb.width);
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }),
  );
  try {
    const img = await loadImage(url);
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return { data: c.toDataURL("image/png"), w: width, h: height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A product photo, fitted on a white square (small, so the PDF stays light). */
async function productPhoto(file: string): Promise<Picture> {
  const img = await loadImage(`/photos/${encodeURIComponent(file)}`);
  const S = 320;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, S, S);
  const k = Math.min(S / img.naturalWidth, S / img.naturalHeight) * 0.92;
  const w = img.naturalWidth * k;
  const h = img.naturalHeight * k;
  ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
  return { data: c.toDataURL("image/jpeg", 0.85), w: S, h: S };
}

/** "PDF report" button: makes a 2+ page PDF of the design and downloads it. */
export function ReportButton({
  plan,
  result,
  products,
  className,
}: {
  plan: Plan;
  result: CheckResult;
  products: Map<string, PublicProduct>;
  className: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [step, setStep] = useState<Progress>({ text: "", pct: 0 });
  return (
    <>
      <button
        className={className}
        disabled={busy || products.size === 0}
        onClick={() => {
          usePlanStore.getState().select(null); // no blue selection boxes in the pictures
          setError(null);
          setSaved(null);
          setStep({ text: "Getting ready…", pct: 2 });
          setBusy(true);
        }}
        title="Download a PDF of this design: plan, 3D views and the products with photos"
      >
        📄 PDF report
      </button>
      {(busy || error || saved) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-80 rounded-lg bg-white p-5 text-sm shadow-xl">
            {error ? (
              <>
                <p className="font-semibold text-red-600">Could not make the PDF</p>
                <p className="mt-1 text-neutral-600">{error}</p>
                <button
                  className="mt-3 rounded border border-neutral-300 px-3 py-1 hover:bg-neutral-100"
                  onClick={() => setError(null)}
                >
                  Close
                </button>
              </>
            ) : saved ? (
              <>
                <p className="font-semibold text-green-700">PDF ready ✓</p>
                <p className="mt-1 break-all text-neutral-600">
                  Saved in your Downloads folder: <b>{saved.name}</b>
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {saved.path && (
                    <>
                      <button
                        className="rounded bg-blue-600 px-3 py-1 text-white hover:bg-blue-700"
                        onClick={() => void openSaved(saved.path!, false)}
                      >
                        Open PDF
                      </button>
                      <button
                        className="rounded border border-neutral-300 px-3 py-1 hover:bg-neutral-100"
                        onClick={() => void openSaved(saved.path!, true)}
                      >
                        Show in folder
                      </button>
                    </>
                  )}
                  <button
                    className="rounded border border-neutral-300 px-3 py-1 hover:bg-neutral-100"
                    onClick={() => setSaved(null)}
                  >
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="font-semibold">Making the PDF…</p>
                <p className="mt-1 text-neutral-600">{step.text}</p>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-200">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-500"
                    style={{ width: `${Math.round(step.pct)}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-neutral-500">
                  {Math.round(step.pct)}% · on a slow computer this can take a minute
                </p>
              </>
            )}
          </div>
        </div>
      )}
      {busy && (
        <ReportMaker
          plan={plan}
          result={result}
          products={products}
          onProgress={setStep}
          onDone={(e, file) => {
            setBusy(false);
            if (e) setError(e);
            else if (file) setSaved(file);
          }}
        />
      )}
    </>
  );
}

interface Progress {
  text: string;
  pct: number;
}
interface Saved {
  name: string;
  /** Only in the desktop app, where we save the file ourselves. */
  path?: string;
}

/** The desktop app's window cannot download files: there the local server saves the PDF. */
const inDesktopApp = () => "__TAURI_INTERNALS__" in window;

async function savePdf(bytes: ArrayBuffer, name: string): Promise<Saved> {
  const r = await fetch(`/api/report/save?name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { "content-type": "application/pdf" },
    body: bytes,
  });
  const j = (await r.json().catch(() => ({}))) as { path?: string; name?: string; error?: string };
  if (!r.ok || !j.path) throw new Error(j.error ?? `Could not save the PDF (${r.status})`);
  return { name: j.name ?? name, path: j.path };
}

async function openSaved(path: string, folder: boolean) {
  await fetch("/api/report/open", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, folder }),
  });
}

/** Off-screen: draws the plan and the room, photographs them, builds and saves the PDF. */
function ReportMaker({
  plan,
  result,
  products,
  onProgress,
  onDone,
}: {
  plan: Plan;
  result: CheckResult;
  products: Map<string, PublicProduct>;
  onProgress: (p: Progress) => void;
  onDone: (error?: string, saved?: Saved) => void;
}) {
  const planBox = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const meta = usePlanStore((s) => s.meta);
  // the plan picture without red "problem" marks: those are for the shop, not the customer
  const [clean] = useState<CheckResult>(() => ({
    ...result,
    bad: new Set(),
    badZones: new Set(),
  }));

  const done = useRef(onDone);
  done.current = onDone;
  const progress = useRef(onProgress);
  progress.current = onProgress;
  // the 3D pictures report nothing while they are taken: creep the bar towards 60%
  const creeping = useRef(true);
  useEffect(() => {
    const t = setTimeout(() => done.current("It took too long. Please try again."), 180_000);
    let pct = 5;
    progress.current({ text: "Taking 3D pictures of the room…", pct });
    const tick = setInterval(() => {
      if (!creeping.current) return;
      pct += (60 - pct) * 0.06;
      progress.current({ text: "Taking 3D pictures of the room…", pct });
    }, 400);
    return () => {
      clearTimeout(t);
      clearInterval(tick);
    };
  }, []);

  const make = async (views: string[]) => {
    if (started.current) return;
    started.current = true;
    creeping.current = false;
    const step = (text: string, pct: number) => progress.current({ text, pct });
    try {
      step("Drawing the plan…", 62);
      const svg = planBox.current?.querySelector("svg");
      if (!svg || !meta) throw new Error("the plan is not ready");
      const planPic = await planPicture(svg, 1800);
      const photos = new Map<string, Picture>();
      const ids = new Set(
        plan.items.flatMap((it) =>
          it.kind === "product" && !it.placeholder ? [it.productId] : [],
        ),
      );
      let got = 0;
      step("Adding product photos…", 68);
      await Promise.all(
        [...ids].map(async (id) => {
          const p = products.get(id);
          if (p?.photo) {
            try {
              photos.set(id, await productPhoto(p.photo));
            } catch {
              /* no photo: the row shows a grey square */
            }
          }
          got++;
          step(`Adding product photos (${got} of ${ids.size})…`, 68 + (got / ids.size) * 20);
        }),
      );
      step("Putting the PDF together…", 92);
      await new Promise((r) => setTimeout(r, 30)); // let the bar show before the heavy step
      const doc = buildReport({
        name: meta.name,
        customer: meta.customer,
        notes: meta.notes,
        date: new Date(),
        plan,
        result,
        products,
        planPicture: planPic,
        views: views.map((data) => ({ data, w: 1600, h: 1000 })),
        photos,
      });
      const w = window as unknown as { __bpReportTest?: string | boolean };
      // development only: automated tests look at the PDF instead of downloading it
      const fileName = reportFileName(meta.name);
      if (import.meta.env.DEV && w.__bpReportTest) {
        w.__bpReportTest = String(doc.output("bloburl"));
        onDone();
      } else if (inDesktopApp()) {
        step("Saving…", 97);
        const saved = await savePdf(doc.output("arraybuffer"), fileName);
        void openSaved(saved.path!, false);
        onDone(undefined, saved);
      } else {
        doc.save(fileName);
        onDone(undefined, { name: fileName });
      }
    } catch (e) {
      onDone(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div
      aria-hidden
      style={{ position: "fixed", left: -20000, top: 0, pointerEvents: "none" }}
      className="light-colors"
    >
      <div ref={planBox} style={{ width: 1200, height: 900 }}>
        <PlanSvg plan={plan} result={clean} />
      </div>
      <RoomSnapshots
        plan={plan}
        products={products}
        width={1600}
        height={1000}
        onDone={(v) => void make(v)}
      />
    </div>
  );
}
