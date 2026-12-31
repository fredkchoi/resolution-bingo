import { z } from "zod";
import { createGroup } from "@/server/groups";
import { api } from "@/server/runtime";

const body = z.object({
  token: z.string().min(1),
  groupName: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  email: z.email(),
  year: z.number().int().min(2026).max(2100),
  deadline: z.iso.datetime({ offset: true }).pipe(z.coerce.date()).nullable().default(null),
});

/** Create a group from a site-admin link. No session needed; a sign-in link is emailed. */
export const POST = api(async (ctx, req: Request) => {
  const b = body.parse(await req.json());
  const { group, emailSent } = await createGroup(ctx, {
    token: b.token,
    groupName: b.groupName,
    admin: { name: b.name, email: b.email },
    year: b.year,
    deadline: b.deadline,
  });
  return { groupId: group.id, emailSent };
});
