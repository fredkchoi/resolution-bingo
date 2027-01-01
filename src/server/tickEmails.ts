import { and, asc, count, countDistinct, eq, gt, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import { boards, events, groups, mailLog, memberships, resolutions, seasons, users } from "@/db/schema";
import { completedLines } from "@/lib/lines";
import { themeColor } from "@/lib/themes";
import { sameKey } from "@/lib/words";
import { mailWithLink, type User } from "./auth";
import type { Ctx } from "./context";
import { nameForEmail, oneLine, type BoardPicture } from "./emailTemplate";
import { DAY } from "./tokens";

/** While someone keeps ticking, their news waits so it can go out as one email, but never longer than this. */
const MAX_WAIT = 20 * 60 * 1000;
/** News older than this (say, after email was broken for days) isn't sent at all. */
const TOO_OLD = DAY;
/** A note in `mail_log` whose email hasn't gone out by now belongs to a run that was cut short. */
const CUT_SHORT = 5 * 60 * 1000;
/** News emails in any 24 hours. Gmail stops at about 500, and sign-in links need some of those. */
const DAILY_LIMIT = 300;

/** One square is news once a day at most, however often it's ticked and taken back. */
const tickKey = (resolutionId: string, tickedAt: Date) => `tick:${resolutionId}:${tickedAt.toISOString().slice(0, 10)}`;
/** Has anyone been told about these ticks, or is someone being told right now? */
export async function alreadyTold(ctx: Ctx, ticks: { resolutionId: string; tickedAt: Date }[]): Promise<boolean> {
  if (!ticks.length) return false;
  return (await ctx.db.select({ id: mailLog.id }).from(mailLog).where(inArray(mailLog.key, ticks.map((t) => tickKey(t.resolutionId, t.tickedAt)))).limit(1)).length > 0;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Their name if it's safe to put in an email; see nameForEmail. */
const called = (user: { name: string; nameIsPlaceholder: boolean }) => (user.nameIsPlaceholder ? null : nameForEmail(user.name)) ?? "Someone";

/**
 * People in these groups who'd get an email about this person's ticks. Only confirmed addresses, so a
 * mistyped one never sends a group's news to a stranger.
 */
async function audience(ctx: Ctx, groupIds: string[], ownerId: string) {
  if (!groupIds.length) return [];
  return ctx.db
    .select({ groupId: memberships.groupId, user: users })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        inArray(memberships.groupId, groupIds),
        isNull(memberships.removedAt),
        ne(users.id, ownerId),
        eq(users.emailOnTicks, true),
        isNotNull(users.emailConfirmedAt),
      ),
    )
    .orderBy(asc(users.createdAt), asc(users.id));
}

/** Will anyone hear about a tick on these boards? */
export async function anyoneToTell(ctx: Ctx, boardIds: string[], ownerId: string): Promise<boolean> {
  const rows = await ctx.db.select({ groupId: seasons.groupId }).from(boards).innerJoin(seasons, eq(seasons.id, boards.seasonId)).where(inArray(boards.id, boardIds));
  return (await audience(ctx, rows.map((r) => r.groupId), ownerId)).length > 0;
}

async function queued(ctx: Ctx) {
  return ctx.db
    .select({
      id: events.id,
      dueAt: events.emailDueAt,
      tickedAt: events.createdAt,
      resolutionId: resolutions.id,
      text: resolutions.text,
      position: resolutions.position,
      completedAt: resolutions.completedAt,
      boardId: boards.id,
      theme: boards.theme,
      membershipId: memberships.id,
      removedAt: memberships.removedAt,
      groupId: groups.id,
      groupName: groups.name,
      owner: users,
    })
    .from(events)
    .innerJoin(resolutions, eq(resolutions.id, events.resolutionId))
    .innerJoin(boards, eq(boards.id, resolutions.boardId))
    .innerJoin(memberships, eq(memberships.id, boards.membershipId))
    .innerJoin(groups, eq(groups.id, memberships.groupId))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(events.type, "tick"), eq(events.emailStatus, "pending")))
    .orderBy(asc(groups.name), asc(groups.id), asc(events.createdAt), asc(resolutions.id));
}
type Queued = Awaited<ReturnType<typeof queued>>[number];

