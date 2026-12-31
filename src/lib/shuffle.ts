import { randomInt } from "node:crypto";

import { CENTER, LINES, PER_DIFFICULTY, SIZE, type Difficulty, type Item } from "./lines";

export * from "./lines";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Fairness rule: every line has at least one easy and at most two hard squares. */
export function isFair(layout: (Difficulty | null)[]): boolean {
  return LINES.every((line) => {
    const cells = line.filter((p) => p !== CENTER).map((p) => layout[p]);
    const easy = cells.filter((d) => d === "easy").length;
    const hard = cells.filter((d) => d === "hard").length;
    return easy >= 1 && hard <= 2;
  });
}

function shuffled<T>(items: T[], rand: (n: number) => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Assign each of the 24 resolutions a square. Positions are random (the user
 * gets no say) but re-drawn until the fairness rule holds.
 * Returns a map of resolution id -> position.
 */
export function assignPositions(
  items: Item[],
  rand: (n: number) => number = randomInt,
): Map<string, number> {
  for (const d of ["easy", "medium", "hard"] as const) {
    const n = items.filter((i) => i.difficulty === d).length;
    if (n !== PER_DIFFICULTY) {
      throw new Error(`Expected ${PER_DIFFICULTY} ${d} resolutions, got ${n}`);
    }
  }
  const squares = range(SIZE * SIZE).filter((p) => p !== CENTER);
  for (let attempt = 0; attempt < 100_000; attempt++) {
    const order = shuffled(items, rand);
    const layout: (Difficulty | null)[] = Array(SIZE * SIZE).fill(null);
    squares.forEach((p, i) => (layout[p] = order[i].difficulty));
    if (isFair(layout)) {
      return new Map(order.map((item, i) => [item.id, squares[i]]));
    }
  }
  throw new Error("Could not find a fair layout");
}

