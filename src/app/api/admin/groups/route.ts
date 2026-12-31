import { z } from "zod";
import { createGroupDirectly } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

const body = z.object({
  groupName: z.string().min(1).max(80),
  year: z.number().int().min(2026).max(2100),
  deadline: z.iso.datetime({ offset: true }).pipe(z.coerce.date()).nullable().default(null),
  /** Leave out to run the group yourself. */
  admin: z.object({ name: z.string().min(1).max(80), email: z.email() }).optional(),
  join: z.boolean().default(true),
});

/** Site admin: create a group without a link. */
export const POST = api(async (ctx, req: Request) => {
  const { group, emailSent } = await createGroupDirectly(ctx, await requireViewer(ctx), body.parse(await req.json()));
  return { groupId: group.id, groupName: group.name, emailSent };
});
