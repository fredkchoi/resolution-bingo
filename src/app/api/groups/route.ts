import { z } from "zod";
import { createGroup, groupLinkPreview } from "@/server/groups";
import { api, maybeViewer, setSession, whoJoins } from "@/server/runtime";

const person = z.object({ name: z.string().min(1).max(80), email: z.email() });
const body = z.object({
  token: z.string().min(1),
  groupName: z.string().min(1).max(80),
  year: z.number().int().min(2026).max(2100),
  deadline: z.iso.datetime({ offset: true }).pipe(z.coerce.date()).nullable().default(null),
  /** Left out when whoever is signed in does this as themselves. */
  person: person.optional(),
  /** Who the page said that was. */
  as: z.uuid().optional(),
  // Pages opened before this went live send these two on their own. Safe to drop from February 2027.
  name: person.shape.name.optional(),
  email: person.shape.email.optional(),
});

/** Create a group from a site-admin link. `signedIn`: this browser is in, so go to the group. Otherwise a link was emailed, or `email` says why not. */
export const POST = api(async (ctx, req: Request) => {
  const b = body.parse(await req.json());
  const { group, session, email } = await createGroup(ctx, { token: b.token, groupName: b.groupName, year: b.year, deadline: b.deadline, admin: await whoJoins(ctx, b) });
  if (session) await setSession(req, session);
  return { groupId: group.id, signedIn: Boolean(session) || email === null, email, emailSent: email === "sent" };
});

export const GET = api(async (ctx, req: Request) => groupLinkPreview(ctx, new URL(req.url).searchParams.get("token") ?? "", await maybeViewer(ctx)));
