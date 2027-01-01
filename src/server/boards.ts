import { and, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { boards, events, groups, memberships, resolutions, seasons } from "@/db/schema";
import { assignPositions, completedLines, PER_DIFFICULTY, type Difficulty } from "@/lib/shuffle";
import type { Viewer } from "./auth";
import { AppError, type Ctx } from "./context";
import { ICON_KEYS } from "@/lib/icons";
import { LOG, mayReplace } from "@/lib/draft";
import { THEME_COLORS } from "@/lib/themes";
import { sameKey } from "@/lib/words";
import { currentSeason, getMembership } from "./groups";
import { fallbackLabel } from "./labels";
import { alreadyTold, anyoneToTell } from "./tickEmails";
import { TICK_EMAIL_DELAY } from "./tokens";

const isTheme = (theme: string) => Object.hasOwn(THEME_COLORS, theme);
const MAX_TEXT = 140;

export type DraftItem = { text: string; difficulty: Difficulty };

async function requireMembership(ctx: Ctx, viewer: Viewer, groupId: string) {
  const m = await getMembership(ctx, viewer.user.id, groupId);
  if (!m) throw new AppError(403, "forbidden", "You are not in this group.");
  return m;
}

/** The viewer's board for the group's current season, created as an empty draft on first visit. */
export async function getMyBoard(ctx: Ctx, viewer: Viewer, groupId: string) {
  const m = await requireMembership(ctx, viewer, groupId);
  const season = await currentSeason(ctx, groupId);
  await ctx.db
    .insert(boards)
    .values({ seasonId: season.id, membershipId: m.id })
    .onConflictDoNothing();
  const [board] = await ctx.db
    .select()
    .from(boards)
    .where(and(eq(boards.seasonId, season.id), eq(boards.membershipId, m.id)));
  const items = await ctx.db.select().from(resolutions).where(eq(resolutions.boardId, board.id));
  return { board, season, resolutions: items };
}

/** The viewer's own resolutions on their other groups' boards for the same year. */
export async function myOtherBoards(ctx: Ctx, viewer: Viewer, groupId: string) {
  await requireMembership(ctx, viewer, groupId);
  const season = await currentSeason(ctx, groupId);
  const rows = await ctx.db
    .select({ groupId: groups.id, name: groups.name, text: resolutions.text, difficulty: resolutions.difficulty, completedAt: resolutions.completedAt })
    .from(resolutions)
    .innerJoin(boards, eq(boards.id, resolutions.boardId))
    .innerJoin(seasons, eq(seasons.id, boards.seasonId))
    .innerJoin(groups, eq(groups.id, seasons.groupId))
    .innerJoin(memberships, eq(memberships.id, boards.membershipId))
    .where(and(eq(memberships.userId, viewer.user.id), isNull(memberships.removedAt), eq(seasons.year, season.year), ne(groups.id, groupId)))
    .orderBy(groups.name, groups.id, resolutions.difficulty, resolutions.createdAt, resolutions.id);
  const out: { groupId: string; name: string; items: { text: string; difficulty: Difficulty; done: boolean }[] }[] = [];
  for (const r of rows) {
    if (out.at(-1)?.groupId !== r.groupId) out.push({ groupId: r.groupId, name: r.name, items: [] });
    out.at(-1)!.items.push({ text: r.text, difficulty: r.difficulty, done: Boolean(r.completedAt) });
  }
  return out;
}

/** Replace the draft's resolutions and theme. Partial lists are fine; the draft autosaves. */
export async function saveDraft(
  ctx: Ctx,
  viewer: Viewer,
  groupId: string,
  input: { items: DraftItem[]; theme?: string; boardId?: string; save?: string; base?: number; sent?: string[] },
) {
  const { board } = await getMyBoard(ctx, viewer, groupId);
  // A tab left open after someone else signed in would otherwise save one person's draft onto another's board.
  if (input.boardId && input.boardId !== board.id) {
    throw new AppError(409, "other_board", "Someone else is signed in on this browser now. Reload the page to continue.");
  }
  if (input.theme && !isTheme(input.theme)) {
    throw new AppError(400, "bad_theme", "Unknown color theme.");
  }
  const items = input.items
    .map((i) => ({ text: i.text.trim().slice(0, MAX_TEXT), difficulty: i.difficulty }))
    .filter((i) => i.text);
  for (const d of ["easy", "medium", "hard"] as const) {
    if (items.filter((i) => i.difficulty === d).length > PER_DIFFICULTY) {
      throw new AppError(400, "too_many", `At most ${PER_DIFFICULTY} ${d} resolutions.`);
    }
  }
  await ctx.db.transaction(async (tx) => {
    // Row lock: an autosave can never interleave with a lock of the same board.
    const [fresh] = await tx.select().from(boards).where(eq(boards.id, board.id)).for("update");
    if (!fresh) throw new AppError(404, "not_found", "This group was deleted.");
    if (fresh.status !== "draft") {
      throw new AppError(409, "locked", "This board is locked. Only wording can change now.");
    }
    // A save replaces the whole draft, so it must build on what's there now.
    if (input.base !== undefined && !mayReplace({ seq: fresh.draftSeq, log: fresh.draftLog }, input.base, input.sent ?? [])) {
      throw new AppError(409, "changed", "This card was changed on another device.");
    }
    await tx.delete(resolutions).where(eq(resolutions.boardId, board.id));
    if (items.length) {
      await tx.insert(resolutions).values(items.map((i) => ({ ...i, boardId: board.id })));
    }
    await tx
      .update(boards)
      .set({ draftSeq: fresh.draftSeq + 1, draftLog: [...fresh.draftLog, input.save ?? "?"].slice(-LOG), ...(input.theme ? { theme: input.theme } : {}) })
      .where(eq(boards.id, board.id));
  });
  return getMyBoard(ctx, viewer, groupId);
}

/** Board color is cosmetic, so it can change at any time, locked or not. */
export async function setTheme(ctx: Ctx, viewer: Viewer, groupId: string, theme: string) {
  if (!isTheme(theme)) throw new AppError(400, "bad_theme", "Unknown color theme.");
  const { board } = await getMyBoard(ctx, viewer, groupId);
  await ctx.db.update(boards).set({ theme }).where(eq(boards.id, board.id));
}

/**
 * Shuffle and lock. Needs all 24 resolutions and must be before the deadline (or an extension), if there is one.
 * `seq` is the save the person has on screen: what gets locked is never something they haven't seen.
 */
export async function lockBoard(ctx: Ctx, viewer: Viewer, groupId: string, seq?: number) {
  const { board: mine, season } = await getMyBoard(ctx, viewer, groupId);
  await ctx.db.transaction(async (tx) => {
    // Everything is checked and written under a row lock on the board.
    const [board] = await tx.select().from(boards).where(eq(boards.id, mine.id)).for("update");
    if (!board) throw new AppError(404, "not_found", "This group was deleted.");
    if (board.status !== "draft") throw new AppError(409, "locked", "This board is already locked.");
    // A personal extension can only ever add time.
    const deadline =
      season.deadline && board.deadlineOverride && board.deadlineOverride > season.deadline
        ? board.deadlineOverride
        : season.deadline;
    if (deadline && ctx.now() > deadline && !viewer.actor.isSiteAdmin) {
      throw new AppError(403, "past_deadline", "The deadline has passed. Ask your group admin for more time.");
    }
    const items = await tx.select().from(resolutions).where(eq(resolutions.boardId, board.id));
    if (seq !== undefined && seq !== board.draftSeq) throw new AppError(409, "changed", "This card was changed on another device.");
    for (const d of ["easy", "medium", "hard"] as const) {
      const n = items.filter((i) => i.difficulty === d).length;
      if (n !== PER_DIFFICULTY) {
        throw new AppError(400, "incomplete", `You need ${PER_DIFFICULTY} ${d} resolutions; you have ${n}.`);
      }
    }
    const positions = assignPositions(items.map((i) => ({ id: i.id, difficulty: i.difficulty })));
    await tx
      .update(boards)
      .set({ status: "locked", lockedAt: ctx.now() })
      .where(eq(boards.id, board.id));
    for (const [id, position] of positions) {
      await tx.update(resolutions).set({ position }).where(eq(resolutions.id, id));
    }
    await tx.insert(events).values({ boardId: board.id, type: "lock", actorUserId: viewer.actor.id });
  });
  await labelBoard(ctx, mine.id);
  return getMyBoard(ctx, viewer, groupId);
}

/** A short label and an icon for each text, from Claude. Gaps are filled with the no-AI version; throws if there's no answer at all. */
async function askForLabels(ctx: Ctx, texts: string[]) {
  const labels = await ctx.labelSquares(texts);
  if (labels.length !== texts.length) throw new Error("label count mismatch");
  return labels.map((l, i) => {
    const fallback = fallbackLabel(texts[i]);
    return {
      shortLabel: l.shortLabel.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 24) || fallback.shortLabel,
      iconKey: ICON_KEYS.includes(l.iconKey) ? l.iconKey : fallback.iconKey,
    };
  });
}

