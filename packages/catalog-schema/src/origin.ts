import { z } from "zod";

/**
 * Where (0,0,0) sits in a product's GLB. This decides how it is placed in a room.
 * See SOFTWARE-HANDOFF.md section 1.3. Every GLB: metres, Y up, front faces +Z, wall side at -Z.
 */
export const ORIGIN_RULES = [
  "floor-centre", // Y=0 floor, centre of footprint
  "wall-back-bottom-centre", // back face = wall, bottom edge at Y=0; needs a mount height
  "wall-plate-back-bottom-centre", // concealed trims: plate back = wall, at valve height
  "wall-flange-back-bottom-centre", // shower arms: at the arm inlet height
  "deck-base-centre", // taps: Y=0 is the counter / basin deck
  "counter-base-centre", // countertop basins sit on the counter
  "counter-rim-top", // drop-in basins: Y=0 = rim top, bowl below
  "counter-top", // under-counter basins: Y=0 = counter top, bowl below
  "spray-face-centre-down", // overhead shower heads
  "hose-connection-handle-bottom", // hand showers / health faucets, upright on holder
] as const;

export const OriginRule = z.enum(ORIGIN_RULES);
export type OriginRule = z.infer<typeof OriginRule>;

/** The free-text `origin` values used in product-db/status.csv, mapped to the enum. */
const CSV_ORIGIN_MAP: Record<string, OriginRule> = {
  "floor centre": "floor-centre",
  "wall bottom-centre of back": "wall-back-bottom-centre",
  "wall bottom-centre of plate back": "wall-plate-back-bottom-centre",
  "wall bottom-centre of flange back": "wall-flange-back-bottom-centre",
  "deck: base centre": "deck-base-centre",
  "deck: counter surface at base centre": "deck-base-centre",
  "counter: base centre": "counter-base-centre",
  "counter: y=0 at rim top": "counter-rim-top",
  "counter: y=0 at counter top": "counter-top",
  "spray face centre (faces down)": "spray-face-centre-down",
  "spray face centre (face down)": "spray-face-centre-down",
  "hose connection at handle bottom": "hose-connection-handle-bottom",
};

/** Turn a status.csv `origin` text into an OriginRule. Throws on unknown text so bad data is never guessed. */
export function parseCsvOrigin(text: string): OriginRule {
  const key = text.trim().toLowerCase().replace(/\s+/g, " ");
  const rule = CSV_ORIGIN_MAP[key];
  if (!rule) throw new Error(`Unknown origin rule in status.csv: "${text}"`);
  return rule;
}

export const Mount = z.enum(["floor", "wall", "deck", "counter", "ceiling"]);
export type Mount = z.infer<typeof Mount>;

/** The usual mount for each origin rule. */
export function defaultMountFor(rule: OriginRule): Mount {
  switch (rule) {
    case "floor-centre":
      return "floor";
    case "deck-base-centre":
      return "deck";
    case "counter-base-centre":
    case "counter-rim-top":
    case "counter-top":
      return "counter";
    case "wall-back-bottom-centre":
    case "wall-plate-back-bottom-centre":
    case "wall-flange-back-bottom-centre":
    case "spray-face-centre-down":
    case "hose-connection-handle-bottom":
      return "wall";
  }
}
