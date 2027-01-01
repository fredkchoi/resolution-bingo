import { beforeEach, describe, expect, it } from "vitest";
import { events } from "@/db/schema";
import { getViewer, requestSignIn, signInWithToken, signOutEverywhere, type Viewer } from "./auth";
import { editText, getMyBoard, lockBoard, myOtherBoards, relabelBoard, saveDraft, setDone, setTheme, type DraftItem } from "./boards";
import {
  adminOverview,
  clearOldGroupLinks,
  createGroup,
  createGroupDirectly,
  createGroupLink,
  deleteGroup,
  extendDeadlineFor,
  getGroupView,
  groupStake,
  joinGroup,
  listMyGroups,
  openSeason,
  removeGroupLink,
  removeMember,
  restoreMember,
  rotateInviteCode,
  setDeadline,
  setRole,
} from "./groups";
import { testCtx } from "./testing";

type T = Awaited<ReturnType<typeof testCtx>>;
let t: T;

async function signIn(email: string): Promise<Viewer> {
  const token = t.lastToken(email);
  const session = await signInWithToken(t.ctx, token!);
  return (await getViewer(t.ctx, session))!;
}

const full: DraftItem[] = (["easy", "medium", "hard"] as const).flatMap((difficulty) =>
  Array.from({ length: 8 }, (_, i) => ({ text: `${difficulty} goal ${i + 1}`, difficulty })),
);
const deadline = new Date("2027-01-10T23:59:00Z");

async function setup() {
  await requestSignIn(t.ctx, "Fred@Example.com");
  const fred = await signIn("fred@example.com");
  const link = await createGroupLink(t.ctx, fred, "family");
  const token = new URL(link).searchParams.get("token")!;
  const { group } = await createGroup(t.ctx, {
    token,
    groupName: "Choi family",
    admin: { name: "Fred", email: "fred@example.com" },
    year: 2027,
    deadline,
  });
  const view = await getGroupView(t.ctx, fred, group.id);
  await joinGroup(t.ctx, { inviteCode: view.group.inviteCode!, person: { name: "Anthea", email: "anthea@example.com" } });
  const anthea = await signIn("anthea@example.com");
  return { fred, anthea, group, token };
}

beforeEach(async () => {
  t = await testCtx();
});

describe("sign-in", () => {
  it("creates the site admin on first request and ignores strangers", async () => {
    await requestSignIn(t.ctx, "stranger@example.com");
    expect(t.outbox).toHaveLength(0);
    await requestSignIn(t.ctx, "fred@example.com");
    expect(t.outbox).toHaveLength(1);
    const fred = await signIn("fred@example.com");
    expect(fred.actor.isSiteAdmin).toBe(true);
  });

  it("lets someone ask again at once when the email failed to send", async () => {
    await requestSignIn(t.ctx, "fred@example.com");
    t.setNow(new Date("2027-01-02T12:01:00Z"));
    const send = t.ctx.sendMail;
    t.ctx.sendMail = async () => { throw new Error("mail is down"); };
    await requestSignIn(t.ctx, "fred@example.com");
    t.ctx.sendMail = send;
    await requestSignIn(t.ctx, "fred@example.com");
    expect(t.outbox).toHaveLength(2);
  });

  it("links are reusable until signed out everywhere", async () => {
    await requestSignIn(t.ctx, "fred@example.com");
    const token = t.lastToken("fred@example.com")!;
    await signInWithToken(t.ctx, token);
    const session = await signInWithToken(t.ctx, token);
    const fred = (await getViewer(t.ctx, session))!;
    await signOutEverywhere(t.ctx, fred.user.id);
    expect(await getViewer(t.ctx, session)).toBeNull();
    await expect(signInWithToken(t.ctx, token)).rejects.toThrow();
  });
});

describe("sign-in gap", () => {
  it("ignores a second request within seconds, even from a reloaded page", async () => {
    await requestSignIn(t.ctx, "fred@example.com");
    await requestSignIn(t.ctx, "fred@example.com");
    expect(t.outbox).toHaveLength(1);
    t.setNow(new Date("2027-01-02T12:00:30Z"));
    await requestSignIn(t.ctx, "fred@example.com");
    expect(t.outbox).toHaveLength(2);
  });
});

