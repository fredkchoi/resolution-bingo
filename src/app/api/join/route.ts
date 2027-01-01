import { z } from "zod";
import { invitePreview, joinGroup } from "@/server/groups";
import { api, maybeViewer, setSession, whoJoins } from "@/server/runtime";

const person = z.object({ name: z.string().min(1).max(80), email: z.email() });
const body = z.object({
  inviteCode: z.string().min(1),
  /** Left out when whoever is signed in does this as themselves. */
  person: person.optional(),
  /** Who the page said that was. */
  as: z.uuid().optional(),
  // Pages opened before this went live send these two on their own. Safe to drop from February 2027.
  name: person.shape.name.optional(),
  email: person.shape.email.optional(),
});

/** `signedIn`: this browser is in, so go to the group. Otherwise a link was emailed, or `email` says why not. */
export const POST = api(async (ctx, req: Request) => {
  const b = body.parse(await req.json());
  const { group, session, email } = await joinGroup(ctx, { inviteCode: b.inviteCode, person: await whoJoins(ctx, b) });
  if (session) await setSession(req, session);
  return { groupId: group.id, signedIn: Boolean(session) || email === null, email, emailSent: email === "sent" };
});

export const GET = api(async (ctx, req: Request) => invitePreview(ctx, new URL(req.url).searchParams.get("code") ?? "", await maybeViewer(ctx)));
