import { and, asc, eq, inArray, isNotNull, isNull, lt, ne } from "drizzle-orm";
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

/** The address was refused for good, so trying again won't help. */
const refused = (err: unknown) => {
  const e = err as { responseCode?: number; command?: string };
  return (e?.responseCode ?? 0) >= 500 && e?.command === "RCPT TO";
};

/**
 * Send the news about every tick whose undo time has passed. Safe to run at any moment, twice, or
 * after a crash: `mail_log` records each person before their email leaves. Throws if some emails
 * didn't get out, so the queue tries again; only those people are tried again.
 */
export async function sendTickEmails(ctx: Ctx): Promise<number> {
  const now = ctx.now().getTime();
  await ctx.db
    .update(events)
    .set({ emailStatus: "none" })
    .where(and(eq(events.emailStatus, "pending"), lt(events.emailDueAt, new Date(now - TOO_OLD))));

  const byOwner = Map.groupBy(await queued(ctx), (q) => q.owner.id);
  let sent = 0;
  let failed = 0;
  for (const [ownerId, ticks] of byOwner) {
    const due = ticks.filter((t) => (t.dueAt?.getTime() ?? 0) <= now);
    const waiting = ticks.filter((t) => !due.includes(t));
    if (!due.length) continue;
    // Still ticking: the next one brings its own wake-up, and everything goes out together then.
    const longest = now - Math.min(...due.map((t) => t.dueAt?.getTime() ?? now));
    if (waiting.length && longest < MAX_WAIT) continue;

    const news = due.filter((t) => t.completedAt && !t.removedAt);
    const result = await tellAbout(ctx, news, ownerId, new Set(waiting.map((t) => t.resolutionId)));
    sent += result.sent;
    failed += result.failed;
    if (!result.failed) {
      await ctx.db
        .update(events)
        .set({ emailStatus: "sent" })
        .where(and(inArray(events.id, due.map((t) => t.id)), eq(events.emailStatus, "pending")));
    }
  }
  if (failed) throw new Error(`${plural(failed, "tick email")} could not be sent`);
  return sent;
}

/** One person's finished resolutions, told to everyone they share those groups with. */
async function tellAbout(ctx: Ctx, news: Queued[], ownerId: string, notYet: Set<string>) {
  let sent = 0;
  let failed = 0;
  const people = Map.groupBy(await audience(ctx, [...new Set(news.map((n) => n.groupId))], ownerId), (a) => a.user.id);
  const pictures = new Map<string, Awaited<ReturnType<typeof boardNow>>>();
  for (const memberOf of people.values()) {
    const { user } = memberOf[0];
    const mine = new Set(memberOf.map((a) => a.groupId));
    // The same words ticked in two groups are one piece of news for someone who's in both.
    const heard = new Set<string>();
    for (const inGroup of Map.groupBy(news.filter((n) => mine.has(n.groupId)), (n) => n.groupId).values()) {
      // Once a day at most for one square, however often it's ticked and taken back.
      const keyOf = (n: Queued) => `tick:${n.resolutionId}:${n.tickedAt.toISOString().slice(0, 10)}`;
      const claimed = await ctx.db
        .insert(mailLog)
        .values([...new Set(inGroup.map(keyOf))].map((key) => ({ userId: user.id, key, createdAt: ctx.now() })))
        .onConflictDoNothing()
        .returning({ key: mailLog.key });
      const keys = new Set(claimed.map((c) => c.key));
      const fresh = inGroup.filter((n, i) => keys.has(keyOf(n)) && inGroup.findIndex((o) => o.resolutionId === n.resolutionId) === i && !heard.has(sameKey(n.text)));
      for (const n of inGroup) heard.add(sameKey(n.text));
      if (!fresh.length) continue;
      const boardId = fresh[0].boardId;
      if (!pictures.has(boardId)) pictures.set(boardId, await boardNow(ctx, boardId, notYet));
      try {
        await sendOne(ctx, user, fresh, pictures.get(boardId)!);
        sent++;
      } catch (err) {
        console.error(`tick email to user ${user.id} failed`, err instanceof Error ? err.message : err);
        if (refused(err)) continue;
        failed++;
        await ctx.db.delete(mailLog).where(and(eq(mailLog.userId, user.id), inArray(mailLog.key, [...keys])));
      }
    }
  }
  return { sent, failed };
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
    "notice",
  );
}
