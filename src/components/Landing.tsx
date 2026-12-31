"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CENTER, completedLines } from "@/lib/lines";
import { bingoMessage, Confetti } from "./Confetti";
import { FullCard } from "./FullCard";
import { Icon } from "./Icon";
import { NEW_HERE } from "./SignInBox";

/** Squares already ticked on the sample card. */
const SAMPLE_DONE = [0, 6, 7, 16, 18, 21];
const SAMPLE: [string, string][] = [
  ["Host a dinner", "dinner"], ["Read 12 books", "books"], ["New job", "briefcase"], ["Grow herbs", "plant"], ["Morning walks", "sun"],
  ["Save for a trip", "car"], ["Visit family", "ticket"], ["Climb a peak", "mountain"], ["Read the news", "news"], ["Learn Spanish", "speech"],
  ["Cook a roast", "pot"], ["Volunteer", "heart"], ["Birthday", "star"], ["Fly abroad", "plane"], ["Build a gadget", "chip"],
  ["Ship a project", "code"], ["Run a 10K", "flag"], ["Beat my 5K", "stopwatch"], ["Play golf", "golf"], ["Start investing", "chart"],
  ["Tidy weekly", "sparkle"], ["Lift weights", "dumbbell"], ["Wear sunscreen", "drop"], ["Plan my weeks", "calendar"], ["Buy a suit", "hanger"],
];

/** What signed-out visitors see: an overview, a sample card to play with, and the way in. */
export function Landing() {
  const [done, setDone] = useState(SAMPLE_DONE);
  const [finale, setFinale] = useState(false);
  const lastTap = useRef<HTMLElement | null>(null);
  const ticked = new Set(done);
  const bingos = completedLines(ticked).length;
  const [party, setParty] = useState(0); // lines completed by the last tap
  const [partyId, setPartyId] = useState(0); // new key per celebration, so the animation restarts
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Tapping a square that completes a new line gets the same celebration as the real board.
  const toggle = (i: number, square: HTMLElement) => {
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i];
    setDone(next);
    lastTap.current = square;
    if (next.length === 24) {
      clearTimeout(timer.current);
      setParty(0);
      setFinale(true);
      return;
    }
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
        <Link className="btn" href="/sign-in">Sign in</Link>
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
                  <div key={i} className="tile center"><Icon name="star" /><span className="label">Birthday</span></div>
                ) : (
                  <button
                    key={i}
                    className={`tile${ticked.has(i) ? " done" : ""}`}
                    aria-pressed={ticked.has(i)}
                    onClick={(e) => toggle(i, e.currentTarget)}
                  >
                    <Icon name={icon} />
                    <span className="label">{label}</span>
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
        <section className="card hero" style={{ padding: "1.5rem", borderRadius: "1.25rem", gap: "1.25rem 3rem" }}>
          <div className="stack grow" style={{ flexBasis: "18rem", gap: "0.5rem" }}>
            <h2 style={{ fontSize: "1.875rem" }}>Already playing?</h2>
            <p style={{ lineHeight: 1.45, color: "var(--soft)" }}>Sign in to see your card and how everyone else is doing.</p>
            <p className="muted" style={{ lineHeight: 1.45, fontSize: "0.9375rem" }}>{NEW_HERE}</p>
          </div>
          <Link className="btn primary big" style={{ flex: "0 1 16rem" }} href="/sign-in">Sign in</Link>
        </section>
      </main>
      {finale && (
        <FullCard
          text="That’s what finishing all 24 looks like. Now picture it with your own."
          button="Start the sample again"
          onClose={() => (setFinale(false), lastTap.current?.focus())}
          onButton={() => (setFinale(false), setDone(SAMPLE_DONE), lastTap.current?.focus())}
        />
      )}
      {party > 0 && (
        <>
          <div className="toast" role="status">{bingoMessage(party)}</div>
          <Confetti key={partyId} burst={2} />
        </>
      )}
    </>
  );
}
