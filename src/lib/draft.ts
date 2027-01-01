import { sameKey } from "./words";

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
type Diff = (typeof DIFFICULTIES)[number];
export type DraftItem = { text: string; difficulty: Diff };
const PER = 8;

/** A short fingerprint of what a draft says, whatever order its lines are in. Color doesn't count. */
export function draftVersion(items: DraftItem[]): string {
  const s = JSON.stringify(items.map((i) => `${i.difficulty} ${i.text.trim()}`).sort());
  // cyrb53: small, fast and the same in the browser and on the server. It only has to spot changes.
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/**
 * Two devices wrote on the same card. Start from what's saved now, take away what was removed or
 * reworded here since `base`, and add what's new here. `left` is anything that no longer fits.
 */
export function mergeDrafts(base: DraftItem[], here: DraftItem[], saved: DraftItem[]): { items: DraftItem[]; left: DraftItem[] } {
  const items: DraftItem[] = [];
  const left: DraftItem[] = [];
  for (const difficulty of DIFFICULTIES) {
    const of = (list: DraftItem[]) => list.filter((i) => i.difficulty === difficulty && i.text.trim());
    const has = (list: DraftItem[], i: DraftItem) => of(list).some((x) => sameKey(x.text) === sameKey(i.text));
    const kept = of(saved).filter((i) => !(has(base, i) && !has(here, i)));
    const added = of(here).filter((i) => !has(base, i) && !has(saved, i));
    items.push(...[...kept, ...added].slice(0, PER));
    left.push(...[...kept, ...added].slice(PER));
  }
  return { items, left };
}
