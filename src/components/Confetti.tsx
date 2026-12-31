"use client";
import { useMemo } from "react";

/** A burst of falling paper. `burst` 2 is the bigger one, for a bingo. Hidden under reduced motion. */
export function Confetti({ burst }: { burst: number }) {
  const pieces = useMemo(() => {
    // Small seeded generator: scattered, but the same on every render of one burst.
    let seed = 1234567 * burst + 89;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const colors = ["#3f51c4", "#ffd45c", "#b4472e", "#1f7a5c", "#7a3e8c"];
    return Array.from({ length: burst > 1 ? 90 : 36 }, (_, i) => ({
      left: `${rnd() * 100}%`,
      background: colors[i % colors.length],
      width: `${0.4 + rnd() * 0.4}rem`,
      height: `${0.6 + rnd() * 0.6}rem`,
      animationDuration: `${1.3 + rnd() * 1.1}s`,
      animationDelay: `${rnd() * 0.5}s`,
    }));
  }, [burst]);
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((s, i) => (
        <i key={i} style={s} />
      ))}
    </div>
  );
}
