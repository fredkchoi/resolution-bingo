"use client";
import { useEffect, useRef, useState } from "react";
import { api, type GroupView } from "@/lib/client";

/** "Delete group" and its are-you-sure. Typing the name is only asked for when there's something to lose. */
export function DeleteGroup({ view, onDeleted }: { view: GroupView; onDeleted: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLElement | null>(null);
  const { name } = view.group;
  const written = view.members.filter((m) => m.board && (m.board.status === "locked" || m.board.entered > 0));
  const sure = written.length === 0 || typed.trim() === name;
  const close = () => {
    setOpen(false);
    setTyped("");
    setErr(null);
    opener.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      opener.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!sure || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/groups/${view.group.id}`, { method: "DELETE", body: { name } });
      onDeleted(name);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <button ref={opener} className="btn text danger" onClick={() => setOpen(true)} aria-label={`Delete ${name}`}>Delete group</button>
      {open && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && !busy && close()}>
          <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="delete-title" onSubmit={submit} style={{ paddingTop: "1.5rem" }}>
            <h2 id="delete-title">Delete {name}?</h2>
            <p style={{ lineHeight: 1.45 }}>
              {written.length
                ? `This deletes the group and ${written.length === 1 ? `${written[0].name}'s board` : `${written.length} people's boards`} for good, including everything ticked off.`
                : "Nobody has written anything in this group yet."}{" "}
              There&rsquo;s no undo. Everyone keeps their account and their other groups.
            </p>
            {written.length > 0 && (
              <label className="field">
                Type {name} to confirm
                <input ref={(el) => void (first.current = el)} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
              </label>
            )}
            {err && <p className="error" role="alert">{err}</p>}
            <div className="row">
              <button type="button" ref={(el) => void (written.length === 0 && (first.current = el))} className="btn grow" onClick={close} disabled={busy}>Keep it</button>
              <button className={`btn danger-fill grow${busy ? " busy" : ""}`} disabled={!sure || busy}>{busy ? <><span className="spinner" aria-hidden="true" /> Deleting</> : "Delete group"}</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
