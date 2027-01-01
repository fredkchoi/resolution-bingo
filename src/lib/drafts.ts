"use client";
import { api, type MyBoard } from "./client";
import type { DraftItem } from "./draft";
import { DraftStore, type DraftDeps, type Loaded } from "./draftStore";
import { sameName } from "./words";

const KEY = "rb-draft:";
const storage: DraftDeps["storage"] = {
  read(key) {
    try {
      return JSON.parse(localStorage.getItem(KEY + key) ?? "null");
    } catch {
      return null;
    }
  },
  write(key, value) {
    try {
      if (value === null) localStorage.removeItem(KEY + key);
      else localStorage.setItem(KEY + key, JSON.stringify(value));
    } catch {
      // Storage can be off or full. Saving to the server still works.
    }
  },
};
const loadedOf = (b: MyBoard): Loaded => ({
  seq: b.board.draftSeq,
  log: b.board.draftLog,
  theme: b.board.theme,
  items: b.resolutions.map((r) => ({ text: r.text, difficulty: r.difficulty })),
});
const deps: DraftDeps = {
  put: async (url, body) => (await api<MyBoard>(url, { method: "PUT", body })).board.draftSeq,
  get: async (url) => {
    const b = await api<MyBoard>(url);
    return { ...loadedOf(b), status: b.board.status };
  },
  storage,
};

/** Every card this tab has written on, by board. */
const stores = new Map<string, DraftStore>();

/** The card for a board that was just loaded. */
export function openDraft(loaded: MyBoard, url: string): DraftStore {
  const fresh = loadedOf(loaded);
  const had = stores.get(loaded.board.id);
  if (had && had.state.status !== "locked") {
    had.reopen(fresh);
    return had;
  }
  const store = new DraftStore(loaded.board.id, url, fresh, deps);
  stores.set(loaded.board.id, store);
  return store;
}

/**
 * What someone wrote before they opened their emailed link. If they mistyped their address, whoever has it
 * can end up with the account, and this is how their words come along when they join again. Cards are
 * private while they're being written, and a browser can be shared, so it's only ever offered to an
 * unconfirmed account with the same name. The last one it was offered to (`heir`) still gets it once confirmed.
 */
type Copy = { user: string; name: string; at: number; items: DraftItem[]; heir?: string };
type Person = { id: string; name: string; emailConfirmed: boolean };
const KEEP_COPY = 30 * 24 * 60 * 60 * 1000;
const copies = (): [string, Copy][] => {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(`${KEY}copy:`))
      .map((k): [string, Copy] => [k.slice(KEY.length), storage.read(k.slice(KEY.length)) as Copy])
      .filter(([, c]) => Array.isArray(c?.items) && typeof c.name === "string" && c.at > Date.now() - KEEP_COPY)
      .sort(([, a], [, b]) => b.at - a.at);
  } catch {
    return [];
  }
};
export const keepCopy = (boardId: string, { id, name }: Person, items: DraftItem[]) => storage.write(`copy:${boardId}`, items.length ? { user: id, name, at: Date.now(), items } : null);

/** What this account's browser kept, its own or passed on from an earlier typo, for when it's on hold. */
export function writtenAs(user: string | undefined): { name: string; items: DraftItem[] } | null {
  const own = copies().map(([, c]) => c).filter((c) => c.user === user || c.heir === user);
  return own.length ? { name: own[0].name, items: own.flatMap((c) => c.items) } : null;
}
/** What this person wrote here under an earlier account, newest first. */
export function writtenBefore(me: Person): DraftItem[] {
  const theirs = copies().filter(([, c]) => c.user !== me.id && (c.heir === me.id || (!me.emailConfirmed && sameName(c.name, me.name))));
  for (const [key, c] of theirs) if (c.heir !== me.id) storage.write(key, { ...c, heir: me.id });
  return theirs.flatMap(([, c]) => c.items);
}
/** It has been put back, or isn't wanted. */
export const forgetWrittenBefore = (me: Person) => copies().forEach(([key, c]) => c.heir === me.id && storage.write(key, null));
/** This account is safely theirs now. Without one: nobody is signed in here any more, so keep nothing. */
export const forgetCopies = (user?: string) => copies().forEach(([key, c]) => (!user || c.user === user) && storage.write(key, null));

/** The invite someone joined with, in case they have to join again. */
export const keepInvite = (path: string) => storage.write("invite", path);
export const lastInvite = () => {
  const path = storage.read("invite");
  return typeof path === "string" && path.startsWith("/join/") ? path : null;
};

/** Someone is signing out: leave nothing they wrote behind in this browser. */
export function forgetDrafts() {
  stores.clear();
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(KEY)) localStorage.removeItem(key);
  } catch {
    // Nothing stored, then.
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => stores.forEach((s) => s.retry()));
  window.addEventListener("pagehide", () => {
    for (const s of stores.values()) {
      const body = s.lastWords();
      if (body) fetch(s.url, { method: "PUT", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
    }
  });
}

/** Look-alike pairs someone has said are fine, by pairKey. They hold the wording, so locking or signing out clears them. */
export const keptAlike = (boardId: string): string[] => {
  const kept = storage.read(`fine:${boardId}`);
  return Array.isArray(kept) ? kept.filter((k) => typeof k === "string") : [];
};
export const keepAlike = (boardId: string, keys: string[]) => storage.write(`fine:${boardId}`, keys.length ? keys : null);
