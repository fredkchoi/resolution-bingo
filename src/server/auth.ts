import { and, eq, gt, isNull } from "drizzle-orm";
import { loginTokens, sessions, users } from "@/db/schema";
import { AppError, normalizeEmail, type Ctx } from "./context";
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

/**
 * Email someone a reusable, year-long sign-in link. Every email carries one. Add `&to=` and a screen
 * (see safeScreen) to the link to open that screen instead of the front page. A "notice" is news rather than a link they asked for, so it doesn't use up their sign-in requests.
 */
export async function mailWithLink(
  ctx: Ctx,
  user: User,
  subject: string,
  content: (link: string) => EmailContent,
  kind: "sign_in" | "notice" = "sign_in",
): Promise<void> {
  const token = newToken();
  const tokenHash = hashToken(token);
  await ctx.db.insert(loginTokens).values({
    userId: user.id,
    tokenHash,
    kind,
    createdAt: ctx.now(),
    expiresAt: new Date(ctx.now().getTime() + LOGIN_LINK_TTL),
  });
  const { html, text } = renderEmail(content(`${ctx.appUrl}/api/auth/verify?token=${token}`));
  try {
    await ctx.sendMail({ to: user.email, subject, text, html });
  } catch (err) {
    // Let them ask again right away. The link stays valid (a slow send may still arrive) and still counts toward the hourly limit.
    await ctx.db
      .update(loginTokens)
      .set({ createdAt: new Date(ctx.now().getTime() - SIGN_IN_EMAIL_GAP) })
      .where(eq(loginTokens.tokenHash, tokenHash));
    throw err;
  }
}

export async function sendSignInEmail(ctx: Ctx, user: User): Promise<void> {
  // An account nobody has named yet is greeted without the placeholder made from its email.
  const name = user.nameIsPlaceholder ? null : nameForEmail(user.name);
  const hello = name ? `Hi ${name}` : "Hi there";
  await mailWithLink(ctx, user, "Your Resolution Bingo sign-in link", (link) => ({
    preview: "One tap and you're in. No password needed.",
    heading: `${hello}, here's your sign-in link`,
    paragraphs: ["Tap the button to open your bingo card. It signs you in on this device, with no password to remember."],
    button: { label: "Sign in", url: link },
    footnote: "This link is personal to you, so please don't forward this email.",
  }));
}

/** Tell someone the site admin has put them in charge of a new group. */
export async function sendRunGroupEmail(ctx: Ctx, user: User, from: string, groupName: string): Promise<void> {
  await mailWithLink(ctx, user, `You're running ${groupName} on Resolution Bingo`, (link) => ({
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
  // At most 5 link emails per person per hour, so nobody can flood an inbox or the Gmail quota.
  const recent = await ctx.db
    .select({ createdAt: loginTokens.createdAt })
    .from(loginTokens)
    .where(
      and(
        eq(loginTokens.userId, user.id),
        eq(loginTokens.kind, "sign_in"),
        gt(loginTokens.createdAt, new Date(ctx.now().getTime() - 60 * 60 * 1000)),
      ),
    );
  if (recent.length >= 5) return;
  // The page's countdown can be skipped by reloading, so the gap is enforced here too.
  const gapStart = ctx.now().getTime() - SIGN_IN_EMAIL_GAP;
  if (recent.some((t) => t.createdAt.getTime() > gapStart)) return;
  try {
    await sendSignInEmail(ctx, user);
  } catch (err) {
    // Never let a mail failure show up as an error only for real accounts.
    console.error("sign-in email failed", err);
  }
}

/** Exchange a sign-in link token for a session token (to be set as a cookie). */
export async function signInWithToken(ctx: Ctx, token: string): Promise<string> {
  const now = ctx.now();
  const [row] = await ctx.db
    .select()
    .from(loginTokens)
    .where(
      and(
        eq(loginTokens.tokenHash, hashToken(token)),
        gt(loginTokens.expiresAt, now),
        isNull(loginTokens.revokedAt),
      ),
    );
  if (!row) throw new AppError(401, "bad_link", "This sign-in link is no longer valid.");
  const [user] = await ctx.db.select().from(users).where(eq(users.id, row.userId));
  const shouldBeAdmin = ctx.siteAdminEmails.includes(user.email);
  if (user.isSiteAdmin !== shouldBeAdmin || !user.emailConfirmedAt) {
    await ctx.db.update(users).set({ isSiteAdmin: shouldBeAdmin, emailConfirmedAt: user.emailConfirmedAt ?? now }).where(eq(users.id, user.id));
  }
  const sessionToken = newToken();
  await ctx.db.insert(sessions).values({
    userId: row.userId,
    tokenHash: hashToken(sessionToken),
    expiresAt: new Date(now.getTime() + SESSION_TTL),
  });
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
    .where(and(eq(sessions.tokenHash, hashToken(sessionToken)), gt(sessions.expiresAt, ctx.now())));
  if (!session) return null;
  const [row] = await ctx.db.select().from(users).where(eq(users.id, session.userId));
  if (!row) return null;
  // Site admin follows the current config, not what was true at sign-in.
  const actor = { ...row, isSiteAdmin: ctx.siteAdminEmails.includes(row.email) };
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
