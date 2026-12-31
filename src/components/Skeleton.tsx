"use client";
import { usePathname } from "next/navigation";

/** Grey placeholder in the shape of the page that's loading. */
export function Skeleton() {
  const board = /^\/g\/[^/]+(\/m\/[^/]+)?$/.test(usePathname());
  return (
    <main className="page skeleton" aria-busy="true">
      <span className="sr-only" role="status">Loading…</span>
      <i style={{ width: "9rem", height: "0.875rem" }} />
      <i style={{ width: "15rem", height: "2.25rem" }} />
      {board ? (
        <div className="board-layout">
          <div className="board-main">
            <i style={{ height: "0.625rem" }} />
            <div className="grid">{Array.from({ length: 25 }, (_, n) => <i key={n} className="tile" />)}</div>
          </div>
          <div className="board-side"><i style={{ height: "6rem" }} /><i style={{ height: "9rem" }} /></div>
        </div>
      ) : (
        <div className="stack"><i style={{ height: "7rem" }} /><i style={{ height: "7rem" }} /><i style={{ height: "7rem" }} /></div>
      )}
    </main>
  );
}
