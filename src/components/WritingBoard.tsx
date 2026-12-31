import { CENTER } from "@/lib/lines";
import { Icon } from "./Icon";

/** The order squares fill in: scattered, since real positions aren't decided until the board locks. */
const ORDER = [7, 18, 1, 13, 20, 4, 11, 22, 9, 15, 3, 24, 6, 17, 0, 14, 21, 8, 10, 2, 19, 23, 5, 16];

/** A face-down card that fills up as someone writes. Shows how many, never what. */
export function WritingBoard({ name, entered }: { name: string; entered: number }) {
  const written = new Map(ORDER.slice(0, entered).map((pos, i) => [pos, i]));
  const next = entered < 24 ? ORDER[entered] : -1;
  return (
    <div className="writing">
      <div className="grid" aria-hidden="true">
        {Array.from({ length: 25 }, (_, pos) => {
          if (pos === CENTER) return <div key={pos} className="tile center"><Icon name="star" /></div>;
          if (written.has(pos)) {
            return <div key={pos} className="tile written" style={{ animationDelay: `${((pos % 5) + Math.floor(pos / 5)) * 0.12}s` }}><Icon name="check" /></div>;
          }
          if (pos === next) {
            return (
              <div key={pos} className="tile next">
                <svg width="36" height="36" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path className="scribble" d="M8 29c2-3 4-3 5 0s3 3 5 0 4-3 5 0 3 2 5 0" />
                  <path className="pencil" d="M15 25l1-5L26 10l4 4-10 10z" />
                </svg>
              </div>
            );
          }
          return <div key={pos} className="tile" />;
        })}
      </div>
      <div className="words stack">
        <h1>{entered === 24 ? `${name} is nearly there` : entered ? `${name} is still writing` : `${name} hasn\u2019t started yet`}</h1>
        <div className="row">
          <div className="progress"><div style={{ width: `${(entered / 24) * 100}%` }} /></div>
          <strong>{entered} of 24</strong>
        </div>
        <p style={{ lineHeight: 1.45, color: "var(--soft)" }}>
          {entered === 24
            ? "All 24 are written. The card gets shuffled and shown here as soon as it\u2019s locked."
            : "Their resolutions stay secret until the card is locked. Then it gets shuffled and shows up here."}
        </p>
      </div>
    </div>
  );
}
