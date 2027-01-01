"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtDate, type Square } from "@/lib/client";
import { CENTER, closestLines, completedLines } from "@/lib/lines";
import { tileLabel } from "@/lib/tileLabel";
import { bingoMessage, Confetti } from "./Confetti";
import { FullCard } from "./FullCard";
import { Icon, Tick } from "./Icon";

function TileLabel({ text }: { text: string }) {
  const { lines, width } = tileLabel(text);
  return (
    <span className="label" style={{ ["--ems" as string]: width }}>
      {lines[0]}
      {lines[1] && <><br />{lines[1]}</>}
    </span>
  );
}

const DIFF = { easy: 1, medium: 2, hard: 3 } as const;

/**
 * A locked board: grid or list, the "closest to bingo" hint, and the tick sheet.
 * `canEdit` is false when looking at someone else's board, unless you're the site admin. `mine` says whose it is.
 */
export function Board({
  squares: initial,
  ownerName,
  canEdit,
  mine,
  defaultList,
  side,
}: {
  squares: Square[];
  ownerName: string;
  canEdit: boolean;
  mine: boolean;
  defaultList: boolean;
  side?: React.ReactNode;
}) {
  const [squares, setSquares] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    // Fresh data arrived behind what was already on screen.
    setSeen(initial);
    setSquares(initial);
  }
  const [view, setView] = useState<"grid" | "list">(defaultList ? "list" : "grid");
  const [open, setOpen] = useState<Square | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [party, setParty] = useState<{ n: number; text: string; undo: Square | null } | null>(null);
  const [finale, setFinale] = useState(false);
  const [partyId, setPartyId] = useState(0); // new key per celebration, so the animation restarts
  const [err, setErr] = useState<string | null>(null);
  // Squares with a change on its way. One being saved never holds up the others.
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const mark = (id: string, on: boolean) =>
    setBusy((all) => {
      const next = new Set(all);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  /** The square on screen now: a slow answer for another one must not touch the sheet. */
  const openNow = useRef<string | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // While the full-card dialog is up, Escape closes that and leaves the sheet under it alone.
  const finaleNow = useRef(false);
  useEffect(() => {
    finaleNow.current = finale;
  }, [finale]);

  const openId = open?.id;
  useEffect(() => {
    openNow.current = openId ?? null;
  }, [openId]);
  const fail = (sq: Square, e: unknown) => {
    if (openNow.current === sq.id) setErr((e as Error).message);
    else setErr(`"${sq.text}": ${(e as Error).message}`);
  };
  // Dialog manners: focus moves in, Escape closes, focus returns to the square.
  useEffect(() => {
    if (!openId) return;
    sheetRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !finaleNow.current && setOpen(null);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openerRef.current?.focus();
    };
  }, [openId]);
  const show = (sq: Square, el: HTMLElement) => {
    openerRef.current = el;
    setOpen(sq);
    setEditing(null);
    setErr(null);
  };

  const byPos = useMemo(() => new Map(squares.map((s) => [s.position, s])), [squares]);
  const ticked = useMemo(
    () => new Set(squares.filter((s) => s.completedAt && s.position !== null).map((s) => s.position as number)),
    [squares],
  );
  const done = ticked.size;
  const bingos = completedLines(ticked).length;
  const closest = closestLines(ticked);
  const next = closest[0];
  const hintSet = new Set(next && next.missing.length <= 2 ? next.missing : []);

  const leaveSoon = (ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setParty(null), ms);
  };
  async function setDone(sq: Square, value: boolean) {
    if (busy.has(sq.id)) return;
    mark(sq.id, true);
    setErr(null);
    try {
      const r = await api<{ newBingos: number; full: boolean; also: string[]; tells: boolean }>(`/api/resolutions/${sq.id}`, { method: "PATCH", body: { done: value } });
      setSquares((all) => all.map((s) => (s.id === sq.id ? { ...s, completedAt: value ? new Date().toISOString() : null } : s)));
      setOpen((o) => (o?.id === sq.id ? null : o));
      if (r.full) {
        // The other ticks may have come from another device, so fill in any this one hasn't seen.
        setSquares((all) => all.map((s) => (s.completedAt ? s : { ...s, completedAt: new Date().toISOString() })));
        setParty(null);
        setFinale(true);
      } else if (value || r.also.length || r.tells) {
        // The same resolution in another group goes along; say so, since that board isn't on screen.
        const also = r.also.length ? ` Also ${value ? "ticked" : "unticked"} in ${r.also.join(" and ")}.` : "";
        const text = !value ? "Not done yet." : r.newBingos > 0 ? bingoMessage(r.newBingos) : "Ticked off. Nice work.";
        // There's an email on its way, or one that was just stopped in time.
        const news = !r.tells ? "" : value ? " The others will hear shortly." : " Nobody was told.";
        setParty({ n: !value ? 0 : r.newBingos > 0 ? 2 : 1, text: text + also + news, undo: value ? sq : null });
        setPartyId((n) => n + 1);
        leaveSoon(value ? 7000 : 4500);
      }
    } catch (e) {
      fail(sq, e);
    }
    mark(sq.id, false);
  }
  async function saveText(sq: Square) {
    if (editing === null || busy.has(sq.id)) return;
    mark(sq.id, true);
    setErr(null);
    try {
      const r = await api<{ text: string; shortLabel: string; iconKey: string }>(`/api/resolutions/${sq.id}`, { method: "PATCH", body: { text: editing } });
      setSquares((all) => all.map((s) => (s.id === sq.id ? { ...s, ...r } : s)));
      if (openNow.current === sq.id) {
        setOpen((o) => (o?.id === sq.id ? { ...o, ...r } : o));
        setEditing(null);
      }
    } catch (e) {
      fail(sq, e);
    }
    mark(sq.id, false);
  }

  const helps = (pos: number | null) => {
    const l = closest.find((c) => pos !== null && c.missing.includes(pos));
    if (!l) return "Tap to tick off";
    return l.missing.length === 1 ? `Completes ${l.name.toLowerCase()}` : `${l.name} needs this and ${l.missing.length - 1} more`;
  };
  const listOrder = [...squares].sort((a, b) => {
    if (Boolean(a.completedAt) !== Boolean(b.completedAt)) return a.completedAt ? 1 : -1;
    const rank = (s: Square) => closest.find((c) => s.position !== null && c.missing.includes(s.position))?.missing.length ?? 9;
    return rank(a) - rank(b);
  });

  return (
    <div className="board-layout">
      <div className="board-main">
        <div className="row between wrap">
          <h1>{ownerName}&rsquo;s bingo</h1>
          <div className="toggle" role="group" aria-label="View">
            <button aria-pressed={view === "grid"} onClick={() => setView("grid")}>Grid</button>
            <button aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
          </div>
        </div>
        <div className="row">
          <div className="progress"><div style={{ width: `${(done / 24) * 100}%` }} /></div>
          <strong>{done} of 24 · {bingos} {bingos === 1 ? "bingo" : "bingos"}</strong>
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        {view === "grid" ? (
          <div className="grid">
            {Array.from({ length: 25 }, (_, pos) => {
              if (pos === CENTER) {
                return (
                  <div key={pos} className="tile center">
                    <Icon name="star" />
                    <span className="label">Birthday</span>
                    <span className="full">Birthday!</span>
                  </div>
                );
              }
              const sq = byPos.get(pos);
              if (!sq) return <div key={pos} className="tile" />;
              return (
                <button
                  key={pos}
                  className={`tile${sq.completedAt ? " done" : ""}${hintSet.has(pos) ? " hint" : ""}`}
                  aria-label={`${sq.text} ${sq.completedAt ? "Done." : "Not done."}`}
                  onClick={(e) => show(sq, e.currentTarget)}
                >
                  <Icon name={sq.iconKey} />
                  {/* No short one yet, just after locking: the start of the full text, at normal size. */}
                  {sq.shortLabel ? <TileLabel text={sq.shortLabel} /> : <span className="label">{sq.text}</span>}
                  <span className="full">{sq.text}</span>
                  {sq.completedAt && (
                    <span className="tick"><Tick size={12} /></span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="stack">
            <div className="row">
              <div className="mini" aria-hidden="true">
                {Array.from({ length: 25 }, (_, p) => (
                  <i key={p} style={{ background: p === CENTER ? "var(--gold)" : ticked.has(p) ? "var(--accent)" : undefined, boxShadow: hintSet.has(p) ? "inset 0 0 0 3px var(--ink)" : undefined }} />
                ))}
              </div>
              <p className="muted">Sorted by what gets a bingo soonest, across rows, columns and diagonals.</p>
            </div>
            {listOrder.map((sq) => (
              <button
                key={sq.id}
                className={`list-row${sq.completedAt ? " done" : ""}`}
                aria-pressed={Boolean(sq.completedAt)}
                onClick={(e) => show(sq, e.currentTarget)}
              >
                <span className="box" aria-hidden="true">{sq.completedAt && <Tick size={22} />}</span>
                <span>
                  <span className="t" style={{ display: "block" }}>{sq.text}</span>
                  <span className="s">{sq.completedAt ? "Done" : canEdit ? helps(sq.position) : "Not yet"}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="board-side">
        {done === 24 && (
          <div className="card stack" style={{ gap: "0.375rem", background: "var(--gold)", borderColor: "var(--gold)" }}>
            <span className="eyebrow" style={{ color: "var(--ink)" }}>Full card</span>
            <strong style={{ fontSize: "1.0625rem", lineHeight: 1.3, textWrap: "balance" }}>
              {mine ? "You" : ownerName} finished all 24 resolutions on {fmtDate(squares.reduce((last, s) => (s.completedAt! > last ? s.completedAt! : last), ""))}.
            </strong>
          </div>
        )}
        {next && done < 24 && (
          <div className="card stack" style={{ gap: "0.375rem" }}>
            <span className="eyebrow" style={{ color: "var(--link)" }}>Closest to bingo</span>
            <strong style={{ fontSize: "1.0625rem", lineHeight: 1.3 }}>
              {next.name} needs {next.missing.length === 1 ? "one more" : `${next.missing.length} more`}
              {next.missing.length <= 2 && `: ${next.missing.map((p) => byPos.get(p)?.text).filter(Boolean).join(" and ")}`}
              {next.missing.length > 2 && "."}
            </strong>
          </div>
        )}
        {side}
      </div>

      {open && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setOpen(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Resolution" ref={sheetRef}>
            <div className="handle" />
            <div className="row between">
              <span className="row muted" style={{ fontWeight: 700, gap: "0.5rem" }}>
                <span className="dots" aria-hidden="true">{Array.from({ length: DIFF[open.difficulty] }, (_, i) => <i key={i} />)}</span>
                {open.difficulty.charAt(0).toUpperCase() + open.difficulty.slice(1)} · Row {Math.floor((open.position ?? 0) / 5) + 1}, column {((open.position ?? 0) % 5) + 1}
              </span>
              <button className="close" aria-label="Close" onClick={() => setOpen(null)} data-autofocus={canEdit ? undefined : ""}>✕</button>
            </div>
            {editing === null ? (
              <div className="row" style={{ alignItems: "flex-start", gap: "1rem" }}>
                <div className="iconbox"><Icon name={open.iconKey} size={40} /></div>
                <h2>{open.text}</h2>
              </div>
            ) : (
              <label className="field">
                Wording
                <input value={editing} maxLength={140} readOnly={busy.has(open.id)} onChange={(e) => setEditing(e.target.value)} autoFocus />
              </label>
            )}
            {err && <p className="error" role="alert">{err}</p>}
            {canEdit && editing === null && !open.completedAt && closest.some((c) => c.missing.length === 1 && c.missing[0] === open.position) && (
              <p className="note">This one completes a line. Ticking it gives you a bingo.</p>
            )}
            {canEdit && editing === null && (
              <>
                <button className="btn primary big" data-autofocus="" disabled={busy.has(open.id)} onClick={() => setDone(open, !open.completedAt)}>
                  {open.completedAt ? "Undo: not done yet" : <><Tick size={22} /> I did it</>}
                </button>
                <button className="btn text" disabled={busy.has(open.id)} onClick={() => setEditing(open.text)}>Fix the wording</button>
              </>
            )}
            {canEdit && editing !== null && (
              <div className="row">
                <button className="btn grow" onClick={() => setEditing(null)} disabled={busy.has(open.id)}>Cancel</button>
                <button className={`btn primary grow${busy.has(open.id) ? " busy" : ""}`} onClick={() => saveText(open)} disabled={busy.has(open.id) || !editing.trim()} aria-busy={busy.has(open.id)}>
                  {busy.has(open.id) ? <><span className="spinner" aria-hidden="true" /> Saving</> : "Save"}
                </button>
              </div>
            )}
            {!canEdit && <p className="muted">{open.completedAt ? "Done." : "Not done yet."}</p>}
          </div>
        </div>
      )}
      {finale && (
        <FullCard
          text={`${mine ? "You" : ownerName} did all 24 resolutions, and every single line is a bingo.`}
          button={mine ? "See my finished board" : "See the finished board"}
          onClose={() => (setFinale(false), openNow.current || openerRef.current?.focus())}
        />
      )}
      {party && (
        <>
          {/* Stays for as long as someone is on it, so Undo doesn't vanish from under them. */}
          <div className="toast tick-toast" onPointerEnter={() => clearTimeout(timer.current)} onFocus={() => clearTimeout(timer.current)} onPointerLeave={() => leaveSoon(3000)} onBlur={() => leaveSoon(3000)}>
            <span role="status">{party.text}</span>
            {party.undo && <button onClick={() => setDone(party.undo!, false)}>Undo</button>}
          </div>
          {party.n > 0 && <Confetti key={partyId} burst={party.n} />}
        </>
      )}
    </div>
  );
}