describe("names", () => {
  it("an invite holder cannot rename an existing person", async () => {
    const { fred, group } = await setup();
    const code = (await getGroupView(t.ctx, fred, group.id)).group.inviteCode!;
    // Fred's placeholder name was replaced by the name he typed when creating the group.
    expect((await getGroupView(t.ctx, fred, group.id)).members.map((m) => m.name).sort()).toEqual(["Anthea", "Fred"]);
    await joinGroup(t.ctx, { inviteCode: code, person: { name: "Stinky", email: "anthea@example.com" } });
    await joinGroup(t.ctx, { inviteCode: code, person: { name: "Not Fred", email: "fred@example.com" } });
    expect((await getGroupView(t.ctx, fred, group.id)).members.map((m) => m.name).sort()).toEqual(["Anthea", "Fred"]);
  });

  it("joining never names a still-unnamed admin account", async () => {
    const { fred, group } = await setup();
    const code = (await getGroupView(t.ctx, fred, group.id)).group.inviteCode!;
    t.ctx.siteAdminEmails.push("boss@example.com");
    await requestSignIn(t.ctx, "boss@example.com"); // auto-created as "Boss", placeholder
    await joinGroup(t.ctx, { inviteCode: code, person: { name: "Stinky", email: "boss@example.com" } });
    const names = (await getGroupView(t.ctx, fred, group.id)).members.map((m) => m.name);
    expect(names).toContain("Boss");
    expect(names).not.toContain("Stinky");
  });
});

describe("sign-in limits", () => {
  it("sends at most 5 link emails per person per hour", async () => {
    await requestSignIn(t.ctx, "fred@example.com");
    await signInWithToken(t.ctx, t.lastToken("fred@example.com")!); // an address nobody has confirmed gets 3
    for (let i = 0; i < 8; i++) {
      t.setNow(new Date(Date.parse("2027-01-02T12:00:30Z") + i * 30_000));
      await requestSignIn(t.ctx, "fred@example.com");
    }
    expect(t.outbox).toHaveLength(5);
    t.setNow(new Date("2027-01-02T13:30:00Z"));
    await requestSignIn(t.ctx, "fred@example.com");
    expect(t.outbox).toHaveLength(6);
  });
});

