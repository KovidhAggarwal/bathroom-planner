import { jsPDF } from "jspdf";
import type { Category, PublicProduct } from "@bp/catalog-schema";
import {
  canChangeHeight,
  itemElevation,
  type CheckResult,
  type Plan,
  type ProductItem,
} from "@bp/planner-core";
import { formatLength, formatSize, lengthsInText, useUnits } from "../units";

/** The PDF's built-in fonts have no ′ ″ −: use ' " - (½ and × are fine). */
const pdfSafe = (t: string) => t.replace(/′/g, "'").replace(/″/g, '"').replace(/−/g, "-");
const len = (mm: number) => pdfSafe(formatLength(mm));
const sizeOf = (mm: number[]) => pdfSafe(formatSize(mm));

/**
 * The customer PDF: page 1 = details, 2D plan and a 3D view; page 2 = a second 3D view, room
 * details and the products chosen, with photos. Never any prices (this goes to customers).
 */

export interface Picture {
  data: string; // data: URL (PNG or JPEG)
  w: number;
  h: number;
}

export interface ReportInput {
  name: string;
  customer: string;
  notes: string;
  date: Date;
  plan: Plan;
  result: CheckResult;
  products: Map<string, PublicProduct>;
  planPicture: Picture;
  views: Picture[];
  /** Product photos by product id. */
  photos: Map<string, Picture>;
}

const KIND: Record<Category, string> = {
  wc: "WC",
  basin: "Basin",
  faucet: "Tap",
  shower: "Shower",
  diverter: "Diverter / wall mixer",
  accessory: "Accessory",
  vanity: "Vanity",
  bathtub: "Bathtub",
};
const ORDER: Category[] = [
  "wc",
  "basin",
  "vanity",
  "faucet",
  "shower",
  "diverter",
  "bathtub",
  "accessory",
];

export interface ReportRow {
  productId: string | null;
  kind: string;
  brand: string;
  name: string;
  code: string;
  size: string;
  height: string;
  qty: number;
  toChoose: boolean;
}

/** One line per product (the same product twice = quantity 2), in a sensible order. */
export function reportRows(plan: Plan, products: Map<string, PublicProduct>): ReportRow[] {
  const items = plan.items.filter((it): it is ProductItem => it.kind === "product");
  const rows = new Map<string, ReportRow & { cat: Category }>();
  for (const it of items) {
    const p = it.placeholder ? undefined : products.get(it.productId);
    const height = canChangeHeight(it) ? `${len(itemElevation(it))} from floor` : "On the floor";
    const key = it.placeholder ? `todo-${it.category}` : `${it.productId}|${height}`;
    const old = rows.get(key);
    if (old) {
      old.qty++;
      continue;
    }
    const s = p?.sizeMm ?? { w: it.w, d: it.d, h: it.h };
    rows.set(key, {
      cat: it.category,
      productId: p ? p.id : null,
      kind: KIND[it.category],
      brand: p?.brand ?? "",
      name: it.placeholder ? `${KIND[it.category]}: still to be chosen` : (p?.name ?? it.name),
      code: it.placeholder ? "" : (p?.code ?? it.code),
      size: sizeOf([s.w, s.d, ...(s.h ? [s.h] : [])]),
      height,
      qty: 1,
      toChoose: !!it.placeholder,
    });
  }
  return [...rows.values()]
    .sort((a, b) => ORDER.indexOf(a.cat) - ORDER.indexOf(b.cat))
    .map(({ cat, ...r }) => (void cat, r));
}

// ---------------- drawing ----------------

const A4 = { w: 210, h: 297 };
const MARGIN = 14;
const INNER = A4.w - 2 * MARGIN;
const GREY = 110;
const LINE = 215;
const ACCENT: [number, number, number] = [15, 118, 110]; // teal, like the app icon

