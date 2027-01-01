
/** Under a line that says the same as another one. A nudge, not an error: keeping both is fine. */
export function AlikeNote({ id, where, text, same, onKeep }: { id: string; where: string; text: string; same: boolean; onKeep: () => void }) {
  return (
    <span className="alike" id={id}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 9h11v11H9zM5 15H4V4h11v1" /></svg>
      <span role="status">{same ? <>Same as <strong>{where}</strong></> : <>A lot like <strong>{where}</strong>: {text}</>}</span>
      <button type="button" className="pill" onClick={onKeep}>Keep both</button>
    </span>
  );
}
