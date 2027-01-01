import { and, desc, eq, gt, isNotNull, isNull, lte, or } from "drizzle-orm";
import {
  boards,
  groupCreateLinks,
  groups,
  memberships,
  resolutions,
  seasons,
  users,
} from "@/db/schema";
import { emailWayIn, holdUnconfirmed, noteAsked, sendRunGroupEmail, sendWelcomeEmail, startSession, type User, type Viewer } from "./auth";
import { AppError, hasPgCode, normalizeEmail, type Ctx } from "./context";
import { GROUP_LINK_TTL, hashToken, newToken } from "./tokens";

type Person = { name: string; email: string };

async function findOrCreateUser(ctx: Ctx, person: Person, adoptName = false): Promise<{ user: User; created: boolean }> {
  const email = normalizeEmail(person.email);
  const name = person.name.trim();
  if (!name) throw new AppError(400, "name_required", "Please enter your name.");
  // Insert-or-ignore then read, so two submissions at once can't collide.
  const [fresh] = await ctx.db
    .insert(users)
    .values({ email, name, isSiteAdmin: ctx.siteAdminEmails.includes(email) })
    .onConflictDoNothing()
    .returning();
  if (fresh) return { user: fresh, created: true };
  const [user] = await ctx.db.select().from(users).where(eq(users.email, email));
  // Only an auto-created account that nobody has named yet takes the name just typed, and only
  // when creating a group (which needs the site admin's one-time link). Joining never renames.
  if (adoptName && user.nameIsPlaceholder) {
    await ctx.db.update(users).set({ name, nameIsPlaceholder: false }).where(eq(users.id, user.id));
    return { user: { ...user, name, nameIsPlaceholder: false }, created: false };
  }
  return { user, created: false };
}

type Entered = { user: User; session: string | null };
/** The account for a filled-in form, with a session if it's brand new. Made together, so nobody can get to the account in between. */
async function enter(ctx: Ctx, person: Person, adoptName = false): Promise<Entered> {
  const { user, created } = await findOrCreateUser(ctx, person, adoptName);
  return { user, session: created && !ctx.siteAdminEmails.includes(user.email) ? await startSession(ctx, user.id) : null };
}

/**
 * Let someone in after they joined or started a group. A brand new account is signed in on the spot, and
 * the emailed link is their way back. An account that already existed has to use the emailed link, or
 * anyone with an invite could type somebody else's address and be them. The same goes for the site admin's.
 */
async function letIn(ctx: Ctx, { user, session }: Entered, groupName: string, to: string): Promise<{ session: string | null; email: "sent" | "wait" | "failed" }> {
  if (!session) return { session, email: await emailWayIn(ctx, user, to) };
  await ctx.afterReply(() => sendWelcomeEmail(ctx, user, { groupName, to }).catch((err) => console.error("welcome email failed", err)));
  return { session, email: "sent" };
}

const asYou = (viewer: Viewer | null) => viewer && { id: viewer.user.id, name: viewer.user.name, email: viewer.user.email, emailConfirmed: Boolean(viewer.user.emailConfirmedAt) };

/** What the join page needs: the group's name, who you are if you're signed in, and where to go if you're already in. */
export async function invitePreview(ctx: Ctx, inviteCode: string, viewer: Viewer | null = null) {
  const [group] = await ctx.db.select().from(groups).where(eq(groups.inviteCode, inviteCode));
  if (!group) throw new AppError(404, "bad_invite", "This invite link doesn't work any more. Ask for a new one.");
  const member = viewer && (await getMembership(ctx, viewer.user.id, group.id));
  return { groupName: group.name, you: asYou(viewer), groupId: member ? group.id : null };
}

/** What the create-a-group page needs before anyone fills it in. */
export async function groupLinkPreview(ctx: Ctx, token: string, viewer: Viewer | null = null) {
  const [link] = await ctx.db
    .select({ id: groupCreateLinks.id })
    .from(groupCreateLinks)
    .where(and(eq(groupCreateLinks.tokenHash, hashToken(token)), isNull(groupCreateLinks.usedAt), gt(groupCreateLinks.expiresAt, ctx.now())));
  if (!link) throw new AppError(403, "bad_link", "This link has been used or has expired. Ask for a new one.");
  return { you: asYou(viewer) };
}

