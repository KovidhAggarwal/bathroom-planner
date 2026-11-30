import type { Mount, Part, Pedestal } from "@bp/catalog-schema";

/** A correction to the old catalogue, from SOFTWARE-HANDOFF.md section 1.4 / status.csv notes. */
export interface Fix {
  why: string;
  mount?: Mount;
  style?: string;
  finish?: string;
  part?: Part;
  pedestal?: Pedestal;
  setOf?: string[];
}

const WALL_TAP = (why: string): Fix => ({ why, mount: "wall", style: "wallmount" });
const PEDESTAL_ONLY: Fix = {
  why: "Pedestal only, not a basin",
  part: "pedestal",
  mount: "floor",
  style: "pedestal",
};

/** Keyed by product code (upper case). Every code here must exist in status.csv as verified. */
export const FIXES: Record<string, Fix> = {
  // Wall-mounted, but the catalogue says deck
  F2013251: WALL_TAP("Wall-mounted sink cock; catalogue said deck"),
  F1099501: WALL_TAP("Wall-mounted; catalogue said deck"),
  WPT5035A1: WALL_TAP("Wall-mounted sink mixer; catalogue said deck"),
  WPT2335A1: WALL_TAP("Wall-mounted sink mixer; catalogue said deck"),
  WPG2721A1: WALL_TAP("Wall-mounted sink cock; catalogue said deck"),
  WPG2735A1: WALL_TAP("Wall-mounted sink mixer; catalogue said deck"),

  // Pedestal only
  WPC887346: PEDESTAL_ONLY,
  WPC899146: PEDESTAL_ONLY,
  WPC03711C: PEDESTAL_ONLY,
  WPC03231C: {
    why: "Half pedestal only, fixed to the wall",
    part: "half-pedestal",
    mount: "wall",
    style: "halfpedestal",
  },

  // Comes WITH a full pedestal (catalogue said wall-hung)
  WPC898F46: {
    why: "Comes with full pedestal",
    pedestal: "full",
    mount: "floor",
    style: "pedestal",
  },
  WPC894346: {
    why: "Kids basin with full pedestal",
    pedestal: "full",
    mount: "floor",
    style: "pedestal",
  },

  // Half pedestal on the wall, not a full pedestal
  S2010104: {
    why: "Half pedestal hung on the wall",
    pedestal: "half",
    mount: "wall",
    style: "halfpedestal",
  },

  // Wall-hung, not floor
  S1062133: {
    why: "Wall-hung WC; S1062133 is the cistern of set S1031104",
    mount: "wall",
    style: "wallhung",
    setOf: ["S1031104"],
  },

  // Finish wrong
  S1013223MB: { why: "Finish is matt black", finish: "Matt black" },
  S2020180FG: { why: "White inside, gold outside", finish: "White inside, gold outside" },

  // Set codes (our code is one part of a set)
  S1060101: { why: "Part of set S1020102", setOf: ["S1020102"] },
  S1062131: { why: "Cistern of set S1021110SL", setOf: ["S1021110SL"] },
  S2090113: {
    why: "Basin S2040120 + pedestal S2090113 in one model",
    pedestal: "full",
    style: "pedestal",
    setOf: ["S2040120"],
  },
  S2090130: {
    why: "Basin S2040158 + half pedestal in one model",
    pedestal: "half",
    mount: "wall",
    style: "halfpedestal",
    setOf: ["S2040158"],
  },
};