/** Helvetica (built into every PDF) only has Latin letters. */
const LATIN = /^[\x20-\x7E\xA0-\xFF–—‘’“”•\n\r\t]*$/;
const PT = 0.3528; // mm per point

/** Text in another script (Hindi, Punjabi…): drawn as a picture so it still shows correctly. */
function textPicture(text: string, sizePt: number, maxMm: number, bold: boolean) {
  const scale = 4; // canvas pixels per point
  const font = `${bold ? "bold " : ""}${sizePt * scale}px system-ui, "Segoe UI", "Nirmala UI", sans-serif`;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.font = font;
  const maxPx = (maxMm / PT) * scale;
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxPx) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  const lh = sizePt * scale * 1.35;
  const width = Math.min(maxPx, Math.max(1, ...lines.map((l) => ctx.measureText(l).width)));
  c.width = Math.ceil(width);
  c.height = Math.ceil(lh * lines.length);
  ctx.font = font;
  ctx.fillStyle = "#1f1f1f";
  ctx.textBaseline = "top";
  lines.forEach((l, i) => ctx.fillText(l, 0, i * lh + sizePt * scale * 0.15));
  return {
    data: c.toDataURL("image/png"),
    wMm: (c.width / scale) * PT,
    hMm: (c.height / scale) * PT,
  };
}

/**
 * Writes text with its top at y, wrapped to maxW; returns the height used (mm).
 */
function write(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  opts: { size: number; bold?: boolean; grey?: boolean; maxW?: number; maxLines?: number },
): number {
  const maxW = opts.maxW ?? INNER;
  if (!text) return 0;
  if (!LATIN.test(text)) {
    const pic = textPicture(text, opts.size, maxW, !!opts.bold);
    doc.addImage(pic.data, "PNG", x, y, pic.wMm, pic.hMm);
    return pic.hMm;
  }
  doc.setFont("helvetica", opts.bold ? "bold" : "normal");
  doc.setFontSize(opts.size);
  doc.setTextColor(opts.grey ? GREY : 30);
  let lines = doc.splitTextToSize(text, maxW) as string[];
  if (opts.maxLines && lines.length > opts.maxLines) {
    lines = lines.slice(0, opts.maxLines);
    lines[lines.length - 1] = `${lines[lines.length - 1]!.replace(/\s*\S*$/, "")}...`;
  }
  const lh = opts.size * PT * 1.3;
  doc.text(lines, x, y, { baseline: "top", lineHeightFactor: 1.3 });
  return lh * lines.length;
}

/** Puts a picture inside a box, keeping its shape, centred. */
function fit(doc: jsPDF, pic: Picture, x: number, y: number, w: number, h: number, frame = true) {
  const s = Math.min(w / pic.w, h / pic.h);
  const pw = pic.w * s;
  const ph = pic.h * s;
  const type = pic.data.startsWith("data:image/png") ? "PNG" : "JPEG";
  doc.addImage(pic.data, type, x + (w - pw) / 2, y + (h - ph) / 2, pw, ph);
  if (frame) {
    doc.setDrawColor(LINE);
    doc.setLineWidth(0.2);
    doc.rect(x + (w - pw) / 2, y + (h - ph) / 2, pw, ph);
  }
}

function heading(doc: jsPDF, text: string, y: number) {
  doc.setFillColor(...ACCENT);
  doc.rect(MARGIN, y + 0.6, 1.2, 4.2, "F");
  write(doc, text, MARGIN + 3, y, { size: 11, bold: true });
}

const fmtDate = (d: Date) =>
  d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

