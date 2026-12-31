import { z } from "zod";
import { deleteGroup, getGroupView } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string }> };

export const GET = api(async (ctx, _req: Request, { params }: P) =>
  getGroupView(ctx, await requireViewer(ctx), (await params).groupId),
);

/** Site admin only. The body repeats the group's name, so a stray request can't delete the wrong one. */
export const DELETE = api(async (ctx, req: Request, { params }: P) => {
  const input = z.object({ name: z.string(), boards: z.number().int().min(0) }).parse(await req.json());
  await deleteGroup(ctx, await requireViewer(ctx), (await params).groupId, input);
});
