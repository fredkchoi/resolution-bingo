import { landed, mayReplace, mergeDrafts, sameItems, toItems, toLines, type Diff, type DraftItem, type Lines, type Saves, type Sent } from "./draft";
import { sameKey } from "./words";

/** What the saving code needs from outside, so tests can stand in for the server and the browser. */
export type DraftDeps = {
  /** Gives the number of the save. */
  put: (url: string, body: DraftBody) => Promise<number>;
  get: (url: string) => Promise<Loaded & { status: "draft" | "locked" }>;
  /** Small store that survives a reload; may do nothing. */
  storage: { read: (key: string) => unknown; write: (key: string, value: unknown) => void };
};
/** A card as the server has it. */
export type Loaded = Saves & { theme: string; items: DraftItem[] };
/** `save` is this save's ID. `base` is the last save this device knows of, and `sent` its own since then, in case one landed without an answer. */
export type DraftBody = { boardId: string; theme?: string; items: DraftItem[]; save: string; base: number; sent: string[] };
export type DraftState = {
  texts: Lines;
  theme: string;
  status: "saved" | "waiting" | "saving" | "error" | "stuck" | "locked";
  /** Why the last save didn't work, in words for the person. */
  problem: string | null;
  /** Lines there was no room for once two devices were combined. */
  left: DraftItem[];
  toast: { text: string; id: number } | null;
};
type Result = "ok" | "locked" | "failed";
type Base = { seq: number; items: DraftItem[] };
type Unsent = { at: number; base: Base; sent: Sent[]; items: DraftItem[]; theme?: string };

const WAIT = 800;
const KEEP_UNSENT = 30 * 24 * 60 * 60 * 1000;
const newId = () => Math.random().toString(36).slice(2, 14);

/**
 * One card being written, for as long as the tab is open. Screens come and go; this is the only thing
 * that holds the words and the only thing that saves them, one save at a time.
 *
 * Every save says which save it builds on. If another device got in since, its changes are combined with
 * the ones made here, and the result is saved.
 */
export class DraftStore {
  state: DraftState;
  /** Goes up each time another device's changes came in. */
  merges = 0;
  /** It was locked on another device before the last changes here were saved. */
  late = false;
  /** The line the cursor is on. */
  active: { difficulty: Diff; line: number } | null = null;
  /** The last save known to be on the server, and its number. */
  private base: Base;
  /** Sent without hearing back: each may or may not have landed. */
  private sent: Sent[] = [];
  /** On its way right now. */
  private flying: Sent | null = null;
  private check = false;
  private themeChanged = false;
  private edits = 0;
  private savedEdits = 0;
  private running: Promise<Result> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private fails = 0;
  private listeners = new Set<() => void>();

