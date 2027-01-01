"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { dropEarly, takeEarly } from "./firstLoad";

export class ApiError extends Error {
  /** `about` is whose account it was about, when the browser is on hold. */
  constructor(public status: number, public code: string, message: string, public about?: string) {
    super(message);
  }
}

/** Last answer per path, so moving between pages shows content at once and refreshes behind it. */
const cache = new Map<string, unknown>();
/** Goes up on every change we send; an answer requested before a change may already be out of date. */
let changes = 0;

/** Changes still on their way. */
const pending = new Set<Promise<unknown>>();

export function api<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const method = init?.method ?? (init?.body !== undefined ? "POST" : "GET");
  const run = send<T>(path, method, init?.body);
  if (method !== "GET") {
    const done = run.catch(() => {}).finally(() => pending.delete(done));
    pending.add(done);
  }
  return run;
}

async function send<T>(path: string, method: string, body: unknown): Promise<T> {
  if (method !== "GET") dropEarly();
  try {
    const ask = () =>
      fetch(path, {
        method,
        headers: body !== undefined ? { "content-type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    // One that was asked for early and didn't get through is simply asked again.
    const early = method === "GET" ? takeEarly(path)?.catch(ask) : undefined;
    const res = await (early ?? ask()).catch(() => {
      throw new ApiError(0, "offline", "Couldn't reach the app. Check your connection and try again.");
    });
    const data = await res.json().catch(() => ({}));
    // This browser was put on hold while a page was open. The frame around the page asks again, and says so.
    if (data.error === "on_hold" && path !== "/api/me") window.dispatchEvent(new Event("on-hold"));
    if (!res.ok) throw new ApiError(res.status, data.error ?? "error", data.message ?? "Something went wrong.", data.userId);
    return data as T;
  } finally {
    if (method !== "GET") {
      changes++;
      // Who you are stays, so the menu doesn't flicker; it refreshes on the next page anyway.
      for (const key of cache.keys()) if (key !== "/api/me") cache.delete(key);
    }
  }
}

// Going Back can bring a page back exactly as it was left, even after signing out. If it shows someone's
// own things, cover it and load it again. A half-filled form on a page anyone can open is left alone.
if (typeof window !== "undefined") {
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted || !cache.has("/api/me")) return;
    // Something to tap, in case the loading is stopped or never finishes.
    const cover = document.createElement("div");
    cover.className = "cover";
    const again = document.createElement("button");
    again.className = "btn";
    again.textContent = "Try again";
    again.onclick = () => window.location.reload();
    cover.append("Loading…", again);
    for (const el of document.body.children) el.setAttribute("inert", "");
    document.body.append(cover);
    window.location.reload();
  });
}

const otherUser = (me: Me) => {
  const was = cache.get("/api/me") as Me | undefined;
  return Boolean(was && was.user.id !== me.user.id);
};

/** The last answer for a path, if there is one. */
export const cached = <T,>(path: string) => (cache.get(path) as T | undefined) ?? null;

/**
 * Load JSON on mount, showing the last answer meanwhile. `reload` refetches.
 * `error.status === 401` means signed out. `keep` says which answers may be reused.
 */
export function useApi<T>(path: string | null, keep: (data: T) => boolean = () => true) {
  const [data, setData] = useState<T | null>(() => (path ? cached<T>(path) : null));
  const [error, setError] = useState<ApiError | null>(null);
  const [n, setN] = useState(0);
  const keepRef = useRef(keep);
  useEffect(() => {
    if (!path) return;
    let live = true;
    const at = changes;
    api<T>(path)
      .then((d) => {
        // Something changed while this was on its way: ask again rather than show the old answer.
        if (at !== changes) {
          if (live) setN((x) => x + 1);
          return;
        }
        if (path === "/api/me" && otherUser(d as Me)) {
          // Someone else signed in from another tab. Start clean rather than mix two people's pages.
          window.location.reload();
          return;
        }
        if (pending.size) {
          // A change is still on its way, so this may be the old state. Show it, then ask again.
          Promise.all(pending).then(() => live && setN((x) => x + 1));
        } else if (keepRef.current(d)) cache.set(path, d);
        if (live) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => {
        if (e.status === 401) cache.clear();
        if (live) setError(e);
      });
    return () => {
      live = false;
    };
  }, [path, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { data, error, reload, setData };
}

export type Square = {
  id: string;
  text: string;
  difficulty: "easy" | "medium" | "hard";
  position: number | null;
  shortLabel: string | null;
  iconKey: string | null;
  completedAt: string | null;
};
export type Me = {
  user: { id: string; name: string; nameIsPlaceholder: boolean; email: string; emailConfirmed: boolean; avatarColor: string; largeText: boolean; emailOnTicks: boolean; emailMonthly: boolean };
  /** Another browser that's on hold until they say whether it was them: when it got in, and when they asked for a link, if that was later. */
  otherBrowser: { since: string; askedAt: string | null } | null;
  isSiteAdmin: boolean;
  viewingAs: boolean;
  groups: { id: string; name: string; role: "admin" | "member" }[];
};
export type GroupView = {
  group: { id: string; name: string; inviteCode?: string };
  season: { id: string; year: number; deadline: string | null };
  myRole: "admin" | "member" | null;
  myMembershipId: string | null;
  /** The group's due date, or yours if you were given longer. */
  myDeadline: string | null;
  members: {
    membershipId: string;
    role: "admin" | "member";
    userId: string;
    name: string;
    avatarColor: string;
    board: null | { id: string; status: "draft" | "locked"; theme: string; entered: number; done: number; squares: Square[] | null };
  }[];
  removedMembers?: { membershipId: string; name: string }[];
};
export type MyBoard = {
  board: { id: string; status: "draft" | "locked"; theme: string; deadlineOverride: string | null; draftSeq: number; draftLog: string[] };
  season: { year: number; deadline: string | null };
  resolutions: Square[];
};

export type OtherBoards = {
  boards: { groupId: string; name: string; items: { text: string; difficulty: Square["difficulty"]; done: boolean }[] }[];
};

/** YYYY-MM-DD in the viewer's own time zone, for date inputs. */
export const localDay = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
/** First and last day the date inputs accept. */
export const MIN_DAY = "2020-01-01";
export const MAX_DAY = "2100-12-31";
/** End of a YYYY-MM-DD day in the viewer's time zone, or null for an empty or impossible date. */
export const endOfDay = (d: string) => (/^\d{4}-\d\d-\d\d$/.test(d) && d >= MIN_DAY && d <= MAX_DAY ? new Date(`${d}T23:59:00`).toISOString() : null);
/** "at 2:10 PM", with the day in front unless it's today. */
export const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  const time = `at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  return d.toDateString() === new Date().toDateString() ? time : `on ${fmtDate(iso)} ${time}`;
};
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" });

/** A due date. It's set as the end of a day where the admin lives; anywhere that isn't also the end of the day gets the time too. */
export const fmtDue = (iso: string) => {
  const d = new Date(iso);
  if (d.getHours() === 23 && d.getMinutes() === 59) return fmtDate(iso);
  return `${fmtDate(iso)} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
};

const noop = () => () => {};
/** A query-string value from the address bar. Null if it isn't in the address; undefined in the ready-made page, before there is an address to look at. */
export function useQueryParam(key: string): string | null | undefined {
  return useSyncExternalStore(
    noop,
    () => new URLSearchParams(window.location.search).get(key),
    () => undefined,
  );
}