type Tally = { sent: number; failed: number; busy: boolean; left: number };

/** The address was refused for good, so trying again won't help. */
const refused = (err: unknown) => {
  const e = err as { responseCode?: number; command?: string };
  return (e?.responseCode ?? 0) >= 500 && e?.command === "RCPT TO";
};

/**
 * Send the news about every tick whose undo time has passed. Safe to run at any moment, twice at once, or
 * after a crash: `mail_log` notes each person before their email leaves, and again once it has. Throws if
 * some emails didn't get out, or another run may have stopped halfway, so the queue tries again; only
 * those people are tried again.
 */
export async function sendTickEmails(ctx: Ctx): Promise<number> {
  const now = ctx.now().getTime();
  await ctx.db
    .update(events)
    .set({ emailStatus: "none" })
    .where(and(eq(events.emailStatus, "pending"), lt(events.emailDueAt, new Date(now - TOO_OLD))));
  // One email about many squares has many notes, all marked as sent at the same instant.
  const [{ today }] = await ctx.db.select({ today: countDistinct(sql`(${mailLog.userId}, ${mailLog.sentAt})`) }).from(mailLog).where(gt(mailLog.sentAt, new Date(now - DAY)));
  const tally: Tally = { sent: 0, failed: 0, busy: false, left: DAILY_LIMIT - today };

  for (const [ownerId, ticks] of Map.groupBy(await queued(ctx), (q) => q.owner.id)) {
    const due = ticks.filter((t) => (t.dueAt?.getTime() ?? 0) <= now);
    const waiting = ticks.filter((t) => !due.includes(t));
    if (!due.length) continue;
    // Still ticking: the next one brings its own wake-up, and everything goes out together then.
    const longest = now - Math.min(...due.map((t) => t.dueAt?.getTime() ?? now));
    if (waiting.length && longest < MAX_WAIT) continue;

    const news = due.filter((t) => t.completedAt && !t.removedAt);
    if (await tellAbout(ctx, news, ownerId, new Set(waiting.map((t) => t.resolutionId)), tally)) {
      await ctx.db
        .update(events)
        .set({ emailStatus: "sent" })
        .where(and(inArray(events.id, due.map((t) => t.id)), eq(events.emailStatus, "pending")));
    }
  }
  if (tally.left <= 0) console.warn("tick emails: reached the daily limit; the rest wait for the next run");
  if (tally.failed) throw new Error(`${plural(tally.failed, "tick email")} could not be sent`);
  if (tally.busy) throw new Error("another run was still sending tick emails, or stopped halfway; checking again soon");
  return tally.sent;
}

/**
 * One person's finished resolutions, told to everyone they share those groups with. True once nobody is
 * left to tell: not if an email failed, the day's limit was reached, or another run is still at it.
 */
