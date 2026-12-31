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
      expect(isFair(layout)).toBe(true);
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
