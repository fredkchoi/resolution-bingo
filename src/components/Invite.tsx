"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client";
import { Avatar } from "./Icon";

export type You = { name: string; email: string };

/** Frame for the two pages opened from a link someone sent: joining a group and starting one. */
export function InvitePage({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="topbar"><Link href="/" className="wordmark">Resolution Bingo</Link></header>
      <main className="page narrow invite">{children}</main>
    </>
  );
}

/** The form's outline while the link is being looked up, so nobody who's signed in sees a form flash by. */
export function InviteLoading() {
  return (
    <div className="stack skeleton fade" aria-busy="true">
      <span className="sr-only" role="status">Loading…</span>
      {["2.5rem", "4rem", "4.5rem", "4.5rem", "3.25rem"].map((h, i) => <i key={i} style={{ height: h, borderRadius: "0.75rem" }} />)}
    </div>
  );
}

/** A link that's no good any more. */
export function BadLink({ message }: { message: string }) {
  return (
    <>
      <h1>This link won&rsquo;t open</h1>
      <p className="muted">{message}</p>
      <div className="row wrap"><Link className="btn" href="/">Go to the front page</Link></div>
    </>
  );
}

/** An email address that, if it has to break over two lines, breaks at the @. */
export function Address({ email }: { email: string }) {
  const at = email.lastIndexOf("@");
  return <span className="address-text">{email.slice(0, at)}<wbr />{email.slice(at)}</span>;
}

/** Who this will be done as, with a way out if it's somebody else's browser. */
export function SignedInAs({ you, onSignedOut }: { you: You; onSignedOut: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="card row">
      <Avatar name={you.name} color="var(--ink)" />
      <span className="grow">
        <strong style={{ display: "block" }}>{you.name}</strong>
        <small className="muted"><Address email={you.email} /></small>
      </span>
      <button type="button" className="pill" disabled={busy} onClick={() => (setBusy(true), api("/api/auth/signout", { body: {} }).then(onSignedOut, () => setBusy(false)))}>Not you?</button>
    </div>
  );
}

/** Name and email, for someone who isn't signed in. */
export function PersonFields({ name, email, onName, onEmail }: { name: string; email: string; onName: (v: string) => void; onEmail: (v: string) => void }) {
  return (
    <>
      <label className="field">Your name<input required maxLength={80} value={name} onChange={(e) => onName(e.target.value)} autoComplete="given-name" /></label>
      <label className="field">
        Email
        <input type="email" required value={email} onChange={(e) => onEmail(e.target.value)} autoComplete="email" aria-describedby="email-why" />
        <span id="email-why" className="muted why">No password needed. We&rsquo;ll email you a link for getting back in later.</span>
      </label>
    </>
  );
}

/** That address already has an account, so the way in is through its inbox. */
export function CheckInbox({ email, sent, what }: { email: string; sent: boolean; what: string }) {
  return (
    <>
      <h1>{sent ? "Check your inbox" : "Almost there"}</h1>
      <p role="status" style={{ lineHeight: 1.5, overflowWrap: "anywhere" }}>
        <strong><Address email={email} /></strong> {sent ? <>already has an account, so we&rsquo;ve emailed it a sign-in link. Open it and you&rsquo;ll go straight to {what}. Not there? Look in spam.</> : <>already has an account, but our email to it didn&rsquo;t go out. Ask for a link on the sign-in page.</>}
      </p>
      <div className="row wrap"><Link className="btn" href={sent ? "/" : "/sign-in"}>{sent ? "Go to the front page" : "Go to sign in"}</Link></div>
    </>
  );
}
