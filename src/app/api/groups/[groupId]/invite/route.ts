import { rotateInviteCode } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string }> };

/** Group admin: replace the invite link; the old one stops working. */
export const POST = api(async (ctx, _req: Request, { params }: P) => ({
  inviteCode: await rotateInviteCode(ctx, await requireViewer(ctx), (await params).groupId),
}));
