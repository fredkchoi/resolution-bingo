import { afterEach, describe, expect, it, vi } from "vitest";
import { dropEarly, FIRST_LOAD, takeEarly } from "./firstLoad";

/** Run the script the way the page does, with just enough of a browser around it. */
function run(pathname: string, stored: unknown, { app = true, started = false, blocked = false } = {}) {
  const window: { rbStarted?: boolean; rbEarly?: Window["rbEarly"] } = { rbStarted: started };
  const asked: string[] = [];
  let shape = "";
  const document = { querySelector: () => (app ? {} : null), documentElement: { setAttribute: (_: string, v: string) => (shape = v) } };
  const localStorage = { getItem: () => { if (blocked) throw new Error("blocked"); return stored === undefined ? null : typeof stored === "string" ? stored : JSON.stringify(stored); } };
  const fetch = (p: string) => (asked.push(p), Promise.reject(new Error("offline")));
  new Function("window", "document", "localStorage", "location", "fetch", FIRST_LOAD)(window, document, localStorage, { pathname }, fetch);
  return { shape, asked, window };
}

describe("FIRST_LOAD", () => {
  it("picks the shape of what's coming and asks for its data", () => {
    expect(run("/", { a: "locked" })).toMatchObject({ shape: "grid", asked: ["/api/me", "/api/groups/a/board", "/api/groups/a"] });
    expect(run("/", { a: "draft" }).shape).toBe("lines");
    expect(run("/", { a: "draft", b: "locked" })).toMatchObject({ shape: "home", asked: ["/api/me", "/api/home"] });
    expect(run("/g/b", { a: "draft", b: "locked" })).toMatchObject({ shape: "grid", asked: ["/api/me", "/api/groups/b/board", "/api/groups/b"] });
    expect(run("/g/b/group", { b: "locked" }).asked).toEqual(["/api/me", "/api/groups/b"]);
    expect(run("/me", { b: "locked" })).toMatchObject({ shape: "blocks", asked: ["/api/me"] });
  });
  it("falls back to the plain shape when nothing usable is stored", () => {
    for (const junk of [undefined, "{", "[1,2]", '"text"', "7", "null", { a: "odd" }]) expect(run("/", junk).shape, String(junk)).toBe("blocks");
    expect(run("/", {}, { blocked: true })).toMatchObject({ shape: "blocks", asked: ["/api/me"] });
  });
  it("asks for nothing on pages opened from an invite, which look up their own link", () => {
    for (const p of ["/join/abc", "/new-group"]) expect(run(p, { a: "locked" }).asked).toEqual([]);
  });
  it("asks for nothing on the landing page, or once the app is running", () => {
    expect(run("/", {}, { app: false }).asked).toEqual([]);
    expect(run("/", { a: "locked" }, { started: true }).asked).toEqual([]);
  });
});

describe("takeEarly", () => {
  const early = (at: number) => vi.stubGlobal("window", { rbEarly: { at, got: { "/api/me": Promise.resolve("answer") } } });
  afterEach(() => void vi.unstubAllGlobals());
  it("gives each answer once", async () => {
    early(Date.now());
    expect(takeEarly("/api/home")).toBeUndefined();
    await expect(takeEarly("/api/me")).resolves.toBe("answer");
    expect(takeEarly("/api/me")).toBeUndefined();
  });
  it("gives nothing once it's old, or after a change", () => {
    early(Date.now() - 11_000);
    expect(takeEarly("/api/me")).toBeUndefined();
    early(Date.now());
    dropEarly();
    expect(takeEarly("/api/me")).toBeUndefined();
  });
});
