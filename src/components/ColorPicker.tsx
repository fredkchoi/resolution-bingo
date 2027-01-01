"use client";
import { useState } from "react";
import { THEME_COLORS, themeColor } from "@/lib/themes";
import { Avatar } from "./Icon";

/** Your color in one group: one line, and the choices when it's opened. It can change at any time. */
export function ColorPicker({ name, theme, onPick }: { name: string; theme: string; onPick: (theme: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="card colors">
      {/* It stays open after a pick, so a few can be tried in a row. */}
      <button className="row" aria-expanded={open} aria-controls="colors" onClick={() => setOpen(!open)}>
        <Avatar name={name} color={themeColor(theme)} />
        <span className="grow">
          <strong>Your color: {THEME_COLORS[theme]?.name ?? THEME_COLORS.periwinkle.name}</strong>
          <small className="muted">On your squares and profile</small>
        </span>
        <span className="go">{open ? "Done" : "Change"}</span>
      </button>
      <div id="colors" className="swatches" role="group" aria-label="Colors" hidden={!open}>
        {Object.entries(THEME_COLORS).map(([key, t]) => (
          <button key={key} className="swatch" style={{ background: t.color }} aria-label={t.name} aria-pressed={theme === key} onClick={() => theme !== key && onPick(key)} />
        ))}
      </div>
    </div>
  );
}
