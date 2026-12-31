"use client";
import { useEffect, useRef, useState } from "react";
import type { OtherBoards } from "@/lib/client";
import { sameKey } from "@/lib/words";

type Diff = "easy" | "medium" | "hard";
type Item = { key: string; text: string; difficulty: Diff; done: boolean; alsoIn: string[] };
const PER = 8;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Pick resolutions from your boards in other groups. Only ever offers what fits in the empty lines. */
export function AddFromOthers({
  boards,
  texts,
  onAdd,
  onClose,
}: {
  boards: OtherBoards["boards"];
  texts: Record<Diff, string[]>;
  onAdd: (items: { text: string; difficulty: Diff }[]) => void;
  onClose: () => void;
}) {
  // Anything on two boards is listed once, under the first.
  const seen = new Map<string, Item>();
  const sections = boards.map((b) => ({
    id: b.groupId,
    name: b.name,
    items: b.items.flatMap((i) => {
      const key = sameKey(i.text);
      const known = seen.get(key);
      if (known) {
        if (!known.alsoIn.includes(b.name)) known.alsoIn.push(b.name);
        known.done ||= i.done;
        return [];
      }
      const item: Item = { key, ...i, alsoIn: [] };
      seen.set(key, item);
      return [item];
    }),
  }));
  const here = new Set(Object.values(texts).flat().filter((t) => t.trim()).map(sameKey));
  const room = (d: Diff) => PER - texts[d].filter((t) => t.trim()).length;
  /** Add as many of these as fit to a selection. */
  const fit = (picked: Set<string>, items: Item[]) => {
    const next = new Set(picked);
    const used = (d: Diff) => [...next].filter((k) => seen.get(k)?.difficulty === d).length;
    for (const i of items) if (!here.has(i.key) && !i.done && used(i.difficulty) < room(i.difficulty)) next.add(i.key);
    return next;
  };
  // With just one other board, copying all of it is the likely wish.
  const [picked, setPicked] = useState<Set<string>>(() => (boards.length === 1 ? fit(new Set(), sections[0].items) : new Set()));
  const left = (d: Diff) => room(d) - [...picked].filter((k) => seen.get(k)?.difficulty === d).length;

  const sheet = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    sheet.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet picker" role="dialog" aria-modal="true" aria-labelledby="picker-title" tabIndex={-1} ref={sheet}>
        <div className="row between">
          <h2 id="picker-title">Add from my other {boards.length === 1 ? "board" : "boards"}</h2>
          <button className="close" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <p className="muted">These fill your empty lines. If the words stay the same, ticking one off counts in both groups.</p>
        {sections.map((s) => {
          const more = fit(picked, s.items).size > picked.size;
          return (
            <section key={s.id} className="stack" style={{ gap: "0.25rem" }} aria-label={s.name}>
              <div className="row between">
                <strong>{s.name}</strong>
                {more ? (
                  <button className="btn text" onClick={() => setPicked(fit(picked, s.items))}>Choose all</button>
                ) : (
                  s.items.some((i) => picked.has(i.key)) && (
                    <button className="btn text" onClick={() => setPicked(new Set([...picked].filter((k) => !s.items.some((i) => i.key === k))))}>Clear</button>
                  )
                )}
              </div>
              {s.items.length === 0 && <span className="muted">Everything here is listed above.</span>}
              {s.items.map((i) => {
                const on = picked.has(i.key);
                const full = !on && left(i.difficulty) <= 0;
                const why = here.has(i.key) ? "Already on this board" : full ? `No empty ${i.difficulty} lines left` : i.done ? "Already done there. It starts unticked here." : null;
                return (
                  <label key={i.key} className="pick">
                    <input
                      type="checkbox"
                      className="check"
                      checked={on}
                      disabled={here.has(i.key) || full}
                      onChange={() => {
                        const next = new Set(picked);
                        if (on) next.delete(i.key);
                        else next.add(i.key);
                        setPicked(next);
                      }}
                    />
                    <span>
                      {i.text}
                      <small>{[cap(i.difficulty), i.alsoIn.length ? `also in ${i.alsoIn.join(" and ")}` : null, why].filter(Boolean).join(" · ")}</small>
                    </span>
                  </label>
                );
              })}
            </section>
          );
        })}
        <div className="picker-foot">
          <button className="btn primary big" disabled={!picked.size} onClick={() => onAdd([...seen.values()].filter((i) => picked.has(i.key)))}>
            {picked.size ? `Add ${picked.size} ${picked.size === 1 ? "resolution" : "resolutions"}` : "Choose some to add"}
          </button>
        </div>
      </div>
    </div>
  );
}
