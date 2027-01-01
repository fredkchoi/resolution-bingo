import { z } from "zod";
import { lockBoard } from "@/server/boards";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string }> };

export const POST = api(async (ctx, req: Request, { params }: P) => {
  const { seq } = z.object({ seq: z.number().int().optional() }).parse(await req.json());
  return lockBoard(ctx, await requireViewer(ctx), (await params).groupId, seq);
});
