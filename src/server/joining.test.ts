import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { users } from "@/db/schema";
import { answerOtherBrowser, confirmEmailAgain, getViewer, holdUnconfirmed, onHold, otherBrowser, requestSignIn, signInWithToken, type Viewer } from "./auth";
import { createGroup, createGroupDirectly, createGroupLink, getGroupView, groupLinkPreview, invitePreview, joinGroup, removeMember, setRole } from "./groups";
import { testCtx } from "./testing";

const START = new Date("2027-01-02T12:00:00Z").getTime();
let t: Awaited<ReturnType<typeof testCtx>>;
let fred: Viewer, groupId: string, inviteCode: string;
const at = (minutes: number) => t.setNow(new Date(START + minutes * 60_000));
const to = (email: string) => t.outbox.filter((m) => m.to === email);
const join = (name: string, email = `${name.toLowerCase()}@example.com`) => joinGroup(t.ctx, { inviteCode, person: { name, email } });
const viewer = async (session: string | null) => (await getViewer(t.ctx, session ?? undefined))!;
const open = async (email: string) => viewer(await signInWithToken(t.ctx, t.lastToken(email)!));

beforeEach(async () => {
  t = await testCtx();
  await requestSignIn(t.ctx, "fred@example.com");
  fred = await open("fred@example.com");
  groupId = (await createGroupDirectly(t.ctx, fred, { groupName: "Happy Family", year: 2027, deadline: null, join: true })).group.id;
  inviteCode = (await getGroupView(t.ctx, fred, groupId)).group.inviteCode!;
  t.outbox.length = 0;
});

describe("joining from an invite", () => {
  it("signs a new person in on the spot, and emails their way back", async () => {
    const r = await join("Ying", "Ying@Example.com");
    const ying = await viewer(r.session);
    expect(ying.user).toMatchObject({ name: "Ying", email: "ying@example.com", emailConfirmedAt: null });
    expect((await getGroupView(t.ctx, ying, groupId)).members.map((m) => m.name)).toContain("Ying");
    expect(to("ying@example.com")).toHaveLength(1);
    expect(to("ying@example.com")[0].text).toContain(`&to=/g/${groupId}`);
    // The link works anywhere, and opening it confirms the address.
    expect((await open("ying@example.com")).user.emailConfirmedAt).not.toBeNull();
  });

  it("never signs anyone in to an account that already exists", async () => {
    await join("Anthea");
    at(5);
    const r = await join("Not Anthea", "anthea@example.com");
    expect(r.session).toBeNull();
    expect(r.email).toBe("sent");
    expect(r.user.name).toBe("Anthea");
    expect(to("anthea@example.com")).toHaveLength(2);
    expect(to("anthea@example.com")[1].text).toContain(`&to=/g/${groupId}`);
    // Nor to the site admin's, whether or not it has been used yet.
    expect((await join("Hi", "fred@example.com")).session).toBeNull();
    t.ctx.siteAdminEmails.push("boss@example.com");
    expect((await join("Boss", "boss@example.com")).session).toBeNull();
  });

  it("gives only one of two submissions at once a session", async () => {
    const both = await Promise.all([join("Ying"), join("Ying")]);
    expect(both.filter((r) => r.session)).toHaveLength(1);
    expect((await getGroupView(t.ctx, fred, groupId)).members.filter((m) => m.name === "Ying")).toHaveLength(1);
  });

  it("lets someone who's signed in join as themselves, with no email", async () => {
    const ying = await viewer((await join("Ying")).session);
    const other = (await createGroupDirectly(t.ctx, fred, { groupName: "Runners", year: 2027, deadline: null, join: true })).group.id;
    const code = (await getGroupView(t.ctx, fred, other)).group.inviteCode!;
    t.outbox.length = 0;
    expect(await invitePreview(t.ctx, code, ying)).toEqual({ groupName: "Runners", you: { id: ying.user.id, name: "Ying", email: "ying@example.com", emailConfirmed: false }, groupId: null });
    expect(await joinGroup(t.ctx, { inviteCode: code, person: ying })).toMatchObject({ session: null, email: null });
    expect(await invitePreview(t.ctx, code, ying)).toMatchObject({ groupId: other });
    expect(await invitePreview(t.ctx, code)).toEqual({ groupName: "Runners", you: null, groupId: null });
    expect(t.outbox).toEqual([]);
  });

  it("keeps out someone who was removed, signed in or not", async () => {
    const ying = await viewer((await join("Ying")).session);
    const m = (await getGroupView(t.ctx, fred, groupId)).members.find((x) => x.name === "Ying")!;
    await removeMember(t.ctx, fred, groupId, m.membershipId);
    expect((await invitePreview(t.ctx, inviteCode, ying)).groupId).toBeNull();
    await expect(joinGroup(t.ctx, { inviteCode, person: ying })).rejects.toThrow("removed from this group");
    await expect(join("Ying")).rejects.toThrow("removed from this group");
  });

  it("can't be used to flood an inbox or fill a group", async () => {
    await join("Anthea");
    const said = [];
    for (let n = 1; n <= 20; n++) {
      at(n);
      said.push((await join("x", "anthea@example.com")).email);
    }
    // Three an hour while nobody has opened one; and the page is told when nothing was sent.
    expect(to("anthea@example.com")).toHaveLength(3);
    expect(said.slice(0, 3)).toEqual(["sent", "sent", "wait"]);
    // All at once doesn't get round it.
    at(90);
    await Promise.all(Array.from({ length: 10 }, () => join("x", "anthea@example.com")));
    expect(to("anthea@example.com")).toHaveLength(4);
    at(180);
    const crowd = await Promise.allSettled(Array.from({ length: 45 }, (_, n) => join(`P${n}`)));
    expect(crowd.filter((r) => r.status === "fulfilled")).toHaveLength(30);
    await expect(join("One more")).rejects.toThrow("try again in an hour");
    expect((await join("Anthea")).email).toBe("sent"); // she's already in
    at(241);
    expect((await join("One more", "more@example.com")).session).toBeTruthy();
  });
});

