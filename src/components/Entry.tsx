"use client";
import { useEffect, useRef, useState } from "react";
import { api, fmtDue, useApi, type ApiError, type MyBoard, type OtherBoards } from "@/lib/client";
import { draftVersion, mergeDrafts, type DraftItem } from "@/lib/draft";
import { THEME_COLORS } from "@/lib/themes";
import { sameKey } from "@/lib/words";
import { AddFromOthers } from "./AddFromOthers";
import { Toast } from "./Toast";

type Diff = "easy" | "medium" | "hard";
const DIFFS: Diff[] = ["easy", "medium", "hard"];
const HELP: Record<Diff, string> = {
  easy: "Easy: you'd be surprised if you didn't manage it.",
  medium: "Medium: takes real effort, but you'd bet on yourself.",
  hard: "Hard: a stretch. Great if it happens.",
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Draft = { texts: Record<Diff, string[]>; theme: string };
const toItems = (draft: Draft): DraftItem[] =>
  DIFFS.flatMap((d) => draft.texts[d].filter((t) => t.trim()).map((text) => ({ text: text.trim(), difficulty: d })));
/** Eight lines each. Whatever is already on a line of `now` stays on it, so nothing jumps under the cursor. */
function toLines(items: DraftItem[], now?: Record<Diff, string[]>): Record<Diff, string[]> {
  const lines = { easy: [], medium: [], hard: [] } as Record<Diff, string[]>;
  for (const d of DIFFS) {
    const rest = items.filter((i) => i.difficulty === d).map((i) => i.text);
    const kept = Array.from({ length: 8 }, (_, n) => {
      const line = now?.[d][n] ?? "";
      const at = rest.indexOf(line.trim());
      return line.trim() && at !== -1 ? (rest.splice(at, 1), line) : "";
    });
    lines[d] = kept.map((line) => line || (rest.shift() ?? ""));
  }
  return lines;
}

/**
 * Typing the server hasn't confirmed yet, by board. It outlives this screen: someone who leaves and
 * comes straight back starts from here, not from a server copy that may be a save behind.
 */
const unsaved = new Map<string, { draft: Draft; url: string; left?: DraftItem[] }>();
/** By board: what the server had when this tab last heard, and the versions this tab has loaded or sent. */
const seen = new Map<string, { base: DraftItem[]; versions: string[] }>();
const know = (id: string, items: DraftItem[]) => {
  const was = seen.get(id) ?? { base: [], versions: [] };
  seen.set(id, { ...was, versions: [...was.versions, draftVersion(items)].slice(-40) });
};
const heard = (id: string, items: DraftItem[]) => {
  know(id, items);
  seen.get(id)!.base = items;
};
const toBody = (id: string, draft: Draft) => ({ boardId: id, theme: draft.theme, items: toItems(draft), known: seen.get(id)?.versions ?? [] });
/** The saved card was changed on another device: put its changes and this one's together. `left` is what no longer fits. */
function combine(id: string, draft: Draft, saved: DraftItem[]): { draft: Draft; left: DraftItem[] } {
  const { items, left } = mergeDrafts(seen.get(id)?.base ?? [], toItems(draft), saved);
  heard(id, saved);
  return { draft: { texts: toLines(items, draft.texts), theme: draft.theme }, left };
}
/** By board: lines that didn't fit, until they're added back or left out. Leaving the screen doesn't lose them. */
const leftovers = new Map<string, DraftItem[]>();
const COMBINED = "Updated with changes from your other device.";
/** Unsaved typing to start from, if there is any. */
function restore({ board, resolutions }: MyBoard): { draft: Draft; left?: DraftItem[] } | undefined {
  const saved = resolutions.map((r) => ({ text: r.text, difficulty: r.difficulty }));
  const kept = unsaved.get(board.id);
  if (!kept || seen.get(board.id)?.versions.includes(draftVersion(saved))) {
    heard(board.id, saved);
    return kept;
  }
  const both = { ...kept, ...combine(board.id, kept.draft, saved) };
  unsaved.set(board.id, both);
  return both;
}
// Closing the tab: send whatever hasn't landed. It can't wait its turn, and it may be from a screen just left.
// The versions that go along keep it from replacing anything newer.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    for (const [id, { draft, url }] of unsaved) {
      fetch(url, { method: "PUT", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(toBody(id, draft)) }).catch(() => {});
    }
  });
}
/** The last save sent for each board. Saves go one at a time, so an older one can't land last. */
const sending = new Map<string, Promise<unknown>>();
type Saved = "ok" | "locked" | "changed" | "failed";

