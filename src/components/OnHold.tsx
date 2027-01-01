"use client";
import Link from "next/link";
import { useEffect } from "react";
import { lastInvite, writtenBefore } from "@/lib/drafts";
import { forgetBoards } from "./Skeleton";

/**
 * In place of every screen while this browser is on hold: the emailed link was opened somewhere else before
 * it was ever opened here. Usually that's the same person on another device. It can also be a stranger, if
 * the address was mistyped, so there's a way on for both.
 */
export function OnHold({ problem }: { problem: string }) {
  useEffect(forgetBoards, []);
  const invite = lastInvite();
  const words = writtenBefore().length;
  return (
    <>
      <header className="topbar"><Link href="/" className="wordmark">Resolution Bingo</Link></header>
      <main className="page narrow invite">
        <h1>This browser is paused</h1>
        <p className="address-text" role="alert">{problem} Was that you?</p>
        <div className="card stack">
          <strong>Yes, that&rsquo;s my address</strong>
          <span className="muted">Open the link in that email on this device too. Or answer &ldquo;Yes, that was me&rdquo; where you opened it, then try again here.</span>
          <button className="btn primary" onClick={() => window.location.reload()}>Try again</button>
        </div>
        <div className="card stack">
          <strong>No, that&rsquo;s a typo</strong>
          <span className="muted">
            Then somebody else has that email. {invite ? "Join" : "Ask for your invite link and join"} again with the right address
            {words ? `, and the ${words === 1 ? "resolution" : `${words} resolutions`} you wrote can come with you.` : "."}
          </span>
          {invite && <Link className="btn" href={invite}>Join again</Link>}
        </div>
      </main>
    </>
  );
}
