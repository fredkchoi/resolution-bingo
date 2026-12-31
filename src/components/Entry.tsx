"use client";
import { useEffect, useRef, useState } from "react";
import { api, fmtDate, type MyBoard } from "@/lib/client";
import { THEME_COLORS } from "@/lib/themes";

type Diff = "easy" | "medium" | "hard";
const DIFFS: Diff[] = ["easy", "medium", "hard"];
const HELP: Record<Diff, string> = {
  easy: "Easy: you'd be surprised if you didn't manage it.",
  medium: "Medium: takes real effort, but you'd bet on yourself.",
  hard: "Hard: a stretch. Great if it happens.",
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Draft screen: 8 easy, 8 medium, 8 hard, a color, then shuffle and lock. Saves as you type. */
export function Entry({ groupId, initial, onLocked }: { groupId: string; initial: MyBoard; onLocked: () => void }) {
  const [texts, setTexts] = useState<Record<Diff, string[]>>(() => {
    const t = { easy: [], medium: [], hard: [] } as Record<Diff, string[]>;
    for (const d of DIFFS) {
      const have = initial.resolutions.filter((r) => r.difficulty === d).map((r) => r.text);
      t[d] = [...have, ...Array(8).fill("")].slice(0, 8);
    }
    return t;
  });
  const [theme, setTheme] = useState(initial.board.theme);
  const [tab, setTab] = useState<Diff>("easy");
  const [saved, setSaved] = useState<"saved" | "unsaved" | "saving" | "error">("saved");
  const [err, setErr] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [locking, setLocking] = useState(false);
  const dirty = useRef(false);
  const inflight = useRef<Promise<unknown>>(Promise.resolve());

  const latest = useRef({ texts, theme });
  useEffect(() => {
    latest.current = { texts, theme };
  }, [texts, theme]);
  const url = `/api/groups/${groupId}/board`;
  const payload = () => ({
    theme: latest.current.theme,
    items: DIFFS.flatMap((d) =>
      latest.current.texts[d].filter((t) => t.trim()).map((text) => ({ text, difficulty: d })),
    ),
  });
  /** Resolves "ok" when the save landed, "locked" if the board is already locked. One at a time. */
  const save = (): Promise<"ok" | "locked" | "failed"> => {
    dirty.current = false;
    setSaved("saving");
    const run = inflight.current.then(() =>
      api(url, { method: "PUT", body: payload() }).then(
        () => (setSaved(dirty.current ? "unsaved" : "saved"), "ok" as const),
        (e) => {
          if ((e as { code?: string }).code === "locked") return "locked" as const;
          setSaved("error");
          setErr((e as Error).message);
          return "failed" as const;
        },
      ),
    );
    inflight.current = run;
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
  // Leaving the screen (or the tab) with unsaved typing: send it on the way out.
  useEffect(() => {
    const flush = () => {
      if (!dirty.current) return;
      dirty.current = false;
      fetch(url, { method: "PUT", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(payload()) });
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
     
  }, [url]);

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
        {late ? "The deadline has passed. Ask your group admin for more time." : `${deadline ? `Due ${fmtDate(deadline)}. ` : ""}Saved as you type, so you can come back. Your game starts when you lock your board.`}
      </p>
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
    </main>
  );
}
