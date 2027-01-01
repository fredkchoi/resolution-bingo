import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DIFFICULTIES, LOG, mayReplace, toItems, type Diff, type DraftItem } from "./draft";
import { DraftStore, type DraftBody, type DraftDeps } from "./draftStore";
import { sameKey } from "./words";

const fail = (status: number, code: string) => Object.assign(new Error(code), { status, code });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One card on a server with the same rules as the real one, and a network that can be slow or lossy. */
class Server {
  items: DraftItem[] = [];
  theme = "periwinkle";
  status: "draft" | "locked" = "draft";
  puts = 0;
  seq = 0;
  log: string[] = [];
  get card() {
    return { seq: this.seq, log: [...this.log], theme: this.theme, items: structuredClone(this.items) };
  }
  accept(body: DraftBody) {
    this.puts++;
    if (this.status === "locked") throw fail(409, "locked");
    if (!mayReplace(this, body.base, body.sent)) throw fail(409, "changed");
    for (const d of DIFFICULTIES) if (body.items.filter((i) => i.difficulty === d).length > 8) throw fail(400, "too_many");
    this.items = body.items.map((i) => ({ ...i }));
    if (body.theme) this.theme = body.theme;
    this.log = [...this.log, body.save].slice(-LOG);
    return ++this.seq;
  }
}
class Device {
  disk = new Map<string, unknown>();
  net = { there: () => 0, back: () => 0, loseThere: () => false, loseBack: () => false };
  store!: DraftStore;
  constructor(private server: Server) {}
  deps: DraftDeps = {
    put: async (_url, body) => {
      const sent = structuredClone(body);
      await wait(this.net.there());
      if (this.net.loseThere()) throw fail(0, "offline");
      let err: unknown;
      let seq = 0;
      try {
        seq = this.server.accept(sent);
      } catch (e) {
        err = e;
      }
      await wait(this.net.back());
      if (this.net.loseBack()) throw fail(0, "offline");
      if (err) throw err;
      return seq;
    },
    get: async () => {
      await wait(this.net.there());
      if (this.net.loseThere()) throw fail(0, "offline");
      const now = { ...this.server.card, status: this.server.status };
      await wait(this.net.back());
      return now;
    },
    storage: {
      read: (k) => structuredClone(this.disk.get(k) ?? null),
      write: (k, v) => void (v === null ? this.disk.delete(k) : this.disk.set(k, structuredClone(v))),
    },
  };
  /** The tab closes: whatever the page was doing stops. */
  shut() {
    const never = () => new Promise<never>(() => {});
    if (this.store) Object.assign(this.store, { edit() {}, flush: never, deps: { put: never, get: never, storage: { read: () => null, write() {} } } });
  }
  /** Load the page (again). */
  open() {
    this.shut();
    this.store = new DraftStore("b", "/b", this.server.card, this.deps);
    return this;
  }
  lines(d: Diff = "easy") {
    return this.store.state.texts[d].filter((t) => t.trim());
  }
  type(line: number, text: string, d: Diff = "easy") {
    this.store.active = { difficulty: d, line };
    this.store.edit({ texts: { ...this.store.state.texts, [d]: this.store.state.texts[d].map((v, n) => (n === line ? text : v)) } });
  }
  at(text: string, d: Diff = "easy") {
    return this.store.state.texts[d].findIndex((t) => t.trim() === text);
  }
  free(d: Diff = "easy") {
    return this.store.state.texts[d].findIndex((t) => !t.trim());
  }
}
const easy = (s: Server) => s.items.filter((i) => i.difficulty === "easy").map((i) => i.text).sort();

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const settle = () => vi.advanceTimersByTimeAsync(120_000);