describe("starting a group from a one-time link", () => {
  const make = async () => new URL(await createGroupLink(t.ctx, fred, "Bo")).searchParams.get("token")!;
  const input = { groupName: "Book club", year: 2027, deadline: null };

  it("signs a new person in, and says up front when a link is no good", async () => {
    const token = await make();
    expect(await groupLinkPreview(t.ctx, token)).toEqual({ you: null });
    const r = await createGroup(t.ctx, { ...input, token, admin: { name: "Bo", email: "bo@example.com" } });
    const bo = await viewer(r.session);
    expect((await getGroupView(t.ctx, bo, r.group.id)).myRole).toBe("admin");
    expect(to("bo@example.com")[0].text).toContain(`&to=/g/${r.group.id}/group`);
    await expect(groupLinkPreview(t.ctx, token)).rejects.toThrow("used or has expired");
    await expect(groupLinkPreview(t.ctx, "nonsense")).rejects.toThrow("used or has expired");
  });

  it("uses the account that's signed in, and the emailed link for one that exists but isn't", async () => {
    const ying = await viewer((await join("Ying")).session);
    t.outbox.length = 0;
    const mine = await createGroup(t.ctx, { ...input, token: await make(), admin: ying });
    expect(mine).toMatchObject({ session: null, email: null });
    expect((await getGroupView(t.ctx, ying, mine.group.id)).myRole).toBe("admin");
    expect(t.outbox).toEqual([]);
    at(5);
    const r = await createGroup(t.ctx, { ...input, token: await make(), admin: { name: "Ying", email: "ying@example.com" } });
    expect(r.session).toBeNull();
    expect(to("ying@example.com")).toHaveLength(1);
  });
});

