import { getGroupView } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string }> };

export const GET = api(async (ctx, _req: Request, { params }: P) =>
  getGroupView(ctx, await requireViewer(ctx), (await params).groupId),
);
