"use client";
import { useEffect, useRef, type RefObject } from "react";

/** Dialog manners: focus moves in, Tab stays inside, Escape asks to close. The caller puts focus back afterwards. */
export function useDialog(box: RefObject<HTMLElement | null>, onEscape: () => void, first?: string) {
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    (first ? el.querySelector<HTMLElement>(first) : el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return escape.current();
      if (e.key !== "Tab") return;
      const stops = [...el.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), select, textarea")];
      if (!stops.length) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      if (at === -1 || (e.shiftKey ? at === 0 : at === stops.length - 1)) {
        e.preventDefault();
        stops[e.shiftKey ? stops.length - 1 : 0].focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [box, first]);
}
