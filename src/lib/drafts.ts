"use client";
import { api, type MyBoard } from "./client";
import { DraftStore, type DraftDeps, type Loaded } from "./draftStore";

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

/** Look-alike pairs someone has said are fine, by pairKey. Kept with the drafts, so signing out clears them. */
export const keptAlike = (boardId: string): string[] => {
  const kept = storage.read(`fine:${boardId}`);
  return Array.isArray(kept) ? kept.filter((k) => typeof k === "string") : [];
};
export const keepAlike = (boardId: string, keys: string[]) => storage.write(`fine:${boardId}`, keys);
