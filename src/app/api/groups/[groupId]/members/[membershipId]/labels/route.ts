import { relabelBoard } from "@/server/boards";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string; membershipId: string }> };

/** Site admin: write new labels and icons for someone's locked board. */
export const POST = api(async (ctx, _req: Request, { params }: P) => {
  const { groupId, membershipId } = await params;
  await relabelBoard(ctx, await requireViewer(ctx), groupId, membershipId);
});
