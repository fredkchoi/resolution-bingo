import { cookies } from "next/headers";
import nodemailer, { type Transporter } from "nodemailer";
import { getDb } from "@/db";
import { getViewer, type Viewer } from "./auth";
import { AppError, type Ctx } from "./context";
import { labelWithClaude } from "./labels";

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
    now: () => new Date(),
    appUrl: appUrl(),
    siteAdminEmails: (process.env.SITE_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
    labelSquares: labelWithClaude,
  };
}

export async function requireViewer(ctx: Ctx): Promise<Viewer> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const viewer = await getViewer(ctx, token);
  if (!viewer) throw new AppError(401, "signed_out", "Please sign in.");
  return viewer;
}

function hasPgCode(err: unknown, code: string): boolean {
  for (let e = err as { code?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code === code) return true;
  }
  return false;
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
        return Response.json({ error: err.code, message: err.message }, { status: err.status });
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
