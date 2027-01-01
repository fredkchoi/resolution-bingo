import { describe, expect, it } from "vitest";
import { mayReplace, mergeDrafts, sameItems, type DraftItem } from "./draft";

const easy = (...texts: string[]): DraftItem[] => texts.map((text) => ({ text, difficulty: "easy" }));
const say = (r: { items: DraftItem[] }) => r.items.map((i) => i.text);

describe("sameItems", () => {
  it("ignores order and stray spaces, and notices everything else", () => {
    expect(sameItems(easy("a", "b"), easy("b ", "a"))).toBe(true);
    expect(sameItems(easy("a"), easy("A"))).toBe(false);
    expect(sameItems(easy("a"), [{ text: "a", difficulty: "hard" }])).toBe(false);
    expect(sameItems(easy("a", "a"), easy("a"))).toBe(false);
  });
});

describe("mayReplace", () => {
  const now = { seq: 5, log: ["c", "d", "e"] };
  it("allows it only when nobody else saved since", () => {
    expect(mayReplace(now, 5, [])).toBe(true);
    expect(mayReplace(now, 3, ["d", "e"])).toBe(true);
    expect(mayReplace(now, 3, ["e"])).toBe(false);
    expect(mayReplace(now, 1, ["b", "c", "d", "e"])).toBe(false); // too long ago to tell
    expect(mayReplace(now, 9, [])).toBe(false);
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
    expect(say(mergeDrafts([], easy("Run"), easy("run ")))).toEqual(["run"]);
  });
  it("says what no longer fits", () => {
    const eight = easy(..."12345678".split(""));
    expect(mergeDrafts([], easy("mine"), eight)).toEqual({ items: eight, left: easy("mine") });
  });
});
