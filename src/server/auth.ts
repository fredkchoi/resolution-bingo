import { and, eq, exists, gt, isNotNull, isNull, ne, or } from "drizzle-orm";
import { loginTokens, sessions, users } from "@/db/schema";
import { AppError, hasPgCode, normalizeEmail, type Ctx } from "./context";
import { nameForEmail, renderEmail, type EmailContent } from "./emailTemplate";
import { hashToken, LOGIN_LINK_TTL, newToken, SESSION_TTL, SIGN_IN_EMAIL_GAP } from "./tokens";

export type User = typeof users.$inferSelect;

/** Placeholder name for an account made before anyone typed one: "fred@..." becomes "Fred". */
export function defaultName(email: string): string {
  const local = email.split("@")[0];
  return local.charAt(0).toUpperCase() + local.slice(1);
}

/** Screens an emailed link may open. Anything else goes to the front page, so a link can't be bent to lead off the site. */
const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SCREENS = new RegExp(`^/(?:me|g/${ID}(?:/group|/m/${ID})?)$`);
export const safeScreen = (to: string | null | undefined) => (to && SCREENS.test(to) ? to : "/");

/** Link emails one person can be sent in an hour. Fewer while nobody has shown the address is theirs. */
const LINKS_PER_HOUR = { confirmed: 5, unconfirmed: 3 };

type NewLink = { token: string } | { token: null; why: "just sent" | "too many" | "moved" };

/**
 * Make a link for someone. With `limit`, only if they haven't been sent too many, so nobody can flood an
 * inbox or use up the day's Gmail. Counted with their row locked, so a burst of requests can't slip past.
 * The page's countdown can be skipped by reloading, so the gap between two is enforced here too, except
 * when the address has just been corrected. And if it has changed since `user` was read, there's no link:
 * the email would hand whoever has the old address a way in.
 */
async function newLink(ctx: Ctx, user: Pick<User, "id" | "email">, { kind = "sign_in", limit = false, gap = true }: { kind?: "sign_in" | "notice"; limit?: boolean; gap?: boolean } = {}): Promise<NewLink> {
  const at = ctx.now().getTime();
  return ctx.db.transaction(async (tx) => {
    const [now] = await tx.select({ email: users.email, confirmed: users.emailConfirmedAt }).from(users).where(eq(users.id, user.id)).for("update");
    if (now?.email !== user.email) return { token: null, why: "moved" };
    if (limit) {
      const recent = await tx
        .select({ createdAt: loginTokens.createdAt })
        .from(loginTokens)
        .where(and(eq(loginTokens.userId, user.id), eq(loginTokens.kind, "sign_in"), gt(loginTokens.createdAt, new Date(at - 60 * 60 * 1000))));
      if (gap && recent.some((t) => t.createdAt.getTime() > at - SIGN_IN_EMAIL_GAP)) return { token: null, why: "just sent" };
      if (recent.length >= (now.confirmed ? LINKS_PER_HOUR.confirmed : LINKS_PER_HOUR.unconfirmed)) return { token: null, why: "too many" };
    }
    const token = newToken();
    await tx.insert(loginTokens).values({ userId: user.id, tokenHash: hashToken(token), kind, createdAt: new Date(at), expiresAt: new Date(at + LOGIN_LINK_TTL) });
    return { token };
  });
}

/**
 * Email someone a reusable, year-long sign-in link. Every email carries one. Add `&to=` and a screen
 * (see safeScreen) to the link to open that screen instead of the front page. A "notice" is news rather
 * than a link they asked for, so it doesn't use up their sign-in requests. `token` is a link already made.
 * False if it wasn't sent because their address has changed since.
 */
export async function mailWithLink(
  ctx: Ctx,
  user: User,
  subject: string,
  content: (link: string) => EmailContent,
  { kind, token: made }: { kind?: "sign_in" | "notice"; token?: string } = {},
): Promise<boolean> {
  const token = made ?? (await newLink(ctx, user, { kind })).token;
  if (!token) return false;
  const { html, text } = renderEmail(content(`${ctx.appUrl}/api/auth/verify?token=${token}`));
  try {
    await ctx.sendMail({ to: user.email, subject, text, html });
  } catch (err) {
    // Let them ask again right away. The link stays valid (a slow send may still arrive) and still counts toward the hourly limit.
    await ctx.db
      .update(loginTokens)
      .set({ createdAt: new Date(ctx.now().getTime() - SIGN_IN_EMAIL_GAP) })
      .where(eq(loginTokens.tokenHash, hashToken(token)));
    throw err;
  }
  return true;
}

