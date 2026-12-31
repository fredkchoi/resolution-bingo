"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Square } from "@/lib/client";
import { CENTER, closestLines, completedLines } from "@/lib/lines";
import { Icon } from "./Icon";

const DIFF = { easy: 1, medium: 2, hard: 3 } as const;

function Confetti({ burst }: { burst: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: burst > 1 ? 90 : 36 }, (_, i) => ({
        left: `${(i * 37 + burst * 13) % 100}%`,
        background: ["#3f51c4", "#ffd45c", "#b4472e", "#1f7a5c", "#7a3e8c"][i % 5],
        animationDuration: `${1.2 + ((i * 7) % 10) / 10}s`,
        animationDelay: `${((i * 3) % 10) / 25}s`,
      })),
    [burst],
  );
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((s, i) => (
        <i key={i} style={s} />
      ))}
    </div>
  );
}

/**
 * A locked board: grid or list, the "closest to bingo" hint, and the tick sheet.
 * `canEdit` is false when looking at someone else's board.
 */
export function Board({
  squares: initial,
  ownerName,
  canEdit,
  defaultList,
  side,
}: {
  squares: Square[];
  ownerName: string;
  canEdit: boolean;
  defaultList: boolean;
  side?: React.ReactNode;
}) {
  const [squares, setSquares] = useState(initial);
  const [view, setView] = useState<"grid" | "list">(defaultList ? "list" : "grid");
  const [open, setOpen] = useState<Square | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [party, setParty] = useState<{ n: number; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const openId = open?.id;
  // Dialog manners: focus moves in, Escape closes, focus returns to the square.
  useEffect(() => {
    if (!openId) return;
    sheetRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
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

  async function setDone(sq: Square, value: boolean) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ newBingos: number }>(`/api/resolutions/${sq.id}`, { method: "PATCH", body: { done: value } });
      setSquares((all) => all.map((s) => (s.id === sq.id ? { ...s, completedAt: value ? new Date().toISOString() : null } : s)));
      setOpen(null);
      if (value) {
        setParty({ n: r.newBingos > 0 ? 2 : 1, text: r.newBingos > 0 ? "Bingo! Five in a row." : "Ticked off. Nice work." });
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setParty(null), 2600);
      }
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }
  async function saveText(sq: Square) {
    if (editing === null || busy) return;
    setBusy(true);
    try {
      const r = await api<{ text: string; shortLabel: string; iconKey: string }>(`/api/resolutions/${sq.id}`, { method: "PATCH", body: { text: editing } });
      const next = { ...sq, text: r.text, shortLabel: r.shortLabel, iconKey: r.iconKey };
      setSquares((all) => all.map((s) => (s.id === sq.id ? next : s)));
      setOpen(next);
      setEditing(null);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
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
                  <span className="label">{sq.shortLabel ?? sq.text}</span>
                  <span className="full">{sq.text}</span>
                  {sq.completedAt && (
                    <span className="tick"><Icon name="check" size={12} /></span>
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
                <span className="box" aria-hidden="true">{sq.completedAt && <Icon name="check" size={22} />}</span>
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
                <input value={editing} maxLength={140} onChange={(e) => setEditing(e.target.value)} autoFocus />
              </label>
            )}
            {err && <p className="error" role="alert">{err}</p>}
            {canEdit && editing === null && !open.completedAt && closest.some((c) => c.missing.length === 1 && c.missing[0] === open.position) && (
              <p className="note">This one completes a line. Ticking it gives you a bingo.</p>
            )}
            {canEdit && editing === null && (
              <>
                <button className="btn primary big" data-autofocus="" disabled={busy} onClick={() => setDone(open, !open.completedAt)}>
                  {open.completedAt ? "Undo: not done yet" : <><Icon name="check" size={22} /> I did it</>}
                </button>
                <button className="btn text" onClick={() => setEditing(open.text)}>Fix the wording</button>
              </>
            )}
            {canEdit && editing !== null && (
              <div className="row">
                <button className="btn grow" onClick={() => setEditing(null)}>Cancel</button>
                <button className="btn primary grow" onClick={() => saveText(open)} disabled={busy || !editing.trim()}>Save</button>
              </div>
            )}
            {!canEdit && <p className="muted">{open.completedAt ? "Done." : "Not done yet."}</p>}
          </div>
        </div>
      )}
      {party && (
        <>
          <div className="toast" role="status">{party.text}</div>
          <Confetti burst={party.n} />
        </>
      )}
    </div>
  );
}
