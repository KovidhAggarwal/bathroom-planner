import type { Plan, Project } from "./project";

/** A starting room, the same as the prototype's sample: 1800 x 2400, door at the bottom, window at the top. */
export function samplePlan(): Plan {
  return {
    room: { width: 1800, length: 2400, height: 2700, wallThickness: 115 },
    openings: [
      {
        id: "door-1",
        type: "door",
        wall: "bottom",
        pos: 1300,
        width: 750,
        height: 2100,
        sill: 0,
        hinge: "start",
      },
      {
        id: "window-1",
        type: "window",
        wall: "top",
        pos: 1300,
        width: 600,
        height: 600,
        sill: 1500,
        hinge: "start",
      },
    ],
    soil: { wall: "left", pos: 1500 },
    drain: { x: 300, y: 620 },
    items: [{ id: "shower-1", kind: "shower-area", x: 450, y: 450, w: 900, d: 900, rot: 0 }],
    // glass screen on the shower's edge, like the prototype; remove it if not wanted
    groups: [],
    partitions: [
      {
        id: "glass-1",
        kind: "glass",
        wall: "top",
        pos: 900,
        length: 900,
        height: 2000,
        thickness: 10,
      },
    ],
  };
}

export function newProject(id: string, name: string, now = new Date().toISOString()): Project {
  return {
    schemaVersion: 1,
    id,
    name,
    customer: "",
    notes: "",
    locked: false,
    photos: [],
    plan: samplePlan(),
    createdAt: now,
    updatedAt: now,
  };
}
