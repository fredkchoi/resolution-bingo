import { and, desc, eq, gt, isNotNull, isNull } from "drizzle-orm";
import {
  boards,
  groupCreateLinks,
  groups,
  memberships,
  resolutions,
  seasons,
  users,
} from "@/db/schema";
import { sendSignInEmail, type User, type Viewer } from "./auth";
import { AppError, normalizeEmail, type Ctx } from "./context";
import { GROUP_LINK_TTL, hashToken, newToken } from "./tokens";

type Person = { name: string; email: string };

async function findOrCreateUser(ctx: Ctx, person: Person, adoptName = false): Promise<User> {
  const email = normalizeEmail(person.email);
  const name = person.name.trim();
  if (!name) throw new AppError(400, "name_required", "Please enter your name.");
  // Insert-or-ignore then read, so two submissions at once can't collide.
  await ctx.db
    .insert(users)
    .values({ email, name, isSiteAdmin: ctx.siteAdminEmails.includes(email) })
    .onConflictDoNothing();
  const [user] = await ctx.db.select().from(users).where(eq(users.email, email));
  // Only an auto-created account that nobody has named yet takes the name just typed, and only
  // when creating a group (which needs the site admin's one-time link). Joining never renames.
  if (adoptName && user.nameIsPlaceholder) {
    await ctx.db.update(users).set({ name, nameIsPlaceholder: false }).where(eq(users.id, user.id));
    return { ...user, name, nameIsPlaceholder: false };
  }
  return user;
}

/** The group or membership already exists by now, so a mail failure must not look like a failed request. */
async function trySendSignIn(ctx: Ctx, user: User): Promise<boolean> {
  try {
    await sendSignInEmail(ctx, user);
    return true;
  } catch (err) {
    console.error("sign-in email failed", err);
    return false;
  }
}

/** What the join page shows before someone fills it in. */
export async function invitePreview(ctx: Ctx, inviteCode: string) {
  const [group] = await ctx.db.select().from(groups).where(eq(groups.inviteCode, inviteCode));
  if (!group) throw new AppError(404, "bad_invite", "This invite link is not valid.");
  return { groupName: group.name };
}

/** Site admin: make a one-time link that lets someone create a group. */
export async function createGroupLink(ctx: Ctx, viewer: Viewer, note?: string): Promise<string> {
  if (!viewer.actor.isSiteAdmin) throw new AppError(403, "forbidden", "Site admin only.");
  const token = newToken();
  await ctx.db.insert(groupCreateLinks).values({
    tokenHash: hashToken(token),
    note,
    createdBy: viewer.actor.id,
    expiresAt: new Date(ctx.now().getTime() + GROUP_LINK_TTL),
  });
  return `${ctx.appUrl}/new-group?token=${token}`;
}

/** Use a create-a-group link. The person becomes the group admin and is emailed a sign-in link. */
export async function createGroup(
  ctx: Ctx,
  input: { token: string; groupName: string; admin: Person; year: number; deadline: Date },
) {
  const groupName = input.groupName.trim();
  if (!groupName) throw new AppError(400, "name_required", "Please name the group.");
  if (input.deadline <= ctx.now()) {
    throw new AppError(400, "bad_deadline", "The deadline must be in the future.");
  }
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
    if (!link) throw new AppError(403, "bad_link", "This link has been used or has expired.");
    const user = await findOrCreateUser(t, input.admin, true);
    const [group] = await tx
      .insert(groups)
      .values({ name: groupName, inviteCode: newToken(12) })
      .returning();
    await tx.insert(memberships).values({ groupId: group.id, userId: user.id, role: "admin" });
    const [season] = await tx
      .insert(seasons)
      .values({ groupId: group.id, year: input.year, deadline: input.deadline })
      .returning();
    await tx
      .update(groupCreateLinks)
      .set({ usedByGroupId: group.id })
      .where(eq(groupCreateLinks.id, link.id));
    return { group, season, user };
  });
  return { ...result, emailSent: await trySendSignIn(ctx, result.user) };
}

/** Join through the group's invite link. Emails the person their sign-in link. */
export async function joinGroup(ctx: Ctx, input: { inviteCode: string; person: Person }) {
  const [group] = await ctx.db.select().from(groups).where(eq(groups.inviteCode, input.inviteCode));
  if (!group) throw new AppError(404, "bad_invite", "This invite link is not valid.");
  const user = await findOrCreateUser(ctx, input.person);
  const [existing] = await ctx.db
    .select()
    .from(memberships)
    .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, user.id)));
  // Someone the admin removed can't let themselves back in with the old link.
  if (existing?.removedAt) {
    throw new AppError(403, "removed", "You were removed from this group. Ask the group admin to add you back.");
  }
  await ctx.db
    .insert(memberships)
    .values({ groupId: group.id, userId: user.id })
    .onConflictDoNothing();
  return { group, user, emailSent: await trySendSignIn(ctx, user) };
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

/** Group admin: move the entry deadline for the current season. */
export async function setDeadline(ctx: Ctx, viewer: Viewer, groupId: string, deadline: Date) {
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
  deadline: Date,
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
  if (m.role === "admin") {
    throw new AppError(409, "is_admin", "A group admin can't be removed.");
  }
  await ctx.db.update(memberships).set({ removedAt: ctx.now() }).where(eq(memberships.id, m.id));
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
    .where(and(eq(memberships.userId, viewer.user.id), isNull(memberships.removedAt)));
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
  const isAdmin = mine?.role === "admin" || viewer.actor.isSiteAdmin;
  return {
    group: { id: group.id, name: group.name, inviteCode: isAdmin ? group.inviteCode : undefined },
    season: { id: season.id, year: season.year, deadline: season.deadline },
    myRole: mine?.role ?? null,
    myMembershipId: mine?.id ?? null,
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
      usedAt: groupCreateLinks.usedAt,
      expiresAt: groupCreateLinks.expiresAt,
    })
    .from(groupCreateLinks);
  return { groups: views, groupLinks: links };
}