describe("groups", () => {
  it("only the site admin can make group links, and each works once", async () => {
    const { anthea, token } = await setup();
    await expect(createGroupLink(t.ctx, anthea, "someone")).rejects.toThrow("Site admin only");
    await expect(
      createGroup(t.ctx, { token, groupName: "Again", admin: { name: "X", email: "x@example.com" }, year: 2027, deadline }),
    ).rejects.toThrow();
  });

  it("hides the invite code from members and the group from outsiders", async () => {
    const { anthea, group } = await setup();
    expect((await getGroupView(t.ctx, anthea, group.id)).group.inviteCode).toBeUndefined();
    await expect(joinGroup(t.ctx, { inviteCode: "nope", person: { name: "Z", email: "z@example.com" } })).rejects.toThrow();
    const other = await testCtx();
    expect(other.outbox).toHaveLength(0);
  });

  it("a removed member is locked out until the admin restores them", async () => {
    const { fred, anthea, group } = await setup();
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    const { resolutions } = await lockBoard(t.ctx, anthea, group.id);
    const view = await getGroupView(t.ctx, fred, group.id);
    const m = view.members.find((x) => x.name === "Anthea")!;
    const me = view.members.find((x) => x.name === "Fred")!;
    await expect(removeMember(t.ctx, fred, group.id, me.membershipId)).rejects.toThrow("regular member before removing");
    await removeMember(t.ctx, fred, group.id, m.membershipId);

    await expect(getGroupView(t.ctx, anthea, group.id)).rejects.toThrow("not in this group");
    expect(await listMyGroups(t.ctx, anthea)).toHaveLength(0);
    await expect(setDone(t.ctx, anthea, resolutions[0].id, true)).rejects.toThrow("no longer in this group");
    await expect(editText(t.ctx, anthea, resolutions[0].id, "x")).rejects.toThrow("no longer in this group");
    // The old invite link does not let her back in.
    await expect(
      joinGroup(t.ctx, { inviteCode: view.group.inviteCode!, person: { name: "Anthea", email: "anthea@example.com" } }),
    ).rejects.toThrow("removed from this group");
    await expect(restoreMember(t.ctx, anthea, group.id, m.membershipId)).rejects.toThrow("Group admin only");

    await restoreMember(t.ctx, fred, group.id, m.membershipId);
    const back = await getGroupView(t.ctx, anthea, group.id);
    expect(back.members).toHaveLength(2);
    // Her board survived the removal.
    expect(back.members.find((x) => x.name === "Anthea")!.board!.squares).toHaveLength(24);
  });

  it("rotating the invite link kills the old one", async () => {
    const { fred, anthea, group } = await setup();
    const old = (await getGroupView(t.ctx, fred, group.id)).group.inviteCode!;
    await expect(rotateInviteCode(t.ctx, anthea, group.id)).rejects.toThrow("Group admin only");
    const fresh = await rotateInviteCode(t.ctx, fred, group.id);
    await expect(joinGroup(t.ctx, { inviteCode: old, person: { name: "Mom", email: "mom@example.com" } })).rejects.toThrow("doesn't work any more");
    await joinGroup(t.ctx, { inviteCode: fresh, person: { name: "Mom", email: "mom@example.com" } });
  });

  it("drops site admin rights as soon as the config changes", async () => {
    const { fred } = await setup();
    const token = t.lastToken("fred@example.com")!;
    const session = await signInWithToken(t.ctx, token);
    t.ctx.siteAdminEmails = [];
    const now = (await getViewer(t.ctx, session))!;
    expect(now.actor.isSiteAdmin).toBe(false);
    await expect(createGroupLink(t.ctx, now, "someone")).rejects.toThrow("Site admin only");
    expect(fred.actor.isSiteAdmin).toBe(true);
  });

  it("allows one season per group per year", async () => {
    const { fred, group } = await setup();
    await expect(openSeason(t.ctx, fred, group.id, 2027, deadline)).rejects.toThrow("already open");
    const s = await openSeason(t.ctx, fred, group.id, 2028, new Date("2028-01-10T00:00:00Z"));
    expect(s.year).toBe(2028);
    // A fresh, empty board for the new season; the 2027 one is untouched.
    expect((await getMyBoard(t.ctx, fred, group.id)).season.year).toBe(2028);
  });
});

