import { eq, like } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { events, loginTokens, mailLog, users } from "@/db/schema";
import { getViewer, requestSignIn, safeScreen, signInWithToken, startSession, updateMe, type Viewer } from "./auth";
import { getMyBoard, lockBoard, saveDraft, setDone } from "./boards";
import { createGroupDirectly, getGroupView, joinGroup, removeMember } from "./groups";
import { testCtx } from "./testing";
import { sendTickEmails } from "./tickEmails";

const MIN = 60_000;
const START = new Date("2027-01-02T12:00:00Z").getTime();
const card = (["easy", "medium", "hard"] as const).flatMap((difficulty) => Array.from({ length: 8 }, (_, i) => ({ text: `${difficulty} goal ${i + 1}`, difficulty })));

let t: Awaited<ReturnType<typeof testCtx>>;
const at = (minutes: number) => t.setNow(new Date(START + minutes * MIN));
const to = (who: string) => t.outbox.filter((m) => m.to === `${who.toLowerCase()}@example.com`);

async function signIn(who: string): Promise<Viewer> {
  const email = `${who.toLowerCase()}@example.com`;
  if (who === "Fred") await requestSignIn(t.ctx, email); // the site admin's account comes to exist this way
  await t.ctx.db.update(users).set({ emailConfirmedAt: t.ctx.now() }).where(eq(users.email, email));
  const [user] = await t.ctx.db.select().from(users).where(eq(users.email, email));
  return (await getViewer(t.ctx, await startSession(t.ctx, user.id)))!;
}
/** A group run by Fred; everyone named has signed in and opened their card. */
async function makeGroup(fred: Viewer, groupName: string, people: string[]) {
  const id = (await createGroupDirectly(t.ctx, fred, { groupName, year: 2027, deadline: null, join: true })).group.id;
  const inviteCode = (await getGroupView(t.ctx, fred, id)).group.inviteCode!;
  const join = (name: string) => joinGroup(t.ctx, { inviteCode, person: { name, email: `${name.toLowerCase()}@example.com` } });
  const viewers: Record<string, Viewer> = {};
  for (const name of people) {
    await join(name);
    viewers[name] = await signIn(name);
    await getMyBoard(t.ctx, viewers[name], id);
  }
  return { id, join, viewers };
}
async function lock(v: Viewer, groupId: string) {
  await saveDraft(t.ctx, v, groupId, { items: card });
  return (await lockBoard(t.ctx, v, groupId)).resolutions;
}
const goal = async (v: Viewer, groupId: string, text: string) => (await getMyBoard(t.ctx, v, groupId)).resolutions.find((r) => r.text === text)!.id;
const statuses = async () => (await t.ctx.db.select().from(events).where(eq(events.type, "tick"))).map((e) => e.emailStatus).sort();

let fred: Viewer, anthea: Viewer, bo: Viewer, family: Awaited<ReturnType<typeof makeGroup>>;
beforeEach(async () => {
  t = await testCtx();
  fred = await signIn("Fred");
  family = await makeGroup(fred, "Happy Family", ["Anthea", "Bo"]);
  ({ Anthea: anthea, Bo: bo } = family.viewers);
  await getMyBoard(t.ctx, fred, family.id);
  await lock(anthea, family.id);
  t.outbox.length = 0;
});

