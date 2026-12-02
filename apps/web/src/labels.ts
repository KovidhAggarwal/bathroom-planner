import type { Category, OriginRule, PublicProduct } from "@bp/catalog-schema";
import { formatInches, useUnits } from "./units";

export const CATEGORY_NAMES: Record<Category, string> = {
  wc: "WCs",
  basin: "Basins",
  faucet: "Taps",
  diverter: "Diverters & wall mixers",
  shower: "Showers",
  accessory: "Accessories",
  vanity: "Vanities",
  bathtub: "Bathtubs",
};

export const ORIGIN_NAMES: Record<OriginRule, string> = {
  "floor-centre": "Stands on the floor",
  "wall-back-bottom-centre": "Fixed to the wall (needs a mount height)",
  "wall-plate-back-bottom-centre": "Concealed: plate on the wall at valve height",
  "wall-flange-back-bottom-centre": "Shower arm: at the arm inlet height",
  "deck-base-centre": "Sits on the basin / counter tap hole",
  "counter-base-centre": "Sits on the counter top",
  "counter-rim-top": "Drop-in: rim on the counter, bowl below",
  "counter-top": "Under-counter: bowl below the counter top",
  "spray-face-centre-down": "Overhead shower head",
  "hose-connection-handle-bottom": "Hand shower: on its holder",
};

export function partLabel(p: PublicProduct): string | null {
  if (p.part === "pedestal") return "Pedestal only";
  if (p.part === "half-pedestal") return "Half pedestal only";
  if (p.pedestal === "full") return "With full pedestal";
  if (p.pedestal === "half") return "With half pedestal";
  return null;
}

export const sizeText = (p: PublicProduct) =>
  useUnits.getState().units === "mm"
    ? `${p.sizeMm.w} W × ${p.sizeMm.h} H × ${p.sizeMm.d} D mm`
    : `${formatInches(p.sizeMm.w)} W × ${formatInches(p.sizeMm.h)} H × ${formatInches(p.sizeMm.d)} D`;
