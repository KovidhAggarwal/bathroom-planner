import { describe, expect, it } from "vitest";
import { newProject } from "@bp/planner-core";
import { deleteProject, getProject, listProjects, openDb, saveProject } from "./index";

describe("projects", () => {
  it("saves, lists newest first, updates, reads back and deletes", () => {
    const { db, close } = openDb(":memory:");
    saveProject(db, newProject("a", "Sharma"), { now: () => new Date("2026-12-01T10:00:00.000Z") });
    saveProject(db, newProject("b", "Gupta"), { now: () => new Date("2026-12-01T11:00:00.000Z") });
    expect(listProjects(db).map((p) => p.id)).toEqual(["b", "a"]);

    const a = getProject(db, "a")!;
    saveProject(
      db,
      { ...a, name: "Sharma ji" },
      { now: () => new Date("2026-12-01T12:00:00.000Z") },
    );
    expect(listProjects(db)[0]).toMatchObject({ id: "a", name: "Sharma ji" });
    expect(getProject(db, "a")!.plan).toEqual(a.plan);

    expect(deleteProject(db, "a")).toBe(true);
    expect(getProject(db, "a")).toBeNull();
    close();
  });
  it("refuses a broken project", () => {
    const { db, close } = openDb(":memory:");
    expect(() => saveProject(db, { id: "x" })).toThrow();
    close();
  });

  it("refuses a save based on an old version, and returns the newer one", () => {
    const { db, close } = openDb(":memory:");
    const first = saveProject(db, newProject("a", "Sharma"));
    if (!first.ok) throw new Error("first save failed");
    const v1 = first.project.updatedAt;

    // window A saves on top of v1: fine
    const a = saveProject(db, { ...first.project, customer: "A" }, { expectedUpdatedAt: v1 });
    expect(a.ok).toBe(true);
    // window B still thinks v1 is current: refused, gets A's version back
    const b = saveProject(db, { ...first.project, customer: "B" }, { expectedUpdatedAt: v1 });
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.current.customer).toBe("A");
    expect(getProject(db, "a")!.customer).toBe("A");
    // B chooses "keep mine": saves without a version check
    expect(saveProject(db, { ...first.project, customer: "B" }).ok).toBe(true);
    expect(getProject(db, "a")!.customer).toBe("B");
    close();
  });
  it("every save gets a newer version stamp, even within the same millisecond", () => {
    const { db, close } = openDb(":memory:");
    const t = () => new Date("2026-12-01T10:00:00.000Z");
    const r1 = saveProject(db, newProject("a", "x"), { now: t });
    const r2 = saveProject(db, newProject("a", "x"), { now: t });
    if (!r1.ok || !r2.ok) throw new Error("save failed");
    expect(r2.project.updatedAt > r1.project.updatedAt).toBe(true);
    close();
  });
});
