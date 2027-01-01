"use client";
import { useState } from "react";
import { api } from "@/lib/client";

/** Site admin: have a board's short labels and icons written again. */
export function Relabel({ groupId, membershipId, onDone }: { groupId: string; membershipId: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  async function go() {
    setBusy(true);
    setSaid(null);
    try {
      await api(`/api/groups/${groupId}/members/${membershipId}/labels`, { method: "POST" });
      onDone();
      setSaid({ ok: true, text: "New labels and icons are in." });
    } catch (e) {
      setSaid({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }
  return (
    <div className="stack" style={{ gap: "0.5rem" }}>
      <button className={`btn${busy ? " busy" : ""}`} onClick={go} disabled={busy} aria-busy={busy}>
        {busy ? <><span className="spinner" aria-hidden="true" /> Writing labels</> : "Redo labels and icons"}
      </button>
      {said && <p className={said.ok ? "muted" : "error"} role={said.ok ? "status" : "alert"}>{said.text}</p>}
    </div>
  );
}