/** The same, but never throws: any failure falls back to the no-AI version. */
async function labelsFor(ctx: Ctx, texts: string[]) {
  try {
    return await askForLabels(ctx, texts);
  } catch (err) {
    console.error("labelSquares failed; using fallback", err);
    return texts.map(fallbackLabel);
  }
}

/** Site admin: new labels and icons for someone's locked board. If Claude can't be reached, the board stays as it was. */
export async function relabelBoard(ctx: Ctx, viewer: Viewer, groupId: string, membershipId: string) {
  if (!viewer.actor.isSiteAdmin) throw new AppError(403, "forbidden", "Site admin only.");
  const season = await currentSeason(ctx, groupId);
  const [row] = await ctx.db
    .select({ board: boards })
    .from(boards)
    .innerJoin(memberships, eq(memberships.id, boards.membershipId))
    .where(and(eq(boards.seasonId, season.id), eq(boards.membershipId, membershipId), eq(memberships.groupId, groupId)));
  if (!row) throw new AppError(404, "not_found", "Board not found.");
  if (row.board.status !== "locked") throw new AppError(409, "not_locked", "Labels are written when the board is locked.");
  const items = await ctx.db.select().from(resolutions).where(eq(resolutions.boardId, row.board.id));
  const labels = await askForLabels(ctx, items.map((i) => i.text)).catch((err) => {
    console.error("relabelling failed", err);
    throw new AppError(502, "no_labels", "Couldn't get new labels just now. Nothing was changed; please try again.");
  });
  for (const [i, item] of items.entries()) {
    // Only if the wording is still what the label was written for.
    await ctx.db.update(resolutions).set(labels[i]).where(and(eq(resolutions.id, item.id), eq(resolutions.text, item.text)));
  }
}