/** Site admin: make a one-time link that lets someone create a group. */
export async function createGroupLink(ctx: Ctx, viewer: Viewer, note: string): Promise<string> {
  if (!viewer.actor.isSiteAdmin) throw new AppError(403, "forbidden", "Site admin only.");
  if (!note.trim()) throw new AppError(400, "note_required", "Say who the link is for.");
  const token = newToken();
  await ctx.db.insert(groupCreateLinks).values({
    tokenHash: hashToken(token),
    token,
    note: note.trim(),
    createdBy: viewer.actor.id,
    expiresAt: new Date(ctx.now().getTime() + GROUP_LINK_TTL),
  });
  return groupLinkUrl(ctx, token);
}

const groupLinkUrl = (ctx: Ctx, token: string) => `${ctx.appUrl}/new-group?token=${token}`;

/** Site admin: take every used or expired link off the list. Groups made with them stay. */
export async function clearOldGroupLinks(ctx: Ctx, viewer: Viewer) {
  if (!viewer.actor.isSiteAdmin) throw new AppError(403, "forbidden", "Site admin only.");
  await ctx.db.delete(groupCreateLinks).where(or(isNotNull(groupCreateLinks.usedAt), lte(groupCreateLinks.expiresAt, ctx.now())));
}

/** Site admin: cancel a link. Any group already made with it stays. */
export async function removeGroupLink(ctx: Ctx, viewer: Viewer, id: string) {
  if (!viewer.actor.isSiteAdmin) throw new AppError(403, "forbidden", "Site admin only.");
  await ctx.db.delete(groupCreateLinks).where(eq(groupCreateLinks.id, id));
}

type GroupInput = { groupName: string; year: number; deadline: Date | null };

function checkGroupInput(ctx: Ctx, input: GroupInput): string {
  const groupName = input.groupName.trim();
  if (!groupName) throw new AppError(400, "name_required", "Please name the group.");
  if (input.deadline && input.deadline <= ctx.now()) {
    throw new AppError(400, "bad_deadline", "The deadline must be in the future.");
  }
  return groupName;
}

/** The group, its admin and its first season. Call inside a transaction. */
async function insertGroup(ctx: Ctx, input: GroupInput, adminUserId: string) {
  const [group] = await ctx.db
    .insert(groups)
    .values({ name: input.groupName, inviteCode: newToken(12) })
    .returning();
  await ctx.db.insert(memberships).values({ groupId: group.id, userId: adminUserId, role: "admin" });
  const [season] = await ctx.db
    .insert(seasons)
    .values({ groupId: group.id, year: input.year, deadline: input.deadline })
    .returning();
  return { group, season };
}

/**
 * Site admin: create a group directly, run by themselves or by someone else. Someone else is
 * emailed a sign-in link; `join` says whether the site admin plays in that group too.
 */
export async function createGroupDirectly(
  ctx: Ctx,
  viewer: Viewer,
  input: GroupInput & { admin?: Person; join: boolean },
) {
  if (!viewer.actor.isSiteAdmin) throw new AppError(403, "forbidden", "Site admin only.");
  const groupName = checkGroupInput(ctx, input);
  const me = viewer.actor;
  const { group, admin } = await ctx.db.transaction(async (tx) => {
    const t = { ...ctx, db: tx as unknown as Ctx["db"] };
    const admin = input.admin ? (await findOrCreateUser(t, input.admin)).user : me;
    const { group } = await insertGroup(t, { ...input, groupName }, admin.id);
    if (admin.id !== me.id && input.join) {
      await tx.insert(memberships).values({ groupId: group.id, userId: me.id });
    }
    return { group, admin };
  });
  if (admin.id === me.id) return { group, emailSent: null };
  // If nobody has shown that address is theirs yet, whoever is using the account has to open this email to run the group.
  await holdUnconfirmed(ctx, admin.id);
  let emailSent = false;
  try {
    emailSent = await sendRunGroupEmail(ctx, admin, me.name, group.name);
  } catch (err) {
    console.error("group admin email failed", err);
  }
  return { group, emailSent };
}

