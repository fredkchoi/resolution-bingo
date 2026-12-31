"use client";
import { useEffect, useRef, useState } from "react";
import { api, fmtDue, useApi, type MyBoard, type OtherBoards } from "@/lib/client";
import { THEME_COLORS } from "@/lib/themes";
import { AddFromOthers } from "./AddFromOthers";

type Diff = "easy" | "medium" | "hard";
const DIFFS: Diff[] = ["easy", "medium", "hard"];
const HELP: Record<Diff, string> = {
  easy: "Easy: you'd be surprised if you didn't manage it.",
  medium: "Medium: takes real effort, but you'd bet on yourself.",
  hard: "Hard: a stretch. Great if it happens.",
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Draft = { texts: Record<Diff, string[]>; theme: string };
const toBody = (boardId: string, draft: Draft) => ({
  boardId,
  theme: draft.theme,
  items: DIFFS.flatMap((d) => draft.texts[d].filter((t) => t.trim()).map((text) => ({ text: text.trim(), difficulty: d }))),
});
/** What a draft says, whatever order its lines are in. */
const print = (theme: string, items: { text: string; difficulty: Diff }[]) =>
  JSON.stringify([theme, ...items.map((i) => `${i.difficulty} ${i.text}`).sort()]);

/**
 * Typing the server hasn't confirmed yet, by board. It outlives this screen: someone who leaves and
 * comes straight back starts from here, not from a server copy that may be a save behind.
 * `failed` means its last save didn't get through.
 */
const unsaved = new Map<string, { draft: Draft; url: string; failed: boolean }>();
/** Versions of each board this tab has loaded or sent. Any other version was written somewhere else, and is newer. */
const known = new Map<string, Set<string>>();
const know = (id: string, version: string) => known.set(id, (known.get(id) ?? new Set()).add(version));
/** Unsaved typing to start from, unless the board has been changed on another device since. */
function restore({ board, resolutions }: MyBoard): Draft | undefined {
  const version = print(board.theme, resolutions);
  if (unsaved.has(board.id) && !known.get(board.id)?.has(version)) unsaved.delete(board.id);
  know(board.id, version);
  return unsaved.get(board.id)?.draft;
}
// Closing the tab: send whatever hasn't landed. It can't wait its turn, and it may be from a screen just left.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    for (const [id, { draft, url, failed }] of unsaved) {
      if (!failed) fetch(url, { method: "PUT", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(toBody(id, draft)) }).catch(() => {});
    }
  });
}
/** The last save sent for each board. Saves go one at a time, so an older one can't land last. */
const sending = new Map<string, Promise<unknown>>();