async function labelBoard(ctx: Ctx, boardId: string) {
  const items = await ctx.db.select().from(resolutions).where(eq(resolutions.boardId, boardId));
  const labels = await labelsFor(ctx, items.map((i) => i.text));
  for (const [i, item] of items.entries()) {
    // Only if the wording is still what the label was written for.
    await ctx.db.update(resolutions).set(labels[i]).where(and(eq(resolutions.id, item.id), eq(resolutions.text, item.text)));
  }
}

/** Load a resolution and check the viewer owns its board (site admin may act for anyone). */
async function loadOwned(ctx: Ctx, viewer: Viewer, resolutionId: string) {
  const [row] = await ctx.db
    .select({
      resolution: resolutions,
      board: boards,
      ownerId: memberships.userId,
      removedAt: memberships.removedAt,
    })
    .from(resolutions)
    .innerJoin(boards, eq(boards.id, resolutions.boardId))
    .innerJoin(memberships, eq(memberships.id, boards.membershipId))
    .where(eq(resolutions.id, resolutionId));
  if (!row) throw new AppError(404, "not_found", "Resolution not found.");
  if (!viewer.actor.isSiteAdmin) {
    if (row.ownerId !== viewer.user.id) throw new AppError(403, "forbidden", "This is not your board.");
    if (row.removedAt) throw new AppError(403, "forbidden", "You are no longer in this group.");
  }
  return row;
}

