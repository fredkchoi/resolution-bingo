import { myOtherBoards } from "@/server/boards";
import { api, requireViewer } from "@/server/runtime";

/** The viewer's own resolutions in their other groups this year, to copy from. */
export const GET = api(async (ctx, _req: Request, { params }: { params: Promise<{ groupId: string }> }) => ({
  boards: await myOtherBoards(ctx, await requireViewer(ctx), (await params).groupId),
}));
