import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const groupRole = pgEnum("group_role", ["admin", "member"]);
export const boardStatus = pgEnum("board_status", ["draft", "locked"]);
export const difficulty = pgEnum("difficulty", ["easy", "medium", "hard"]);
export const eventType = pgEnum("event_type", [
  "tick",
  "untick",
  "edit_text",
  "lock",
  "admin_override",
]);
export const emailStatus = pgEnum("email_status", [
  "none",
  "pending",
  "sent",
  "cancelled",
]);

/** A person. The same user row carries across years and groups. */
export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(), // stored lower-cased
  /** When they first opened a link we emailed them. Until then the address may be a typo, so it gets no news. */
  emailConfirmedAt: timestamp("email_confirmed_at", { withTimezone: true }),
  /** The last time somebody typed this address to be let in, before that or while another browser was on hold. See otherBrowser in auth. */
  askedToGetInAt: timestamp("asked_to_get_in_at", { withTimezone: true }),
  name: text("name").notNull(),
  /** True only for an account auto-created from an email, until its owner types a name. */
  nameIsPlaceholder: boolean("name_is_placeholder").notNull().default(false),
  avatarColor: text("avatar_color").notNull().default("#5b7cfa"),
  avatarUrl: text("avatar_url"), // phase 3: uploaded photo
  largeText: boolean("large_text").notNull().default(false),
  isSiteAdmin: boolean("is_site_admin").notNull().default(false),
  emailOnTicks: boolean("email_on_ticks").notNull().default(true),
  emailMonthly: boolean("email_monthly").notNull().default(true),
  createdAt: createdAt(),
});

export const groups = pgTable("groups", {
  id: id(),
  name: text("name").notNull(),
  /** Secret part of the invite link the group admin shares. Rotatable. */
  inviteCode: text("invite_code").notNull().unique(),
  createdAt: createdAt(),
});

/** One-time links the site admin hands out so someone can create a group. */
export const groupCreateLinks = pgTable("group_create_links", {
  id: id(),
  tokenHash: text("token_hash").notNull().unique(),
  note: text("note"), // who it was made for
  /** Kept while the link is unused, so the site admin can copy it again. Cleared once it's used. */
  token: text("token"),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  usedByGroupId: uuid("used_by_group_id").references(() => groups.id, { onDelete: "set null" }),
  usedAt: timestamp("used_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: groupRole("role").notNull().default("member"),
    /** Set when a group admin removes someone. The row stays so past boards survive. */
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [unique("one_membership_per_group").on(t.groupId, t.userId)],
);

/** A group's bingo for one calendar year, with that year's entry deadline. */
export const seasons = pgTable(
  "seasons",
  {
    id: id(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    /** Null means no deadline: people lock whenever they are ready. */
    deadline: timestamp("deadline", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [unique("one_season_per_group_year").on(t.groupId, t.year)],
);

export const boards = pgTable(
  "boards",
  {
    id: id(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => seasons.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    theme: text("theme").notNull().default("periwinkle"),
    status: boardStatus("status").notNull().default("draft"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    /** Group admin can let one person submit after the season deadline. */
    deadlineOverride: timestamp("deadline_override", { withTimezone: true }),
    /** Saves of the draft are numbered, and the last few are remembered by ID; see `Saves` in lib/draft. */
    draftSeq: integer("draft_seq").notNull().default(0),
    draftLog: text("draft_log").array().notNull().default([]),
    createdAt: createdAt(),
  },
  // One board per member per year.
  (t) => [unique("one_board_per_member_season").on(t.seasonId, t.membershipId)],
);

export const resolutions = pgTable(
  "resolutions",
  {
    id: id(),
    boardId: uuid("board_id")
      .notNull()
      .references(() => boards.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    difficulty: difficulty("difficulty").notNull(),
    /** 0-24, row-major; 12 (the centre) is the free Birthday square. Null until locked. */
    position: integer("position"),
    /** Two or three words for the small grid square, written at lock time. */
    shortLabel: text("short_label"),
    iconKey: text("icon_key"), // library icon chosen by the icon agent
    iconSvg: text("icon_svg"), // sanitized custom icon when nothing in the library fits
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("one_resolution_per_square").on(t.boardId, t.position),
    check("position_on_board", sql`${t.position} between 0 and 24 and ${t.position} <> 12`),
  ],
);

/** Emailed sign-in links. Long-lived and reusable; revocable ("sign out everywhere"). */
export const loginTokens = pgTable("login_tokens", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  /** "sign_in" for links people asked for, which are rate-limited. "notice" for the ones inside other emails, which aren't. */
  kind: text("kind").notNull().default("sign_in"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  /**
   * Set when someone confirms the account's address from a different browser: this one was let in before
   * anyone had shown the address was theirs, so it waits until they say it was them. See confirm in auth.
   */
  heldAt: timestamp("held_at", { withTimezone: true }),
  /** They said it wasn't them. It stays on hold for good, rather than being deleted, so that browser can still say what happened. */
  refusedAt: timestamp("refused_at", { withTimezone: true }),
  /** Site admin "view as": whose account this session is currently acting in. */
  actingAsUserId: uuid("acting_as_user_id").references(() => users.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** Who has been told what, so a retry or a second run never sends the same news to the same person twice. */
export const mailLog = pgTable(
  "mail_log",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    createdAt: createdAt(),
    /** Null while the email is on its way, or if sending it was cut short. */
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [unique("told_once").on(t.userId, t.key)],
);

/** Activity + audit log. Tick rows double as the queue for delayed group emails. */
export const events = pgTable("events", {
  id: id(),
  boardId: uuid("board_id")
    .notNull()
    .references(() => boards.id, { onDelete: "cascade" }),
  resolutionId: uuid("resolution_id").references(() => resolutions.id, {
    onDelete: "set null",
  }),
  type: eventType("type").notNull(),
  /** Who was really signed in (differs from the board owner under "view as"). */
  actorUserId: uuid("actor_user_id")
    .notNull()
    .references(() => users.id),
  detail: text("detail"),
  emailStatus: emailStatus("email_status").notNull().default("none"),
  emailDueAt: timestamp("email_due_at", { withTimezone: true }),
  createdAt: createdAt(),
});
