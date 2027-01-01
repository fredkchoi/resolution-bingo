import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { users } from "@/db/schema";
import { confirmEmailAgain, getViewer, requestSignIn, signInWithToken, type Viewer } from "./auth";
import { createGroup, createGroupDirectly, createGroupLink, getGroupView, groupLinkPreview, invitePreview, joinGroup, removeMember } from "./groups";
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
    expect(r.emailSent).toBe(true);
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
    expect(await invitePreview(t.ctx, code, ying)).toEqual({ groupName: "Runners", you: { name: "Ying", email: "ying@example.com" }, groupId: null });
    expect(await joinGroup(t.ctx, { inviteCode: code, person: ying })).toMatchObject({ session: null, emailSent: null });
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
    for (let n = 1; n <= 20; n++) {
      at(n);
      await join("x", "anthea@example.com");
    }
    expect(to("anthea@example.com")).toHaveLength(5);
    at(120);
    for (let n = 0; n < 40; n++) await join(`P${n}`);
    await expect(join("One more")).rejects.toThrow("try again in an hour");
    at(181);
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
    expect(mine).toMatchObject({ session: null, emailSent: null });
    expect((await getGroupView(t.ctx, ying, mine.group.id)).myRole).toBe("admin");
    expect(t.outbox).toEqual([]);
    at(5);
    const r = await createGroup(t.ctx, { ...input, token: await make(), admin: { name: "Ying", email: "ying@example.com" } });
    expect(r.session).toBeNull();
    expect(to("ying@example.com")).toHaveLength(1);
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

  it("can't take over an address in use, or the site admin's, or send without end", async () => {
    await join("Anthea");
    const ying = await viewer((await join("Ying")).session);
    at(1);
    await expect(confirmEmailAgain(t.ctx, ying, "ANTHEA@example.com")).rejects.toThrow("already has an account");
    t.ctx.siteAdminEmails.push("boss@example.com");
    await expect(confirmEmailAgain(t.ctx, ying, "boss@example.com")).rejects.toThrow("already has an account");
    expect(to("ying@example.com")).toHaveLength(1);
    for (let n = 2; n <= 5; n++) {
      at(n);
      await confirmEmailAgain(t.ctx, { ...ying, user: { ...ying.user } }, `y${n}@example.com`);
    }
    at(6);
    await expect(confirmEmailAgain(t.ctx, ying, "y6@example.com")).rejects.toThrow("Give it a few minutes");
  });
});
