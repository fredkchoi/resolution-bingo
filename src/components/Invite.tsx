"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client";
import { forgetDrafts } from "@/lib/drafts";
import { Avatar } from "./Icon";

export type You = { id: string; name: string; email: string; emailConfirmed: boolean };
/** What happened to the emailed link; see emailWayIn. */
export type Emailed = "sent" | "wait" | "failed";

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

/** The link is no good any more, or couldn't be looked up just now. */
export function BadLink({ error, retry }: { error: { status: number; message: string }; retry?: () => void }) {
  const gone = error.status >= 400 && error.status < 500;
  return (
    <>
      <h1>{gone ? "This link won\u2019t open" : "That didn\u2019t load"}</h1>
      <p className="muted" role="alert">{error.message}</p>
      <div className="row wrap">{gone || !retry ? <Link className="btn" href="/">Go to the front page</Link> : <button className="btn primary" onClick={retry}>Try again</button>}</div>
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
  async function signOut() {
    // As on the Me page: without a confirmed address, the emailed link may be the only way back.
    if (!you.emailConfirmed && !confirm(`${you.name} hasn't opened the link we sent to ${you.email} yet, and it's the only way back in. Sign out anyway?`)) return;
    setBusy(true);
    try {
      await api("/api/auth/signout", { body: {} });
      forgetDrafts();
      onSignedOut();
    } catch {
      setBusy(false);
    }
  }
  return (
    <div className="card row">
      <Avatar name={you.name} color="var(--ink)" />
      <span className="grow">
        <strong style={{ display: "block" }}>{you.name}</strong>
        <small className="muted"><Address email={you.email} /></small>
      </span>
      <button type="button" className="pill" disabled={busy} onClick={signOut}>Not you?</button>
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
export function CheckInbox({ email, emailed, what }: { email: string; emailed: Emailed; what: string }) {
  return (
    <>
      <h1>{emailed === "failed" ? "Almost there" : "Check your inbox"}</h1>
      <p role="status" style={{ lineHeight: 1.5 }}>
        <strong><Address email={email} /></strong>{" "}
        {emailed === "sent"
          ? <>already has an account, so we&rsquo;ve emailed it a sign-in link. Open it and you&rsquo;ll go straight to {what}. Not there? Look in spam.</>
          : emailed === "wait"
            ? <>already has an account, and we&rsquo;ve sent it a few sign-in links in the last hour. Any of them will do. Not there? Look in spam, or try again in an hour.</>
            : <>already has an account, but our email to it didn&rsquo;t go out. Ask for a link on the sign-in page.</>}
      </p>
      <div className="row wrap"><Link className="btn" href={emailed === "failed" ? "/sign-in" : "/"}>{emailed === "failed" ? "Go to sign in" : "Go to the front page"}</Link></div>
    </>
  );
}
