"use client";
import { useState } from "react";
import { api, type Me } from "@/lib/client";
import { Address } from "./Invite";

/**
 * A slim row under the menu until someone has opened the link we emailed them. They were let in without
 * it, so a mistyped address would lock them out once this browser forgets them: here it can be put right.
 */
export function ConfirmEmail({ me, reload }: { me: Me; reload: () => void }) {
  const [typed, setTyped] = useState<string | null>(null); // null while closed
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  async function send(email: string) {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/me/email", { body: { email } });
      setAgain(true);
      setTyped(null);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
    reload(); // the address changed, or was confirmed from another device meanwhile
  }
  return (
    <section className="confirm" aria-label="Your way back in">
      {typed === null ? (
        <>
          <p role="status">
            {again ? "Sent again to " : "We emailed a link to "}<strong><Address email={me.user.email} /></strong>. Open it once, so you can get back in later.
          </p>
          <button className="pill" onClick={() => setTyped(me.user.email)}>Didn&rsquo;t get it?</button>
        </>
      ) : (
        <form onSubmit={(e) => (e.preventDefault(), send(typed))}>
          <label>
            <strong>Is this right? It may also be in spam.</strong>
            <input type="email" required autoFocus autoComplete="email" value={typed} readOnly={busy} onChange={(e) => (setErr(null), setTyped(e.target.value))} aria-invalid={Boolean(err)} />
          </label>
          <span className="acts">
            <button className="pill solid" disabled={busy || !typed.trim()}>{busy ? "Sending…" : "Send the link"}</button>
            <button type="button" className="pill" disabled={busy} onClick={() => (setErr(null), setTyped(null))}>Cancel</button>
          </span>
          {err && <span role="alert" className="bad">{err}</span>}
        </form>
      )}
    </section>
  );
}
