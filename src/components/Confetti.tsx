"use client";
import { useMemo } from "react";

const COLORS = ["#3f51c4", "#ffd45c", "#b4472e", "#1f7a5c", "#7a3e8c"];

/** Scattered-looking but repeatable number in [0, 1) for piece `i`, property `k`. */
const scatter = (i: number, k: number) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** One line for the toast. One tap is one celebration, however many lines it completes. */
export function bingoMessage(newBingos: number): string {
  if (newBingos <= 1) return "Bingo! Five in a row.";
  if (newBingos === 2) return "Double bingo! Two lines at once.";
  if (newBingos === 3) return "Triple bingo! Three lines at once.";
  return `${newBingos} bingos at once!`;
}

/** A burst of falling paper: 1 for a tick, 2 for a bingo, 3 for the whole card. Hidden under reduced motion. */
export function Confetti({ burst }: { burst: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: [36, 90, 220][burst - 1] }, (_, i) => ({
        left: `${scatter(i, 1) * 100}%`,
        background: COLORS[i % COLORS.length],
        width: `${0.4 + scatter(i, 2) * 0.4}rem`,
        height: `${0.6 + scatter(i, 3) * 0.6}rem`,
        animationDuration: `${1.3 + scatter(i, 4) * 1.1}s`,
        animationDelay: `${scatter(i, 5) * (burst > 2 ? 3 : 0.5)}s`,
      })),
    [burst],
  );
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((s, i) => (
        <i key={i} style={s} />
      ))}
    </div>
  );
}
