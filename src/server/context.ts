import type { DB } from "@/db";

export type Mail = { to: string; subject: string; text: string; html?: string };

/** Everything the service layer needs from the outside world. Tests pass fakes. */
export type Ctx = {
  db: DB;
  sendMail: (mail: Mail) => Promise<void>;
  now: () => Date;
  appUrl: string;
  siteAdminEmails: string[];
};

export class AppError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