describe("two devices on one card", () => {
  it("doesn't bring back a line removed on the other device, or drop one typed back there", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    phone.type(0, "Run a 5K");
    await settle();
    const laptop = new Device(s).open();
    laptop.type(laptop.at("Run a 5K"), "");
    await settle();
    expect(s.items).toEqual([]);
    phone.type(1, "Swim");
    await settle();
    expect(easy(s)).toEqual(["Swim"]);
    expect(phone.lines()).toEqual(["Swim"]);

    // The other way round: deleted here, typed back there.
    phone.type(phone.free(), "Learn piano");
    await settle();
    const again = new Device(s).open();
    phone.type(phone.at("Learn piano"), "");
    await settle();
    again.type(again.at("Learn piano"), "");
    await settle();
    again.type(again.free(), "Learn piano");
    await settle();
    phone.type(phone.free(), "Read more");
    await settle();
    expect(easy(s)).toEqual(["Learn piano", "Read more", "Swim"]);
  });

  it("stops a lock that would hide what the other device changed", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    phone.type(0, "one");
    await settle();
    const laptop = new Device(s).open();
    laptop.type(laptop.at("one"), "one, reworded");
    await settle();
    phone.net.there = phone.net.back = () => 300;
    phone.type(1, "two");
    await vi.advanceTimersByTimeAsync(900); // the autosave is on its way
    phone.type(1, "two!");
    const merges = phone.store.merges;
    const done = phone.store.flush();
    await settle();
    expect(await done).toBe("ok");
    expect(phone.store.merges).toBeGreaterThan(merges);
    expect(easy(s)).toEqual(["one, reworded", "two!"]);
    expect(phone.store.seq).toBe(s.seq);
  });

  it("keeps the line being typed when there's no room, and hands back the other one", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    for (let n = 0; n < 7; n++) phone.type(n, `line ${n}`);
    await settle();
    const laptop = new Device(s).open();
    laptop.type(7, "Call mum weekly");
    await settle();
    phone.type(7, "An");
    await settle();
    expect(phone.store.state.texts.easy[7]).toBe("An");
    expect(phone.store.state.left).toEqual([{ text: "Call mum weekly", difficulty: "easy" }]);
    // Still there after a reload, until it's added or left out.
    phone.open();
    expect(phone.store.state.left).toHaveLength(1);
    phone.store.dropLeft();
    expect(phone.open().store.state.left).toEqual([]);
  });

  it("leaves the other device's color alone unless it was changed here", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    new Device(s).open().store.edit({ theme: "plum" });
    await settle();
    phone.type(0, "words");
    await settle();
    expect(s.theme).toBe("plum");
    phone.store.edit({ theme: "teal" });
    await settle();
    expect(s.theme).toBe("teal");
  });

  it("keeps twins and fixed capitals", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    phone.type(0, "read more");
    phone.type(1, "walk");
    await settle();
    const laptop = new Device(s).open();
    laptop.type(2, "swim");
    await settle();
    phone.type(0, "Read more");
    phone.type(3, "walk");
    await settle();
    expect(easy(s)).toEqual(["Read more", "swim", "walk", "walk"]);
    laptop.type(laptop.free(), "sing");
    await settle();
    expect(easy(s)).toEqual(["Read more", "sing", "swim", "walk", "walk"]);
  });
});

describe("one device", () => {
  it("doesn't lose typing to a reload, a closed tab or a lost answer", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    phone.net.loseThere = () => true;
    phone.type(0, "typed offline");
    await vi.advanceTimersByTimeAsync(5000);
    expect(phone.store.state.status).toBe("error");
    phone.net.loseThere = () => false;
    phone.open();
    expect(phone.lines()).toEqual(["typed offline"]);
    await settle();
    expect(easy(s)).toEqual(["typed offline"]);
    expect(phone.disk.size).toBe(0);

    // It landed, but the answer got lost; then it was removed here. It must not come back.
    phone.net.loseBack = () => true;
    phone.type(1, "oops");
    await vi.advanceTimersByTimeAsync(1000);
    expect(easy(s)).toEqual(["oops", "typed offline"]);
    new Device(s).open().type(4, "from the laptop");
    await vi.advanceTimersByTimeAsync(900);
    phone.net.loseBack = () => false;
    phone.type(1, "");
    await settle();
    expect(easy(s)).toEqual(["from the laptop", "typed offline"]);
  });

  it("knows a save landed even if nobody said so", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    phone.net.loseBack = () => true;
    phone.type(0, "landed quietly");
    await vi.advanceTimersByTimeAsync(1000);
    // Meanwhile the laptop sees it and removes it, which puts the card back to how the phone last knew it.
    const laptop = new Device(s).open();
    laptop.type(0, "");
    await vi.advanceTimersByTimeAsync(900);
    expect(s.items).toEqual([]);
    phone.net.loseBack = () => false;
    phone.type(1, "next one");
    await settle();
    expect(easy(s)).toEqual(["next one"]);
  });

  it("retries by itself, gives up on a plain no, and stops when locked", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    s.status = "locked";
    phone.type(0, "too late");
    await settle();
    expect(phone.store.state.status).toBe("locked");
    const puts = s.puts;
    await settle();
    expect(s.puts).toBe(puts);

    const other = new Device(new Server()).open();
    other.deps.put = async () => {
      throw fail(409, "other_board");
    };
    other.type(0, "x");
    await settle();
    expect(other.store.state.status).toBe("stuck");
  });
});

