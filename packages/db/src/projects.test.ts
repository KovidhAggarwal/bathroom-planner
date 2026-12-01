import { describe, expect, it } from "vitest";
import { newProject } from "@bp/planner-core";
import { deleteProject, getProject, listProjects, openDb, saveProject } from "./index";

describe("projects", () => {
  it("saves, lists newest first, updates, reads back and deletes", () => {
    const { db, close } = openDb(":memory:");
    saveProject(db, newProject("a", "Sharma", "2026-12-01T10:00:00.000Z"));
    saveProject(db, newProject("b", "Gupta", "2026-12-01T11:00:00.000Z"));
    expect(listProjects(db).map((p) => p.id)).toEqual(["b", "a"]);

    const a = getProject(db, "a")!;
    saveProject(db, { ...a, name: "Sharma ji", updatedAt: "2026-12-01T12:00:00.000Z" });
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
});