/** Draft screen: 8 easy, 8 medium, 8 hard, a color, then shuffle and lock. Saves as you type. */
export function Entry({ groupId, initial, onLocked }: { groupId: string; initial: MyBoard; onLocked: () => void }) {
  const id = initial.board.id;
  const url = `/api/groups/${groupId}/board`;
  const [restored] = useState(() => restore(initial));
  const [texts, setTexts] = useState<Record<Diff, string[]>>(() => {
    if (restored) return restored.texts;
    const t = { easy: [], medium: [], hard: [] } as Record<Diff, string[]>;
    for (const d of DIFFS) {
      const have = initial.resolutions.filter((r) => r.difficulty === d).map((r) => r.text);
      t[d] = [...have, ...Array(8).fill("")].slice(0, 8);
    }
    return t;
  });
  const [theme, setTheme] = useState(restored?.theme ?? initial.board.theme);
  const [tab, setTab] = useState<Diff>("easy");
  const [saved, setSaved] = useState<"saved" | "unsaved" | "saving" | "error">(restored ? "unsaved" : "saved");
  const [err, setErr] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [locking, setLocking] = useState(false);
  const dirty = useRef(Boolean(restored));

  const latest = useRef<Draft>({ texts, theme });
  useEffect(() => {
    latest.current = { texts, theme };
    if (dirty.current) unsaved.set(id, { draft: latest.current, url, failed: false });
  }, [id, url, texts, theme]);
  /** Resolves "ok" when the save landed, "locked" if the board is already locked. One at a time. */
  const save = (): Promise<"ok" | "locked" | "failed"> => {
    dirty.current = false;
    setSaved("saving");
    const draft = latest.current;
    const body = toBody(id, draft);
    know(id, print(body.theme, body.items));
    const mine = () => (unsaved.get(id)?.draft === draft ? unsaved.get(id) : undefined);
    const run: Promise<"ok" | "locked" | "failed"> = (sending.get(id) ?? Promise.resolve()).then(() =>
      api(url, { method: "PUT", body }).then(
        () => {
          if (mine()) unsaved.delete(id);
          // Not "saved" yet if a newer save is waiting behind this one.
          setSaved(dirty.current || sending.get(id) !== run ? "unsaved" : "saved");
          return "ok" as const;
        },
        (e) => {
          const { code } = e as { code?: string };
          if (code === "locked" || code === "other_board") unsaved.delete(id);
          if (code === "locked") return "locked" as const;
          const kept = mine();
          if (kept) kept.failed = true;
          setSaved("error");
          setErr((e as Error).message);
          return "failed" as const;
        },
      ),
    );
    sending.set(id, run);
    return run;
  };
  const touch = () => {
    dirty.current = true;
    setSaved("unsaved");
  };
  // Autosave a moment after the last change.
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(save, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texts, theme]);
  // Leaving with unsaved typing: send it on the way out.
  useEffect(() => {
    return () => {
      if (dirty.current) save();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const others = useApi<OtherBoards>(`${url}/others`).data?.boards ?? [];
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<number | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const closeAdding = () => {
    setAdding(false);
    addButton.current?.focus();
  };
  /** Fill empty lines only; anything already written stays where it is. */
  const add = (items: { text: string; difficulty: Diff }[]) => {
    touch();
    setTexts((t) => {
      const next = { ...t };
      for (const d of DIFFS) {
        const queue = items.filter((i) => i.difficulty === d).map((i) => i.text);
        next[d] = t[d].map((v) => (v.trim() ? v : (queue.shift() ?? v)));
      }
      return next;
    });
    setAdded(items.length);
    closeAdding();
  };

  const count = (d: Diff) => texts[d].filter((t) => t.trim()).length;
  const total = DIFFS.reduce((n, d) => n + count(d), 0);
  const { deadlineOverride } = initial.board;
  const group = initial.season.deadline;
  const deadline = group && deadlineOverride && deadlineOverride > group ? deadlineOverride : group;
  const late = Boolean(deadline && new Date(deadline) < new Date());

  async function lock() {
    setLocking(true);
    setErr(null);
    try {
      // Finish any pending save first, so the lock sees the final wording.
      const result = await save();
      // Already locked (a retry after the first attempt's reply was lost): that is success.
      if (result === "locked") return onLocked();
      if (result === "failed") throw new Error("Couldn't save your latest changes, so the board was not locked. Try again.");
      await api(`/api/groups/${groupId}/board/lock`, { method: "POST", body: {} });
      onLocked();
    } catch (e) {
      // Already locked (say, a retry after a slow first attempt): that is success.
      if ((e as { code?: string }).code === "locked") return onLocked();
      setErr((e as Error).message);
      setLocking(false);
      setConfirming(false);
    }
  }

  return (
    <main className="page narrow">
      <span className="eyebrow">{initial.season.year}</span>
      <h1>Your 24 resolutions</h1>
      <p className="note">
        {late ? "The deadline has passed. Ask your group admin for more time." : `${deadline ? `Due ${fmtDue(deadline)}. ` : ""}Saved as you type, so you can come back. Your game starts when you lock your board.`}
      </p>
      {others.length > 0 && (
        <>
          <button ref={addButton} className="btn" onClick={() => setAdding(true)}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 9h11v11H9zM5 15H4V4h11v1" /></svg>
            Add from my other {others.length === 1 ? "board" : "boards"}
          </button>
          {added !== null && <p className="note" role="status">Added {added}. Change anything you like before you lock.</p>}
        </>
      )}
      <div className="tabs" role="group" aria-label="Difficulty">
        {DIFFS.map((d) => (
          <button key={d} aria-pressed={tab === d} className={count(d) === 8 ? "full" : ""} onClick={() => setTab(d)}>
            {cap(d)}
            <small>{count(d)} of 8{count(d) === 8 ? " ✓" : ""}</small>
          </button>
        ))}
      </div>
      <p className="muted">{HELP[tab]}</p>
      <div className="stack">
        {texts[tab].map((value, i) => (
          <label className="field" key={`${tab}-${i}`}>
            {cap(tab)} {i + 1}
            <input
              value={value}
              maxLength={140}
              placeholder="Type a resolution"
              onChange={(e) => {
                touch();
                setTexts((t) => ({ ...t, [tab]: t[tab].map((v, j) => (j === i ? e.target.value : v)) }));
              }}
            />
          </label>
        ))}
      </div>
      <div className="stack" style={{ gap: "0.5rem" }}>
        <strong>Board color</strong>
        <div className="swatches">
          {Object.entries(THEME_COLORS).map(([key, t]) => (
            <button
              key={key}
              className="swatch"
              style={{ background: t.color }}
              aria-label={t.name}
              aria-pressed={theme === key}
              onClick={() => (touch(), setTheme(key))}
            />
          ))}
        </div>
        <span className="muted" style={{ fontSize: "0.875rem" }}>You can change the color later.</span>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!confirming ? (
        <button className="btn primary big" disabled={total < 24 || late} onClick={() => setConfirming(true)}>
          Shuffle and lock my board ({total} of 24)
        </button>
      ) : (
        <div className="card stack">
          <strong>Lock your board?</strong>
          <p className="muted">Squares are placed at random and can&rsquo;t be moved. You can still fix wording and change the color.</p>
          <div className="row">
            <button className="btn grow" onClick={() => setConfirming(false)} disabled={locking}>Not yet</button>
            <button className="btn primary grow" onClick={lock} disabled={locking}>{locking ? "Shuffling…" : "Lock it"}</button>
          </div>
        </div>
      )}
      <p className="muted" style={{ textAlign: "center", fontSize: "0.875rem" }} aria-live="polite">
        {saved === "saving" || saved === "unsaved" ? "Saving…" : saved === "error" ? "Couldn't save. Check your connection." : "All changes saved."}
      </p>
      {adding && <AddFromOthers boards={others} texts={texts} onAdd={add} onClose={closeAdding} />}
    </main>
  );
}
