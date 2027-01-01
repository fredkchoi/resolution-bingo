import { CENTER } from "@/lib/lines";

/**
 * The order squares fill in while someone writes: scattered, since real positions aren't decided until
 * the board locks. The small boards and the big one (WritingBoard) share it, so they always match.
 */
export const FILL_ORDER = [7, 18, 1, 13, 20, 4, 11, 22, 9, 15, 3, 24, 6, 17, 0, 14, 21, 8, 10, 2, 19, 23, 5, 16];

/** A card at a glance: ticked squares in full color, or a tint for each resolution written so far. */
export function MiniBoard({ color, ticked, entered = 0 }: { color: string; ticked: Set<number>; entered?: number }) {
  const written = new Set(FILL_ORDER.slice(0, entered));
  return (
    <span className="mini" aria-hidden="true">
      {Array.from({ length: 25 }, (_, p) => (
        <i key={p} style={{ background: p === CENTER ? "var(--gold)" : ticked.has(p) ? color : written.has(p) ? `color-mix(in srgb, ${color} 38%, #fff)` : undefined }} />
      ))}
    </span>
  );
}