describe("someone who got in first with another person's address", () => {
  it("is put on hold once the real person opens the email, until they say it was them", async () => {
    const stranger = (await join("Mom")).session!;
    at(5);
    await join("Mom"); // the real one: an account exists, so she's emailed
    const mom = await open("mom@example.com");
    expect(await viewer(stranger)).toBeNull();
    expect(await otherBrowser(t.ctx, mom.user)).toEqual({ since: new Date(START), askedAt: new Date(START + 5 * 60_000) });
    await answerOtherBrowser(t.ctx, mom, false);
    expect(await viewer(stranger)).toBeNull();
    // That browser can still say why, but a later yes doesn't let it in.
    expect(await onHold(t.ctx, stranger)).toMatchObject({ email: "mom@example.com" });
    await answerOtherBrowser(t.ctx, mom, true);
    expect(await viewer(stranger)).toBeNull();
    expect(await otherBrowser(t.ctx, mom.user)).toBeNull();
    // Opening the link again later holds nobody.
    const again = await open("mom@example.com");
    expect(await getViewer(t.ctx, undefined)).toBeNull();
    expect(again.user.id).toBe(mom.user.id);
    expect(await otherBrowser(t.ctx, mom.user)).toBeNull();
  });

  it("gets back in if it was the same person all along", async () => {
    const first = (await join("Ying")).session!;
    expect(await onHold(t.ctx, first)).toBeNull();
    const ying = await open("ying@example.com");
    expect(await viewer(first)).toBeNull();
    expect(await onHold(t.ctx, first)).toEqual({ userId: ying.user.id, email: "ying@example.com" });
    // She never had to ask to be let in, so she's asked the plain question.
    expect(await otherBrowser(t.ctx, ying.user)).toEqual({ since: new Date(START), askedAt: null });
    await answerOtherBrowser(t.ctx, ying, true);
    expect((await viewer(first)).user.id).toBe(ying.user.id);
    expect(await otherBrowser(t.ctx, ying.user)).toBeNull();
  });

  it("isn't asked about when the link is opened in the same browser", async () => {
    const first = (await join("Ying")).session!;
    const ying = await viewer(await signInWithToken(t.ctx, t.lastToken("ying@example.com")!, first));
    expect(await otherBrowser(t.ctx, ying.user)).toBeNull();
    expect(await viewer(first)).toBeNull(); // replaced by the new one
  });

  it("can't hide that the real person asked by using up the emails first", async () => {
    const stranger = await viewer((await join("Mom")).session);
    at(1.5);
    await confirmEmailAgain(t.ctx, stranger);
    at(3);
    await confirmEmailAgain(t.ctx, stranger);
    at(5);
    expect((await join("Mom")).email).toBe("wait");
    const mom = await open("mom@example.com");
    expect((await otherBrowser(t.ctx, mom.user))?.askedAt).toEqual(new Date(START + 5 * 60_000));
  });

  it("can't get the plain question once the real person has asked, in whatever order", async () => {
    await join("Mom");
    // The stranger's welcome email is opened first, by her or by a mail scanner. She types her address only later.
    await open("mom@example.com");
    at(60);
    await join("Mom");
    const mom = await open("mom@example.com");
    expect((await otherBrowser(t.ctx, mom.user))?.askedAt).toEqual(new Date(START + 60 * 60_000));
    // Nor when she's told she was removed, because the stranger was.
    const { membershipId } = (await getGroupView(t.ctx, fred, groupId)).members.find((m) => m.name === "Mom")!;
    await removeMember(t.ctx, fred, groupId, membershipId);
    at(90);
    await expect(join("Mom")).rejects.toThrow("removed");
    expect((await otherBrowser(t.ctx, (await open("mom@example.com")).user))?.askedAt).toEqual(new Date(START + 90 * 60_000));
    // Nobody is waiting for an answer any more, so nothing is noted.
    await answerOtherBrowser(t.ctx, mom, false);
    at(120);
    await requestSignIn(t.ctx, "mom@example.com");
    expect((await open("mom@example.com")).user.askedToGetInAt).toEqual(new Date(START + 90 * 60_000));
  });

  it("isn't trusted with more until the address is confirmed", async () => {
    const mom = await viewer((await join("Mom")).session);
    const { membershipId } = (await getGroupView(t.ctx, fred, groupId)).members.find((m) => m.name === "Mom")!;
    await expect(setRole(t.ctx, fred, groupId, membershipId, "admin")).rejects.toThrow("Mom hasn\u2019t opened the link");
    t.ctx.siteAdminEmails.push("mom@example.com");
    const session = (await join("Ying")).session;
    expect((await viewer(session)).actor.isSiteAdmin).toBe(false);
    await open("mom@example.com");
    await setRole(t.ctx, fred, groupId, membershipId, "admin");
    // Confirmed since this was read: nobody is put on hold.
    await holdUnconfirmed(t.ctx, mom.user.id);
    expect((await open("mom@example.com")).actor.isSiteAdmin).toBe(true);
  });

  it("can't vouch for themselves, or run a group in that person's name", async () => {
    const stranger = (await join("Mom")).session!;
    await expect(answerOtherBrowser(t.ctx, await viewer(stranger), true)).rejects.toThrow("Open the link");
    await createGroupDirectly(t.ctx, fred, { groupName: "Runners", year: 2027, deadline: null, join: false, admin: { name: "Mom", email: "mom@example.com" } });
    expect(await viewer(stranger)).toBeNull();
  });
});

