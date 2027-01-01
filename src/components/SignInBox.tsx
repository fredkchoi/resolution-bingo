"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { BusyButton } from "./BusyButton";

export const NEW_HERE = "New here? You\u2019ll need an invite. Ask the person who\u2019s getting everyone together for the link.";

const RESEND_WAIT = 30; // seconds
const STORE = "rb-link-requested";

/** The last request in this tab, if its wait is still running, so a reload doesn't reset the countdown. */
function lastRequest(): { email: string; wait: number } | null {
  try {
    const { email, until } = JSON.parse(sessionStorage.getItem(STORE) ?? "null") ?? {};
    const wait = Math.ceil((until - Date.now()) / 1000);
    return typeof email === "string" && wait > 0 && wait <= RESEND_WAIT ? { email, wait } : null;
  } catch {
    return null;
  }
}
function rememberRequest(email: string) {
  try {
    sessionStorage.setItem(STORE, JSON.stringify({ email, until: Date.now() + RESEND_WAIT * 1000 }));
  } catch {
    // Storage can be switched off; the server enforces the wait anyway.
  }
}

/**
 * Email form and "check your inbox" message. Both are always laid out in the same grid cell and
 * cross-fade, so the box around them never changes size.
 */
export function SignInBox({ initialError }: { initialError?: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [err, setErr] = useState<string | null>(initialError ?? null);
  const [wait, setWait] = useState(0);
  const [resend, setResend] = useState<"no" | "sending" | "done">("no");
  const inputRef = useRef<HTMLInputElement>(null);
  const attempt = useRef(0); // results from an abandoned request are ignored
  const sentRef = useRef<HTMLHeadingElement>(null);
  const sent = state === "sent";
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  useEffect(() => {
    // After the first paint, because the server can't know what this tab did before.
    const t = setTimeout(() => {
      const last = lastRequest();
      if (!last) return;
      setEmail(last.email);
      setWait(last.wait);
      setState("sent");
    });
    return () => clearTimeout(t);
  }, []);

  async function send() {
    const mine = ++attempt.current;
    setErr(null);
    try {
      await api("/api/auth/request", { body: { email } });
      if (mine !== attempt.current) return null;
      rememberRequest(email);
      setWait(RESEND_WAIT);
      return true;
    } catch (e) {
      if (mine !== attempt.current) return null;
      setErr((e as Error).message);
      return false;
    }
  }
  async function sendAgain() {
    if (wait > 0 || resend === "sending") return;
    setResend("sending");
    const ok = await send();
    if (ok !== null) setResend(ok ? "done" : "no");
  }
  function changeEmail() {
    attempt.current++;
    setErr(null);
    setResend("no");
    setState("idle");
    setTimeout(() => inputRef.current?.focus());
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state !== "idle") return;
    setState("sending");
    setResend("no");
    const ok = await send();
    setState(ok ? "sent" : "idle");
    setTimeout(() => (ok ? sentRef.current : inputRef.current)?.focus({ preventScroll: true }));
  }

  return (
    <div className="signin">
      <form className="stack pane" onSubmit={submit} inert={sent}>
        {err && !sent && <p className="error" role="alert">{err}</p>}
        <label className="field">
          Email
          <input ref={inputRef} type="email" required placeholder="you@example.com" value={email} readOnly={state === "sending"} autoFocus onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        <BusyButton busy={state === "sending"} busyLabel="Sending your link…">Email me a sign-in link</BusyButton>
      </form>
      <div className="stack pane sent" inert={!sent}>
        <div className="row">
          <span className="envelope" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18v12H3zM3 7l9 7 9-7" />
            </svg>
          </span>
          <div className="grow">
            <h2 ref={sentRef} tabIndex={-1}>Check your inbox</h2>
            <span className="address" title={email}>{email || "\u00a0"}</span>
          </div>
        </div>
        <p className={err && sent ? "status bad" : "status"} role="status">
          {err && sent
            ? err
            : resend === "done"
              ? "Asked again. If nothing arrives, wait an hour and try once more."
              : "If you\u2019re in the game, your link is on its way. Not there? Look in spam."}
        </p>
        <div className="row actions">
          {/* aria-disabled rather than disabled, so keyboard focus stays put during the wait. */}
          <button type="button" className="btn" aria-disabled={wait > 0 || resend === "sending"} onClick={sendAgain}>
            {resend === "sending" ? "Sending…" : wait > 0 ? `Resend in ${wait}s` : "Resend"}
          </button>
          <button type="button" className="btn text" onClick={changeEmail}>Change email</button>
        </div>
      </div>
    </div>
  );
}
