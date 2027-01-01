"use client";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useState, useSyncExternalStore } from "react";

type BoardStatus = "draft" | "locked";
const STORE = "rb-boards";
const noop = () => () => {};
function remembered(): Record<string, BoardStatus> {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    return all && typeof all === "object" && !Array.isArray(all) ? all : {};
  } catch {
    return {};
  }
}
const asStatus = (v: unknown): BoardStatus | null => (v === "locked" || v === "draft" ? v : null);
/** Note whether your board in a group is still being written, so its loading screen has the right shape next time. */
export function rememberBoard(groupId: string, status: BoardStatus) {
  try {
    const all = remembered();
    if (all[groupId] !== status) localStorage.setItem(STORE, JSON.stringify({ ...all, [groupId]: status }));
  } catch {
    // Storage can be switched off; the plain loading screen is fine.
  }
}

/** Groups whose boards this browser has opened: a sign that whoever's here is signed in. */
export function useKnownGroups(): string[] {
  const raw = useSyncExternalStore(noop, () => Object.keys(remembered()).join(" "), () => "");
  return raw ? raw.split(" ") : [];
}
/** Drop groups this person is no longer in, so they don't count toward what's loading. */
export function keepBoards(groupIds: string[]) {
  try {
    const all = remembered();
    const kept = Object.entries(all).filter(([id]) => groupIds.includes(id));
    if (kept.length !== Object.keys(all).length) localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Only the loading screen's shape depends on this.
  }
}
export function forgetBoards() {
  try {
    localStorage.removeItem(STORE);
  } catch {
    // Nothing stored, then.
  }
}

const Bar = ({ w, h }: { w?: string; h: string }) => <i style={{ width: w, height: h }} />;

/** A locked board: progress bar, 25 squares and the side cards. */
const Grid = () => (
  <>
    <Bar w="9rem" h="0.875rem" />
    <Bar w="15rem" h="2.25rem" />
    <div className="board-layout">
      <div className="board-main">
        <Bar h="0.625rem" />
        <div className="grid">{Array.from({ length: 25 }, (_, n) => <i key={n} className="tile" />)}</div>
      </div>
      <div className="board-side"><Bar h="6rem" /><Bar h="9rem" /></div>
    </div>
  </>
);
/** A board still being written: easy, medium and hard, then eight lines. */
const Lines = () => (
  <>
    <Bar w="3rem" h="0.875rem" />
    <Bar w="17rem" h="2.25rem" />
    <Bar h="4.5rem" />
    <Bar h="4.25rem" />
    <div className="tabs">{[0, 1, 2].map((n) => <Bar key={n} h="3.5rem" />)}</div>
    <Bar w="75%" h="1rem" />
    <div className="stack">
      {Array.from({ length: 8 }, (_, n) => (
        <div key={n} className="stack" style={{ gap: "0.375rem" }}><Bar w="4rem" h="0.875rem" /><Bar h="3rem" /></div>
      ))}
    </div>
  </>
);
const Cards = ({ h, home }: { h: string; home?: boolean }) => (
  <>
    <Bar w="9rem" h="0.875rem" />
    <Bar w="13rem" h="2.25rem" />
    <div className="group-layout">
      <div className={home ? "home-cards" : "group-boards"}>{[0, 1, 2, 3].slice(0, home ? 2 : 4).map((n) => <Bar key={n} h={h} />)}</div>
      <div className={home ? "latest" : "card"} style={home ? undefined : { border: 0, padding: 0 }}><Bar h="16rem" /></div>
    </div>
  </>
);
const Blocks = () => (
  <>
    <Bar w="13rem" h="2.25rem" />
    <div className="stack">{[0, 1, 2].map((n) => <Bar key={n} h="7rem" />)}</div>
  </>
);

const SHAPES = { grid: Grid, lines: Lines, group: () => <Cards h="8.5rem" />, home: () => <Cards h="14rem" home />, blocks: Blocks };
type Shape = keyof typeof SHAPES;
/** Until the app starts there's no telling which of these is coming, so the page holds all four and FIRST_LOAD picks. */
const FIRST: Shape[] = ["grid", "lines", "home", "blocks"];

/** One placeholder often takes over from another. Only the first of a run fades in; the rest would blink. */
let started = false;
let showing = 0;
let gone = 0;

/** Grey placeholder in the shape of the page that's loading. `groupId` when it's about to be that group's board. */
export function Skeleton({ groupId }: { groupId?: string }) {
  const path = usePathname();
  const mine = groupId ?? path.match(/^\/g\/([^/]+)$/)?.[1];
  const many = useKnownGroups().length > 1;
  const status = useSyncExternalStore(noop, () => (mine ? asStatus(remembered()[mine]) : null), () => null);
  const first = useSyncExternalStore(noop, () => false, () => true);
  const fixed: Shape | null = /^\/g\/[^/]+\/m\//.test(path) ? "grid" : /^\/g\/[^/]+\/./.test(path) ? "group" : path === "/" || mine ? null : "blocks";
  const now: Shape = fixed ?? (mine ? (status === "locked" ? "grid" : status === "draft" ? "lines" : "blocks") : many ? "home" : "blocks");
  const [still] = useState(() => !started || showing > 0 || Date.now() - gone < 300);
  useLayoutEffect(() => {
    started = true;
    showing++;
    return () => {
      showing--;
      gone = Date.now();
    };
  }, []);
  const shapes = first && !fixed ? FIRST : [now];
  return shapes.map((shape) => {
    const Body = SHAPES[shape];
    return (
      <main key={shape} className={`page skeleton${shape === "lines" ? " narrow" : ""}${still ? "" : " fade"}`} data-shape-of={shapes.length > 1 ? shape : undefined} aria-busy="true">
        <span className="sr-only" role="status">Loading…</span>
        <Body />
      </main>
    );
  });
}
