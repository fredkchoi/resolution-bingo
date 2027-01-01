"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findAlike, pairKey } from "./alike";
import { DIFFICULTIES, type Diff } from "./draft";
import { keepAlike, keptAlike } from "./drafts";
import { holdStill } from "./steady";

type Lines = Record<Diff, string[]>;
export type Line = { name: string; difficulty: Diff; text: string };
/** Lines that say the same thing, in the order they're on the card. */
export type AlikeGroup = { lines: Line[]; same: boolean; keys: string[] };

export const lineName = (d: Diff, i: number) => `${d.charAt(0).toUpperCase()}${d.slice(1)} ${i + 1}`;
const lineUp = (texts: Lines): Line[] => DIFFICULTIES.flatMap((difficulty) => texts[difficulty].map((text, i) => ({ name: lineName(difficulty, i), difficulty, text })));

/**
 * Lines that say the same as another one. Looked at once typing pauses, or shortly after moving to another
 * line: never halfway through a word, and never in the middle of a tap, or a note appearing higher up
 * would move the button from under it.
 */
export function useAlike(boardId: string, texts: Lines) {
  const [checked, setChecked] = useState(texts);
  const [fine, setFine] = useState(() => keptAlike(boardId));
  /** Lines written on, latest first. A group's note goes under the latest of its lines, and stays there. */
  const [recent, setRecent] = useState<string[]>([]);
  const latest = useRef(texts);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pressed = useRef(false);

  const checkIn = useCallback((ms: number) => {
    const look = () => {
      if (pressed.current) timer.current = setTimeout(look, 100);
      else holdStill(() => setChecked(latest.current));
    };
    clearTimeout(timer.current);
    timer.current = setTimeout(look, ms);
  }, []);
  useEffect(() => {
    latest.current = texts;
    checkIn(1000);
  }, [checkIn, texts]);
  useEffect(() => {
    const down = () => void (pressed.current = true);
    const up = () => void (pressed.current = false);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, []);

  const pairs = useMemo(() => {
    const lines = lineUp(checked);
    return findAlike(lines.map((l) => l.text))
      .map(({ a, b, how }) => ({ a: lines[a], b: lines[b], same: how === "same", key: pairKey(lines[a].text, lines[b].text) }))
      .filter((p) => !fine.includes(p.key));
  }, [checked, fine]);
  const now = new Map(lineUp(texts).map((l) => [l.name, l]));
  const unchanged = (l: Line) => now.get(l.name)?.text === l.text;
  const groups: AlikeGroup[] = [];
  for (const p of pairs) {
    // Gone the moment either line is changed.
    if (!unchanged(p.a) || !unchanged(p.b)) continue;
    const known = groups.filter((g) => g.lines.some((l) => l.name === p.a.name || l.name === p.b.name));
    for (const g of known) groups.splice(groups.indexOf(g), 1);
    const names = new Set([p.a, p.b, ...known.flatMap((g) => g.lines)].map((l) => l.name));
    groups.push({ lines: [...now.values()].filter((l) => names.has(l.name)), same: p.same && known.every((g) => g.same), keys: [p.key, ...known.flatMap((g) => g.keys)] });
  }

  return {
    groups,
    /** Is this line in a group, and if the group's note goes under it, which one. One note per level is plenty. */
    at(name: string, difficulty: Diff): { marked: boolean; note: AlikeGroup | null } {
      const group = groups.find((g) => g.lines.some((l) => l.name === name));
      const here = group?.lines.filter((l) => l.difficulty === difficulty) ?? [];
      const host = recent.find((n) => here.some((l) => l.name === n)) ?? here.at(-1)?.name;
      return { marked: Boolean(group), note: group && host === name ? group : null };
    },
    latest: recent[0],
    /** The group of the line just written, to read out. */
    news: groups.find((g) => g.lines.some((l) => l.name === recent[0])) ?? null,
    wroteOn: (name: string) => setRecent((was) => (was[0] === name ? was : [name, ...was.filter((n) => n !== name)])),
    /** On leaving a line. */
    checkSoon: () => checkIn(300),
    /** Together with another change, such as opening the "Lock your board?" card. */
    checkNow: () => setChecked(texts),
    keep(group: AlikeGroup) {
      const next = [...new Set([...fine, ...group.keys])].slice(-200);
      setFine(next);
      keepAlike(boardId, next);
    },
  };
}