describe("boards", () => {
  it("needs all 24 before locking, then places them fairly", async () => {
    const { anthea, group } = await setup();
    await saveDraft(t.ctx, anthea, group.id, { items: full.slice(0, 20), theme: "terracotta" });
    await expect(lockBoard(t.ctx, anthea, group.id)).rejects.toThrow("You need 8 hard");
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    const { board, resolutions } = await lockBoard(t.ctx, anthea, group.id);
    expect(board.status).toBe("locked");
    expect(board.theme).toBe("terracotta");
    expect(resolutions.every((r) => r.shortLabel && r.iconKey)).toBe(true);
    const positions = resolutions.map((r) => r.position).sort((a, b) => a! - b!);
    expect(new Set(positions).size).toBe(24);
    expect(positions).not.toContain(12);
    await expect(saveDraft(t.ctx, anthea, group.id, { items: full })).rejects.toThrow("locked");
    // Color is cosmetic and stays changeable after lock.
    await setTheme(t.ctx, anthea, group.id, "plum");
    expect((await getMyBoard(t.ctx, anthea, group.id)).board.theme).toBe("plum");
    await expect(setTheme(t.ctx, anthea, group.id, "neon")).rejects.toThrow("Unknown color");
  });

  it("won't replace a draft with one written from an older version", async () => {
    const { anthea, group } = await setup();
    const say = (...texts: string[]): DraftItem[] => texts.map((text) => ({ text, difficulty: "easy" }));
    await saveDraft(t.ctx, anthea, group.id, { items: say("phone"), save: "p1", base: 0 });
    await expect(saveDraft(t.ctx, anthea, group.id, { items: say("laptop"), save: "l1", base: 0 })).rejects.toThrow("another device");
    expect((await getMyBoard(t.ctx, anthea, group.id)).resolutions.map((r) => r.text)).toEqual(["phone"]);
    // Its own save, whose answer got lost, doesn't count as someone else's.
    await saveDraft(t.ctx, anthea, group.id, { items: say("phone", "phone too"), save: "p2", base: 0, sent: ["p1"] });
    const { board } = await getMyBoard(t.ctx, anthea, group.id);
    expect(board).toMatchObject({ draftSeq: 2, draftLog: ["p1", "p2"] });
    await expect(lockBoard(t.ctx, anthea, group.id, 1)).rejects.toThrow("another device");
    expect((await getMyBoard(t.ctx, anthea, group.id)).resolutions).toHaveLength(2);
  });

  it("rejects more than 8 of one difficulty", async () => {
    const { anthea, group } = await setup();
    const nine = Array.from({ length: 9 }, (_, i) => ({ text: `e${i}`, difficulty: "easy" as const }));
    await expect(saveDraft(t.ctx, anthea, group.id, { items: nine })).rejects.toThrow("At most 8");
  });

  it("enforces the deadline unless the group admin extends it", async () => {
    const { fred, anthea, group } = await setup();
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    t.setNow(new Date("2027-01-11T09:00:00Z"));
    await expect(lockBoard(t.ctx, anthea, group.id)).rejects.toThrow("deadline has passed");
    const view = await getGroupView(t.ctx, fred, group.id);
    const m = view.members.find((x) => x.name === "Anthea")!;
    await expect(
      extendDeadlineFor(t.ctx, anthea, group.id, m.membershipId, new Date("2027-01-15T00:00:00Z")),
    ).rejects.toThrow("Group admin only");
    await extendDeadlineFor(t.ctx, fred, group.id, m.membershipId, new Date("2027-01-15T00:00:00Z"));
    expect((await getGroupView(t.ctx, anthea, group.id)).myDeadline).toEqual(new Date("2027-01-15T00:00:00Z"));
    expect((await getGroupView(t.ctx, fred, group.id)).myDeadline).toEqual(deadline);
    // An earlier personal date never shortens a later group deadline.
    await extendDeadlineFor(t.ctx, fred, group.id, m.membershipId, new Date("2027-01-05T00:00:00Z"));
    await setDeadline(t.ctx, fred, group.id, new Date("2027-01-20T00:00:00Z"));
    expect((await lockBoard(t.ctx, anthea, group.id)).board.status).toBe("locked");
  });

  it("shows drafts as a count and locked boards in full", async () => {
    const { fred, anthea, group } = await setup();
    await saveDraft(t.ctx, anthea, group.id, { items: full.slice(0, 5) });
    let a = (await getGroupView(t.ctx, fred, group.id)).members.find((x) => x.name === "Anthea")!;
    expect(a.board).toMatchObject({ status: "draft", entered: 5, squares: null });
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    await lockBoard(t.ctx, anthea, group.id);
    a = (await getGroupView(t.ctx, fred, group.id)).members.find((x) => x.name === "Anthea")!;
    expect(a.board!.squares).toHaveLength(24);
    expect((await adminOverview(t.ctx, fred)).groups).toHaveLength(1);
    await expect(adminOverview(t.ctx, anthea)).rejects.toThrow("Site admin only");
  });

  it("ticks, unticks, counts bingos and guards other people's boards", async () => {
    const { fred, anthea, group } = await setup();
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    const { resolutions } = await lockBoard(t.ctx, anthea, group.id);
    const at = (p: number) => resolutions.find((r) => r.position === p)!;
    // Row 3 runs through the free centre: 10, 11, (12), 13, 14.
    for (const p of [10, 11, 13]) expect((await setDone(t.ctx, anthea, at(p).id, true)).newBingos).toBe(0);
    expect((await setDone(t.ctx, anthea, at(14).id, true)).newBingos).toBe(1);
    expect((await setDone(t.ctx, anthea, at(14).id, true)).newBingos).toBe(0); // repeat is a no-op
    await setDone(t.ctx, anthea, at(14).id, false);
    expect((await setDone(t.ctx, anthea, at(14).id, true)).newBingos).toBe(1);

    // The last square finishes the card, once.
    const rest = resolutions.filter((r) => ![10, 11, 13, 14].includes(r.position!));
    for (const [i, r] of rest.entries()) expect((await setDone(t.ctx, anthea, r.id, true)).full).toBe(i === rest.length - 1);
    expect((await setDone(t.ctx, anthea, at(0).id, true)).full).toBe(false); // repeat is a no-op
    expect((await setDone(t.ctx, anthea, at(0).id, false)).full).toBe(false);

    await editText(t.ctx, anthea, at(0).id, "  Better wording  ");
    const after = await getMyBoard(t.ctx, anthea, group.id);
    expect(after.resolutions.find((r) => r.id === at(0).id)).toMatchObject({ text: "Better wording", position: 0 });

    // A reworded square gets its label the same way as at lock; if Claude is down, the basic one.
    t.ctx.labelSquares = async (texts) => texts.map(() => ({ shortLabel: "From Claude", iconKey: "bike" }));
    expect(await editText(t.ctx, anthea, at(0).id, "Ride to work")).toEqual({ text: "Ride to work", shortLabel: "From Claude", iconKey: "bike" });
    t.ctx.labelSquares = async () => { throw new Error("down"); };
    expect(await editText(t.ctx, anthea, at(0).id, "Run a marathon")).toEqual({ text: "Run a marathon", shortLabel: "Run a marathon", iconKey: "stopwatch" });

    // A slow older edit can't land on top of a newer one.
    let release = () => {};
    t.ctx.labelSquares = (texts) => new Promise((r) => (release = () => r(texts.map(() => ({ shortLabel: "Slow", iconKey: "bike" })))));
    const slow = editText(t.ctx, anthea, at(0).id, "Host a brunch");
    await expect.poll(() => String(release)).toContain("r(");
    t.ctx.labelSquares = async (texts) => texts.map(() => ({ shortLabel: "Fast\u0000", iconKey: "dinner" }));
    await editText(t.ctx, anthea, at(0).id, "Host a picnic");
    release();
    await expect(slow).rejects.toThrow("just changed");
    expect((await getMyBoard(t.ctx, anthea, group.id)).resolutions.find((r) => r.id === at(0).id)).toMatchObject({ text: "Host a picnic", shortLabel: "Fast" });

    // Fred is site admin, so he may; a plain member of another board may not.
    await joinGroup(t.ctx, { inviteCode: (await getGroupView(t.ctx, fred, group.id)).group.inviteCode!, person: { name: "Mom", email: "mom@example.com" } });
    const mom = await signIn("mom@example.com");
    await expect(setDone(t.ctx, mom, at(0).id, true)).rejects.toThrow("not your board");
    await expect(editText(t.ctx, mom, at(0).id, "hacked")).rejects.toThrow("not your board");
  });
});