/** `to` is the screen it opens; see safeScreen. */
export async function sendSignInEmail(ctx: Ctx, user: User, { to, token }: { to?: string; token?: string } = {}): Promise<void> {
  // An account nobody has named yet is greeted without the placeholder made from its email.
  const name = user.nameIsPlaceholder ? null : nameForEmail(user.name);
  const hello = name ? `Hi ${name}` : "Hi there";
  await mailWithLink(ctx, user, "Your Resolution Bingo sign-in link", (link) => ({
    preview: "One tap and you're in. No password needed.",
    heading: `${hello}, here's your sign-in link`,
    paragraphs: ["Tap the button to open your bingo card. It signs you in on this device, with no password to remember."],
    button: { label: "Sign in", url: to ? `${link}&to=${to}` : link },
    footnote: "This link is personal to you, so please don't forward this email.",
  }), { token });
}

/** For someone who has just joined and is already in: their way back. Opening it confirms the address is theirs. */
export async function sendWelcomeEmail(ctx: Ctx, user: User, { groupName, to, token }: { groupName?: string; to?: string; token?: string } = {}): Promise<void> {
  const name = nameForEmail(user.name);
  const group = groupName && nameForEmail(groupName);
  await mailWithLink(ctx, user, "Keep this: your way back into Resolution Bingo", (link) => ({
    preview: "Opens your card on any phone or computer. No password needed.",
    heading: `${name ? `${name}, you're` : "You're"} in`,
    paragraphs: [
      `${group ? `You've joined ${group}. ` : ""}Keep this email: the button opens your card on any phone or computer, with no password to remember.`,
      "Tap it once now and we'll know this address is really yours.",
    ],
    button: { label: "Open my card", url: to ? `${link}&to=${to}` : link },
    footnote: "This link is personal to you, so please don't forward this email. If you didn't join, you can ignore it.",
  }), { token });
}

/** This person's browsers that are on hold until they say whether it was them. */
const waitingFor = (userId: string) => and(eq(sessions.userId, userId), isNotNull(sessions.heldAt), isNull(sessions.refusedAt));

/** Somebody typed this person's address to be let in. It may decide what they're asked about another browser; see otherBrowser. */
export async function noteAsked(ctx: Ctx, user: User): Promise<void> {
  const unanswered = ctx.db.select({ id: sessions.id }).from(sessions).where(waitingFor(user.id));
  await ctx.db.update(users).set({ askedToGetInAt: ctx.now() }).where(and(eq(users.id, user.id), or(isNull(users.emailConfirmedAt), exists(unanswered))));
}

/** Someone with an account typed their address on an invite. "wait": they've been sent several already. */
export async function emailWayIn(ctx: Ctx, user: User, to?: string): Promise<"sent" | "wait" | "failed"> {
  // Even when no email goes out, or someone already in the account could use up the limit to hide that the real person asked.
  await noteAsked(ctx, user);
  const link = await newLink(ctx, user, { limit: true });
  if (link.token === null) return link.why === "too many" ? "wait" : link.why === "moved" ? "failed" : "sent";
  try {
    await sendSignInEmail(ctx, user, { to, token: link.token });
    return "sent";
  } catch (err) {
    console.error("sign-in email failed", err);
    return "failed";
  }
}

/**
 * Before an address is confirmed: send its link again, or put a typo right. A new address cancels the
 * links sent to the old one, which may belong to somebody else.
 */
export async function confirmEmailAgain(ctx: Ctx, viewer: Viewer, rawEmail?: string): Promise<{ email: string }> {
  const { user } = viewer;
  const email = rawEmail === undefined ? user.email : normalizeEmail(rawEmail);
  const confirmed = () => new AppError(409, "confirmed", "Your address is already confirmed.");
  const taken = () => new AppError(409, "email_taken", "That address already has an account. Sign out on the Me page, then sign in with it.");
  // The site admin's address never goes to someone who only typed it.
  if (email !== user.email && ctx.siteAdminEmails.includes(email)) throw taken();
  try {
    const token = await ctx.db.transaction(async (tx) => {
      // Locked first, so a link being opened right now either counts as confirming the old address or is cancelled.
      const [now] = await tx.select().from(users).where(eq(users.id, user.id)).for("update");
      if (!now || now.emailConfirmedAt) throw confirmed();
      const changed = email !== now.email;
      const link = await newLink({ ...ctx, db: tx as unknown as Ctx["db"] }, now, { limit: true, gap: !changed });
      if (link.token === null) throw new AppError(409, "too_many", link.why === "just sent" ? "We've only just sent one. Give it a minute to arrive." : "We've sent a few already. Please wait an hour before trying again.");
      if (changed) {
        await tx.update(users).set({ email }).where(eq(users.id, user.id));
        await tx.update(loginTokens).set({ revokedAt: ctx.now() }).where(and(eq(loginTokens.userId, user.id), isNull(loginTokens.revokedAt), ne(loginTokens.tokenHash, hashToken(link.token))));
      }
      return link.token;
    });
    await ctx.afterReply(() => sendWelcomeEmail(ctx, { ...user, email }, { token }).catch((err) => console.error("welcome email failed", err)));
  } catch (err) {
    throw hasPgCode(err, "23505") ? taken() : err;
  }
  return { email };
}