/** Group admin: make someone an admin too, or a regular member again. There is always at least one admin. */
export async function setRole(
  ctx: Ctx,
  viewer: Viewer,
  groupId: string,
  membershipId: string,
  role: "admin" | "member",
) {
  await requireGroupAdmin(ctx, viewer, groupId);
  await ctx.db.transaction(async (tx) => {
    const t = { ...ctx, db: tx as unknown as Ctx["db"] };
    // One role change per group at a time, so two admins can't both step down at once.
    await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, groupId)).for("update");
    const m = await loadMember(t, groupId, membershipId);
    if (m.removedAt) throw new AppError(409, "removed", "Add this person back to the group first.");
    if (role === "admin") {
      // Anyone with the invite could have typed their address, and may be the one using the account.
      const [who] = await tx.select({ name: users.name, confirmed: users.emailConfirmedAt }).from(users).where(eq(users.id, m.userId));
      if (!who?.confirmed) throw new AppError(409, "unconfirmed", `${who?.name ?? "This person"} hasn\u2019t opened the link we emailed them yet. Ask them to, then try again.`);
    }
    if (role === "member" && m.role === "admin") {
      const admins = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.groupId, groupId), eq(memberships.role, "admin"), isNull(memberships.removedAt)));
      if (admins.length < 2) {
        throw new AppError(409, "last_admin", "A group needs an admin. Make someone else an admin first.");
      }
    }
    const changed = await tx
      .update(memberships)
      .set({ role })
      .where(and(eq(memberships.id, m.id), isNull(memberships.removedAt)))
      .returning({ id: memberships.id });
    if (!changed.length) throw new AppError(409, "removed", "Add this person back to the group first.");
  });
}

/** Use a create-a-group link. Whoever is signed in, or the person who filled in the form, becomes the group admin; see letIn. */
export async function createGroup(
  ctx: Ctx,
  input: { token: string; groupName: string; admin: Person | Viewer; year: number; deadline: Date | null },
) {
  const groupName = checkGroupInput(ctx, input);
  const result = await ctx.db.transaction(async (tx) => {
    const t = { ...ctx, db: tx as unknown as Ctx["db"] };
    // Claim the link first, atomically, so it can only ever make one group.
    const [link] = await tx
      .update(groupCreateLinks)
      .set({ usedAt: ctx.now() })
      .where(
        and(
          eq(groupCreateLinks.tokenHash, hashToken(input.token)),
          isNull(groupCreateLinks.usedAt),
          gt(groupCreateLinks.expiresAt, ctx.now()),
        ),
      )
      .returning();
    if (!link) throw new AppError(403, "bad_link", "This link has been used or has expired. Ask for a new one.");
    const who = "user" in input.admin ? { user: input.admin.user, session: null } : await enter(t, input.admin, true);
    const { group, season } = await insertGroup(t, { ...input, groupName }, who.user.id);
    await tx
      .update(groupCreateLinks)
      .set({ usedByGroupId: group.id, token: null })
      .where(eq(groupCreateLinks.id, link.id));
    return { group, season, ...who };
  });
  if ("user" in input.admin) return { ...result, email: null };
  return { ...result, ...(await letIn(ctx, result, groupName, `/g/${result.group.id}/group`)) };
}

/** New people one invite link lets in per hour. Plenty for a party, and a stop for a script with a leaked link. */
const JOINS_PER_HOUR = 30;

