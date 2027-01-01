"use client";
import { useEffect, useRef } from "react";

/** A message that drops in from the top and leaves by itself. Give it a new `key` to start over. */
export function Toast({ text, onDone, seconds = 5 }: { text: string; onDone: () => void; seconds?: number }) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    const t = setTimeout(() => done.current(), seconds * 1000);
    return () => clearTimeout(t);
  }, [seconds]);
  return <div className="toast timed" style={{ ["--stay" as string]: `${seconds}s` }} role="status">{text}</div>;
}