  constructor(
    readonly id: string,
    readonly url: string,
    loaded: Loaded,
    private deps: DraftDeps,
  ) {
    this.base = { seq: loaded.seq, items: loaded.items };
    this.state = {
      texts: toLines(loaded.items),
      theme: loaded.theme,
      status: "saved",
      problem: null,
      left: [],
      toast: null,
    };
    // If something unreadable was stored, start without it rather than fail on every visit.
    try {
      this.state = { ...this.state, left: ((deps.storage.read(`left:${id}`) as DraftItem[] | null) ?? []).filter((i) => i.text && i.difficulty) };
    } catch {
      deps.storage.write(`left:${id}`, null);
    }
    const fresh = this.state;
    try {
      this.pickUpUnsent(loaded);
    } catch {
      deps.storage.write(`unsent:${id}`, null);
      this.state = fresh;
      this.sent = [];
      this.themeChanged = false;
      this.savedEdits = this.edits;
    }
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  get = () => this.state;
  /** The number of the last save, for naming what's on screen when locking. */
  get seq() {
    return this.base.seq;
  }
  get dirty() {
    return this.edits !== this.savedEdits;
  }

  private set(change: Partial<DraftState>) {
    if (change.left) this.deps.storage.write(`left:${this.id}`, change.left.length ? change.left : null);
    this.state = { ...this.state, ...change };
    for (const fn of this.listeners) fn();
  }
  /** Kept in the browser until the server has it, so a reload or a closed tab doesn't lose it. */
  private remember() {
    const unsent: Unsent | null = this.dirty
      ? { at: Date.now(), base: this.base, sent: this.flying ? [...this.sent, this.flying] : this.sent, items: toItems(this.state.texts), theme: this.themeChanged ? this.state.theme : undefined }
      : null;
    this.deps.storage.write(`unsent:${this.id}`, unsent);
  }
  private pickUpUnsent(now: Loaded) {
    const unsent = this.deps.storage.read(`unsent:${this.id}`) as Unsent | null;
    if (!unsent) return;
    if (Date.now() - unsent.at > KEEP_UNSENT) return this.remember();
    if (unsent.theme && unsent.theme !== this.state.theme) this.themeChanged = true;
    const before = landed(now, unsent.base.seq, unsent.sent) ?? unsent.base.items;
    const { items, left } = mergeDrafts(before, unsent.items, now.items);
    // The tab's last save may still be on its way.
    this.sent = unsent.sent;
    // A slow save from the old page could still land on top, so unless all of them have, save once more: that shuts it out.
    const allIn = unsent.sent.every((v) => now.log.includes(v.id));
    if (sameItems(items, now.items) && !left.length && !this.themeChanged && allIn) {
      this.sent = [];
      return this.remember();
    }
    this.edits++;
    this.set({ texts: toLines(items), theme: unsent.theme ?? this.state.theme, status: "waiting", left: this.addLeft(left) });
    if (!mayReplace(now, unsent.base.seq, unsent.sent.map((v) => v.id))) this.cameIn();
    this.remember();
    this.later(0);
  }
  private addLeft(more: DraftItem[]) {
    const has = (i: DraftItem) => this.state.left.some((x) => x.difficulty === i.difficulty && sameKey(x.text) === sameKey(i.text));
    return [...this.state.left, ...more.filter((i) => !has(i))];
  }
  private cameIn() {
    this.merges++;
    this.say("Updated with changes from your other device.");
  }

  say(text: string) {
    this.set({ toast: { text, id: (this.state.toast?.id ?? 0) + 1 } });
  }
  hush = () => this.set({ toast: null });

  /** The screen was opened with a freshly loaded card. Anything not saved yet wins for now; the next save sorts it out. */
  reopen(loaded: Loaded) {
    if (this.dirty || this.running || loaded.seq < this.base.seq) return;
    this.base = { seq: loaded.seq, items: loaded.items };
    if (!sameItems(toItems(this.state.texts), loaded.items)) this.state = { ...this.state, texts: toLines(loaded.items, this.state.texts) };
    this.state = { ...this.state, theme: loaded.theme, status: "saved", problem: null };
  }

  edit(change: { texts?: Lines; theme?: string }) {
    if (this.state.status === "locked") return;
    if (change.theme && change.theme !== this.state.theme) this.themeChanged = true;
    this.edits++;
    this.set({ ...change, status: this.running ? "saving" : "waiting" });
    this.remember();
    this.later(WAIT);
  }
  dropLeft(item?: DraftItem) {
    this.set({ left: item ? this.state.left.filter((i) => i !== item) : [] });
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }
  /** Save now whatever isn't saved, including anything typed while it's busy. */
  flush = (): Promise<Result> => {
    clearTimeout(this.timer);
    this.running ??= this.save().finally(() => (this.running = null));
    return this.running;
  };

  private async save(): Promise<Result> {
    while (this.dirty || this.check) {
      if (this.check) {
        this.check = false;
        const outcome = await this.combine();
        if (outcome !== "ok") return outcome;
        continue;
      }
      const at = this.edits;
      const items = toItems(this.state.texts);
      const theme = this.themeChanged ? this.state.theme : undefined;
      this.set({ status: "saving" });
      const body = this.body(items, theme);
      this.flying = { id: body.save, items };
      // Noted before it leaves, in case the browser is closed before the answer comes.
      this.remember();
      try {
        const seq = await this.deps.put(this.url, body);
        this.flying = null;
        this.base = { seq, items };
      } catch (e) {
        this.flying = null;
        const { code, status, message } = e as { code?: string; status?: number; message: string };
        if (code === "locked") return this.locked();
        if (code === "changed") {
          const outcome = await this.combine();
          if (outcome === "ok") continue;
          return outcome;
        }
        // No clear answer: it may have landed. Worth another try, unlike a plain no.
        const again = !status || status >= 500;
        if (again) this.noAnswer({ id: body.save, items });
        this.remember();
        return this.failed(message, again);
      }
      this.sent = [];
      this.fails = 0;
      if (theme === this.state.theme) this.themeChanged = false;
      this.savedEdits = at;
      this.remember();
      this.set({ problem: null });
    }
    if (this.state.status !== "locked") this.set({ status: "saved", problem: null });
    return "ok";
  }
  private body(items: DraftItem[], theme?: string): DraftBody {
    return { boardId: this.id, theme, items, save: newId(), base: this.base.seq, sent: [...this.sent, ...(this.flying ? [this.flying] : [])].map((v) => v.id) };
  }
  /** Fetch what's saved now and put this device's changes on top. */
  private async combine(): Promise<Result> {
    let now;
    try {
      now = await this.deps.get(this.url);
    } catch (e) {
      return this.failed((e as Error).message, true);
    }
    if (now.status === "locked") return this.locked(now.items);
    // From here to the end nothing waits, so no typing can slip in between.
    const here = toItems(this.state.texts);
    const typing = this.active && this.state.texts[this.active.difficulty][this.active.line];
    const keep = this.active && typing?.trim() ? { difficulty: this.active.difficulty, text: typing } : undefined;
    const before = landed(now, this.base.seq, this.sent) ?? this.base.items;
    const { items, left } = mergeDrafts(before, here, now.items, keep);
    const news = !sameItems(items, here);
    // What was sent stays on the list: a slow one could still land.
    this.base = { seq: now.seq, items: now.items };
    this.edits++;
    this.set({ texts: toLines(items, this.state.texts, this.active), theme: this.themeChanged ? this.state.theme : now.theme, left: this.addLeft(left) });
    if (sameItems(items, now.items) && !this.themeChanged) this.savedEdits = this.edits;
    if (news || left.length) this.cameIn();
    this.remember();
    return "ok";
  }
  /** Look for another device's changes even if nothing here is unsaved. */
  refresh = (): Promise<Result> => {
    this.check = true;
    return this.flush();
  };
  /** Locked from this screen: nothing more to save. */
  close() {
    this.savedEdits = this.edits;
    this.locked();
  }
  private noAnswer(save: Sent) {
    this.sent = [...this.sent, save].slice(-20);
  }
  private failed(problem: string, again: boolean): Result {
    this.set({ status: again ? "error" : "stuck", problem });
    if (again) this.later(Math.min(5000 * 2 ** this.fails++, 30_000));
    return "failed";
  }
  private locked(saved = this.base.items): Result {
    clearTimeout(this.timer);
    this.late = this.dirty && !sameItems(toItems(this.state.texts), saved);
    this.savedEdits = this.edits;
    this.remember();
    this.set({ status: "locked", problem: null, left: [] });
    return "locked";
  }
  /** Try again right away, say because the connection is back. */
  retry() {
    if (this.state.status !== "error") return;
    this.fails = 0;
    void this.flush();
  }
  /** The tab is closing: what to send on the way out, if anything. */
  lastWords(): DraftBody | null {
    if (!this.dirty || this.state.status === "stuck") return null;
    const items = toItems(this.state.texts);
    const body = this.body(items, this.themeChanged ? this.state.theme : undefined);
    this.noAnswer({ id: body.save, items });
    this.remember();
    return body;
  }
}
