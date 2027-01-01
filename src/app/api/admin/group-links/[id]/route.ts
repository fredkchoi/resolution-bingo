import { removeGroupLink } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

/** Cancel a create-a-group link. */
export const DELETE = api(async (ctx, _req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await removeGroupLink(ctx, await requireViewer(ctx), (await params).id);
});
