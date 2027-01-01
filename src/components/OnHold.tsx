"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client";
import { forgetDrafts, lastInvite, writtenAs } from "@/lib/drafts";

/**
 * In place of every screen while this browser is on hold: the emailed link was opened somewhere else before
 * it was ever opened here. Usually that's the same person on another device. It can also be a stranger, if
 * the address was mistyped, or somebody else using this browser, so there's a way on for each.
 */
export function OnHold({ problem, user }: { problem: string; user?: string }) {
  const invite = lastInvite();
  const mine = writtenAs(user);
  const words = mine?.items.length ?? 0;
  const those = words === 1 ? "the resolution you wrote" : `the ${words} resolutions you wrote`;
  const [err, setErr] = useState<string | null>(null);
  async function signOut() {
    if (words && !confirm(`This also removes ${words === 1 ? "the resolution" : `the ${words} resolutions`} ${mine?.name} wrote in this browser. Sign out?`)) return;
    try {
      await api("/api/auth/signout", { body: {} });
      forgetDrafts();
      window.location.replace("/sign-in");
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <>
      <header className="topbar"><Link href="/" className="wordmark">Resolution Bingo</Link></header>
      <main className="page narrow invite">
        <h1>This browser is paused</h1>
        <p className="address-text" role="alert">{problem} Was that you?</p>
        <div className="card stack">
          <strong>Yes, that&rsquo;s my address</strong>
          <span className="muted">Open the link in that email on this device too. Or, if you&rsquo;re asked where you opened it, answer &ldquo;Yes, that was me&rdquo; and try again here.</span>
          <button className="btn primary" onClick={() => window.location.reload()}>Try again</button>
        </div>
        <div className="card stack">
          <strong>No, that&rsquo;s a typo</strong>
          <span className="muted">
            Then somebody else has that email. {invite ? "Join again" : "Ask for a new link, then start again"}
            {words ? ` as ${mine?.name} with the right address, and ${those} can come with you.` : " with the right address."}
          </span>
          {invite && <Link className="btn" href={invite}>Join again</Link>}
        </div>
        <div className="row wrap between">
          <span className="muted">Someone else here?</span>
          <button className="pill" onClick={signOut}>Sign out</button>
        </div>
        {err && <p className="error" role="alert">{err}</p>}
      </main>
    </>
  );
}
