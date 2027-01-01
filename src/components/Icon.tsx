import { DEFAULT_ICON, ICONS, TICK } from "@/lib/icons";

export function Icon({ name, size = 24 }: { name: string | null | undefined; size?: number }) {
  return <Drawing d={(ICONS[name ?? ""] ?? ICONS[DEFAULT_ICON]).d} size={size} />;
}

export function Tick({ size = 24 }: { size?: number }) {
  return <Drawing d={TICK} size={size} />;
}

function Drawing({ d, size }: { d: string; size: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export function Avatar({ name, color, small }: { name: string; color: string; small?: boolean }) {
  return (
    <span className={`avatar${small ? " sm" : ""}`} style={{ background: color }} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
