import type { DB } from "@/db";

export type Mail = { to: string; subject: string; text: string; html?: string };

/** Everything the service layer needs from the outside world. Tests pass fakes. */
export type Ctx = {
  db: DB;
  sendMail: (mail: Mail) => Promise<void>;
  /** Have `sendTickEmails` run this many milliseconds from now. May fail; the next tick makes up for it. */
  wakeForTickEmails: (ms: number) => Promise<void>;
  /** Do something once the answer has gone out, such as a slow email. It must deal with its own errors. */
  afterReply: (fn: () => Promise<void>) => void | Promise<void>;
  now: () => Date;
  appUrl: string;
  siteAdminEmails: string[];
  /** Short label + icon for each resolution, in order. May fail; callers fall back. */
  labelSquares: (texts: string[]) => Promise<{ shortLabel: string; iconKey: string }[]>;
};

export class AppError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 502,
    public code: string,
    message: string,
    /** More for the page to go on. */
    public details: Record<string, string> = {},
  ) {
    super(message);
  }
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Did the database give this error code, however deeply it is wrapped? */
export function hasPgCode(err: unknown, code: string): boolean {
  for (let e = err as { code?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code === code) return true;
  }
  return false;
}
