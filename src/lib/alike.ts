/**
 * Spotting resolutions that say the same thing twice. Plain word matching, so it's instant and works
 * offline. It won't catch everything ("call mom" and "ring my mother"), and it only ever suggests.
 */

/** Words that don't change what a resolution is. "More" and "daily" are here because people add them freely. */
const FILLER = new Set(
  ("a an the my our your some any more most to of for in on at with and or by from into up go get do be make take try start keep will i me it is this that each every all new year per times " +
    "day daily week weekly month monthly once one regularly often always again actually finally really just least").split(" "),
);
/** Some of those still tell two goals apart when there's hardly anything else: "Make my bed" and "Go to bed". */
const LIGHT = new Set(["go", "get", "do", "make", "take"]);
/** Changes what's being done rather than how it's worded, so they're never ignored. */
const NEGATIVE = new Set(["no", "not", "never", "without", "stop", "quit", "avoid", "dont", "less", "fewer"]);
const NUMBERS = new Map("two three four five six seven eight nine ten eleven twelve".split(" ").map((w, i) => [w, String(i + 2)]));

/** "books", "reading" and "recipes" to "book", "read" and "recip". Only ever compared with each other. */
function stem(w: string): string {
  if (w.length <= 3) return w;
  let s = w.replace(/(?:'s|s')$/, "").replace(/ies$/, "y").replace(/(?<=[sxz]|[cs]h)es$/, "").replace(/(?<![su])s$/, "");
  if (s.length > 5) s = s.replace(/ing$/, "");
  s = s.replace(/([bdgmnprt])\1$/, "$1").replace(/e$/, "");
  return s;
}

type Words = { all: string; words: string[]; light: string[]; numbers: string[]; pictures: string; negative: boolean };
function read(text: string): Words {
  // Accents don't count, but the vowel signs of Hindi and others are marks too, and those do.
  const plain = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFKC").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/n't\b/g, " not ");
  const tokens = plain.match(/\p{N}+(?:[.,:]\p{N}+)*|[\p{L}\p{M}']+[+#]*/gu) ?? [];
  const numbers: string[] = [];
  const words = new Set<string>();
  const light = tokens.filter((t) => LIGHT.has(t));
  let negative = false;
  for (const t of tokens) {
    if (NEGATIVE.has(t)) negative = true;
    else if (/^\p{N}/u.test(t)) numbers.push(t.replace(/,(?=\p{N}{3})/gu, ""));
    else if (NUMBERS.has(t)) numbers.push(NUMBERS.get(t)!);
    else if (!FILLER.has(t)) words.add(stem(t));
  }
  const pictures = (plain.match(/\p{Extended_Pictographic}/gu) ?? []).join("");
  return { all: tokens.join(" "), words: [...words], light, numbers: numbers.filter((n) => n !== "1").sort(), pictures, negative };
}

/**
 * One letter missing, extra or swapped with its neighbor, in a word long enough for that to be a typo. Not a
 * different letter: that's as likely to be grandma and grandpa. Only in alphabets where it takes several
 * letters to make a word; in Chinese a whole phrase comes as one.
 */
function nearly(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || !/^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}']+$/u.test(a + b)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

function compare(a: Words, b: Words): "same" | "alike" | null {
  // Two different pictures may be the whole difference: "Learn 🎸" and "Learn 🎹".
  if (!a.all || !b.all || (a.pictures && b.pictures && a.pictures !== b.pictures)) return null;
  if (a.all === b.all) return "same";
  // "Read 12 books" and "Read 24 books", or "Go to a concert" and "Go to 5 concerts", are steps up, not repeats.
  if (a.numbers.join() !== b.numbers.join()) return null;
  if (a.negative !== b.negative || !a.words.length || !b.words.length) return null;
  const shared = a.words.filter((w) => b.words.some((v) => nearly(w, v))).length;
  const different = a.words.length + b.words.length - 2 * shared;
  // A single word in common is only a match if it's all there is: "Meditate" and "Meditate every day".
  if (different === 0) return shared === 1 && a.light.length && b.light.length && !a.light.some((w) => b.light.includes(w)) ? null : "alike";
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
