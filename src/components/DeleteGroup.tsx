"use client";
import { useRef, useState } from "react";
import { api, useApi } from "@/lib/client";
import { useDialog } from "@/lib/useDialog";
import { sameName } from "@/lib/words";

type Stake = { boards: number; people: number };

/** Asked fresh from the server each time, because it counts what the page can't see: other years and people who were removed. */
function Confirm({ group, onClose, onDeleted }: { group: { id: string; name: string }; onClose: () => void; onDeleted: (name: string) => void }) {
  const { data: stake, error, reload } = useApi<Stake>(`/api/groups/${group.id}/stake`, () => false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLFormElement>(null);
  const { name } = group;
  const close = () => !busy && onClose();
  useDialog(box, close, "[data-first]");
  const sure = stake !== null && (stake.boards === 0 || sameName(typed, name));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!sure || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/groups/${group.id}`, { method: "DELETE", body: { name, boards: stake.boards } });
      onDeleted(name);
    } catch (e) {
      setErr((e as Error).message);
      setTyped("");
      reload();
      setBusy(false);
    }
  }
  const loses =
    stake === null
      ? "Checking what's in it…"
      : stake.boards === 0
        ? "Nobody has written anything in this group."
        : `This deletes ${stake.boards === 1 ? "1 board" : `${stake.boards} boards`} from ${stake.people === 1 ? "1 person" : `${stake.people} people`} for good, including everything ticked off. That counts every year, and anyone who has left.`;
  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && close()}>
      <form className="sheet" ref={box} role="dialog" aria-modal="true" aria-labelledby="delete-title" onSubmit={submit} style={{ paddingTop: "1.5rem" }}>
        <h2 id="delete-title" style={{ overflowWrap: "anywhere" }}>Delete {name}?</h2>
        <p style={{ lineHeight: 1.45 }} role="status">{loses} There&rsquo;s no undo. Everyone keeps their account and their other groups.</p>
        {stake !== null && stake.boards > 0 && (
          <label className="field" style={{ overflowWrap: "anywhere" }}>
            Type {name} to confirm
            <input value={typed} onChange={(e) => setTyped(e.target.value)} readOnly={busy} autoComplete="off" autoCapitalize="off" />
          </label>
        )}
        {(err || error) && <p className="error" role="alert">{err ?? error?.message}</p>}
        <div className="row">
          <button type="button" className="btn grow" data-first onClick={close} disabled={busy}>Keep it</button>
          <button className={`btn danger-fill grow${busy ? " busy" : ""}`} disabled={!sure || busy}>{busy ? <><span className="spinner" aria-hidden="true" /> Deleting</> : "Delete group"}</button>
        </div>
      </form>
    </div>
  );
}

/** "Delete group" and its are-you-sure. */
export function DeleteGroup({ group, onDeleted }: { group: { id: string; name: string }; onDeleted: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={opener} className="btn text danger" onClick={() => setOpen(true)} aria-label={`Delete ${group.name}`}>Delete group</button>
      {open && <Confirm group={group} onClose={() => (setOpen(false), opener.current?.focus())} onDeleted={onDeleted} />}
    </>
  );
}
