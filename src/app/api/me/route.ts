import { listMyGroups } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

export const GET = api(async (ctx) => {
  const viewer = await requireViewer(ctx);
  const { id, name, email, avatarColor, avatarUrl, largeText, emailOnTicks, emailMonthly } = viewer.user;
  return {
    user: { id, name, email, avatarColor, avatarUrl, largeText, emailOnTicks, emailMonthly },
    isSiteAdmin: viewer.actor.isSiteAdmin,
    viewingAs: viewer.actor.id !== viewer.user.id,
    groups: await listMyGroups(ctx, viewer),
  };
});
