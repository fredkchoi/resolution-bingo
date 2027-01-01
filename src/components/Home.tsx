"use client";
import Link from "next/link";
import { fmtDue, useApi, type GroupView, type Me } from "@/lib/client";
import { CENTER, closestLines, completedLines } from "@/lib/lines";
import { themeColor } from "@/lib/themes";
import { sameKey } from "@/lib/words";
import { Avatar } from "./Icon";
import { Skeleton } from "./Skeleton";

type Member = GroupView["members"][number];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** "Anthea", "Anthea and Mom", "4 others". */
const names = (people: Member[]) => (people.length > 2 ? `${people.length} others` : people.map((p) => p.name).join(" and "));
function ago(iso: string): string {
  const mins = Math.max(0, (Date.now() - Date.parse(iso)) / 60_000);
  const fmt = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });
  if (mins < 1) return "just now";
  if (mins < 60) return fmt.format(-Math.floor(mins), "minute");
  if (mins < 24 * 60) return fmt.format(-Math.floor(mins / 60), "hour");
  const days = Math.floor(mins / 60 / 24);
  if (days < 7) return fmt.format(-days, "day");
  return days < 30 ? fmt.format(-Math.floor(days / 7), "week") : fmt.format(-Math.floor(days / 30), "month");
}

/** One group: your card as it stands, what's next, and who you're playing with. */
function GroupCard({ view }: { view: GroupView }) {
  const me = view.members.find((m) => m.membershipId === view.myMembershipId);
  const others = view.members.filter((m) => m !== me);
  const board = me?.board ?? null;
  const locked = board?.status === "locked";
  const entered = board?.entered ?? 0;
  const color = themeColor(board?.theme);
  const squares = board?.squares ?? [];
  const ticked = new Set(squares.filter((s) => s.completedAt && s.position !== null).map((s) => s.position as number));
  const bingos = completedLines(ticked).length;
  const next = locked && ticked.size < 24 ? closestLines(ticked)[0] : undefined;
  const deadline = view.myDeadline;
  const late = Boolean(!locked && deadline && new Date(deadline) <= new Date());
  const status = !locked ? (entered ? `${entered} of 24 written` : "Your card is empty") : ticked.size === 24 ? "Full card! All 24 done" : `${ticked.size} of 24 · ${plural(bingos, "bingo")}`;
  const hint = locked
    ? next && (next.missing.length === 1 ? `${next.name} needs one more: ${squares.find((s) => s.position === next.missing[0])?.text ?? ""}` : `${next.name} is closest, with ${next.missing.length} to go.`)
    : late
      ? "The due date has passed. Ask for more time to lock it."
      : entered === 24
      ? "All written. Lock it to start your game."
      : deadline
        ? `Due ${fmtDue(deadline)}.`
        : "Lock it when it\u2019s ready to start your game.";
  const go = !locked ? (late ? "Open my card" : entered === 24 ? "Lock my card" : entered ? "Keep writing" : "Start writing") : ticked.size === 24 ? "See my finished board" : "Open my board";
  return (
    <Link href={`/g/${view.group.id}`} className="card home-card">
      <span className="top">
        <span className="mini" aria-hidden="true">
          {Array.from({ length: 25 }, (_, p) => {
            const written = !locked && (p < CENTER ? p < entered : p - 1 < entered);
            return <i key={p} style={{ background: p === CENTER ? "var(--gold)" : ticked.has(p) ? color : written ? `color-mix(in srgb, ${color} 24%, #fff)` : undefined }} />;
          })}
        </span>
        <span className="stack grow" style={{ gap: "0.375rem", minWidth: 0 }}>
          <span className="eyebrow">{view.season.year}{view.myRole === "admin" && " · you run it"}</span>
          <h2>{view.group.name}</h2>
          <strong>{status}</strong>
          {hint && <span className="muted hint">{hint}</span>}
        </span>
      </span>
      <span className="foot">
        {others.length ? (
          <span className="row with">
            <span className="stackup">{others.slice(0, 3).map((m) => <Avatar key={m.membershipId} name={m.name} color={themeColor(m.board?.theme)} small />)}</span>
            <span className="muted names">with {names(others)}</span>
          </span>
        ) : (
          <span className="muted names">Just you so far</span>
        )}
        <span className="go">
          {go}
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
        </span>
      </span>
    </Link>
  );
}

/** The newest ticks across all your groups. The same resolution in two groups shows once. */
function Latest({ groups, userId }: { groups: GroupView[]; userId: string }) {
  const seen = new Set<string>();
  const ticks = groups
    .flatMap((g) => g.members.flatMap((m) => (m.board?.squares ?? []).filter((s) => s.completedAt).map((s) => ({ m, group: g.group.name, text: s.text, at: s.completedAt! }))))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .filter((t) => {
      const key = `${t.m.userId} ${sameKey(t.text)}`;
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, 6);
  return (
    <section className="card latest">
      <h2 style={{ fontSize: "1.375rem" }}>Latest</h2>
      {ticks.length === 0 ? (
        <p className="muted" style={{ marginTop: "0.5rem", lineHeight: 1.45 }}>When someone ticks off a resolution, it shows up here.</p>
      ) : (
        <ul>
          {ticks.map((t) => (
            <li key={`${t.m.membershipId} ${t.text}`}>
              <Avatar name={t.m.name} color={themeColor(t.m.board?.theme)} small />
              <span>
                <strong>{t.m.userId === userId ? "You" : t.m.name}</strong> ticked off &ldquo;{t.text}&rdquo;
                <small>{t.group} · {ago(t.at)}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Signed in and playing in several groups: every card at a glance, and what everyone's been up to. */
export function Home({ me }: { me: Me }) {
  const { data, error } = useApi<{ groups: GroupView[] }>("/api/home");
  if (error && !data) return <main className="page narrow"><p className="error">{error.message}</p></main>;
  if (!data) return <Skeleton />;
  const mine = data.groups.map((g) => g.members.find((m) => m.membershipId === g.myMembershipId)?.board);
  const locked = mine.filter((b) => b?.status === "locked");
  const done = locked.reduce((n, b) => n + (b?.done ?? 0), 0);
  const writing = mine.length - locked.length;
  const summary = [
    locked.length ? `${done} of ${locked.length * 24} resolutions done` : null,
    writing ? `${plural(writing, "card")} still to finish writing` : null,
  ].filter(Boolean);
  return (
    <main className="page">
      <div className="stack" style={{ gap: "0.375rem" }}>
        <h1>Hi {me.user.name.trim().split(/\s+/)[0]}</h1>
        <p style={{ fontSize: "1.0625rem", color: "var(--soft)" }}>{summary.join(" · ")}</p>
      </div>
      <div className="group-layout">
        <div className="home-cards">{data.groups.map((g) => <GroupCard key={g.group.id} view={g} />)}</div>
        <Latest groups={data.groups} userId={me.user.id} />
      </div>
    </main>
  );
}
