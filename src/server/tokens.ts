import { createHash, randomBytes } from "node:crypto";

/** Random URL-safe secret. Only its hash is stored, except for unused create-a-group links, which the site admin can copy again. */
export const newToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export const DAY = 24 * 60 * 60 * 1000;
export const LOGIN_LINK_TTL = 365 * DAY;
/** Shortest time between two sign-in emails to one person. A little under the 30s the page counts down. */
export const SIGN_IN_EMAIL_GAP = 20 * 1000;
export const SESSION_TTL = 365 * DAY;
export const GROUP_LINK_TTL = 30 * DAY;
export const TICK_EMAIL_DELAY = 10 * 60 * 1000;
