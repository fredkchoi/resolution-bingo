"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { CENTER, completedLines } from "@/lib/lines";
import { BusyButton } from "./BusyButton";
import { bingoMessage, Confetti } from "./Confetti";
import { Icon } from "./Icon";

const SAMPLE: [string, string][] = [
  ["Host a dinner", "dinner"], ["Read 12 books", "books"], ["New job", "briefcase"], ["Grow herbs", "plant"], ["Morning walks", "sun"],
  ["Save for a trip", "car"], ["Visit family", "ticket"], ["Climb a peak", "mountain"], ["Read the news", "news"], ["Learn Spanish", "speech"],
  ["Cook a roast", "pot"], ["Volunteer", "heart"], ["Birthday", "star"], ["Fly somewhere", "plane"], ["Build a gadget", "chip"],
  ["Ship a project", "code"], ["Run a 10K", "flag"], ["Beat my 5K", "stopwatch"], ["Play golf", "golf"], ["Start investing", "chart"],
  ["Tidy weekly", "sparkle"], ["Lift weights", "dumbbell"], ["Wear sunscreen", "drop"], ["Plan my weeks", "calendar"], ["Buy a suit", "hanger"],
];

const RESEND_WAIT = 30; // seconds

export function SignInBox({ initialError }: { initialError?: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [err, setErr] = useState<string | null>(initialError ?? null);
  const [wait, setWait] = useState(0);
  const [resend, setResend] = useState<"no" | "sending" | "done">("no");
  const inputRef = useRef<HTMLInputElement>(null);
  const attempt = useRef(0); // results from an abandoned request are ignored
  const sentRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  useEffect(() => {
    if (state === "sent") sentRef.current?.focus();
  }, [state]);

  async function send() {
    const mine = ++attempt.current;
    setErr(null);
    try {
      await api("/api/auth/request", { body: { email } });
      if (mine !== attempt.current) return null;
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
    setState("sending");
    setResend("no");
    const ok = await send();
    setState(ok ? "sent" : "idle");
    if (!ok) setTimeout(() => inputRef.current?.focus());
  }

  if (state === "sent") {
    return (
      <div className="stack sent">
        <span className="envelope" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18v12H3zM3 7l9 7 9-7" />
          </svg>
        </span>
        <h2 ref={sentRef} tabIndex={-1} style={{ fontSize: "1.625rem" }}>Check your inbox</h2>
        <p style={{ lineHeight: 1.45, color: "var(--soft)" }}>
          If <strong style={{ color: "var(--ink)", overflowWrap: "anywhere" }}>{email}</strong> is in a group, your sign-in link will arrive in a minute or so. If you don&rsquo;t see it, look in spam.
        </p>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row wrap" style={{ gap: "0.25rem 1rem" }}>
          {/* aria-disabled rather than disabled, so keyboard focus stays put during the wait. */}
          <button className="btn" aria-disabled={wait > 0 || resend === "sending"} onClick={sendAgain}>
            {resend === "sending" ? "Sending…" : wait > 0 ? `Send again in ${wait}s` : "Send again"}
          </button>
          <button className="btn text" onClick={changeEmail}>Use a different email</button>
        </div>
        <span className="muted" role="status">{resend === "done" ? "Requested again. If nothing arrives, wait an hour and try once more." : ""}</span>
      </div>
    );
  }
  return (
    <form className="stack" onSubmit={submit}>
      {err && <p className="error" role="alert">{err}</p>}
      <label className="field">
        Email
        <input ref={inputRef} type="email" required placeholder="you@example.com" value={email} readOnly={state === "sending"} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </label>
      <BusyButton busy={state === "sending"} busyLabel="Sending your link…">Email me a sign-in link</BusyButton>
    </form>
  );
}

/** What signed-out visitors see: an overview, a sample card to play with, and sign-in. */
export function Landing() {
  const [done, setDone] = useState([0, 6, 7, 16, 18, 21]);
  const ticked = new Set(done);
  const bingos = completedLines(ticked).length;
  const [party, setParty] = useState(0); // lines completed by the last tap
  const [partyId, setPartyId] = useState(0); // new key per celebration, so the animation restarts
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Tapping a square that completes a new line gets the same celebration as the real board.
  const toggle = (i: number) => {
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i];
    setDone(next);
    const gained = completedLines(new Set(next)).length - bingos;
    if (gained > 0) {
      setParty(gained);
      setPartyId((n) => n + 1);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setParty(0), 2600);
    }
  };
  return (
    <>
      <header className="topbar">
        <span className="wordmark">Resolution Bingo</span>
        <a className="btn" href="#signin">Sign in</a>
      </header>
      <main className="page" style={{ gap: "3rem", paddingTop: "2.5rem", maxWidth: "70rem" }}>
        <section className="hero">
          <div className="stack grow" style={{ flexBasis: "20rem", gap: "1.25rem" }}>
            <span className="eyebrow" style={{ color: "var(--link)" }}>A new year&rsquo;s game for family and friends</span>
            <h1>Twenty-four resolutions. One bingo card.</h1>
            <p style={{ fontSize: "1.125rem", lineHeight: 1.45, color: "var(--soft)" }}>
              Play it with family, friends, or anyone who&rsquo;ll cheer you on. You each write your goals for the year, the app shuffles them onto a card, and you tick them off as you go. Five in a row is a bingo, and everyone sees it happen.
            </p>
            <p className="muted" style={{ fontWeight: 600 }}>Try it: tap squares on the sample card and go for five in a row.</p>
          </div>
          <div className="stack grow" style={{ flexBasis: "20rem", maxWidth: "30rem" }}>
            <strong aria-live="polite" style={{ textAlign: "right" }}>{done.length} of 24 · {bingos} {bingos === 1 ? "bingo" : "bingos"}</strong>
            <div className="grid">
              {SAMPLE.map(([label, icon], i) =>
                i === CENTER ? (
                  <div key={i} className="tile center"><Icon name="star" /><span className="label" style={{ display: "block" }}>Birthday</span></div>
                ) : (
                  <button
                    key={i}
                    className={`tile${ticked.has(i) ? " done" : ""}`}
                    aria-pressed={ticked.has(i)}
                    onClick={() => toggle(i)}
                  >
                    <Icon name={icon} />
                    <span className="label" style={{ display: "block" }}>{label}</span>
                  </button>
                ),
              )}
            </div>
          </div>
        </section>
        <section className="steps">
          <div className="step"><span className="n">1</span><strong style={{ fontSize: "1.1875rem" }}>Write 24 goals</strong><p style={{ lineHeight: 1.45, color: "var(--soft)" }}>Eight easy, eight medium, eight hard. The middle square is your birthday, and it&rsquo;s free.</p></div>
          <div className="step"><span className="n">2</span><strong style={{ fontSize: "1.1875rem" }}>Get shuffled</strong><p style={{ lineHeight: 1.45, color: "var(--soft)" }}>Squares land at random, so nobody can stack an easy row. Every line still has a fair mix.</p></div>
          <div className="step"><span className="n">3</span><strong style={{ fontSize: "1.1875rem" }}>Tick, cheer, repeat</strong><p style={{ lineHeight: 1.45, color: "var(--soft)" }}>Tick squares off through the year and watch everyone else&rsquo;s cards fill in alongside yours.</p></div>
        </section>
        <section id="signin" className="card hero" style={{ padding: "1.5rem", borderRadius: "1.25rem" }}>
          <div className="stack grow" style={{ flexBasis: "18rem", gap: "0.5rem" }}>
            <h2 style={{ fontSize: "1.875rem" }}>Already playing?</h2>
            <p style={{ lineHeight: 1.45, color: "var(--soft)" }}>Enter your email and we&rsquo;ll send you a sign-in link. No password to remember.</p>
            <p className="muted" style={{ lineHeight: 1.45, fontSize: "0.9375rem" }}>New here? You&rsquo;ll need an invite. Ask the person who&rsquo;s getting everyone together for the link.</p>
          </div>
          <div className="grow" style={{ flexBasis: "18rem" }}><SignInBox /></div>
        </section>
      </main>
      {party > 0 && (
        <>
          <div className="toast" role="status">{bingoMessage(party)}</div>
          <Confetti key={partyId} burst={2} />
        </>
      )}
    </>
  );
}
