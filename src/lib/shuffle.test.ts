import { describe, expect, it } from "vitest";
import {
  assignPositions,
  CENTER,
  completedLines,
  isFair,
  LINES,
  type Difficulty,
  type Item,
} from "./shuffle";

const items: Item[] = (["easy", "medium", "hard"] as Difficulty[]).flatMap((d) =>
  Array.from({ length: 8 }, (_, i) => ({ id: `${d}-${i}`, difficulty: d })),
);

describe("assignPositions", () => {
  it("fills every square except the centre, fairly, every time", () => {
    let attemptsTotal = 0;
    for (let run = 0; run < 500; run++) {
      const pos = assignPositions(items, (n) => {
        attemptsTotal++;
        return Math.floor(Math.random() * n);
      });
      const used = [...pos.values()].sort((a, b) => a - b);
      expect(used).toHaveLength(24);
      expect(new Set(used).size).toBe(24);
      expect(used).not.toContain(CENTER);
      const layout: (Difficulty | null)[] = Array(25).fill(null);
      for (const it of items) layout[pos.get(it.id)!] = it.difficulty;
      // Counted directly, so a bug in isFair itself can't hide here.
      for (const line of LINES) {
        const cells = line.map((p) => layout[p]);
        expect(cells.filter((d) => d === "easy").length).toBeGreaterThanOrEqual(1);
        expect(cells.filter((d) => d === "hard").length).toBeLessThanOrEqual(2);
      }
    }
    // 23 random draws per attempt; report the average attempts needed.
    console.log("avg attempts per board:", attemptsTotal / 23 / 500);
  });

  it("varies between runs", () => {
    const a = JSON.stringify([...assignPositions(items)]);
    const b = JSON.stringify([...assignPositions(items)]);
    expect(a).not.toBe(b);
  });

  it("rejects the wrong difficulty split", () => {
    expect(() => assignPositions(items.slice(1))).toThrow();
  });
});

describe("completedLines", () => {
  it("has 12 lines and counts the centre as free", () => {
    expect(LINES).toHaveLength(12);
    expect(completedLines(new Set([10, 11, 13, 14]))).toHaveLength(1);
    expect(completedLines(new Set([10, 11, 13]))).toHaveLength(0);
  });
});

describe("isFair", () => {
  const E = "easy", M = "medium", H = "hard";
  // A known-fair layout to break in specific ways (null is the centre).
  const fair: (Difficulty | null)[] = [
    E, M, H, M, E,
    M, E, H, E, M,
    H, E, null, E, H,
    M, E, E, E, H,
    E, H, M, M, E,
  ];
  it("accepts a fair layout", () => expect(isFair(fair)).toBe(true));
  it("rejects a row with no easy square", () => {
    const l = [...fair];
    [l[0], l[4]] = [M, M]; // row 1: M M H M M
    expect(isFair(l)).toBe(false);
  });
  it("rejects a line with three hard squares", () => {
    const l = [...fair];
    [l[1], l[3]] = [H, H]; // row 1: E H H H E
    expect(isFair(l)).toBe(false);
  });
  it("checks lines through the centre on their four real squares", () => {
    const l = [...fair];
    [l[11], l[13]] = [M, M]; // row 3: H M _ M M has no easy
    expect(isFair(l)).toBe(false);
  });
  it("covers both diagonals", () => {
    expect(LINES).toContainEqual([0, 6, 12, 18, 24]);
    expect(LINES).toContainEqual([4, 8, 12, 16, 20]);
  });
});