/** Tell someone the site admin has put them in charge of a new group. */
export async function sendRunGroupEmail(ctx: Ctx, user: User, from: string, groupName: string): Promise<boolean> {
  return mailWithLink(ctx, user, `You're running ${groupName} on Resolution Bingo`, (link) => ({
    preview: `${from} started a bingo and put you in charge.`,
    heading: `You're running ${groupName}`,
    paragraphs: [
      `${from} started a New Year's resolution bingo called ${groupName} and made you its admin.`,
      "Sign in to write your own 24 resolutions, invite everyone else, and set the date they're due.",
    ],
    button: { label: "Get started", url: link },
    footnote: "This link signs you in and is personal to you, so please don't forward this email.",
  }));
}

/**
 * "Email me a link" from the sign-in page. Unknown emails get no email and no
 * error, so the page never reveals who has an account. A site admin's email is
 * created on first use, which is how the very first account comes to exist.
 */
export async function requestSignIn(ctx: Ctx, rawEmail: string): Promise<void> {
  const email = normalizeEmail(rawEmail);
  let [user] = await ctx.db.select().from(users).where(eq(users.email, email));
  if (!user && ctx.siteAdminEmails.includes(email)) {
    [user] = await ctx.db
      .insert(users)
      .values({ email, name: defaultName(email), nameIsPlaceholder: true, isSiteAdmin: true })
      .returning();
  }
  if (!user) return;
  // A mail failure is logged, never shown: that would give away which addresses have an account.
  await emailWayIn(ctx, user);
}

/**
 * Exchange a sign-in link token for a session token (to be set as a cookie). `here` is the session this
 * browser already had, which the new one replaces.
 *
 * The first link opened confirms the address. Until then anyone with an invite could have typed it, so
 * other browsers already in the account are put on hold until this person says they were theirs.
 */
export async function signInWithToken(ctx: Ctx, token: string, here?: string): Promise<string> {
  const now = ctx.now();
  const valid = and(eq(loginTokens.tokenHash, hashToken(token)), gt(loginTokens.expiresAt, now), isNull(loginTokens.revokedAt));
  const userId = await ctx.db.transaction(async (tx) => {
    const badLink = () => new AppError(401, "bad_link", "This sign-in link is no longer valid.");
    const [link] = await tx.select({ userId: loginTokens.userId }).from(loginTokens).where(valid);
    if (!link) throw badLink();
    const [user] = await tx.select().from(users).where(eq(users.id, link.userId)).for("update");
    // Looked at again now the account is locked: its address may just have been changed, which cancels the link.
    if (!user || !(await tx.select({ id: loginTokens.id }).from(loginTokens).where(valid)).length) throw badLink();
    if (here) await tx.delete(sessions).where(and(eq(sessions.userId, user.id), eq(sessions.tokenHash, hashToken(here))));
    if (!user.emailConfirmedAt) await tx.update(sessions).set({ heldAt: now }).where(and(eq(sessions.userId, user.id), isNull(sessions.heldAt)));
    const shouldBeAdmin = ctx.siteAdminEmails.includes(user.email);
    if (user.isSiteAdmin !== shouldBeAdmin || !user.emailConfirmedAt) {
      await tx.update(users).set({ isSiteAdmin: shouldBeAdmin, emailConfirmedAt: user.emailConfirmedAt ?? now }).where(eq(users.id, user.id));
    }
    return user.id;
  });
  return startSession(ctx, userId);
}

/** Put an unconfirmed account's browsers on hold, when it's about to be trusted with more than it joined for. */
export async function holdUnconfirmed(ctx: Ctx, userId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    // Locked, so a link being opened right now is either waited for, or finds nothing left to hold.
    const [now] = await tx.select({ confirmed: users.emailConfirmedAt }).from(users).where(eq(users.id, userId)).for("update");
    if (now && !now.confirmed) await tx.update(sessions).set({ heldAt: ctx.now() }).where(and(eq(sessions.userId, userId), isNull(sessions.heldAt)));
  });
}

