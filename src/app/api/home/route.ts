import { getGroupView, listMyGroups } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

/** Everything the home page shows: each of the viewer's groups with its boards. */
export const GET = api(async (ctx) => {
  const viewer = await requireViewer(ctx);
  const mine = await listMyGroups(ctx, viewer);
  return { groups: await Promise.all(mine.map((g) => getGroupView(ctx, viewer, g.id))) };
});
