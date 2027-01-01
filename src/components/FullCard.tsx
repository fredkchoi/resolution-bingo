"use client";
import { useRef } from "react";
import { CENTER } from "@/lib/lines";
import { useDialog } from "@/lib/useDialog";
import { Confetti } from "./Confetti";
import { Icon } from "./Icon";

/**
 * The once-a-year moment: every square ticked. Stays until it's closed, unlike the bingo toast.
 * `onButton` is for a button that does more than close.
 */
export function FullCard({ text, button: label, onClose, onButton = onClose }: { text: string; button: string; onClose: () => void; onButton?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, onClose, "button");
  return (
    <>
      <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="sheet finale" ref={box} role="dialog" aria-modal="true" aria-labelledby="finale-title" aria-describedby="finale-text">
          <div className="finale-grid" aria-hidden="true">
            {Array.from({ length: 25 }, (_, p) => (
              // The fill spreads out from the birthday square.
              <i key={p} className={p === CENTER ? "center" : ""} style={{ animationDelay: `${(Math.abs((p % 5) - 2) + Math.abs(Math.floor(p / 5) - 2)) * 0.14}s` }}>
                {p === CENTER && <Icon name="star" size={26} />}
              </i>
            ))}
          </div>
          <h2 id="finale-title">Full card!</h2>
          <p id="finale-text">{text}</p>
          <button className="btn primary big" onClick={onButton}>{label}</button>
        </div>
      </div>
      <Confetti burst={3} />
    </>
  );
}
