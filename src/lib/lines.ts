export type Difficulty = "easy" | "medium" | "hard";
export type Item = { id: string; difficulty: Difficulty };

export const SIZE = 5;
export const CENTER = 12; // free "Birthday" square
export const PER_DIFFICULTY = 8;

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** The 12 winning lines as arrays of positions (row-major, 0-24). */
export const LINES: number[][] = [
  ...range(SIZE).map((r) => range(SIZE).map((c) => r * SIZE + c)),
  ...range(SIZE).map((c) => range(SIZE).map((r) => r * SIZE + c)),
  range(SIZE).map((i) => i * SIZE + i),
  range(SIZE).map((i) => i * SIZE + (SIZE - 1 - i)),
];

/** Lines that are fully complete, given the set of ticked positions. */
export function completedLines(ticked: Set<number>): number[][] {
  return LINES.filter((line) =>
    line.every((p) => p === CENTER || ticked.has(p)),
  );
}

/** For each unfinished line, the positions still missing; fewest first. */
export function closestLines(ticked: Set<number>): { line: number[]; missing: number[]; name: string }[] {
  return LINES.map((line, i) => ({
    line,
    name: i < 5 ? `Row ${i + 1}` : i < 10 ? `Column ${i - 4}` : "The diagonal",
    missing: line.filter((p) => p !== CENTER && !ticked.has(p)),
  }))
    .filter((l) => l.missing.length > 0)
    .sort((x, y) => x.missing.length - y.missing.length);
}
