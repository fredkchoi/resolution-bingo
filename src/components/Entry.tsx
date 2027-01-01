"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { findAlike, pairKey } from "@/lib/alike";
import { api, fmtDue, useApi, type Me, type MyBoard, type OtherBoards } from "@/lib/client";
import { DIFFICULTIES as DIFFS, toItems, type Diff, type DraftItem } from "@/lib/draft";
import { forgetWrittenBefore, keepAlike, keepCopy, keptAlike, openDraft, writtenBefore } from "@/lib/drafts";
import { sameKey } from "@/lib/words";
import { AddFromOthers } from "./AddFromOthers";
import { AlikeNote } from "./AlikeNote";
import { ColorPicker } from "./ColorPicker";
import { Toast } from "./Toast";

const HELP: Record<Diff, string> = {
  easy: "Easy: you'd be surprised if you didn't manage it.",
  medium: "Medium: takes real effort, but you'd bet on yourself.",
  hard: "Hard: a stretch. Great if it happens.",
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const lineUp = (texts: Record<Diff, string[]>) => DIFFS.flatMap((d) => texts[d].map((text, i) => ({ text, name: `${cap(d)} ${i + 1}` })));

/**
 * Lines that say the same as another one. Looked at once typing pauses or moves to another line, so a
 * note never pops up halfway through a word.
 */
function useAlike(boardId: string, texts: Record<Diff, string[]>) {
  const [checked, setChecked] = useState(texts);
  const [fine, setFine] = useState(() => keptAlike(boardId));
  useEffect(() => {
    const t = setTimeout(() => setChecked(texts), 1000);
    return () => clearTimeout(t);
  }, [texts]);
  const pairs = useMemo(() => {
    const lines = lineUp(checked);
    return findAlike(lines.map((l) => l.text))
      .map(({ a, b, how }) => ({ lines: [lines[a], lines[b]], same: how === "same", key: pairKey(lines[a].text, lines[b].text) }))
      .filter((p) => !fine.includes(p.key));
  }, [checked, fine]);
  const now = new Map(lineUp(texts).map((l) => [l.name, l.text]));
  // Gone the moment either line is changed.
  const current = pairs.filter((p) => p.lines.every((l) => now.get(l.name) === l.text));
  return {
    pairs: current,
    /** What to say under this line, if anything. */
    noteFor(name: string) {
      const pair = current.find((p) => p.lines.some((l) => l.name === name));
      return pair && { ...pair, other: pair.lines.find((l) => l.name !== name)! };
    },
    look: () => setChecked(texts),
    keep(key: string) {
      const next = [...fine, key].slice(-100);
      setFine(next);
      keepAlike(boardId, next);
    },
  };
}

/** Draft screen: 8 easy, 8 medium, 8 hard, a color, then shuffle and lock. Saves as you type. */
export function Entry({ groupId, me, initial, onLocked }: { groupId: string; me: Me; initial: MyBoard; onLocked: (late?: boolean) => void }) {
  const url = `/api/groups/${groupId}/board`;
  // The words live in the store, not here, so leaving this screen and coming back can't lose or repeat any.
  const [store] = useState(() => openDraft(initial, url));
  const { texts, theme, status, problem, left, toast } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [tab, setTab] = useState<Diff>("easy");
  const [lockProblem, setLockProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [locking, setLocking] = useState(false);
  useEffect(() => () => {
    store.active = null;
    void store.flush();
  }, [store]);
  // Locked on another device while this one was open.
  const lockedElsewhere = status === "locked" && !locking;
  useEffect(() => {
    if (lockedElsewhere) onLocked(store.late);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedElsewhere]);

  const alike = useAlike(initial.board.id, texts);
  const others = useApi<OtherBoards>(`${url}/others`).data?.boards ?? [];
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const closeAdding = () => {
    setAdding(false);
    addButton.current?.focus();
  };
  /** Fill empty lines only; anything already written stays where it is. */
  const add = (items: DraftItem[]) => {
    const next = { ...texts };
    for (const d of DIFFS) {
      const queue = items.filter((i) => i.difficulty === d).map((i) => i.text);
      next[d] = texts[d].map((v) => (v.trim() ? v : (queue.shift() ?? v)));
    }
    store.edit({ texts: next });
    store.say(`Added ${items.length}. Change anything you like before you lock.`);
    closeAdding();
  };
  const { id: userId, emailConfirmed } = me.user;
  useEffect(() => {
    if (!emailConfirmed) keepCopy(initial.board.id, userId, toItems(texts));
  }, [emailConfirmed, initial.board.id, userId, texts]);
  /** Written here under a mistyped address, before they had to join again. */
  const [before, setBefore] = useState(() => writtenBefore(userId));
  const here = new Set(DIFFS.flatMap((d) => texts[d]).map(sameKey));
  const missing = before.filter((i, n) => !here.has(sameKey(i.text)) && before.findIndex((o) => sameKey(o.text) === sameKey(i.text)) === n);
  const fits = DIFFS.flatMap((d) => missing.filter((i) => i.difficulty === d).slice(0, texts[d].filter((t) => !t.trim()).length));
  const leaveOut = () => {
    forgetWrittenBefore(userId);
    setBefore([]);
  };
  const bringBack = () => {
    add(fits);
    if (fits.length === missing.length) leaveOut();
    else setBefore(missing.filter((i) => !fits.includes(i)));
  };

  /** One that didn't fit, now that there's an empty line for it. */
  const putBack = (item: DraftItem) => {
    const at = texts[item.difficulty].findIndex((v) => !v.trim());
    if (at === -1) return;
    store.edit({ texts: { ...texts, [item.difficulty]: texts[item.difficulty].map((v, n) => (n === at ? item.text : v)) } });
    store.dropLeft(item);
    setTab(item.difficulty);
  };

  const count = (d: Diff) => texts[d].filter((t) => t.trim()).length;
  const total = DIFFS.reduce((n, d) => n + count(d), 0);
  const { deadlineOverride } = initial.board;
  const group = initial.season.deadline;
  const deadline = group && deadlineOverride && deadlineOverride > group ? deadlineOverride : group;
  const late = Boolean(deadline && new Date(deadline) < new Date());

  async function lock() {
    setLocking(true);
    setLockProblem(null);
    const COMBINED = "Your card was changed on another device too, so it isn't locked yet. Look over the combined card, then lock it.";
    try {
      const merges = store.merges;
      // Finish saving first, so the lock sees the final wording.
      const result = await store.flush();
      // Already locked (a retry after the first attempt's reply was lost): that is success.
      if (result === "locked") return onLocked(store.late);
      if (result === "failed") throw new Error("Couldn't save your latest changes, so the board was not locked. Try again.");
      if (store.merges !== merges) throw new Error(COMBINED);
      // Names the save on screen, in case another device gets in at this very moment.
      await api(`/api/groups/${groupId}/board/lock`, { method: "POST", body: { seq: store.seq } });
      store.close();
      forgetWrittenBefore(userId);
      onLocked();
    } catch (e) {
      const { code, message } = e as { code?: string; message: string };
      if (code === "locked") return store.close(), onLocked();
      if (code === "changed") void store.refresh();
      setLockProblem(code === "changed" ? COMBINED : message);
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
      <ColorPicker name={me.user.name} theme={theme} onPick={(t) => store.edit({ theme: t })} />
      {missing.length > 0 && (
        <div className="card row wrap between" role="group" aria-label="Written here before">
          <strong role="status">You wrote {missing.length === 1 ? "a resolution" : `${missing.length} resolutions`} here before</strong>
          <span className="row">
            {fits.length > 0 && <button className="pill solid" onClick={bringBack}>Add {missing.length === 1 ? "it" : "them"}</button>}
            <button className="pill" onClick={leaveOut}>No thanks</button>
          </span>
        </div>
      )}
      {others.length > 0 && (
        <button ref={addButton} className="btn" onClick={() => setAdding(true)}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 9h11v11H9zM5 15H4V4h11v1" /></svg>
          Add from my other {others.length === 1 ? "board" : "boards"}
        </button>
      )}
      {left.length > 0 && (
        <div className="card stack" style={{ gap: "0.5rem" }} role="group" aria-labelledby="left-title">
          <strong id="left-title" role="status">{left.length === 1 ? "This one didn\u2019t fit" : "These didn\u2019t fit"}</strong>
          <span className="muted">There wasn&rsquo;t room for everything from both your devices. Clear a line below to make room, then add {left.length === 1 ? "it" : "them"} back.</span>
          <ul className="links">
            {left.map((i) => (
              <li key={`${i.difficulty} ${i.text}`}>
                <span><strong>{i.text}</strong><small>{cap(i.difficulty)}{count(i.difficulty) === 8 && " \u00b7 no empty lines yet"}</small></span>
                <button className="btn" disabled={count(i.difficulty) === 8} aria-label={`Add ${i.text}`} onClick={() => putBack(i)}>Add</button>
              </li>
            ))}
          </ul>
          <button className="btn text" style={{ alignSelf: "flex-start", paddingLeft: 0 }} onClick={() => store.dropLeft()}>Leave {left.length === 1 ? "it" : "them"} out</button>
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
        {texts[tab].map((value, i) => {
          const line = `${cap(tab)} ${i + 1}`;
          const note = alike.noteFor(line);
          return (
            <div className={`line${note ? " has-alike" : ""}`} key={`${tab}-${i}`}>
              <label className="field">
                {line}
                <input
                  value={value}
                  maxLength={140}
                  placeholder="Type a resolution"
                  aria-describedby={note && `alike-${i}`}
                  onFocus={() => (store.active = { difficulty: tab, line: i })}
                  onBlur={() => {
                    store.active = null;
                    alike.look();
                  }}
                  onChange={(e) => store.edit({ texts: { ...texts, [tab]: texts[tab].map((v, j) => (j === i ? e.target.value : v)) } })}
                />
              </label>
              {note && <AlikeNote id={`alike-${i}`} where={note.other.name} text={note.other.text.trim()} same={note.same} onKeep={() => alike.keep(note.key)} />}
            </div>
          );
        })}
      </div>
      {(lockProblem ?? problem) && <p className="error" role="alert">{lockProblem ?? problem}</p>}
      {!confirming ? (
        <button className="btn primary big" disabled={total < 24 || late} onClick={() => setConfirming(true)}>
          Shuffle and lock my board ({total} of 24)
        </button>
      ) : (
        <div className="card stack">
          <strong>Lock your board?</strong>
          <p className="muted">Squares are placed at random and can&rsquo;t be moved. You can still fix wording and change the color.</p>
          {alike.pairs.length > 0 && (
            <p>
              <strong>{alike.pairs.length === 1 ? "Two of these look alike: " : "Some of these look alike: "}</strong>
              {alike.pairs.slice(0, 3).map((p) => p.lines.map((l) => l.name).join(" and ")).join(", ")}{alike.pairs.length > 3 && `, and ${alike.pairs.length - 3} more`}. That&rsquo;s fine if you meant it.
            </p>
          )}
          <div className="row">
            <button className="btn grow" onClick={() => setConfirming(false)} disabled={locking}>Not yet</button>
            <button className="btn primary grow" onClick={lock} disabled={locking}>{locking ? "Shuffling…" : "Lock it"}</button>
          </div>
        </div>
      )}
      <p className="muted" style={{ textAlign: "center", fontSize: "0.875rem" }} aria-live="polite">
        {status === "saving" || status === "waiting" ? "Saving…" : status === "error" ? "Couldn't save. Trying again…" : status === "stuck" ? "Not saved." : "All changes saved."}
      </p>
      {toast && <Toast key={toast.id} text={toast.text} onDone={store.hush} />}
      {adding && <AddFromOthers boards={others} texts={texts} onAdd={add} onClose={closeAdding} />}
    </main>
  );
}