describe("redoing labels", () => {
  it("is for the site admin, and leaves the board alone if Claude is down", async () => {
    const { fred, anthea, group } = await setup();
    const id = (await getGroupView(t.ctx, anthea, group.id)).myMembershipId!;
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    await expect(relabelBoard(t.ctx, fred, group.id, id)).rejects.toThrow("when the board is locked");
    const before = (await lockBoard(t.ctx, anthea, group.id)).resolutions;
    await expect(relabelBoard(t.ctx, anthea, group.id, id)).rejects.toThrow("Site admin only");

    t.ctx.labelSquares = async () => { throw new Error("down"); };
    await expect(relabelBoard(t.ctx, fred, group.id, id)).rejects.toThrow("Nothing was changed");
    const same = (await getMyBoard(t.ctx, anthea, group.id)).resolutions;
    expect(new Map(same.map((r) => [r.id, r.shortLabel]))).toEqual(new Map(before.map((r) => [r.id, r.shortLabel])));

    // An icon that isn't for resolutions gives way to one that is.
    t.ctx.labelSquares = async (texts) => texts.map((text) => ({ shortLabel: `New ${text.slice(-1)}`, iconKey: "check" }));
    await relabelBoard(t.ctx, fred, group.id, id);
    const after = (await getMyBoard(t.ctx, anthea, group.id)).resolutions;
    expect(after.every((r) => r.shortLabel === `New ${r.text.slice(-1)}` && r.iconKey === "target")).toBe(true);
    expect(new Map(after.map((r) => [r.id, r.position]))).toEqual(new Map(before.map((r) => [r.id, r.position])));
  });
});

