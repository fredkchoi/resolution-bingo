import { sameKey } from "./words";

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
type Diff = (typeof DIFFICULTIES)[number];
export type DraftItem = { text: string; difficulty: Diff };
export type { Diff };
const PER = 8;

/** Do two drafts say the same, whatever order their lines are in? */
export function sameItems(a: DraftItem[], b: DraftItem[]): boolean {
  const flat = (list: DraftItem[]) => JSON.stringify(list.map((i) => `${i.difficulty} ${i.text.trim()}`).sort());
  return flat(a) === flat(b);
}

/** Saves of a card are numbered (`seq`), and the last few are remembered by the ID their sender gave them (`log`, newest last). */
export type Saves = { seq: number; log: string[] };
/** Enough for a phone left closed while the rest of the card is written elsewhere. */
export const LOG = 300;
/** A save someone sent: its ID and what it said. */
export type Sent = { id: string; items: DraftItem[] };
/** The saves made since number `base`, oldest first; null if that's too long ago to tell. */
const since = ({ seq, log }: Saves, base: number) => (seq === base ? [] : seq > base && seq - base <= log.length ? log.slice(-(seq - base)) : null);
/**
 * May someone who last heard of save `base` replace what's there now? Only if nothing else came in:
 * every save since then is one of their own (`sent`) whose answer got lost.
 */
export const mayReplace = (now: Saves, base: number, sent: string[]) => since(now, base)?.every((id) => sent.includes(id)) ?? false;
/** Of the saves someone sent without hearing back, what the last one that did land said. */
export function landed(now: Saves, base: number, sent: Sent[]): DraftItem[] | undefined {
  const ids = (since(now, base) ?? now.log).slice().reverse();
  const last = ids.find((id) => sent.some((s) => s.id === id));
  return sent.find((s) => s.id === last)?.items;
}

/**
 * Two devices wrote on the same card. Line by line: what was added, reworded or removed here since `base`
 * is applied to what's saved now. `left` is what no longer fits; `keep` is the line being typed right
 * now, which always stays.
 */
export function mergeDrafts(
  base: DraftItem[],
  here: DraftItem[],
  saved: DraftItem[],
  keep?: DraftItem,
): { items: DraftItem[]; left: DraftItem[] } {
  const items: DraftItem[] = [];
  const left: DraftItem[] = [];
  for (const difficulty of DIFFICULTIES) {
    const group = (list: DraftItem[]) => {
      const by = new Map<string, string[]>();
      for (const i of list) if (i.difficulty === difficulty && i.text.trim()) by.set(sameKey(i.text), [...(by.get(sameKey(i.text)) ?? []), i.text.trim()]);
      return by;
    };
    const [b, h, s] = [group(base), group(here), group(saved)];
    const n = (m: Map<string, string[]>, key: string) => m.get(key)?.length ?? 0;
    const old: DraftItem[] = [];
    const added: DraftItem[] = [];
    for (const key of new Set([...s.keys(), ...h.keys()])) {
      const count = n(h, key) > n(b, key) ? Math.max(n(h, key), n(s, key)) : n(h, key) < n(b, key) ? Math.min(n(h, key), n(s, key)) : n(s, key);
      // The same words, but capitals or spacing were fixed here: use this version.
      const fixed = n(h, key) > 0 && n(b, key) > 0 && JSON.stringify(h.get(key)) !== JSON.stringify(b.get(key));
      const texts = [...(fixed ? (h.get(key) ?? []) : []), ...(s.get(key) ?? []), ...(h.get(key) ?? [])].slice(0, count);
      (n(s, key) ? old : added).push(...texts.map((text) => ({ text, difficulty })));
    }
    const all = [...old, ...added];
    const typing = keep?.difficulty === difficulty ? all.findIndex((i) => sameKey(i.text) === sameKey(keep.text)) : -1;
    if (typing >= PER) all.splice(PER - 1, 0, ...all.splice(typing, 1));
    items.push(...all.slice(0, PER));
    left.push(...all.slice(PER));
  }
  return { items, left };
}

export type Lines = Record<Diff, string[]>;
export const toItems = (lines: Lines): DraftItem[] =>
  DIFFICULTIES.flatMap((difficulty) => lines[difficulty].filter((t) => t.trim()).map((text) => ({ text: text.trim(), difficulty })));
/**
 * Eight lines each. Whatever is already on a line of `now` stays on it, so nothing jumps under the cursor.
 * New lines go to the empty line the cursor is on (`active`) last, so the next letter isn't added to someone else's words.
 */
export function toLines(items: DraftItem[], now?: Lines, active?: { difficulty: Diff; line: number } | null): Lines {
  const lines = { easy: [], medium: [], hard: [] } as Lines;
  for (const d of DIFFICULTIES) {
    const rest = items.filter((i) => i.difficulty === d).map((i) => i.text);
    const kept = Array.from({ length: PER }, (_, n) => {
      const line = now?.[d][n] ?? "";
      const at = line.trim() ? rest.indexOf(line.trim()) : -1;
      return at === -1 ? "" : (rest.splice(at, 1), line);
    });
    const cursor = active?.difficulty === d ? active.line : -1;
    for (const n of [...kept.keys()].sort((a, b) => Number(a === cursor) - Number(b === cursor))) kept[n] ||= rest.shift() ?? "";
    lines[d] = kept;
  }
  return lines;
}
