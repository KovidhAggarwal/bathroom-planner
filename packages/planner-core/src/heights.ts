import type { Category, Mount, OriginRule } from "@bp/catalog-schema";
import type { PlacedItem, ProductItem } from "./project";

/**
 * SUGGESTED fitting heights (mm above the floor), taken from the prototype's
 * tools/merge-catalogue.cjs. The shop has NOT approved these yet (SOFTWARE-HANDOFF 1.5).
 * Change them here when the shop gives its standard values.
 */
export const SUGGESTED = {
  basinRim: 830, // wall-hung basin rim
  wcRim: 410, // wall-hung WC seat rim
  counterTop: 800, // vanity / counter top
  deck: 830, // where a deck tap stands (basin deck or counter)
  wallTap: 900, // bottom of a wall-mounted tap / sink mixer
  healthFaucet: 500, // health faucet on its hook
  diverter: 950, // bottom of a concealed diverter / wall mixer plate
  showerArm: 2000, // shower arm flange
  showerHead: 2000, // overhead spray face
  handShower: 1100, // hand shower on its holder
  showerPanel: 300, // bottom of a shower panel
  accessory: 1100, // towel rails, rings, shelves...
  wallVanity: 380, // bottom of a wall-hung vanity
} as const;

export interface HeightInput {
  category: Category;
  mount: Mount;
  originRule?: OriginRule | undefined;
  h?: number | undefined;
}

/** Suggested height of the model's Y=0 above the floor, for a product of this kind. */
export function suggestedElevation(p: HeightInput): number {
  const h = p.h ?? 0;
  switch (p.originRule) {
    case "floor-centre":
      return 0;
    case "deck-base-centre":
      return SUGGESTED.deck;
    case "counter-base-centre":
    case "counter-rim-top":
    case "counter-top":
      return SUGGESTED.counterTop;
    case "spray-face-centre-down":
      return SUGGESTED.showerHead;
    case "wall-flange-back-bottom-centre":
      return SUGGESTED.showerArm;
    case "hose-connection-handle-bottom":
      return p.category === "faucet" ? SUGGESTED.healthFaucet : SUGGESTED.handShower;
    case "wall-plate-back-bottom-centre":
      return p.category === "faucet" ? SUGGESTED.wallTap : SUGGESTED.diverter;
    case "wall-back-bottom-centre":
    case undefined:
      break;
  }
  if (p.mount === "floor") return 0;
  if (p.mount === "deck") return SUGGESTED.deck;
  if (p.mount === "counter") return SUGGESTED.counterTop;
  if (p.mount === "ceiling") return SUGGESTED.showerHead;
  // wall, back on the wall, Y=0 at the bottom edge
  switch (p.category) {
    case "basin":
      return Math.max(0, SUGGESTED.basinRim - (h || 180));
    case "wc":
      return h > 550 ? 0 : Math.max(0, SUGGESTED.wcRim - (h || 360));
    case "vanity":
      return SUGGESTED.wallVanity;
    case "faucet":
      return SUGGESTED.wallTap;
    case "diverter":
      return SUGGESTED.diverter;
    case "shower":
      return h > 1000 ? SUGGESTED.showerPanel : SUGGESTED.showerArm;
    case "accessory":
      return SUGGESTED.accessory;
    case "bathtub":
      return 0;
  }
}

/** The height actually used: the shop's own value for this item, else the suggestion. */
export function itemElevation(it: PlacedItem): number {
  if (it.kind !== "product") return 0;
  return it.elevation ?? suggestedElevation(it);
}

/** Can this item be raised or lowered? (Things standing on the floor can't.) */
export function canChangeHeight(it: PlacedItem): it is ProductItem {
  return it.kind === "product" && it.mount !== "floor" && it.originRule !== "floor-centre";
}
