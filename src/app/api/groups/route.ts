import { z } from "zod";
import { createGroup, groupLinkPreview } from "@/server/groups";
import { api, maybeViewer, requireViewer, setSession } from "@/server/runtime";

const body = z.object({
  token: z.string().min(1),
  groupName: z.string().min(1).max(80),
  /** Left out when someone who's signed in will run it. */
  person: z.object({ name: z.string().min(1).max(80), email: z.email() }).optional(),
  year: z.number().int().min(2026).max(2100),
  deadline: z.iso.datetime({ offset: true }).pipe(z.coerce.date()).nullable().default(null),
});

/** Create a group from a site-admin link. `signedIn`: this browser is in, so go to the group. Otherwise a link was emailed. */
export const POST = api(async (ctx, req: Request) => {
  const { person, ...b } = body.parse(await req.json());
  const { group, session, emailSent } = await createGroup(ctx, { ...b, admin: person ?? (await requireViewer(ctx)) });
  if (session) await setSession(req, session);
  return { groupId: group.id, signedIn: Boolean(session) || !person, emailSent };
});

export const GET = api(async (ctx, req: Request) => groupLinkPreview(ctx, new URL(req.url).searchParams.get("token") ?? "", await maybeViewer(ctx)));
