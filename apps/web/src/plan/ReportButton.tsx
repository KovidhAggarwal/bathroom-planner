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
  return (
    <>
      <button
        className={className}
        disabled={busy || products.size === 0}
        onClick={() => {
          usePlanStore.getState().select(null); // no blue selection boxes in the pictures
          setError(null);
          setBusy(true);
        }}
        title="Download a PDF of this design: plan, 3D views and the products with photos"
      >
        📄 PDF report
      </button>
      {(busy || error) && (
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
            ) : (
              <>
                <p className="font-semibold">Making the PDF…</p>
                <p className="mt-1 text-neutral-600">Taking pictures of the room. A few seconds.</p>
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
          onDone={(e) => {
            setBusy(false);
            if (e) setError(e);
          }}
        />
      )}
    </>
  );
}

/** Off-screen: draws the plan and the room, photographs them, builds and saves the PDF. */
function ReportMaker({
  plan,
  result,
  products,
  onDone,
}: {
  plan: Plan;
  result: CheckResult;
  products: Map<string, PublicProduct>;
  onDone: (error?: string) => void;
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
  useEffect(() => {
    const t = setTimeout(() => done.current("It took too long. Please try again."), 180_000);
    return () => clearTimeout(t);
  }, []);

  const make = async (views: string[]) => {
    if (started.current) return;
    started.current = true;
    try {
      const svg = planBox.current?.querySelector("svg");
      if (!svg || !meta) throw new Error("the plan is not ready");
      const planPic = await planPicture(svg, 1800);
      const photos = new Map<string, Picture>();
      const ids = new Set(
        plan.items.flatMap((it) =>
          it.kind === "product" && !it.placeholder ? [it.productId] : [],
        ),
      );
      await Promise.all(
        [...ids].map(async (id) => {
          const p = products.get(id);
          if (!p?.photo) return;
          try {
            photos.set(id, await productPhoto(p.photo));
          } catch {
            /* no photo: the row shows a grey square */
          }
        }),
      );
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
      if (import.meta.env.DEV && w.__bpReportTest) w.__bpReportTest = String(doc.output("bloburl"));
      else doc.save(reportFileName(meta.name));
      onDone();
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
