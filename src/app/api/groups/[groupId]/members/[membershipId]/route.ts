import { removeMember, restoreMember } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string; membershipId: string }> };

/** Group admin: remove someone (their past boards are kept). */
export const DELETE = api(async (ctx, _req: Request, { params }: P) => {
  const { groupId, membershipId } = await params;
  await removeMember(ctx, await requireViewer(ctx), groupId, membershipId);
});

/** Group admin: add a removed person back. */
export const POST = api(async (ctx, _req: Request, { params }: P) => {
  const { groupId, membershipId } = await params;
  await restoreMember(ctx, await requireViewer(ctx), groupId, membershipId);
});
