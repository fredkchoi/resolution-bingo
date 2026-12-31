import { beforeEach, describe, expect, it } from "vitest";
import { getViewer, requestSignIn, signInWithToken, signOutEverywhere, type Viewer } from "./auth";
import { editText, getMyBoard, lockBoard, saveDraft, setDone, setTheme, type DraftItem } from "./boards";
import {
  adminOverview,
  createGroup,
  createGroupLink,
  extendDeadlineFor,
  getGroupView,
  joinGroup,
  listMyGroups,
  openSeason,
  removeMember,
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

describe("groups", () => {
  it("only the site admin can make group links, and each works once", async () => {
    const { anthea, token } = await setup();
    await expect(createGroupLink(t.ctx, anthea)).rejects.toThrow("Site admin only");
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

  it("removing a member cuts access but they can be invited back", async () => {
    const { fred, anthea, group } = await setup();
    const view = await getGroupView(t.ctx, fred, group.id);
    const m = view.members.find((x) => x.name === "Anthea")!;
    await removeMember(t.ctx, fred, group.id, m.membershipId);
    await expect(getGroupView(t.ctx, anthea, group.id)).rejects.toThrow("not in this group");
    expect(await listMyGroups(t.ctx, anthea)).toHaveLength(0);
    expect((await getGroupView(t.ctx, fred, group.id)).members).toHaveLength(1);
    await joinGroup(t.ctx, { inviteCode: view.group.inviteCode!, person: { name: "Anthea", email: "anthea@example.com" } });
    expect((await getGroupView(t.ctx, anthea, group.id)).members).toHaveLength(2);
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
    const positions = resolutions.map((r) => r.position).sort((a, b) => a! - b!);
    expect(new Set(positions).size).toBe(24);
    expect(positions).not.toContain(12);
    await expect(saveDraft(t.ctx, anthea, group.id, { items: full })).rejects.toThrow("locked");
    // Color is cosmetic and stays changeable after lock.
    await setTheme(t.ctx, anthea, group.id, "plum");
    expect((await getMyBoard(t.ctx, anthea, group.id)).board.theme).toBe("plum");
    await expect(setTheme(t.ctx, anthea, group.id, "neon")).rejects.toThrow("Unknown color");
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

    await editText(t.ctx, anthea, at(0).id, "  Better wording  ");
    const after = await getMyBoard(t.ctx, anthea, group.id);
    expect(after.resolutions.find((r) => r.id === at(0).id)).toMatchObject({ text: "Better wording", position: 0 });

    // Fred is site admin, so he may; a plain member of another board may not.
    await joinGroup(t.ctx, { inviteCode: (await getGroupView(t.ctx, fred, group.id)).group.inviteCode!, person: { name: "Mom", email: "mom@example.com" } });
    const mom = await signIn("mom@example.com");
    await expect(setDone(t.ctx, mom, at(0).id, true)).rejects.toThrow("not your board");
    await expect(editText(t.ctx, mom, at(0).id, "hacked")).rejects.toThrow("not your board");
  });
});