describe("deleting a group", () => {
  it("is for the site admin, needs the name, and leaves people and other groups alone", async () => {
    const { fred, anthea, group } = await setup();
    const other = (await createGroupDirectly(t.ctx, fred, { groupName: "Runners", year: 2027, deadline: null, join: true })).group.id;
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    const { resolutions } = await lockBoard(t.ctx, anthea, group.id);
    await setDone(t.ctx, anthea, resolutions[0].id, true);
    await expect(groupStake(t.ctx, anthea, group.id)).rejects.toThrow("Site admin only");
    await expect(deleteGroup(t.ctx, anthea, group.id, { name: "Choi family", boards: 9 })).rejects.toThrow("Site admin only");
    await expect(deleteGroup(t.ctx, fred, group.id, { name: "Runners", boards: 9 })).rejects.toThrow("nothing was deleted");
    await deleteGroup(t.ctx, fred, group.id, { name: "Choi family", boards: 1 });
    await expect(deleteGroup(t.ctx, fred, group.id, { name: "Choi family", boards: 1 })).rejects.toThrow("already be deleted");
    expect((await adminOverview(t.ctx, fred)).groups.map((g) => g.group.id)).toEqual([other]);
    expect(await t.ctx.db.select().from(events)).toEqual([]);
    expect(await listMyGroups(t.ctx, anthea)).toEqual([]);
    expect(await signIn("anthea@example.com")).toBeTruthy(); // the account is still there
  });

  it("counts other years and people who left, and stops if there's more than was shown", async () => {
    const { fred, anthea, group } = await setup();
    expect(await groupStake(t.ctx, fred, group.id)).toEqual({ boards: 0, people: 0 });
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    // Written after the dialog said "nothing here".
    await expect(deleteGroup(t.ctx, fred, group.id, { name: "Choi family", boards: 0 })).rejects.toThrow("written more");
    const m = (await getGroupView(t.ctx, fred, group.id)).members.find((x) => x.name === "Anthea")!;
    await removeMember(t.ctx, fred, group.id, m.membershipId);
    expect(await groupStake(t.ctx, fred, group.id)).toEqual({ boards: 1, people: 1 });
    await saveDraft(t.ctx, fred, group.id, { items: full });
    await openSeason(t.ctx, fred, group.id, 2028, null);
    await saveDraft(t.ctx, fred, group.id, { items: full.slice(0, 3) });
    expect(await groupStake(t.ctx, fred, group.id)).toEqual({ boards: 3, people: 2 });
    expect((await getGroupView(t.ctx, fred, group.id)).season.year).toBe(2028);
  });
});

describe("create-a-group links", () => {
  it("stay copyable until used, then say what they made", async () => {
    const { fred, anthea } = await setup(); // makes and uses one, called "family"
    await expect(createGroupLink(t.ctx, fred, "  ")).rejects.toThrow("who the link is for");
    const url = await createGroupLink(t.ctx, fred, " Mike ");
    let links = (await adminOverview(t.ctx, fred)).groupLinks;
    expect(links.find((l) => l.note === "family")).toMatchObject({ state: "used", url: null, groupName: "Choi family" });
    expect(links.find((l) => l.note === "Mike")).toMatchObject({ state: "waiting", url });
    const mike = links.find((l) => l.note === "Mike")!;
    await expect(removeGroupLink(t.ctx, anthea, mike.id)).rejects.toThrow("Site admin only");
    t.setNow(new Date("2027-03-01T12:00:00Z"));
    links = (await adminOverview(t.ctx, fred)).groupLinks;
    expect(links.find((l) => l.note === "Mike")).toMatchObject({ state: "expired", url: null });
    // Cancelled links stop working; groups made with a used one stay.
    t.setNow(new Date("2027-01-02T12:05:00Z"));
    await removeGroupLink(t.ctx, fred, mike.id);
    await expect(createGroup(t.ctx, { token: new URL(url).searchParams.get("token")!, groupName: "X", admin: { name: "M", email: "m@example.com" }, year: 2027, deadline: null })).rejects.toThrow("used or has expired");
    await createGroupLink(t.ctx, fred, "Still waiting");
    await clearOldGroupLinks(t.ctx, fred);
    expect((await adminOverview(t.ctx, fred))).toMatchObject({ groupLinks: [{ note: "Still waiting", state: "waiting" }], groups: [{ group: { name: "Choi family" } }] });
  });
});

