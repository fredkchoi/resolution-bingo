import { describe, expect, it } from "vitest";
import { draftVersion, mergeDrafts, type DraftItem } from "./draft";

const easy = (...texts: string[]): DraftItem[] => texts.map((text) => ({ text, difficulty: "easy" }));
const say = (r: { items: DraftItem[] }) => r.items.map((i) => i.text);

describe("draftVersion", () => {
  it("ignores order and stray spaces, and notices everything else", () => {
    expect(draftVersion(easy("a", "b"))).toBe(draftVersion(easy("b ", "a")));
    expect(draftVersion(easy("a"))).not.toBe(draftVersion(easy("A")));
    expect(draftVersion(easy("a"))).not.toBe(draftVersion([{ text: "a", difficulty: "hard" }]));
    expect(draftVersion([])).not.toBe(draftVersion(easy("a")));
  });
});

describe("mergeDrafts", () => {
  it("keeps what both devices added", () => {
    expect(say(mergeDrafts(easy("a"), easy("a", "laptop"), easy("a", "phone")))).toEqual(["a", "phone", "laptop"]);
  });
  it("follows rewording and removing done here", () => {
    expect(say(mergeDrafts(easy("a", "b"), easy("a better"), easy("a", "b", "phone")))).toEqual(["phone", "a better"]);
  });
  it("follows rewording and removing done there", () => {
    expect(say(mergeDrafts(easy("a", "b"), easy("a", "b", "mine"), easy("a!")))).toEqual(["a!", "mine"]);
  });
  it("doesn't double up when both wrote the same", () => {
    expect(say(mergeDrafts([], easy("Run"), easy("run ")))).toEqual(["run "]);
  });
  it("says what no longer fits", () => {
    const eight = easy(..."12345678".split(""));
    expect(mergeDrafts([], easy("mine"), eight)).toEqual({ items: eight, left: easy("mine") });
  });
});
