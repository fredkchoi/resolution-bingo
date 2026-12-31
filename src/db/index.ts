import { drizzle } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema";

/** Driver-agnostic handle, so the same code runs on Postgres and on the in-memory test database. */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

let cached: DB | undefined;

export function getDb(): DB {
  if (!cached) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    cached = drizzle(postgres(url, { prepare: false }), { schema }) as unknown as DB;
  }
  return cached;
}

export { schema };