/** Join through the group's invite link, as whoever is signed in or as the person who filled in the form; see letIn. */
export async function joinGroup(ctx: Ctx, input: { inviteCode: string; person: Person | Viewer }) {
  const { group, who, removed } = await ctx.db.transaction(async (tx) => {
    const t = { ...ctx, db: tx as unknown as Ctx["db"] };
    // Locked, so people joining at the same moment are counted one by one.
    const [group] = await tx.select().from(groups).where(eq(groups.inviteCode, input.inviteCode)).for("update");
    if (!group) throw new AppError(404, "bad_invite", "This invite link doesn't work any more. Ask for a new one.");
    // Only new people count, so the limit never turns away someone whose address is already in use here.
    if (!("user" in input.person) && !(await tx.select({ id: users.id }).from(users).where(eq(users.email, normalizeEmail(input.person.email)))).length) {
      const lately = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.groupId, group.id), gt(memberships.createdAt, new Date(ctx.now().getTime() - 60 * 60 * 1000))));
      if (lately.length >= JOINS_PER_HOUR) throw new AppError(409, "busy", "A lot of people have joined just now. Please try again in an hour.");
    }
    const who = "user" in input.person ? { user: input.person.user, session: null } : await enter(t, input.person);
    const [existing] = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, who.user.id)));
    if (existing?.removedAt) return { group, who, removed: true };
    await tx
      .insert(memberships)
      .values({ groupId: group.id, userId: who.user.id, createdAt: ctx.now() })
      .onConflictDoNothing();
    return { group, who, removed: false };
  });
  // Someone the admin removed can't let themselves back in with the old link.
  if (removed) {
    if (!("user" in input.person)) await noteAsked(ctx, who.user);
    throw new AppError(403, "removed", "You were removed from this group. Ask the group admin to add you back.");
  }
  if ("user" in input.person) return { group, user: who.user, session: null, email: null };
  return { group, user: who.user, ...(await letIn(ctx, who, group.name, `/g/${group.id}`)) };
}

export async function getMembership(ctx: Ctx, userId: string, groupId: string) {
  const [m] = await ctx.db
    .select()
    .from(memberships)
    .where(
      and(
        eq(memberships.userId, userId),
        eq(memberships.groupId, groupId),
        isNull(memberships.removedAt),
      ),
    );
  return m ?? null;
}

async function requireGroupAdmin(ctx: Ctx, viewer: Viewer, groupId: string) {
  if (viewer.actor.isSiteAdmin) return;
  const m = await getMembership(ctx, viewer.user.id, groupId);
  if (m?.role !== "admin") throw new AppError(403, "forbidden", "Group admin only.");
}

export async function currentSeason(ctx: Ctx, groupId: string) {
  const [season] = await ctx.db
    .select()
    .from(seasons)
    .where(eq(seasons.groupId, groupId))
    .orderBy(desc(seasons.year))
    .limit(1);
  if (!season) throw new AppError(404, "no_season", "This group has no season yet.");
  return season;
}

/** Group admin: move the entry deadline for the current season, or remove it with null. */
export async function setDeadline(ctx: Ctx, viewer: Viewer, groupId: string, deadline: Date | null) {
  await requireGroupAdmin(ctx, viewer, groupId);
  const season = await currentSeason(ctx, groupId);
  await ctx.db.update(seasons).set({ deadline }).where(eq(seasons.id, season.id));
}

/** Group admin: let one member submit late. */
export async function extendDeadlineFor(
  ctx: Ctx,
  viewer: Viewer,
  groupId: string,
  membershipId: string,
  until: Date,
) {
  await requireGroupAdmin(ctx, viewer, groupId);
  const season = await currentSeason(ctx, groupId);
  const [m] = await ctx.db
    .select()
    .from(memberships)
    .where(
      and(
        eq(memberships.id, membershipId),
        eq(memberships.groupId, groupId),
        isNull(memberships.removedAt),
      ),
    );
  if (!m) throw new AppError(404, "not_found", "That person is not in this group.");
  await ctx.db
    .insert(boards)
    .values({ seasonId: season.id, membershipId, deadlineOverride: until })
    .onConflictDoUpdate({
      target: [boards.seasonId, boards.membershipId],
      set: { deadlineOverride: until },
    });
}

/** Group admin: start the next year. One season per group per year. */
export async function openSeason(
  ctx: Ctx,
  viewer: Viewer,
  groupId: string,
  year: number,
  deadline: Date | null,
) {
  await requireGroupAdmin(ctx, viewer, groupId);
  const [season] = await ctx.db
    .insert(seasons)
    .values({ groupId, year, deadline })
    .onConflictDoNothing()
    .returning();
  if (!season) throw new AppError(409, "season_exists", `${year} is already open for this group.`);
  return season;
}

