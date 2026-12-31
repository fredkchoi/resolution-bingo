"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { CENTER, completedLines } from "@/lib/lines";
import { bingoMessage, Confetti } from "./Confetti";
import { Icon } from "./Icon";

const SAMPLE: [string, string][] = [
  ["Host a dinner", "dinner"], ["Read 12 books", "books"], ["New job", "briefcase"], ["Grow herbs", "plant"], ["Morning walks", "sun"],
  ["Save for a trip", "car"], ["Visit family", "ticket"], ["Climb a peak", "mountain"], ["Read the news", "news"], ["Learn Spanish", "speech"],
  ["Cook a roast", "pot"], ["Volunteer", "heart"], ["Birthday", "star"], ["Fly somewhere", "plane"], ["Build a gadget", "chip"],
  ["Ship a project", "code"], ["Run a 10K", "flag"], ["Beat my 5K", "stopwatch"], ["Play golf", "golf"], ["Start investing", "chart"],
  ["Tidy weekly", "sparkle"], ["Lift weights", "dumbbell"], ["Wear sunscreen", "drop"], ["Plan my weeks", "calendar"], ["Buy a suit", "hanger"],
];

export function SignInBox({ initialError }: { initialError?: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [err, setErr] = useState<string | null>(initialError ?? null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setErr(null);
    try {
      await api("/api/auth/request", { body: { email } });
      setState("sent");
    } catch (e) {
      setErr((e as Error).message);
      setState("idle");
    }
  }
  if (state === "sent") {
    return <p className="note" role="status">If that email is part of a group, a sign-in link is on its way. Check your inbox.</p>;
  }
  return (
    <form className="stack" onSubmit={submit}>
      {err && <p className="error" role="alert">{err}</p>}
      <label className="field">
        Email
        <input type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </label>
      <button className="btn primary big" disabled={state === "sending"}>Email me a sign-in link</button>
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
            <span className="eyebrow" style={{ color: "var(--link)" }}>A new year&rsquo;s game for families</span>
            <h1>Twenty-four resolutions. One bingo card.</h1>
            <p style={{ fontSize: "1.125rem", lineHeight: 1.45, color: "var(--soft)" }}>
              Everyone writes their goals for the year, the app shuffles them onto a card, and you tick them off as you go. Five in a row is a bingo, and the whole family sees it happen.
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
            <p className="muted" style={{ lineHeight: 1.45, fontSize: "0.9375rem" }}>New here? Groups are invite-only. Ask whoever runs your family&rsquo;s game for the invite link.</p>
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
