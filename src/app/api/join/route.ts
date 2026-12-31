import { z } from "zod";
import { joinGroup } from "@/server/groups";
import { api } from "@/server/runtime";

const body = z.object({
  inviteCode: z.string().min(1),
  name: z.string().min(1).max(80),
  email: z.email(),
});

export const POST = api(async (ctx, req: Request) => {
  const b = body.parse(await req.json());
  const { group } = await joinGroup(ctx, { inviteCode: b.inviteCode, person: { name: b.name, email: b.email } });
  return { groupName: group.name };
});
