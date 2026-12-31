import { z } from "zod";
import { createGroupLink } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

export const POST = api(async (ctx, req: Request) => {
  const { note } = z.object({ note: z.string().max(200).optional() }).parse(await req.json());
  return { url: await createGroupLink(ctx, await requireViewer(ctx), note) };
});