describe("one person in two groups", () => {
  it("offers their other boards, and ticks the same words on both", async () => {
    const { fred, anthea, group } = await setup();
    const runners = (await createGroupDirectly(t.ctx, fred, { groupName: "Runners", year: 2027, deadline: null, join: true })).group.id;
    const code = (await getGroupView(t.ctx, fred, runners)).group.inviteCode!;
    await joinGroup(t.ctx, { inviteCode: code, person: { name: "Anthea", email: "anthea@example.com" } });
    // Drafts can be copied from too, and nobody else's resolutions ever show up.
    await saveDraft(t.ctx, fred, group.id, { items: [{ text: "Fred's own", difficulty: "easy" }] });
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    const offered = await myOtherBoards(t.ctx, anthea, runners);
    expect(offered).toMatchObject([{ groupId: group.id, name: "Choi family" }]);
    expect(offered[0].items).toHaveLength(24);
    expect(await myOtherBoards(t.ctx, anthea, group.id)).toEqual([]);
    const other = await signIn("fred@example.com");
    expect((await myOtherBoards(t.ctx, other, runners))[0].items.map((i) => i.text)).toEqual(["Fred's own"]);

    // Same words with different capitals and spaces; one reworded; one only on the second board.
    const theirs = full.map((i, n) => (n === 0 ? { ...i, text: `  ${i.text.toUpperCase()}` } : n === 1 ? { ...i, text: "Something else" } : i));
    const a = (await lockBoard(t.ctx, anthea, group.id)).resolutions;
    const find = async (g: string, text: string) => (await getMyBoard(t.ctx, anthea, g)).resolutions.find((r) => r.text.toLowerCase() === text.toLowerCase())!;
    // Ticking while the other board is still a draft leaves it alone.
    await saveDraft(t.ctx, anthea, runners, { items: theirs });
    expect((await setDone(t.ctx, anthea, a.find((r) => r.text === full[2].text)!.id, true)).also).toEqual([]);
    await lockBoard(t.ctx, anthea, runners);
    expect((await find(runners, full[2].text)).completedAt).toBeNull(); // done before it was locked here: starts unticked

    expect((await setDone(t.ctx, anthea, (await find(group.id, full[0].text)).id, true)).also).toEqual(["Runners"]);
    expect((await find(runners, full[0].text)).completedAt).not.toBeNull();
    expect((await setDone(t.ctx, anthea, (await find(group.id, full[1].text)).id, true)).also).toEqual([]);
    // Undo from the other side.
    expect((await setDone(t.ctx, anthea, (await find(runners, full[0].text)).id, false)).also).toEqual(["Choi family"]);
    expect((await find(group.id, full[0].text)).completedAt).toBeNull();
    // Ticked at different times: undoing the new one leaves the old one and its date alone.
    const early = (await find(group.id, full[2].text)).completedAt;
    t.setNow(new Date("2027-01-03T12:00:00Z"));
    expect((await setDone(t.ctx, anthea, (await find(runners, full[2].text)).id, true)).also).toEqual([]);
    expect((await setDone(t.ctx, anthea, (await find(runners, full[2].text)).id, false)).also).toEqual([]);
    expect((await find(group.id, full[2].text)).completedAt).toEqual(early);
    // Both groups would hear about a tick, once each.
    await setDone(t.ctx, anthea, (await find(group.id, full[5].text)).id, true);
    await setDone(t.ctx, anthea, (await find(runners, full[5].text)).id, true);
    const waiting = (await t.ctx.db.select().from(events)).filter((e) => e.emailStatus === "pending");
    expect(waiting).toHaveLength(4); // full[2], full[1], and full[5] in both groups
    // Removed from a group: that board stops following along.
    const m = (await getGroupView(t.ctx, fred, runners)).members.find((x) => x.name === "Anthea")!;
    await removeMember(t.ctx, fred, runners, m.membershipId);
    expect((await setDone(t.ctx, anthea, (await find(group.id, full[6].text)).id, true)).also).toEqual([]);
    expect(await myOtherBoards(t.ctx, anthea, group.id)).toEqual([]);
  });
});

