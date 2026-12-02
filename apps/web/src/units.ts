/**
 * Feet and inches (the default, how shops in India talk) or millimetres.
 * Everything is stored in mm; this only changes what is shown and typed.
 */
import { create } from "zustand";

export type Units = "ftin" | "mm";

const KEY = "bp.units";

export const useUnits = create<{ units: Units; set: (u: Units) => void }>((set) => ({
  units: (typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "mm"
    ? "mm"
    : "ftin") as Units,
  set: (units) => {
    localStorage.setItem(KEY, units);
    set({ units });
  },
}));

const MM_PER_INCH = 25.4;
const HALF = "½";

/** Inches rounded to the nearest half, as text: 7, 7½, ½. */
function inchText(halves: number): string {
  const whole = Math.floor(halves / 2);
  const half = halves % 2 === 1;
  if (!half) return String(whole);
  return whole === 0 ? HALF : `${whole}${HALF}`;
}

/** Split mm into whole feet and inches (to the nearest half inch). */
export function toFeetInches(mm: number): { ft: number; inch: number } {
  const halves = Math.round((Math.abs(mm) / MM_PER_INCH) * 2);
  return { ft: Math.floor(halves / 24), inch: (halves % 24) / 2 };
}

export function fromFeetInches(ft: number, inch: number): number {
  return (ft * 12 + inch) * MM_PER_INCH;
}

/** A length for people: 5′ 7½″ (or 1700 mm). Short lengths stay in inches: 9½″. */
export function formatLength(mm: number, units: Units = useUnits.getState().units): string {
  if (units === "mm") return `${Math.round(mm)} mm`;
  const sign = mm < 0 ? "−" : "";
  const halves = Math.round((Math.abs(mm) / MM_PER_INCH) * 2);
  const ft = Math.floor(halves / 24);
  const rest = halves % 24;
  if (ft === 0) return `${sign}${inchText(rest)}″`;
  return rest === 0 ? `${sign}${ft}′` : `${sign}${ft}′ ${inchText(rest)}″`;
}

/** A product size in inches only (or mm): 17½″. */
export function formatInches(mm: number, units: Units = useUnits.getState().units): string {
  if (units === "mm") return `${Math.round(mm)} mm`;
  return `${inchText(Math.round((mm / MM_PER_INCH) * 2))}″`;
}

/** "450 × 800 mm" style sizes: 17½″ × 31½″ (or 450 × 800 mm). */
export function formatSize(values: number[], units: Units = useUnits.getState().units): string {
  if (units === "mm") return `${values.map((v) => Math.round(v)).join(" × ")} mm`;
  return values.map((v) => formatInches(v, units)).join(" × ");
}

/** Turns "600 mm" inside a sentence (the planner's messages) into 1′ 11½″. */
export function lengthsInText(text: string, units: Units = useUnits.getState().units): string {
  if (units === "mm") return text;
  return text.replace(/(\d+(?:\.\d+)?)\s?mm\b/g, (_, n: string) => formatLength(Number(n), units));
}
