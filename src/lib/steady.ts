"use client";
import { flushSync } from "react-dom";

/**
 * Make a change that can add or remove something higher up the page, then scroll by as much, so the line
 * someone is typing in (or else `other`, if it's on screen) doesn't move under their finger.
 */
export function holdStill(change: () => void, other?: Element | null) {
  const focused = document.activeElement;
  const el = focused instanceof HTMLInputElement ? focused : other;
  const before = el?.getBoundingClientRect().top ?? -1;
  flushSync(change);
  if (!el || before < 0 || before > window.innerHeight) return;
  const moved = el.getBoundingClientRect().top - before;
  if (moved) window.scrollBy({ top: moved, behavior: "instant" });
}