async function tellAbout(ctx: Ctx, news: Queued[], ownerId: string, notYet: Set<string>, tally: Tally): Promise<boolean> {
  let finished = true;
  const people = Map.groupBy(await audience(ctx, [...new Set(news.map((n) => n.groupId))], ownerId), (a) => a.user.id);
  const pictures = new Map<string, Set<number>>();
  for (const memberOf of people.values()) {
    const { user } = memberOf[0];
    const mine = new Set(memberOf.map((a) => a.groupId));
    // The same words ticked in two groups are one piece of news for someone who's in both.
    const heard = new Set<string>();
    for (const inGroup of Map.groupBy(news.filter((n) => mine.has(n.groupId)), (n) => n.groupId).values()) {
      if (tally.left <= 0) return false;
      const now = ctx.now();
      const keyOf = (n: Queued) => tickKey(n.resolutionId, n.tickedAt);
      const wanted = [...new Set(inGroup.map(keyOf))];
      // Takes the note if nobody has it, or if whoever had it never got as far as sending.
      const claimed = await ctx.db
        .insert(mailLog)
        .values(wanted.map((key) => ({ userId: user.id, key, createdAt: now })))
        .onConflictDoUpdate({ target: [mailLog.userId, mailLog.key], set: { createdAt: now }, setWhere: and(isNull(mailLog.sentAt), lt(mailLog.createdAt, new Date(now.getTime() - CUT_SHORT))) })
        .returning({ key: mailLog.key });
      const keys = claimed.map((c) => c.key);
      if (keys.length < wanted.length) {
        // Only a note that says "sent" counts. One that's gone belonged to a run whose email just failed.
        const others = wanted.filter((k) => !keys.includes(k));
        const [{ told }] = await ctx.db.select({ told: count() }).from(mailLog).where(and(eq(mailLog.userId, user.id), inArray(mailLog.key, others), isNotNull(mailLog.sentAt)));
        if (told < others.length) {
          finished = false;
          tally.busy = true;
        }
      }
      if (!keys.length) {
        for (const n of inGroup) heard.add(sameKey(n.text));
        continue;
      }
      const ours = and(eq(mailLog.userId, user.id), inArray(mailLog.key, keys));
      const fresh = inGroup.filter((n, i) => keys.includes(keyOf(n)) && inGroup.findIndex((o) => o.resolutionId === n.resolutionId) === i && !heard.has(sameKey(n.text)));
      for (const n of inGroup) heard.add(sameKey(n.text));
      try {
        if (fresh.length) {
          const { boardId } = fresh[0];
          if (!pictures.has(boardId)) pictures.set(boardId, await boardNow(ctx, boardId, notYet));
          tally.left--;
          await sendOne(ctx, user, fresh, pictures.get(boardId)!);
          tally.sent++;
        }
      } catch (err) {
        console.error(`tick email to user ${user.id} failed`, err instanceof Error ? err.message : err);
        if (!refused(err)) {
          tally.failed++;
          finished = false;
          await ctx.db.delete(mailLog).where(ours);
          continue;
        }
      }
      await ctx.db.update(mailLog).set({ sentAt: ctx.now() }).where(ours);
    }
  }
  return finished;
}

/** Ticked squares on a board, leaving out those that can still be undone without anyone hearing. */
async function boardNow(ctx: Ctx, boardId: string, notYet: Set<string>) {
  const all = await ctx.db.select({ id: resolutions.id, position: resolutions.position, completedAt: resolutions.completedAt }).from(resolutions).where(eq(resolutions.boardId, boardId));
  return new Set(all.filter((r) => r.completedAt && r.position !== null && !notYet.has(r.id)).map((r) => r.position as number));
}

async function sendOne(ctx: Ctx, user: User, news: Queued[], ticked: Set<number>) {
  const { owner, groupName, groupId, membershipId, theme } = news[0];
  const name = called(owner);
  const group = oneLine(groupName, 60);
  const fresh = new Set(news.map((n) => n.position).filter((p) => p !== null));
  const before = new Set([...ticked].filter((p) => !fresh.has(p)));
  const bingos = completedLines(ticked).length;
  const newBingos = bingos - completedLines(before).length;
  const full = ticked.size === 24;
  const first = `\u201C${oneLine(news[0].text, 70)}\u201D`;
  const did = `${name} ticked off ${news.length === 1 ? first : plural(news.length, "resolution")}`;
  const score = `${ticked.size} of 24${bingos ? ` \u00B7 ${plural(bingos, "bingo")}` : ""}`;
  const picture: BoardPicture = { color: themeColor(theme), ticked, fresh, caption: `${group} \u00B7 ${score}` };

  await mailWithLink(
    ctx,
    user,
    full ? `${name} finished the whole card!` : newBingos > 0 ? `Bingo! ${did}` : did,
    (link) => ({
      preview: full ? "All 24 resolutions, every line a bingo." : `${group}: ${score}.`,
      heading: full ? `${name} did all 24!` : newBingos > 1 ? `${newBingos} bingos for ${name}!` : newBingos === 1 ? `Bingo for ${name}!` : `${name} ticked ${news.length === 1 ? "one" : news.length} off`,
      paragraphs: full ? ["Every resolution is done, and every single line is a bingo. What a year."] : [],
      list: news.map((n) => oneLine(n.text, 200)),
      board: picture,
      button: { label: "See the board", url: `${link}&to=/g/${groupId}/m/${membershipId}` },
      footnote: `You're getting this because you're both in ${group}. The link signs you in, so please don't forward this email.`,
      footerLink: { label: "Stop these emails", url: `${link}&to=/me` },
    }),
    { kind: "notice" },
  );
}