export function buildReport(r: ReportInput): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const { room } = r.plan;
  doc.setProperties({ title: `${r.name} - bathroom design`, creator: "Fitkari" });

  // ---- page 1: who, what size, the plan and the room in 3D ----
  doc.setFillColor(...ACCENT);
  doc.rect(0, 0, A4.w, 4, "F");
  write(doc, "Bathroom design", MARGIN, 10, { size: 20, bold: true });
  write(doc, r.name, MARGIN, 19.5, { size: 12, grey: true, maxW: 130, maxLines: 1 });
  write(doc, fmtDate(r.date), A4.w - MARGIN - 50, 12, { size: 10, grey: true, maxW: 50 });
  doc.setDrawColor(LINE);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, 28, A4.w - MARGIN, 28);

  const doors = r.plan.openings.filter((o) => o.type === "door").length;
  const windows = r.plan.openings.length - doors;
  const nProducts = r.plan.items.filter((it) => it.kind === "product").length;
  const facts: [string, string][] = [
    ["Customer", r.customer || "-"],
    ["Room (inside)", `${len(room.width)} × ${len(room.length)}`],
    ["Ceiling height", len(room.height)],
    [
      "Doors / windows",
      `${doors} door${doors === 1 ? "" : "s"}, ${windows} window${windows === 1 ? "" : "s"}`,
    ],
    ["Products", `${nProducts}`],
  ];
  const colW = INNER / facts.length;
  facts.forEach(([k, v], i) => {
    write(doc, k, MARGIN + i * colW, 31.5, { size: 8, grey: true });
    write(doc, v, MARGIN + i * colW, 36, { size: 10, bold: true, maxW: colW - 3, maxLines: 2 });
  });

  heading(
    doc,
    `Plan from above (sizes in ${useUnits.getState().units === "mm" ? "mm" : "feet and inches"})`,
    47,
  );
  fit(doc, r.planPicture, MARGIN, 54, INNER, 108);
  heading(doc, "3D view", 168);
  if (r.views[0]) fit(doc, r.views[0], MARGIN, 175, INNER, 108);

  // ---- page 2: second view, room details, products ----
  doc.addPage();
  write(doc, r.name, MARGIN, 10, { size: 12, bold: true, maxW: INNER, maxLines: 1 });
  doc.setDrawColor(LINE);
  doc.line(MARGIN, 17, A4.w - MARGIN, 17);

  const viewW = 112;
  const viewH = 62;
  heading(doc, "From the other side", 21);
  if (r.views[1]) fit(doc, r.views[1], MARGIN, 28, viewW, viewH);

  const dx = MARGIN + viewW + 6;
  const dw = A4.w - MARGIN - dx;
  write(doc, "Room details", dx, 21, { size: 11, bold: true });
  const details: string[] = [
    `Inside size: ${len(room.width)} × ${len(room.length)}, ${len(room.height)} high`,
    useUnits.getState().units === "mm"
      ? `Floor area: ${((room.width * room.length) / 1e6).toFixed(2)} m²`
      : `Floor area: ${Math.round((room.width * room.length) / 92903.04)} sq ft`,
    `Wall thickness: ${len(room.wallThickness)}`,
    ...r.plan.openings.map(
      (o) =>
        `${o.type === "door" ? "Door" : "Window"} on the ${o.wall} wall: ${len(o.width)} wide × ${len(o.height)} high` +
        (o.type === "window" ? `, ${len(o.sill)} from floor` : ""),
    ),
    r.plan.soil ? `WC soil pipe: ${r.plan.soil.wall} wall` : "No WC soil pipe marked",
    r.plan.drain ? "Floor drain: marked on the plan" : "No floor drain marked",
  ];
  let y = 28;
  for (const d of details) {
    if (y > 28 + viewH - 4) break;
    y += write(doc, `• ${d}`, dx, y, { size: 8.5, maxW: dw }) + 1.2;
  }

  // products table
  const rows = reportRows(r.plan, r.products);
  y = 28 + viewH + 8;
  heading(doc, "Products selected", y);
  y += 8;
  const col = {
    photo: MARGIN,
    name: MARGIN + 23,
    code: MARGIN + 96,
    size: MARGIN + 138,
    qty: MARGIN + 174,
  };
  const tableHead = () => {
    doc.setFillColor(243, 243, 241);
    doc.rect(MARGIN, y, INNER, 6, "F");
    const h = { size: 8, bold: true, grey: true };
    write(doc, "Photo", col.photo + 1.5, y + 1.3, h);
    write(doc, "Product", col.name, y + 1.3, h);
    write(doc, "Code", col.code, y + 1.3, h);
    write(
      doc,
      useUnits.getState().units === "mm" ? "Size W×D×H (mm)" : "Size W×D×H",
      col.size,
      y + 1.3,
      h,
    );
    write(doc, "Qty", col.qty, y + 1.3, h);
    y += 7;
  };
  tableHead();
  const ROW = 20;
  if (rows.length === 0) {
    y += write(doc, "No products placed yet.", col.name, y + 2, { size: 9, grey: true }) + 4;
  }
  for (const row of rows) {
    if (y + ROW > A4.h - 16) {
      doc.addPage();
      y = 14;
      tableHead();
    }
    const photo = row.productId ? r.photos.get(row.productId) : undefined;
    if (photo) fit(doc, photo, col.photo, y + 1, 18, 18, false);
    else {
      doc.setFillColor(243, 243, 241);
      doc.rect(col.photo, y + 1, 18, 18, "F");
    }
    let ty = y + 2;
    ty += write(doc, row.toChoose ? row.kind : `${row.brand} · ${row.kind}`, col.name, ty, {
      size: 7.5,
      grey: true,
    });
    ty += write(doc, row.name, col.name, ty + 0.5, { size: 9, bold: true, maxW: 70, maxLines: 2 });
    write(doc, row.height, col.name, ty + 1.5, { size: 7.5, grey: true, maxW: 70 });
    write(doc, row.code, col.code, y + 2, { size: 8, maxW: 40, maxLines: 2 });
    write(doc, row.size, col.size, y + 2, { size: 8.5, maxW: 34 });
    write(doc, String(row.qty), col.qty, y + 2, { size: 9, bold: true });
    y += ROW;
    doc.setDrawColor(LINE);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, y, A4.w - MARGIN, y);
  }

  // things to check, notes, small print
  const toCheck = r.result.checks.filter((c) => c.level !== "ok");
  const block = (title: string, lines: string[]) => {
    const need = 8 + lines.length * 5;
    if (y + Math.min(need, 30) > A4.h - 24) {
      doc.addPage();
      y = 14;
    } else y += 5;
    heading(doc, title, y);
    y += 7;
    for (const l of lines) {
      if (y > A4.h - 24) {
        doc.addPage();
        y = 14;
      }
      y += write(doc, l, MARGIN + 3, y, { size: 8.5, maxW: INNER - 3 }) + 1;
    }
  };
  if (toCheck.length)
    block(
      "Good to check before fitting",
      toCheck.map((c) => `• ${pdfSafe(lengthsInText(c.text))}`),
    );
  if (r.notes.trim()) block("Notes", [r.notes.trim()]);
  // small print: just above the footer of the last page
  if (y > A4.h - 23) doc.addPage();
  write(
    doc,
    "Product sizes come from the brands' technical drawings. Fitting heights shown are suggestions; " +
      "the final heights are confirmed by the shop and the plumber on site.",
    MARGIN,
    A4.h - 20,
    { size: 7.5, grey: true },
  );

  // footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(LINE);
    doc.line(MARGIN, A4.h - 11, A4.w - MARGIN, A4.h - 11);
    write(doc, "Made with Fitkari", MARGIN, A4.h - 9, { size: 7.5, grey: true });
    write(doc, `Page ${i} of ${pages}`, A4.w - MARGIN - 20, A4.h - 9, {
      size: 7.5,
      grey: true,
      maxW: 20,
    });
  }
  return doc;
}

/** A safe file name: "Sharma bathroom - design.pdf". */
export function reportFileName(name: string): string {
  const clean =
    name
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Bathroom";
  return `${clean} - bathroom design.pdf`;
}