/** Repeatable random numbers. */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("small gaps", () => {
  it("never puts the other device's line where the cursor is waiting", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    phone.type(0, "one");
    phone.type(1, "two");
    await settle();
    const laptop = new Device(s).open();
    laptop.type(laptop.free(), "Call mum weekly");
    await settle();
    phone.type(1, "");
    await settle();
    expect(phone.store.state.texts.easy[1]).toBe("");
    phone.type(1, "Learn piano");
    await settle();
    expect(easy(s)).toEqual(["Call mum weekly", "Learn piano", "one"]);
  });

  it("doesn't bring back a line when the browser was killed before hearing back", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    phone.net.back = () => 60_000;
    phone.type(0, "Run a 5K");
    await vi.advanceTimersByTimeAsync(2000);
    const laptop = new Device(s).open();
    laptop.type(0, "Run a 10K");
    await vi.advanceTimersByTimeAsync(2000);
    phone.net.back = () => 0;
    phone.open();
    await settle();
    expect(easy(s)).toEqual(["Run a 10K"]);
  });

  it("remembers far enough back for a phone that stayed closed while the card was written elsewhere", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    phone.type(0, "Run a 5K");
    void phone.deps.put("", phone.store.lastWords()!);
    phone.shut();
    await vi.advanceTimersByTimeAsync(10);
    const laptop = new Device(s).open();
    for (let n = 0; n < 60; n++) {
      laptop.type(0, `Run a 10K ${n}`);
      await vi.advanceTimersByTimeAsync(1000);
    }
    phone.open();
    await settle();
    expect(easy(s)).toEqual(["Run a 10K 59"]);
  });

  it("opens normally when what the browser kept can't be read", async () => {
    const s = new Server();
    s.items = [{ text: "one", difficulty: "easy" }];
    for (const junk of ["text", 7, { at: Date.now() }, { at: Date.now(), base: {}, sent: 3, items: null }, [null]]) {
      const phone = new Device(s);
      phone.disk.set("unsent:b", junk);
      phone.disk.set("left:b", junk);
      phone.open();
      await settle();
      expect(phone.lines()).toEqual(["one"]);
      expect(phone.store.state).toMatchObject({ left: [], status: "saved" });
    }
  });

  it("keeps unsaved words when only the list of what didn't fit is unreadable", async () => {
    const s = new Server();
    const phone = new Device(s).open();
    phone.net.loseThere = () => true;
    phone.type(0, "Run a 5K");
    await vi.advanceTimersByTimeAsync(1000);
    phone.disk.set("left:b", [null]);
    phone.net.loseThere = () => false;
    phone.open();
    await settle();
    expect(easy(s)).toEqual(["Run a 5K"]);
  });

  it("says when a lock on the other device beat the last change here, and only then", async () => {
    const s = new Server();
    const [phone, idle] = [new Device(s).open(), new Device(s).open()];
    s.status = "locked";
    phone.type(0, "too late");
    void idle.store.refresh();
    await settle();
    expect(phone.store.state.status).toBe("locked");
    expect(phone.store.late).toBe(true);
    expect(idle.store.state.status).toBe("locked");
    expect(idle.store.late).toBe(false);
  });
});

describe("any order of events", () => {
  it("never loses, repeats or brings back a line", async () => {
    const runs = Number(process.env.DRAFT_RUNS ?? 400);
    for (let seed = 1; seed <= runs; seed++) {
      const r = rng(seed);
      const pick = (n: number) => Math.floor(r() * n);
      const s = new Server();
      const devices = [new Device(s).open(), new Device(s).open()];
      const slow = [0, 50, 400, 2500][pick(4)];
      const lossy = [0, 0, 0.3][pick(3)];
      for (const d of devices) {
        d.net = { there: () => r() * slow, back: () => r() * slow, loseThere: () => r() < lossy, loseBack: () => r() < lossy };
      }
      const written = new Set<string>();
      const removed = new Set<string>();
      let n = 0;
      const log: string[] = [];
      for (let step = 0; step < 14; step++) {
        const who = pick(2);
        const d = devices[who];
        const diff = DIFFICULTIES[pick(2)];
        const have = d.lines(diff);
        const act = pick(10);
        if (act < 5 && d.free(diff) !== -1) {
          const text = `t${seed}-${++n}`;
          written.add(text);
          log.push(`${who} writes ${text}`);
          d.type(d.free(diff), text, diff);
        } else if (act < 7 && have.length) {
          const text = have[pick(have.length)];
          removed.add(text);
          log.push(`${who} removes ${text}`);
          d.type(d.at(text, diff), "", diff);
        } else if (act === 7) {
          log.push(`${who} reloads`);
          const old = d.store;
          const body = old.lastWords();
          if (body) void d.deps.put("", body).catch(() => {});
          d.open();
        } else if (act === 8) {
          log.push(`${who} leaves`);
          void d.store.flush();
        } else if (act === 9) {
          // The browser is killed: nothing gets a last word.
          log.push(`${who} is killed`);
          d.open();
        }
        await vi.advanceTimersByTimeAsync([0, 100, 700, 900, 3000, 20_000][pick(6)]);
      }
      for (const d of devices) d.net = { there: () => 0, back: () => 0, loseThere: () => false, loseBack: () => false };
      await settle();
      const end = s.items.map((i) => i.text);
      const left = devices.flatMap((d) => d.store.state.left.map((i) => i.text));
      const why = `seed ${seed}: ${log.join("; ")} => ${end.join(" ")} | left ${left.join(" ")}`;
      expect(new Set(end).size, `repeated, ${why}`).toBe(end.length);
      for (const t of written) if (!removed.has(t)) expect(end.includes(t) || left.includes(t), `lost ${t}, ${why}`).toBe(true);
      for (const t of removed) expect(end.includes(t), `came back ${t}, ${why}`).toBe(false);
      for (const d of devices) {
        const looked = d.store.refresh();
        await settle();
        await looked;
        expect(toItems(d.store.state.texts).map((i) => sameKey(i.text)).sort(), why).toEqual(end.map(sameKey).sort());
        expect(d.store.state.status, why).toBe("saved");
      }
      vi.clearAllTimers();
    }
  }, 120_000);
});
