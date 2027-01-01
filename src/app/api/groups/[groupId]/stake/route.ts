import { groupStake } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

/** Site admin only: how much deleting this group would take with it. */
export const GET = api(async (ctx, _req: Request, { params }: { params: Promise<{ groupId: string }> }) =>
  groupStake(ctx, await requireViewer(ctx), (await params).groupId),
);