/** Draft screen: 8 easy, 8 medium, 8 hard, a color, then shuffle and lock. Saves as you type. */
export function Entry({ groupId, initial, onLocked }: { groupId: string; initial: MyBoard; onLocked: () => void }) {
  const id = initial.board.id;
  const url = `/api/groups/${groupId}/board`;
  const [restored] = useState(() => restore(initial));
  const [texts, setTexts] = useState(() => restored?.draft.texts ?? toLines(initial.resolutions));
  const [theme, setTheme] = useState(restored?.draft.theme ?? initial.board.theme);
  const [tab, setTab] = useState<Diff>("easy");
  const [saved, setSaved] = useState<"saved" | "unsaved" | "saving" | "error" | "stuck">(restored ? "unsaved" : "saved");
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(restored?.left ? { text: COMBINED, id: 0 } : null);
  const say = (text: string) => setToast((t) => ({ text, id: (t?.id ?? 0) + 1 }));
  const [left, setLeft] = useState<DraftItem[]>([...(leftovers.get(id) ?? []), ...(restored?.left ?? [])]);
  useEffect(() => {
    if (left.length) leftovers.set(id, left);
    else leftovers.delete(id);
  }, [id, left]);
  const [confirming, setConfirming] = useState(false);
  const [locking, setLocking] = useState(false);
  const dirty = useRef(Boolean(restored));

  const latest = useRef<Draft>({ texts, theme });
  useEffect(() => {
    latest.current = { texts, theme };
    if (dirty.current) unsaved.set(id, { draft: latest.current, url });
  }, [id, url, texts, theme]);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  /** "changed" means another device got in first: both are combined now, and still have to be saved. One at a time. */
  const save = (): Promise<Saved> => {
    dirty.current = false;
    setSaved("saving");
    const draft = latest.current;
    know(id, toItems(draft));
    const send = async (): Promise<Saved> => {
      const body = toBody(id, draft);
      try {
        await api(url, { method: "PUT", body });
        seen.get(id)!.base = body.items;
        if (unsaved.get(id)?.draft === draft) unsaved.delete(id);
        setErr(null);
        // Not "saved" yet if a newer save is waiting behind this one.
        setSaved(dirty.current || sending.get(id) !== run ? "unsaved" : "saved");
        return "ok";
      } catch (e) {
        const { code, status, message } = e as ApiError;
        if (code === "locked" || code === "other_board") unsaved.delete(id);
        if (code === "locked") return "locked";
        if (code === "changed") {
          const fresh = await api<MyBoard>(url).catch(() => null);
          if (fresh?.board.status === "locked") return unsaved.delete(id), "locked";
          if (fresh) {
            const both = combine(id, latest.current, fresh.resolutions.map((r) => ({ text: r.text, difficulty: r.difficulty })));
            latest.current = both.draft;
            unsaved.set(id, { draft: both.draft, url });
            if (!here.current) return void setTimeout(save), "changed";
            dirty.current = true;
            setTexts(both.draft.texts);
            say(COMBINED);
            if (both.left.length) setLeft((l) => [...l, ...both.left.filter((i) => !l.some((x) => x.difficulty === i.difficulty && sameKey(x.text) === sameKey(i.text)))]);
            setSaved("unsaved");
            return "changed";
          }
        }
        // Worth another try if the connection or the server let us down; not if the answer was no.
        setSaved(status === 0 || status >= 500 || code === "changed" ? "error" : "stuck");
        setErr(message);
        return "failed";
      }
    };
    const run: Promise<Saved> = (sending.get(id) ?? Promise.resolve()).then(send);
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
  // A save that didn't get through is tried again by itself.
  useEffect(() => {
    if (saved !== "error" || locking) return;
    const again = () => void save();
    const t = setTimeout(again, 5000);
    window.addEventListener("online", again);
    return () => {
      clearTimeout(t);
      window.removeEventListener("online", again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, locking]);
  // Leaving with unsaved typing: send it on the way out.
  useEffect(() => {
    return () => {
      if (dirty.current) save();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const others = useApi<OtherBoards>(`${url}/others`).data?.boards ?? [];
  const [adding, setAdding] = useState(false);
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
    say(`Added ${items.length}. Change anything you like before you lock.`);
    closeAdding();
  };

  /** One that didn't fit, now that there's an empty line for it. */
  const putBack = (item: DraftItem) => {
    touch();
    setTexts((t) => {
      const at = t[item.difficulty].findIndex((v) => !v.trim());
      return at === -1 ? t : { ...t, [item.difficulty]: t[item.difficulty].map((v, n) => (n === at ? item.text : v)) };
    });
    setTab(item.difficulty);
    setLeft((l) => l.filter((i) => i !== item));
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
      if (result === "changed") throw new Error("Your card was changed on another device too, so it isn't locked yet. Look over the combined card, then lock it.");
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
        <button ref={addButton} className="btn" onClick={() => setAdding(true)}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 9h11v11H9zM5 15H4V4h11v1" /></svg>
          Add from my other {others.length === 1 ? "board" : "boards"}
        </button>
      )}
      {left.length > 0 && (
        <div className="card stack" style={{ gap: "0.5rem" }} role="group" aria-labelledby="left-title">
          <strong id="left-title" role="status">{left.length === 1 ? "This one didn\u2019t fit" : "These didn\u2019t fit"}</strong>
          <span className="muted">Your other device filled the last empty lines. Clear a line below to make room, then add {left.length === 1 ? "it" : "them"} back.</span>
          <ul className="links">
            {left.map((i) => (
              <li key={`${i.difficulty} ${i.text}`}>
                <span><strong>{i.text}</strong><small>{cap(i.difficulty)}{count(i.difficulty) === 8 && " \u00b7 no empty lines yet"}</small></span>
                <button className="btn" disabled={count(i.difficulty) === 8} aria-label={`Add ${i.text}`} onClick={() => putBack(i)}>Add</button>
              </li>
            ))}
          </ul>
          <button className="btn text" style={{ alignSelf: "flex-start", paddingLeft: 0 }} onClick={() => setLeft([])}>Leave {left.length === 1 ? "it" : "them"} out</button>
        </div>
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
              onClick={() => theme !== key && (touch(), setTheme(key))}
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
        {saved === "saving" || saved === "unsaved" ? "Saving…" : saved === "error" ? "Couldn't save. Trying again…" : saved === "stuck" ? "Not saved." : "All changes saved."}
      </p>
      {toast && <Toast key={toast.id} text={toast.text} onDone={() => setToast(null)} />}
      {adding && <AddFromOthers boards={others} texts={texts} onAdd={add} onClose={closeAdding} />}
    </main>
  );
}
