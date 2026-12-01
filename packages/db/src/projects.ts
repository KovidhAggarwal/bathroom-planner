import { desc, eq } from "drizzle-orm";
import { Project, type ProjectSummary } from "@bp/planner-core";
import type { Db } from "./index";
import * as schema from "./schema";

export function listProjects(db: Db): ProjectSummary[] {
  return db
    .select({
      id: schema.projects.id,
      name: schema.projects.name,
      customer: schema.projects.customer,
      updatedAt: schema.projects.updatedAt,
    })
    .from(schema.projects)
    .orderBy(desc(schema.projects.updatedAt))
    .all();
}

export function getProject(db: Db, id: string): Project | null {
  const row = db.select().from(schema.projects).where(eq(schema.projects.id, id)).get();
  return row ? Project.parse(row.data) : null;
}

export type SaveResult = { ok: true; project: Project } | { ok: false; current: Project };

/**
 * Save a project. Validates it first, so a bad design is never stored.
 *
 * Optimistic locking: pass `expectedUpdatedAt` = the version this edit started from. If someone
 * else (another window or PC) saved in between, nothing is written and the newer version comes
 * back, so the screen can ask what to keep. Leave it out to save no matter what (new designs,
 * or "keep my version").
 *
 * The server stamps `updatedAt`, so versions never depend on each PC's clock.
 */
export function saveProject(
  db: Db,
  input: unknown,
  opts: { expectedUpdatedAt?: string; now?: () => Date } = {},
): SaveResult {
  const p = Project.parse(input);
  return db.transaction((tx) => {
    const cur = tx
      .select({ updatedAt: schema.projects.updatedAt, data: schema.projects.data })
      .from(schema.projects)
      .where(eq(schema.projects.id, p.id))
      .get();
    if (cur && opts.expectedUpdatedAt !== undefined && cur.updatedAt !== opts.expectedUpdatedAt) {
      return { ok: false as const, current: Project.parse(cur.data) };
    }
    let stamp = (opts.now?.() ?? new Date()).toISOString();
    if (cur && stamp <= cur.updatedAt)
      stamp = new Date(Date.parse(cur.updatedAt) + 1).toISOString();
    const saved: Project = { ...p, updatedAt: stamp };
    const row = {
      id: saved.id,
      name: saved.name,
      customer: saved.customer,
      data: saved,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    };
    tx.insert(schema.projects)
      .values(row)
      .onConflictDoUpdate({
        target: schema.projects.id,
        set: { name: row.name, customer: row.customer, data: row.data, updatedAt: row.updatedAt },
      })
      .run();
    return { ok: true as const, project: saved };
  });
}

export function deleteProject(db: Db, id: string): boolean {
  return db.delete(schema.projects).where(eq(schema.projects.id, id)).run().changes > 0;
}
