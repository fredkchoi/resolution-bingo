"use client";
import { useEffect, useRef } from "react";
import { CENTER } from "@/lib/lines";
import { Confetti } from "./Confetti";
import { Icon } from "./Icon";

/** The once-a-year moment: every square ticked. Stays until it's closed, unlike the bingo toast. */
export function FullCard({ onClose }: { onClose: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="sheet finale" role="dialog" aria-modal="true" aria-labelledby="finale-title" aria-describedby="finale-text">
          <div className="finale-grid" aria-hidden="true">
            {Array.from({ length: 25 }, (_, p) => (
              // The fill spreads out from the birthday square.
              <i key={p} className={p === CENTER ? "center" : ""} style={{ animationDelay: `${(Math.abs((p % 5) - 2) + Math.abs(Math.floor(p / 5) - 2)) * 0.14}s` }}>
                {p === CENTER && <Icon name="star" size={26} />}
              </i>
            ))}
          </div>
          <h2 id="finale-title">Full card!</h2>
          <p id="finale-text">You did all 24 resolutions, and every single line is a bingo.</p>
          <button ref={button} className="btn primary big" onClick={onClose}>See my finished board</button>
        </div>
      </div>
      <Confetti burst={3} />
    </>
  );
}
