/**
 * Spotting resolutions that say the same thing twice. Plain word matching, so it's instant and works
 * offline. It won't catch everything ("call mom" and "ring my mother"), and it only ever suggests.
 */

/** Words that don't change what a resolution is. "More" and "daily" are here because people add them freely. */
const FILLER = new Set(
  ("a an the my our your some any more most less to of for in on at with and or by from into up out go get do be make try start keep will i me it is this that each every all new year " +
    "day daily week weekly month monthly once regularly often always again actually finally really just least").split(" "),
);
/** Changes what's being done rather than how it's worded, so they're never ignored. */
const NEGATIVE = new Set(["no", "not", "never", "without", "stop", "quit", "avoid", "dont"]);
const NUMBERS = new Map("one two three four five six seven eight nine ten eleven twelve".split(" ").map((w, i) => [w, String(i + 1)]));

/** "books", "reading" and "recipes" to "book", "read" and "recip". Only ever compared with each other. */
function stem(w: string): string {
  if (w.length <= 3) return w;
  let s = w.replace(/(?:'s|s')$/, "").replace(/ies$/, "y").replace(/(?<=[sxz]|[cs]h)es$/, "").replace(/(?<![su])s$/, "");
  if (s.length > 5) s = s.replace(/ing$/, "");
  s = s.replace(/([bdgmnprt])\1$/, "$1").replace(/e$/, "");
  return s;
}

type Words = { all: string; words: string[]; numbers: string[]; negative: boolean };
function read(text: string): Words {
  const plain = text.normalize("NFKD").replace(/\p{M}/gu, "").normalize("NFKC").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/n't\b/g, " not ");
  const tokens = plain.match(/\p{N}+(?:[.,:]\p{N}+)*|[\p{L}']+/gu) ?? [];
  const numbers: string[] = [];
  const words = new Set<string>();
  let negative = false;
  for (const t of tokens) {
    if (NEGATIVE.has(t)) negative = true;
    else if (/^\p{N}/u.test(t)) numbers.push(t.replace(/,/g, ""));
    else if (NUMBERS.has(t)) numbers.push(NUMBERS.get(t)!);
    else if (!FILLER.has(t)) words.add(stem(t));
  }
  return { all: tokens.join(" "), words: [...words], numbers: numbers.sort(), negative };
}

/** One letter wrong, missing, extra or swapped, in a word long enough for that to be a typo. */
function nearly(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

function compare(a: Words, b: Words): "same" | "alike" | null {
  if (!a.all || !b.all) return null;
  if (a.all === b.all) return "same";
  // "Read 12 books" and "Read 24 books", or "Run a 5K" and "Run a 10K", are steps up, not repeats.
  if (a.numbers.join() !== b.numbers.join() && a.numbers.length && b.numbers.length) return null;
  if (a.negative !== b.negative || !a.words.length || !b.words.length) return null;
  const shared = a.words.filter((w) => b.words.some((v) => nearly(w, v))).length;
  const different = a.words.length + b.words.length - 2 * shared;
  // A single word in common is only a match if it's all there is: "Meditate" and "Meditate every day".
  if (different === 0) return "alike";
  return shared >= 2 && shared / (shared + different) >= 0.7 ? "alike" : null;
}

export type Alike = { a: number; b: number; how: "same" | "alike" };
/** Every pair in the list that says the same thing, as positions in it. Empty texts never match. */
export function findAlike(texts: string[]): Alike[] {
  const all = texts.map(read);
  return all.flatMap((a, i) => all.slice(i + 1).flatMap((b, j) => {
    const how = compare(a, b);
    return how ? [{ a: i, b: i + 1 + j, how }] : [];
  }));
}
/** A name for a pair that stays the same whichever way round it is, and however the lines move. */
export const pairKey = (a: string, b: string) => [read(a).all, read(b).all].sort().join(" | ");
