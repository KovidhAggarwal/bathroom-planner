import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "@bp/db";
import { buildServer } from "./server";

describe("customer PDF in the desktop app", () => {
  it("saves into Downloads without overwriting, and opens only those files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bp-pdf-"));
    mkdirSync(join(dir, "models"));
    mkdirSync(join(dir, "photos"));
    const downloads = join(dir, "Downloads");
    const opened: string[] = [];
    const { db, close } = openDb(":memory:");
    const app = await buildServer({
      db,
      dataDir: dir,
      downloadsDir: downloads,
      openUrl: (u) => opened.push(u),
    });
    const pdf = Buffer.from("%PDF-1.4 test");
    const save = (name: string) =>
      app.inject({
        method: "POST",
        url: `/api/report/save?name=${encodeURIComponent(name)}`,
        headers: { "content-type": "application/pdf" },
        payload: pdf,
      });

    const a = (await save("Sharma bathroom.pdf")).json();
    const b = (await save("Sharma bathroom.pdf")).json();
    expect(a.name).toBe("Sharma bathroom.pdf");
    expect(b.name).toBe("Sharma bathroom (2).pdf");
    expect(readFileSync(b.path, "utf8")).toBe("%PDF-1.4 test");
    expect((await save("../../evil.pdf")).json().path).toBe(join(downloads, "evil.pdf"));

    const notPdf = await app.inject({
      method: "POST",
      url: "/api/report/save?name=x.pdf",
      headers: { "content-type": "application/pdf" },
      payload: Buffer.from("hello"),
    });
    expect(notPdf.statusCode).toBe(400);

    await app.inject({ method: "POST", url: "/api/report/open", payload: { path: a.path } });
    expect(opened).toEqual([a.path]);
    const outside = await app.inject({
      method: "POST",
      url: "/api/report/open",
      payload: { path: join(dir, "secret.pdf") },
    });
    expect(outside.statusCode).toBe(400);
    expect(existsSync(join(dir, "evil.pdf"))).toBe(false);
    await app.close();
    close();
  });
});
