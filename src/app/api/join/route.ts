import { z } from "zod";
import { invitePreview, joinGroup } from "@/server/groups";
import { api, maybeViewer, requireViewer, setSession } from "@/server/runtime";

const body = z.object({
  inviteCode: z.string().min(1),
  /** Left out when someone who's signed in joins as themselves. */
  person: z.object({ name: z.string().min(1).max(80), email: z.email() }).optional(),
});

/** `signedIn`: this browser is in, so go to the group. Otherwise a link was emailed. */
export const POST = api(async (ctx, req: Request) => {
  const { inviteCode, person } = body.parse(await req.json());
  const { group, session, emailSent } = await joinGroup(ctx, { inviteCode, person: person ?? (await requireViewer(ctx)) });
  if (session) await setSession(req, session);
  return { groupId: group.id, signedIn: Boolean(session) || !person, emailSent };
});

export const GET = api(async (ctx, req: Request) => invitePreview(ctx, new URL(req.url).searchParams.get("code") ?? "", await maybeViewer(ctx)));
