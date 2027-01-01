import type { AlikeGroup } from "@/lib/useAlike";

const list = new Intl.ListFormat("en-US");
/** "Easy 3, Medium 1, and Hard 2", with each name kept on one line. */
export const names = (lines: { name: string }[]) => list.format(lines.map((l) => l.name.replace(" ", "\u00a0")));

/** What a group's note says under one of its lines. */
export function alikeText(group: AlikeGroup, name: string) {
  const others = group.lines.filter((l) => l.name !== name);
  return { start: group.same ? "Same as " : "A lot like ", where: names(others), rest: !group.same && others.length === 1 ? `: ${others[0].text.trim()}` : "" };
}

/** Under a line that says the same as another one. A nudge, not an error: keeping both is fine. */
export function AlikeNote({ id, name, group, onKeep }: { id: string; name: string; group: AlikeGroup; onKeep: (byKeyboard: boolean) => void }) {
  const { start, where, rest } = alikeText(group, name);
  const keep = group.lines.length === 2 ? "Keep both" : "Keep all";
  return (
    <span className="alike">
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 9h11v11H9zM5 15H4V4h11v1" /></svg>
      <span id={id}>{start}<strong>{where}</strong>{rest}</span>
      <button type="button" className="pill" aria-label={`${keep}: ${names(group.lines)}`} onClick={(e) => onKeep(e.detail === 0)}>{keep}</button>
    </span>
  );
}
