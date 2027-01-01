"use client";
import { THEME_COLORS, themeColor } from "@/lib/themes";
import { Avatar } from "./Icon";

/** Your color in one group. It's on your squares and your profile circle, and can change at any time. */
export function ColorPicker({ name, theme, onPick }: { name: string; theme: string; onPick: (theme: string) => void }) {
  return (
    <div className="card stack" role="group" aria-labelledby="color-title">
      <div className="row">
        <Avatar name={name} color={themeColor(theme)} />
        <span className="grow">
          <strong id="color-title" style={{ display: "block" }}>Your color: {THEME_COLORS[theme]?.name ?? THEME_COLORS.periwinkle.name}</strong>
          <span className="muted">For your squares and your profile circle in this group. Change it any time.</span>
        </span>
      </div>
      <div className="swatches">
        {Object.entries(THEME_COLORS).map(([key, t]) => (
          <button key={key} className="swatch" style={{ background: t.color }} aria-label={t.name} aria-pressed={theme === key} onClick={() => theme !== key && onPick(key)} />
        ))}
      </div>
    </div>
  );
}