/** The same resolution, word for word, on this person's other locked boards for the same year. */
async function sameElsewhere(ctx: Ctx, board: typeof boards.$inferSelect, ownerId: string, text: string) {
  const [season] = await ctx.db.select({ year: seasons.year }).from(seasons).where(eq(seasons.id, board.seasonId));
  const rows = await ctx.db
    .select({ id: resolutions.id, boardId: resolutions.boardId, text: resolutions.text, group: groups.name })
    .from(resolutions)
    .innerJoin(boards, eq(boards.id, resolutions.boardId))
    .innerJoin(seasons, eq(seasons.id, boards.seasonId))
    .innerJoin(groups, eq(groups.id, seasons.groupId))
    .innerJoin(memberships, eq(memberships.id, boards.membershipId))
    .where(and(eq(memberships.userId, ownerId), isNull(memberships.removedAt), eq(seasons.year, season.year), eq(boards.status, "locked"), ne(boards.id, board.id)))
    .orderBy(groups.name);
  return rows.filter((r) => sameKey(r.text) === sameKey(text));
}

/**
 * Tick or untick a square. A tick queues a group email for 10 minutes later;
 * unticking inside that window cancels it. Returns how many bingos the tick completed, and
 * whether it finished the whole card (asked afterwards, so ticks from two devices count together).
 * The same resolution on the person's other boards goes along; `also` names those groups.
 * `tells` is whether someone will get an email about this tick, or for an untick, whether one was stopped in time.
 */