/** What deleting a group would take with it: boards with anything written, for every year, including people who left. */
export async function groupStake(ctx: Ctx, viewer: Viewer, groupId: string) {
  if (!viewer.actor.isSiteAdmin) throw new AppError(403, "forbidden", "Site admin only.");
  const rows = await ctx.db
    .selectDistinct({ boardId: boards.id, membershipId: boards.membershipId })
    .from(boards)
    .innerJoin(seasons, eq(seasons.id, boards.seasonId))
    .innerJoin(resolutions, eq(resolutions.boardId, boards.id))
    .where(eq(seasons.groupId, groupId));
  return { boards: rows.length, people: new Set(rows.map((r) => r.membershipId)).size };
}

/**
 * Site admin: delete a group with its boards, for every year. There's no undo, so the group's name has
 * to come along, and so does the number of boards the person was told about: if there are more by now,
 * nothing is deleted. People keep their accounts and their other groups.
 */
export async function deleteGroup(ctx: Ctx, viewer: Viewer, groupId: string, input: { name: string; boards: number }) {
  if (!viewer.actor.isSiteAdmin) throw new AppError(403, "forbidden", "Site admin only.");
  const attempt = () =>
    ctx.db.transaction(async (tx) => {
      const [group] = await tx.select({ name: groups.name }).from(groups).where(eq(groups.id, groupId)).for("update");
      if (!group) throw new AppError(404, "not_found", "Group not found. It may already be deleted.");
      if (group.name !== input.name) throw new AppError(400, "name_mismatch", "That's not the group's name, so nothing was deleted.");
      // Hold every card in the group still, so a save that's halfway through is counted and not swept away.
      await tx.select({ id: boards.id }).from(boards).innerJoin(seasons, eq(seasons.id, boards.seasonId)).where(eq(seasons.groupId, groupId)).for("update");
      const now = await groupStake({ ...ctx, db: tx as unknown as Ctx["db"] }, viewer, groupId);
      if (now.boards > input.boards) {
        throw new AppError(409, "more_boards", "Someone has written more since you opened this, so nothing was deleted. Check again first.");
      }
      await tx.delete(groups).where(eq(groups.id, groupId));
    });
  for (let tries = 1; ; tries++) {
    try {
      return await attempt();
    } catch (err) {
      // Someone was ticking a square at that very moment and the database picked us to step back. Go again.
      if (tries < 4 && hasPgCode(err, "40P01")) continue;
      throw err;
    }
  }
}

async function loadMember(ctx: Ctx, groupId: string, membershipId: string) {
  const [m] = await ctx.db
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.groupId, groupId)));
  if (!m) throw new AppError(404, "not_found", "That person is not in this group.");
  return m;
}

/** Soft removal: the person loses access, but their boards from past years are kept. */
export async function removeMember(ctx: Ctx, viewer: Viewer, groupId: string, membershipId: string) {
  await requireGroupAdmin(ctx, viewer, groupId);
  const m = await loadMember(ctx, groupId, membershipId);
  // Checked in the update itself, in case someone makes them an admin at the same moment.
  const removed = await ctx.db
    .update(memberships)
    .set({ removedAt: ctx.now() })
    .where(and(eq(memberships.id, m.id), eq(memberships.role, "member")))
    .returning({ id: memberships.id });
  if (!removed.length) throw new AppError(409, "is_admin", "Make this person a regular member before removing them.");
}

/** Group admin: bring back someone who was removed. */
export async function restoreMember(ctx: Ctx, viewer: Viewer, groupId: string, membershipId: string) {
  await requireGroupAdmin(ctx, viewer, groupId);
  const m = await loadMember(ctx, groupId, membershipId);
  await ctx.db.update(memberships).set({ removedAt: null }).where(eq(memberships.id, m.id));
}

/** Group admin: replace the invite link, so the old one stops working. */
export async function rotateInviteCode(ctx: Ctx, viewer: Viewer, groupId: string): Promise<string> {
  await requireGroupAdmin(ctx, viewer, groupId);
  const inviteCode = newToken(12);
  await ctx.db.update(groups).set({ inviteCode }).where(eq(groups.id, groupId));
  return inviteCode;
}

export async function listMyGroups(ctx: Ctx, viewer: Viewer) {
  return ctx.db
    .select({ id: groups.id, name: groups.name, role: memberships.role })
    .from(memberships)
    .innerJoin(groups, eq(groups.id, memberships.groupId))
    .where(and(eq(memberships.userId, viewer.user.id), isNull(memberships.removedAt)))
    .orderBy(groups.name, groups.id);
}