describe("creating a group directly", () => {
  const input = { groupName: "Friends", year: 2027, deadline };

  it("works for the site admin only, run by themselves", async () => {
    const { fred, anthea } = await setup();
    await expect(createGroupDirectly(t.ctx, anthea, { ...input, join: true })).rejects.toThrow("Site admin only");
    const mails = t.outbox.length;
    const { group, emailSent } = await createGroupDirectly(t.ctx, fred, { ...input, join: false });
    expect(emailSent).toBeNull();
    expect(t.outbox).toHaveLength(mails);
    const view = await getGroupView(t.ctx, fred, group.id);
    expect(view.members).toHaveLength(1);
    expect(view.myRole).toBe("admin");
  });

  it("can put someone else in charge, with or without the site admin playing", async () => {
    const { fred } = await setup();
    const admin = { name: "Anthea", email: "Anthea@Example.com" };
    const a = await createGroupDirectly(t.ctx, fred, { ...input, admin, join: true });
    expect(t.outbox.at(-1)).toMatchObject({ to: "anthea@example.com", subject: "You're running Friends on Resolution Bingo" });
    const anthea = await signIn("anthea@example.com");
    const view = await getGroupView(t.ctx, anthea, a.group.id);
    expect(view.myRole).toBe("admin");
    expect(view.group.inviteCode).toBeTruthy();
    expect(view.members.map((m) => [m.name, m.role]).sort()).toEqual([["Anthea", "admin"], ["Fred", "member"]]);
    const b = await createGroupDirectly(t.ctx, fred, { ...input, admin, join: false });
    expect((await getGroupView(t.ctx, anthea, b.group.id)).members).toHaveLength(1);
  });

  it("changes roles but never leaves a group without an admin", async () => {
    const { fred, anthea, group } = await setup();
    const id = async (n: string) => (await getGroupView(t.ctx, fred, group.id)).members.find((m) => m.name === n)!.membershipId;
    await expect(setRole(t.ctx, anthea, group.id, await id("Anthea"), "admin")).rejects.toThrow("Group admin only");
    await expect(setRole(t.ctx, fred, group.id, await id("Fred"), "member")).rejects.toThrow("needs an admin");
    await setRole(t.ctx, fred, group.id, await id("Anthea"), "admin");
    await setRole(t.ctx, anthea, group.id, await id("Fred"), "member");
    expect((await getGroupView(t.ctx, anthea, group.id)).myRole).toBe("admin");
    await expect(setRole(t.ctx, anthea, group.id, await id("Anthea"), "member")).rejects.toThrow("needs an admin");
  });
});

describe("no due date", () => {
  it("lets people lock whenever they like, and the admin can add or remove one later", async () => {
    const { fred, anthea } = await setup();
    const { group } = await createGroupDirectly(t.ctx, fred, { groupName: "Friends", year: 2027, deadline: null, admin: { name: "Anthea", email: "anthea@example.com" }, join: true });
    t.setNow(new Date("2027-06-01T12:00:00Z"));
    await saveDraft(t.ctx, anthea, group.id, { items: full });
    expect((await lockBoard(t.ctx, anthea, group.id)).board.status).toBe("locked");
    const fredAsMember = { ...fred, actor: { ...fred.actor, isSiteAdmin: false } };
    await saveDraft(t.ctx, fredAsMember, group.id, { items: full });
    await setDeadline(t.ctx, anthea, group.id, new Date("2027-05-01T00:00:00Z"));
    await expect(lockBoard(t.ctx, fredAsMember, group.id)).rejects.toThrow("deadline has passed");
    await setDeadline(t.ctx, anthea, group.id, null);
    expect((await lockBoard(t.ctx, fredAsMember, group.id)).board.status).toBe("locked");
  });
});
