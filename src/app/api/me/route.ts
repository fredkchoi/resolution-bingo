import { z } from "zod";
import { otherBrowser, updateMe } from "@/server/auth";
import { listMyGroups } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

export const GET = api(async (ctx) => {
  const viewer = await requireViewer(ctx);
  const { id, name, nameIsPlaceholder, email, avatarColor, avatarUrl, largeText, emailOnTicks, emailMonthly } = viewer.user;
  return {
    user: { id, name, nameIsPlaceholder, email, emailConfirmed: Boolean(viewer.user.emailConfirmedAt), avatarColor, avatarUrl, largeText, emailOnTicks, emailMonthly },
    /** When a browser that's on hold got in, until they say whether it was them. */
    otherBrowser: await otherBrowser(ctx, viewer.user.id),
    isSiteAdmin: viewer.actor.isSiteAdmin,
    viewingAs: viewer.actor.id !== viewer.user.id,
    groups: await listMyGroups(ctx, viewer),
  };
});

const patch = z.object({
  name: z.string().max(80).optional(),
  largeText: z.boolean().optional(),
  emailOnTicks: z.boolean().optional(),
  emailMonthly: z.boolean().optional(),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const PATCH = api(async (ctx, req: Request) => {
  await updateMe(ctx, await requireViewer(ctx), patch.parse(await req.json()));
});
