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

/** Insert or replace a project. Validates it first, so a bad design is never stored. */
export function saveProject(db: Db, input: unknown): Project {
  const p = Project.parse(input);
  const row = {
    id: p.id,
    name: p.name,
    customer: p.customer,
    data: p,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
  db.insert(schema.projects)
    .values(row)
    .onConflictDoUpdate({
      target: schema.projects.id,
      set: { name: row.name, customer: row.customer, data: row.data, updatedAt: row.updatedAt },
    })
    .run();
  return p;
}

export function deleteProject(db: Db, id: string): boolean {
  return db.delete(schema.projects).where(eq(schema.projects.id, id)).run().changes > 0;
}