/**
 * Another browser that's on hold: when it got in, and when this person asked to be let in, if that was
 * later. Someone who had to ask may well not be the one who was already there.
 */
export async function otherBrowser(ctx: Ctx, user: User): Promise<{ since: Date; askedAt: Date | null } | null> {
  const [s] = await ctx.db.select({ since: sessions.createdAt }).from(sessions).where(waitingFor(user.id)).orderBy(sessions.createdAt).limit(1);
  const asked = user.askedToGetInAt;
  return s ? { since: s.since, askedAt: asked && asked > s.since ? asked : null } : null;
}

/** Whose account this browser is on hold for. Otherwise null. */
export async function onHold(ctx: Ctx, sessionToken: string | undefined): Promise<{ userId: string; email: string } | null> {
  if (!sessionToken) return null;
  const [s] = await ctx.db
    .select({ userId: users.id, email: users.email })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(sessionToken)), gt(sessions.expiresAt, ctx.now()), isNotNull(sessions.heldAt)));
  return s ?? null;
}

/** "Was that you?" Yes lets the browsers on hold back in; no keeps them out for good. */
export async function answerOtherBrowser(ctx: Ctx, viewer: Viewer, mine: boolean): Promise<void> {
  // Only someone who has opened the emailed link can vouch for the others.
  if (!viewer.user.emailConfirmedAt) throw new AppError(403, "forbidden", "Open the link we emailed you first.");
  await ctx.db.update(sessions).set(mine ? { heldAt: null } : { refusedAt: ctx.now() }).where(waitingFor(viewer.user.id));
}

/** A new session for this person. Returns the token for their cookie. */
export async function startSession(ctx: Ctx, userId: string): Promise<string> {
  const sessionToken = newToken();
  await ctx.db.insert(sessions).values({ userId, tokenHash: hashToken(sessionToken), createdAt: ctx.now(), expiresAt: new Date(ctx.now().getTime() + SESSION_TTL) });
  return sessionToken;
}

export type Viewer = {
  /** Whose account requests act in (differs from `actor` under admin "view as"). */
  user: User;
  /** Who is really signed in. */
  actor: User;
};

export async function getViewer(ctx: Ctx, sessionToken: string | undefined): Promise<Viewer | null> {
  if (!sessionToken) return null;
  const [session] = await ctx.db
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hashToken(sessionToken)), gt(sessions.expiresAt, ctx.now()), isNull(sessions.heldAt)));
  if (!session) return null;
  const [row] = await ctx.db.select().from(users).where(eq(users.id, session.userId));
  if (!row) return null;
  // Site admin follows the current config, not what was true at sign-in, and only for someone who has shown the address is theirs.
  const actor = { ...row, isSiteAdmin: Boolean(row.emailConfirmedAt) && ctx.siteAdminEmails.includes(row.email) };
  let user = actor;
  if (session.actingAsUserId && actor.isSiteAdmin) {
    const [target] = await ctx.db.select().from(users).where(eq(users.id, session.actingAsUserId));
    if (target) user = target;
  }
  return { user, actor };
}

/** Profile and preference changes from the Me page. */
export async function updateMe(
  ctx: Ctx,
  viewer: Viewer,
  patch: Partial<Pick<User, "name" | "largeText" | "emailOnTicks" | "emailMonthly" | "avatarColor">>,
) {
  if (patch.name !== undefined && !patch.name.trim()) {
    throw new AppError(400, "name_required", "Please enter your name.");
  }
  const clean = {
    ...patch,
    ...(patch.name !== undefined ? { name: patch.name.trim(), nameIsPlaceholder: false } : {}),
  };
  if (Object.keys(clean).length) await ctx.db.update(users).set(clean).where(eq(users.id, viewer.user.id));
}

export async function signOut(ctx: Ctx, sessionToken: string): Promise<void> {
  await ctx.db.delete(sessions).where(eq(sessions.tokenHash, hashToken(sessionToken)));
}

/** Ends every session and cancels every emailed link for this user. */
export async function signOutEverywhere(ctx: Ctx, userId: string): Promise<void> {
  await ctx.db.delete(sessions).where(eq(sessions.userId, userId));
  await ctx.db
    .update(loginTokens)
    .set({ revokedAt: ctx.now() })
    .where(and(eq(loginTokens.userId, userId), isNull(loginTokens.revokedAt)));
}
