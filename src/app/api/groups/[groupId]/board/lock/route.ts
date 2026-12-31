import { lockBoard } from "@/server/boards";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string }> };

export const POST = api(async (ctx, _req: Request, { params }: P) =>
  lockBoard(ctx, await requireViewer(ctx), (await params).groupId),
);