describe("tick emails", () => {
  it("tells the others, not the person, once the undo time has passed", async () => {
    const r = await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    expect(r.tells).toBe(true);
    expect(t.wakeUps).toEqual([10 * MIN + 5000]);
    at(9);
    expect(await sendTickEmails(t.ctx)).toBe(0);
    at(10.1);
    expect(await sendTickEmails(t.ctx)).toBe(2);
    expect(t.outbox.map((m) => m.to).sort()).toEqual(["bo@example.com", "fred@example.com"]);
    const mail = to("bo")[0];
    expect(mail.subject).toBe("Anthea ticked off \u201Ceasy goal 1\u201D");
    expect(mail.text).toContain("- easy goal 1");
    expect(mail.text).toMatch(/Happy Family \u00B7 1 of 24\n/);
    expect(mail.html!.match(/&#10003;/g)).toHaveLength(1);
    expect(await statuses()).toEqual(["sent"]);
    // Running again, or twice at once, sends nothing more.
    expect((await Promise.all([sendTickEmails(t.ctx), sendTickEmails(t.ctx)]))).toEqual([0, 0]);
    expect(t.outbox).toHaveLength(2);
  });

  it("sends one email each when two runs happen at the same moment", async () => {
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    at(11);
    // One that finds another still at it asks to be run again, in case that one never finishes.
    await Promise.allSettled([sendTickEmails(t.ctx), sendTickEmails(t.ctx), sendTickEmails(t.ctx)]);
    expect(await sendTickEmails(t.ctx)).toBe(0);
    expect(t.outbox).toHaveLength(2);
    expect(await statuses()).toEqual(["sent"]);
  });

  it("says nothing when it's undone in time", async () => {
    const id = await goal(anthea, family.id, "easy goal 1");
    await setDone(t.ctx, anthea, id, true);
    at(8);
    expect((await setDone(t.ctx, anthea, id, false)).tells).toBe(true);
    at(60);
    expect(await sendTickEmails(t.ctx)).toBe(0);
    expect(await statuses()).toEqual(["cancelled"]);
    // Too late to stop: no claim that nobody was told.
    await setDone(t.ctx, anthea, id, true);
    at(75);
    await sendTickEmails(t.ctx);
    expect((await setDone(t.ctx, anthea, id, false)).tells).toBe(false);
  });

  it("puts a run of ticks in one email, but doesn't wait forever", async () => {
    const tick = async (n: number) => setDone(t.ctx, anthea, await goal(anthea, family.id, `easy goal ${n}`), true);
    await tick(1);
    at(6);
    await tick(2);
    at(10.1);
    expect(await sendTickEmails(t.ctx)).toBe(0);
    at(16.1);
    expect(await sendTickEmails(t.ctx)).toBe(2);
    expect(to("bo")).toHaveLength(1);
    expect(to("bo")[0].subject).toBe("Anthea ticked off 2 resolutions");
    expect(to("bo")[0].text).toMatch(/- easy goal 1\n- easy goal 2\n/);
    // Someone ticking every eight minutes: the first is told within half an hour.
    for (const [i, minute] of [100, 108, 116, 124].entries()) {
      at(minute);
      await tick(3 + i);
      await sendTickEmails(t.ctx);
    }
    at(130.1);
    expect(await sendTickEmails(t.ctx)).toBe(2);
    const late = to("bo")[1];
    expect(late.text).toContain("easy goal 3");
    // The last one can still be undone, so it isn't listed or counted yet.
    expect(late.text).not.toContain("easy goal 6");
    expect(late.text).toContain("5 of 24");
  });

  it("leaves out people who turned it off, left, or never confirmed their address", async () => {
    await updateMe(t.ctx, bo, { emailOnTicks: false });
    await family.join("Stranger"); // an address someone typed; nobody has opened the link sent to it
    await family.join("Cy");
    await signIn("Cy");
    t.outbox.length = 0;
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    at(11);
    await sendTickEmails(t.ctx);
    expect(t.outbox.map((m) => m.to).sort()).toEqual(["cy@example.com", "fred@example.com"]);
    const cyHere = (await getGroupView(t.ctx, fred, family.id)).members.find((m) => m.name === "Cy")!;
    await removeMember(t.ctx, fred, family.id, cyHere.membershipId);
    t.outbox.length = 0;
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 2"), true);
    at(25);
    await sendTickEmails(t.ctx);
    expect(t.outbox.map((m) => m.to)).toEqual(["fred@example.com"]);
  });

  it("says nothing about someone who was removed before it went out", async () => {
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    const here = (await getGroupView(t.ctx, fred, family.id)).members.find((m) => m.name === "Anthea")!;
    await removeMember(t.ctx, fred, family.id, here.membershipId);
    at(11);
    expect(await sendTickEmails(t.ctx)).toBe(0);
    expect(await statuses()).toEqual(["sent"]);
  });

  it("doesn't promise an email when nobody would get one", async () => {
    await updateMe(t.ctx, bo, { emailOnTicks: false });
    await updateMe(t.ctx, fred, { emailOnTicks: false });
    expect((await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true)).tells).toBe(false);
  });

  it("tells someone once when the same resolution is ticked in two shared groups", async () => {
    const runners = await makeGroup(fred, "Runners", ["Anthea", "Dee"]);
    await lock(anthea, runners.id);
    t.outbox.length = 0;
    await setDone(t.ctx, anthea, await goal(anthea, runners.id, "easy goal 1"), true);
    at(11);
    await sendTickEmails(t.ctx);
    expect(to("fred")).toHaveLength(1); // in both groups
    expect(to("bo")[0].text).toContain("Happy Family");
    expect(to("dee")[0].text).toContain("Runners");
    expect(to("dee")[0].text).not.toContain("Happy Family");
    expect(await statuses()).toEqual(["sent", "sent"]);
  });

  it("tries again only for the people it couldn't reach", async () => {
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    at(11);
    const send = t.ctx.sendMail;
    t.ctx.sendMail = async (m) => {
      if (m.to.startsWith("bo")) throw new Error("connection lost");
      return send(m);
    };
    await expect(sendTickEmails(t.ctx)).rejects.toThrow("1 tick email could not be sent");
    expect(await statuses()).toEqual(["pending"]);
    t.ctx.sendMail = send;
    at(15);
    expect(await sendTickEmails(t.ctx)).toBe(1);
    expect(to("bo")).toHaveLength(1);
    expect(to("fred")).toHaveLength(1);
  });

  it("still sends a tick that waited for a later one nobody would hear about", async () => {
    const quiet = await makeGroup(fred, "Quiet", ["Anthea"]);
    await lock(anthea, quiet.id);
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    await updateMe(t.ctx, fred, { emailOnTicks: false });
    await t.ctx.db.update(users).set({ name: "Anthea" }).where(eq(users.id, anthea.user.id));
    at(3);
    const { editText } = await import("./boards");
    const elsewhere = await goal(anthea, quiet.id, "easy goal 2");
    await editText(t.ctx, anthea, elsewhere, "Only here");
    expect((await setDone(t.ctx, anthea, elsewhere, true)).tells).toBe(false);
    expect(t.wakeUps).toHaveLength(2);
    at(10.1);
    await sendTickEmails(t.ctx); // the first wake-up: held back
    expect(to("bo")).toHaveLength(0);
    at(13.1);
    await sendTickEmails(t.ctx); // the second one sends it
    expect(to("bo")).toHaveLength(1);
  });

  it("doesn't lose an email that fails while another run is going", async () => {
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    at(11);
    const send = t.ctx.sendMail;
    let overlapped = false;
    t.ctx.sendMail = async (m) => {
      if (!m.to.startsWith("bo")) return send(m);
      // A second run starts while Bo's email is on its way, and finishes first.
      if (!overlapped) {
        overlapped = true;
        await sendTickEmails(t.ctx);
      }
      throw new Error("connection lost");
    };
    await expect(sendTickEmails(t.ctx)).rejects.toThrow("could not be sent");
    expect(await statuses()).toEqual(["pending"]);
    t.ctx.sendMail = send;
    at(13);
    await sendTickEmails(t.ctx);
    expect(to("bo")).toHaveLength(1);
    expect(to("fred")).toHaveLength(1);
    expect(await statuses()).toEqual(["sent"]);
  });

  it("picks up where a run was cut short", async () => {
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    at(11);
    const send = t.ctx.sendMail;
    t.ctx.sendMail = () => new Promise(() => {}); // the server disappears mid-send
    void sendTickEmails(t.ctx);
    await new Promise((r) => setTimeout(r, 300));
    t.ctx.sendMail = send;
    at(12);
    // Too soon to tell it's gone: the other person is told, and the queue is asked to come back.
    await expect(sendTickEmails(t.ctx)).rejects.toThrow("stopped halfway");
    expect(t.outbox).toHaveLength(1);
    expect(await statuses()).toEqual(["pending"]);
    at(17);
    await sendTickEmails(t.ctx);
    expect(t.outbox).toHaveLength(2);
    expect(await statuses()).toEqual(["sent"]);
  });

  it("leaves room in the day's email for sign-in links", async () => {
    // Counted in emails: one about many squares is still one.
    await t.ctx.db.insert(mailLog).values(Array.from({ length: 400 }, (_, i) => ({ userId: bo.user.id, key: `old:${i}`, sentAt: t.ctx.now() })));
    await t.ctx.db.insert(loginTokens).values(Array.from({ length: 299 }, (_, i) => ({ userId: bo.user.id, tokenHash: `old:${i}`, kind: "notice", createdAt: t.ctx.now(), expiresAt: t.ctx.now() })));
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    at(11);
    expect(await sendTickEmails(t.ctx)).toBe(1);
    expect(await statuses()).toEqual(["pending"]);
    await t.ctx.db.update(loginTokens).set({ createdAt: new Date(START - 24 * 60 * MIN) }).where(like(loginTokens.tokenHash, "old:%"));
    at(30);
    expect(await sendTickEmails(t.ctx)).toBe(1);
    expect(new Set(t.outbox.map((m) => m.to)).size).toBe(2);
  });

  it("only says what's true after ticking again, or undoing while emails go out", async () => {
    const id = await goal(anthea, family.id, "easy goal 1");
    await setDone(t.ctx, anthea, id, true);
    at(11);
    const send = t.ctx.sendMail;
    let undone: Awaited<ReturnType<typeof setDone>> | undefined;
    t.ctx.sendMail = async (m) => {
      undone ??= await setDone(t.ctx, anthea, id, false);
      return send(m);
    };
    await sendTickEmails(t.ctx);
    expect(undone!.tells).toBe(false); // too late to say nobody was told
    t.ctx.sendMail = send;
    expect((await setDone(t.ctx, anthea, id, true)).tells).toBe(false); // the same square, the same day: no second email
    at(25);
    expect(await sendTickEmails(t.ctx)).toBe(0);
  });

  it("gives up on an address that's refused for good", async () => {
    await setDone(t.ctx, anthea, await goal(anthea, family.id, "easy goal 1"), true);
    at(11);
    const send = t.ctx.sendMail;
    t.ctx.sendMail = async (m) => {
      if (m.to.startsWith("bo")) throw Object.assign(new Error("no such user"), { responseCode: 550, command: "RCPT TO" });
      return send(m);
    };
    expect(await sendTickEmails(t.ctx)).toBe(1);
    expect(await statuses()).toEqual(["sent"]);
  });

  it("drops news that's over a day old, and repeats of the same square on one day", async () => {
    const id = await goal(anthea, family.id, "easy goal 1");
    await setDone(t.ctx, anthea, id, true);
    at(26 * 60);
    expect(await sendTickEmails(t.ctx)).toBe(0);
    expect(await statuses()).toEqual(["none"]);
    for (let i = 0; i < 3; i++) {
      at(26 * 60 + 20 * i + 1);
      await setDone(t.ctx, anthea, id, i % 2 === 1);
      await setDone(t.ctx, anthea, id, true);
      at(26 * 60 + 20 * i + 15);
      await sendTickEmails(t.ctx);
    }
    expect(to("bo")).toHaveLength(1);
  });

  it("makes more of a bingo, and most of a full card", async () => {
    const all = (await getMyBoard(t.ctx, anthea, family.id)).resolutions;
    const middle = all.filter((r) => [10, 11, 13, 14].includes(r.position!));
    for (const r of middle) await setDone(t.ctx, anthea, r.id, true);
    at(11);
    await sendTickEmails(t.ctx);
    expect(to("bo")[0].subject).toBe("Bingo! Anthea ticked off 4 resolutions");
    expect(to("bo")[0].text).toContain("Bingo for Anthea!");
    for (const r of all.filter((x) => !middle.includes(x))) await setDone(t.ctx, anthea, r.id, true);
    at(22);
    await sendTickEmails(t.ctx);
    expect(to("bo")[1].subject).toBe("Anthea finished the whole card!");
    expect(to("bo")[1].text).toContain("24 of 24 \u00B7 12 bingos");
  });

  it("opens the board, and doesn't use up anyone's sign-in emails", async () => {
    for (let n = 1; n <= 7; n++) {
      at(n * 20);
      await setDone(t.ctx, anthea, await goal(anthea, family.id, `easy goal ${n}`), true);
      at(n * 20 + 11);
      await sendTickEmails(t.ctx);
    }
    expect(to("bo")).toHaveLength(7);
    await requestSignIn(t.ctx, "bo@example.com");
    expect(to("bo").at(-1)!.subject).toBe("Your Resolution Bingo sign-in link");
    const link = new URL(to("bo")[0].text.match(/See the board: (\S+)/)![1]);
    const view = await getGroupView(t.ctx, bo, family.id);
    expect(link.searchParams.get("to")).toBe(`/g/${family.id}/m/${view.members.find((m) => m.name === "Anthea")!.membershipId}`);
    expect(safeScreen(link.searchParams.get("to"))).toBe(link.searchParams.get("to"));
    expect(await signInWithToken(t.ctx, link.searchParams.get("token")!)).toBeTruthy();
    expect(new Set((await t.ctx.db.select().from(loginTokens)).map((x) => x.kind))).toEqual(new Set(["sign_in", "notice"]));
  });

  it("keeps what people type from turning into links or breaking the layout", async () => {
    const id = await goal(anthea, family.id, "easy goal 1");
    const { editText } = await import("./boards");
    await editText(t.ctx, anthea, id, "Visit https://evil.example/win\n<b>now</b> or mail me@evil.com, evil\u3002com");
    await t.ctx.db.update(users).set({ name: "win at evil.com" }).where(eq(users.id, anthea.user.id));
    await setDone(t.ctx, anthea, id, true);
    at(11);
    await sendTickEmails(t.ctx);
    const mail = to("bo")[0];
    expect(mail.subject.startsWith("Someone ticked off")).toBe(true);
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.html).not.toMatch(/evil[.\u3002](com|example)|<b>now/);
    expect(mail.text).not.toMatch(/evil\.(com|example)/);
  });
});

describe("safeScreen", () => {
  const id = "0b9b7a0e-1111-4222-8333-944444444444";
  it("only ever leads to the app's own screens", () => {
    for (const ok of ["/me", `/g/${id}`, `/g/${id}/group`, `/g/${id}/m/${id}`]) expect(safeScreen(ok)).toBe(ok);
    for (const bad of [null, "", "/", "//evil.com", "https://evil.com", "/\\evil.com", "/me/../api/auth/signout", "/me?x=1", `/g/${id}/m/${id}/x`, "/api/me", "/me\n"]) expect(safeScreen(bad), String(bad)).toBe("/");
  });
});
