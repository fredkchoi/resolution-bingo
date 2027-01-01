import { send } from "@vercel/queue";
import { cookies } from "next/headers";
import { after } from "next/server";
import nodemailer, { type Transporter } from "nodemailer";
import { getDb } from "@/db";
import { getViewer, onHold, type Viewer } from "./auth";
import { AppError, type Ctx, hasPgCode } from "./context";
import { labelWithClaude } from "./labels";
import { sendTickEmails } from "./tickEmails";
import { SESSION_TTL } from "./tokens";

export const SESSION_COOKIE = "rb_session";

let transport: Transporter | undefined;

/** Gmail SMTP with an app password, the same approach as five-iron-scraper's notifier.py. */
async function sendMail(mail: { to: string; subject: string; text: string; html?: string }) {
  const user = process.env.SENDER_EMAIL;
  const pass = process.env.SENDER_PASSWORD;
  if (!user || !pass) {
    // Sign-in links must never end up in production logs.
    if (process.env.NODE_ENV === "production") throw new Error("SENDER_EMAIL / SENDER_PASSWORD are not set");
    // Local development without email set up: print the message instead.
    console.log(`[email not sent] to=${mail.to} subject=${mail.subject}\n${mail.text}`);
    return;
  }
  transport ??= nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 587,
    requireTLS: true,
    // Give up (and log it) well before the hosting time limit if Gmail stalls.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    auth: { user, pass },
  });
  await transport.sendMail({ from: `Resolution Bingo <${user}>`, ...mail });
}

/** On Vercel, a message that its queue holds back until it's time; see api/queues/tick-emails. Elsewhere, a timer. */
async function wakeForTickEmails(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  // After the answer has gone out, so a tick never waits on this.
  after(async () => {
    try {
      if (process.env.VERCEL) await send("tick-emails", {}, { delaySeconds: seconds });
      else setTimeout(() => sendTickEmails(getCtx()).catch((err) => console.error("tick emails failed", err)), seconds * 1000).unref();
    } catch (err) {
      console.error("couldn't schedule the tick emails; the next tick will send them", err);
    }
  });
}

/** The live site. Change this line if the address ever changes. */
const PRODUCTION_URL = "https://resolutionbingo.vercel.app";

/**
 * The site's public address, used to build links in emails. The live site uses the address
 * above, not a setting, because a mistyped one would send sign-in links (which carry a
 * secret) to somebody else's site. APP_URL is for everywhere else.
 */
function appUrl(): string {
  if (process.env.VERCEL_ENV === "production") return PRODUCTION_URL;
  const explicit = process.env.APP_URL?.trim();
  if (explicit) {
    try {
      // Keep only scheme and host, so a pasted path, "#signin" or trailing slash does no harm.
      const url = new URL(explicit);
      // "localhost:3000" parses as a URL with scheme "localhost:", whose origin is "null".
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // falls through to the message below
    }
    console.error("APP_URL must start with http:// or https://; ignoring it");
  }
  return "http://localhost:3000";
}

export function getCtx(): Ctx {
  return {
    // Lazy, so building the app does not need a database.
    get db() {
      return getDb();
    },
    sendMail,
    afterReply: (fn) => after(fn),
    wakeForTickEmails,
    now: () => new Date(),
    appUrl: appUrl(),
    siteAdminEmails: (process.env.SITE_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
    labelSquares: labelWithClaude,
  };
}

/** Whoever is signed in on this browser, if anyone. */
export async function maybeViewer(ctx: Ctx): Promise<Viewer | null> {
  return getViewer(ctx, (await cookies()).get(SESSION_COOKIE)?.value);
}

/** Sign this browser in. */
export async function setSession(req: Request, session: string) {
  (await cookies()).set(SESSION_COOKIE, session, {
    httpOnly: true,
    secure: new URL(req.url).protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL / 1000,
  });
}

export async function requireViewer(ctx: Ctx): Promise<Viewer> {
  const viewer = await maybeViewer(ctx);
  if (viewer) return viewer;
  const hold = await onHold(ctx, (await cookies()).get(SESSION_COOKIE)?.value);
  if (hold) throw new AppError(401, "on_hold", `The link we sent to ${hold.email} was opened in another browser.`, { userId: hold.userId });
  throw new AppError(401, "signed_out", "Please sign in.");
}

/**
 * Whoever is signed in, if that's still the person the page was showing. Another tab may have signed
 * someone else in since, and what this page sends must not land on their account.
 */
export async function requireSameViewer(ctx: Ctx, expected: string | undefined): Promise<Viewer> {
  const viewer = await requireViewer(ctx);
  if (expected && expected !== viewer.user.id) throw new AppError(409, "someone_else", "Someone else has signed in on this browser since. Reload the page and try again.");
  return viewer;
}

type Joining = { person?: { name: string; email: string }; as?: string; name?: string; email?: string };
/** The form that was filled in, or whoever is signed in. */
export async function whoJoins(ctx: Ctx, b: Joining) {
  if (b.person) return b.person;
  if (b.name && b.email) return { name: b.name, email: b.email };
  return requireSameViewer(ctx, b.as);
}

/** Wrap a route handler: JSON out, AppError and validation errors mapped to status codes. */
export function api<A extends unknown[]>(fn: (ctx: Ctx, ...args: A) => Promise<unknown>) {
  return async (...args: A): Promise<Response> => {
    try {
      const result = await fn(getCtx(), ...args);
      if (result instanceof Response) return result;
      return Response.json(result ?? { ok: true });
    } catch (err) {
      if (err instanceof AppError) {
        return Response.json({ ...err.details, error: err.code, message: err.message }, { status: err.status });
      }
      // Malformed JSON body, or an id in the URL that is not a UUID.
      if (err instanceof SyntaxError) {
        return Response.json({ error: "invalid", message: "Bad request." }, { status: 400 });
      }
      if (hasPgCode(err, "22P02")) {
        return Response.json({ error: "not_found", message: "Not found." }, { status: 404 });
      }
      if (err && typeof err === "object" && "issues" in err) {
        return Response.json({ error: "invalid", message: "Check the form and try again." }, { status: 400 });
      }
      // Next.js signals redirects and build-time prerender bail-outs with tagged errors; pass them on.
      if (err && typeof err === "object" && "digest" in err) throw err;
      console.error(err);
      return Response.json({ error: "server", message: "Something went wrong." }, { status: 500 });
    }
  };
}