export async function setDone(ctx: Ctx, viewer: Viewer, resolutionId: string, done: boolean) {
  const { resolution, board, ownerId } = await loadOwned(ctx, viewer, resolutionId);
  if (board.status !== "locked") throw new AppError(409, "not_locked", "Lock the board before ticking squares.");
  const now = ctx.now();
  const all = await ctx.db.select().from(resolutions).where(eq(resolutions.boardId, board.id));
  const tickedBefore = new Set(
    all.filter((r) => r.completedAt && r.position !== null).map((r) => r.position as number),
  );
  const twins = await sameElsewhere(ctx, board, ownerId, resolution.text);
  let stopped: { resolutionId: string; tickedAt: Date }[] = [];
  const flipped = await ctx.db.transaction(async (tx) => {
    // Always locked in the same order, so ticks on two boards at once can't block each other.
    const ids = [resolutionId, ...twins.map((t) => t.id)].sort();
    const before = await tx.select({ id: resolutions.id, completedAt: resolutions.completedAt }).from(resolutions).where(inArray(resolutions.id, ids)).orderBy(resolutions.id).for("update");
    const when = (id: string) => before.find((r) => r.id === id)?.completedAt?.getTime();
    // Undo takes back what was ticked together. A tick made earlier on another board stands, with its date.
    const along = twins.map((t) => t.id).filter((id) => done || when(id) === when(resolutionId));
    // Conditional update: two taps at once count once, and queue one email.
    const flip = (which: string[]) =>
      tx
        .update(resolutions)
        .set({ completedAt: done ? now : null })
        .where(and(inArray(resolutions.id, which), done ? isNull(resolutions.completedAt) : isNotNull(resolutions.completedAt)))
        .returning({ id: resolutions.id, boardId: resolutions.boardId });
    const rows = await flip([resolutionId]);
    if (!rows.length) return [];
    if (along.length) rows.push(...(await flip(along)));
    if (!done) {
      const cancelled = await tx
        .update(events)
        .set({ emailStatus: "cancelled" })
        .where(and(inArray(events.resolutionId, rows.map((r) => r.id)), eq(events.emailStatus, "pending")))
        .returning({ resolutionId: events.resolutionId, tickedAt: events.createdAt });
      stopped = cancelled.map((c) => ({ resolutionId: c.resolutionId!, tickedAt: c.tickedAt }));
    }
    await tx.insert(events).values(
      rows.map((r) => ({
        boardId: r.boardId,
        resolutionId: r.id,
        type: done ? ("tick" as const) : ("untick" as const),
        actorUserId: viewer.actor.id,
        createdAt: now,
        ...(done ? { emailStatus: "pending" as const, emailDueAt: new Date(now.getTime() + TICK_EMAIL_DELAY) } : {}),
      })),
    );
    return rows;
  });
  const changed = flipped.length > 0;
  const also = [...new Set(twins.filter((t) => flipped.some((f) => f.id === t.id)).map((t) => t.group))];
  let newBingos = 0;
  if (changed && done && resolution.position !== null) {
    tickedBefore.delete(resolution.position);
    const after = new Set(tickedBefore).add(resolution.position);
    newBingos = completedLines(after).length - completedLines(tickedBefore).length;
  }
  let full = false;
  if (changed && done) {
    const left = await ctx.db
      .select({ id: resolutions.id })
      .from(resolutions)
      .where(and(eq(resolutions.boardId, board.id), isNull(resolutions.completedAt)))
      .limit(1);
    full = left.length === 0;
  }
  // Every tick, even one nobody would hear about: an earlier one may be waiting to go out with it.
  if (changed && done) {
    try {
      // A few seconds over, so the undo time has surely passed by then.
      await ctx.wakeForTickEmails(TICK_EMAIL_DELAY + 5000);
    } catch (err) {
      console.error("couldn't schedule the tick emails", err);
    }
  }
  const ticks = done ? flipped.map((f) => ({ resolutionId: f.id, tickedAt: now })) : stopped;
  const tells = changed && ticks.length > 0 && !(await alreadyTold(ctx, ticks)) && (await anyoneToTell(ctx, flipped.map((f) => f.boardId), ownerId));
  return { done, newBingos, full, also, tells };
}

/** Fix wording. Allowed after lock; position and difficulty never change here. */
export async function editText(ctx: Ctx, viewer: Viewer, resolutionId: string, text: string) {
  const { resolution, board } = await loadOwned(ctx, viewer, resolutionId);
  const clean = text.trim().slice(0, MAX_TEXT);
  if (!clean) throw new AppError(400, "empty", "A resolution can't be empty.");
  if (clean === resolution.text) return { text: clean, shortLabel: resolution.shortLabel, iconKey: resolution.iconKey };
  // Drafts get their labels when the board is locked. Asked before the transaction, so no row waits on Claude.
  const [label] = board.status === "locked" ? await labelsFor(ctx, [clean]) : [{ shortLabel: null, iconKey: null }];
  await ctx.db.transaction(async (tx) => {
    const updated = await tx
      .update(resolutions)
      .set({ text: clean, ...label })
      // Only over the wording we started from: asking for a label takes a moment, and a newer edit must win.
      .where(and(eq(resolutions.id, resolutionId), eq(resolutions.text, resolution.text)))
      .returning({ id: resolutions.id });
    // The row can also vanish, if a draft autosave replaced it a moment ago.
    if (!updated.length) throw new AppError(409, "changed", "That resolution just changed. Please try again.");
    await tx.insert(events).values({
      boardId: board.id,
      resolutionId,
      type: "edit_text",
      actorUserId: viewer.actor.id,
      detail: resolution.text,
    });
  });
  return { text: clean, ...label };
}