/**
 * The group page: every member with their board for the current season.
 * A board's squares are only included once it is locked; drafts show a count.
 */
export async function getGroupView(ctx: Ctx, viewer: Viewer, groupId: string) {
  const mine = await getMembership(ctx, viewer.user.id, groupId);
  if (!mine && !viewer.actor.isSiteAdmin) {
    throw new AppError(403, "forbidden", "You are not in this group.");
  }
  const [group] = await ctx.db.select().from(groups).where(eq(groups.id, groupId));
  if (!group) throw new AppError(404, "not_found", "Group not found.");
  const season = await currentSeason(ctx, groupId);
  const members = await ctx.db
    .select({
      membershipId: memberships.id,
      role: memberships.role,
      userId: users.id,
      name: users.name,
      avatarColor: users.avatarColor,
      avatarUrl: users.avatarUrl,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.groupId, groupId), isNull(memberships.removedAt)));
  const removed = await ctx.db
    .select({ membershipId: memberships.id, name: users.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.groupId, groupId), isNotNull(memberships.removedAt)));
  const seasonBoards = await ctx.db.select().from(boards).where(eq(boards.seasonId, season.id));
  const out = [];
  for (const m of members) {
    const board = seasonBoards.find((b) => b.membershipId === m.membershipId);
    const items = board
      ? await ctx.db.select().from(resolutions).where(eq(resolutions.boardId, board.id))
      : [];
    const locked = board?.status === "locked";
    out.push({
      ...m,
      board: board
        ? {
            id: board.id,
            status: board.status,
            theme: board.theme,
            entered: items.length,
            done: items.filter((r) => r.completedAt).length,
            squares: locked
              ? items.map((r) => ({
                  id: r.id,
                  text: r.text,
                  difficulty: r.difficulty,
                  position: r.position,
                  shortLabel: r.shortLabel,
                  iconKey: r.iconKey,
                  iconSvg: r.iconSvg,
                  completedAt: r.completedAt,
                }))
              : null,
          }
        : null,
    });
  }
  // Someone given extra time has until the later of the two dates.
  const extra = seasonBoards.find((b) => b.membershipId === mine?.id)?.deadlineOverride;
  const myDeadline = season.deadline && extra && extra > season.deadline ? extra : season.deadline;
  const isAdmin = mine?.role === "admin" || viewer.actor.isSiteAdmin;
  return {
    group: { id: group.id, name: group.name, inviteCode: isAdmin ? group.inviteCode : undefined },
    season: { id: season.id, year: season.year, deadline: season.deadline },
    myRole: mine?.role ?? null,
    myMembershipId: mine?.id ?? null,
    myDeadline,
    members: out,
    /** Only admins see who was removed, so they can add them back. */
    removedMembers: isAdmin ? removed : undefined,
  };
}

/** Site admin dashboard: every group with its members and board status. */
export async function adminOverview(ctx: Ctx, viewer: Viewer) {
  if (!viewer.actor.isSiteAdmin) throw new AppError(403, "forbidden", "Site admin only.");
  const allGroups = await ctx.db.select().from(groups);
  const views = [];
  for (const g of allGroups) views.push(await getGroupView(ctx, viewer, g.id));
  const links = await ctx.db
    .select({
      id: groupCreateLinks.id,
      note: groupCreateLinks.note,
      token: groupCreateLinks.token,
      usedAt: groupCreateLinks.usedAt,
      expiresAt: groupCreateLinks.expiresAt,
      groupName: groups.name,
    })
    .from(groupCreateLinks)
    .leftJoin(groups, eq(groups.id, groupCreateLinks.usedByGroupId))
    .orderBy(desc(groupCreateLinks.createdAt));
  return {
    groups: views,
    groupLinks: links.map(({ token, ...l }) => ({
      ...l,
      state: l.usedAt ? ("used" as const) : l.expiresAt <= ctx.now() ? ("expired" as const) : ("waiting" as const),
      url: token && !l.usedAt && l.expiresAt > ctx.now() ? groupLinkUrl(ctx, token) : null,
    })),
  };
}
