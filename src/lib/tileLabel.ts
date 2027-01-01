/** Roughly how wide some text is in the label's bold font, in ems. Errs on the wide side. */
function ems(text: string) {
  let sum = 0;
  for (const c of text) {
    if (/[ijl.,:;'\u2019!|]/.test(c)) sum += 0.32;
    else if (/[frt\s()-]/.test(c)) sum += 0.44;
    else if (c === "W") sum += 1.1;
    else if (/[mwM%]/.test(c)) sum += 0.95;
    else if (/[a-z]/.test(c)) sum += 0.64;
    else if (/[0-9$]/.test(c)) sum += 0.72;
    else if (/[A-Z]/.test(c)) sum += 0.78;
    else sum += /[\u1100-\uffff]/.test(c) ? 1 : 0.85;
  }
  return sum;
}

/** What fits on one line of a small square at full size. */
const LINE = 5.8;

/**
 * A square's label as one or two lines, split where the longer line is shortest: "Weight / 72 kg",
 * not "Weight 72 / kg". `width` is that of the longer one in ems, which decides how big the text can be.
 */
export function tileLabel(label: string): { lines: string[]; width: number } {
  const words = label.trim().split(/\s+/);
  const widest = (lines: string[]) => Math.max(...lines.map(ems));
  let lines = [words.join(" ")];
  if (widest(lines) > LINE) {
    for (let i = 1; i < words.length; i++) {
      const split = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      if (widest(split) < widest(lines)) lines = split;
    }
  }
  return { lines, width: Math.round(widest(lines) * 100) / 100 };
}