describe("before an address is confirmed", () => {
  it("can be sent again or corrected, which cancels the links sent to the old one", async () => {
    const ying = await viewer((await join("Ying", "yng@example.com")).session);
    const stray = t.lastToken("yng@example.com")!;
    at(1);
    expect(await confirmEmailAgain(t.ctx, ying)).toEqual({ email: "yng@example.com" });
    expect(to("yng@example.com")).toHaveLength(2);
    at(2);
    expect(await confirmEmailAgain(t.ctx, ying, " Ying@Example.com ")).toEqual({ email: "ying@example.com" });
    await expect(signInWithToken(t.ctx, stray)).rejects.toThrow("no longer valid");
    await expect(signInWithToken(t.ctx, t.lastToken("yng@example.com")!)).rejects.toThrow("no longer valid");
    const back = await open("ying@example.com");
    expect(back.user.id).toBe(ying.user.id);
    await expect(confirmEmailAgain(t.ctx, back, "other@example.com")).rejects.toThrow("already confirmed");
    // A tab from before it was confirmed can't change it either.
    at(4);
    await expect(confirmEmailAgain(t.ctx, ying, "other@example.com")).rejects.toThrow("already confirmed");
    expect((await t.ctx.db.select().from(users).where(eq(users.id, ying.user.id)))[0].email).toBe("ying@example.com");
  });

  it("sends nothing to an address that was corrected before the email went out", async () => {
    const later: (() => Promise<void>)[] = [];
    t.ctx.afterReply = (fn) => void later.push(fn);
    const ying = await viewer((await join("Ying", "yng@example.com")).session);
    await confirmEmailAgain(t.ctx, ying, "ying@example.com");
    for (const send of later) await send();
    expect(t.outbox.map((m) => m.to)).toEqual(["ying@example.com"]);
  });

  it("can't take over an address in use, or the site admin's, or send without end", async () => {
    await join("Anthea");
    const ying = await viewer((await join("Ying")).session);
    at(1);
    await expect(confirmEmailAgain(t.ctx, ying, "ANTHEA@example.com")).rejects.toThrow("already has an account");
    t.ctx.siteAdminEmails.push("boss@example.com");
    await expect(confirmEmailAgain(t.ctx, ying, "boss@example.com")).rejects.toThrow("already has an account");
    expect(to("ying@example.com")).toHaveLength(1);
    // A corrected address doesn't have to wait, but there are only so many in an hour.
    await confirmEmailAgain(t.ctx, ying, "y2@example.com");
    await confirmEmailAgain(t.ctx, ying, "y3@example.com");
    await expect(confirmEmailAgain(t.ctx, ying, "y4@example.com")).rejects.toThrow("wait an hour");
    at(90);
    const burst = await Promise.allSettled(Array.from({ length: 12 }, (_, n) => confirmEmailAgain(t.ctx, ying, `b${n}@example.com`)));
    expect(burst.filter((r) => r.status === "fulfilled")).toHaveLength(3);
  });
});
