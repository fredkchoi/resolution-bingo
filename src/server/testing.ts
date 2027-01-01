import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";
import type { DB } from "@/db";
import type { Ctx, Mail } from "./context";
import { fallbackLabel } from "./labels";

/** In-memory Postgres with the real migrations applied, plus a captured outbox and a movable clock. */
export async function testCtx() {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  const outbox: Mail[] = [];
  const wakeUps: number[] = [];
  let now = new Date("2027-01-02T12:00:00Z");
  const ctx: Ctx = {
    db: db as unknown as DB,
    sendMail: async (m) => void outbox.push(m),
    afterReply: (fn) => fn(),
    wakeForTickEmails: async (ms) => void wakeUps.push(ms),
    now: () => now,
    appUrl: "https://bingo.test",
    siteAdminEmails: ["fred@example.com"],
    labelSquares: async (texts) => texts.map(fallbackLabel),
  };
  return {
    ctx,
    outbox,
    wakeUps,
    setNow: (d: Date) => (now = d),
    /** Pull the sign-in token out of the most recent email to this address. */
    lastToken: (email: string) => {
      const mail = [...outbox].reverse().find((m) => m.to === email);
      return mail?.text.match(/token=([\w-]+)/)?.[1];
    },
  };
}
