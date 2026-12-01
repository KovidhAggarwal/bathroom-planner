import { describe, expect, it } from "vitest";
import {
  countUsers,
  createSession,
  createUser,
  deleteSession,
  setPassword,
  userForSession,
  verifyLogin,
} from "./auth";
import { openDb } from "./index";

describe("sign-in (groundwork for the website)", () => {
  it("creates users, checks passwords and keeps sessions", () => {
    const { db, close } = openDb(":memory:");
    expect(countUsers(db)).toBe(0);
    const u = createUser(db, { username: " Owner ", password: "long-enough", role: "owner" });
    expect(u.username).toBe("owner");
    expect(() =>
      createUser(db, { username: "owner", password: "long-enough", role: "staff" }),
    ).toThrow();
    expect(() =>
      createUser(db, { username: "x", password: "long-enough", role: "staff" }),
    ).toThrow();
    expect(() =>
      createUser(db, { username: "staff1", password: "short", role: "staff" }),
    ).toThrow();

    expect(verifyLogin(db, "OWNER", "long-enough")?.id).toBe(u.id);
    expect(verifyLogin(db, "owner", "wrong-password")).toBeNull();
    expect(verifyLogin(db, "nobody", "long-enough")).toBeNull();

    const token = createSession(db, u.id);
    expect(userForSession(db, token)?.id).toBe(u.id);
    expect(userForSession(db, token, new Date(Date.now() + 40 * 86400_000))).toBeNull();
    deleteSession(db, token);
    expect(userForSession(db, token)).toBeNull();

    const t2 = createSession(db, u.id);
    setPassword(db, u.id, "a-new-password");
    expect(userForSession(db, t2)).toBeNull(); // signed out everywhere
    expect(verifyLogin(db, "owner", "a-new-password")?.id).toBe(u.id);
    close();
  });
});
