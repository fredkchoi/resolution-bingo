import { z } from "zod";
import { clearOldGroupLinks, createGroupLink } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

export const POST = api(async (ctx, req: Request) => {
  const { note } = z.object({ note: z.string().max(200) }).parse(await req.json());
  return { url: await createGroupLink(ctx, await requireViewer(ctx), note) };
});

/** Clear used and expired links off the list. */
export const DELETE = api(async (ctx) => {
  await clearOldGroupLinks(ctx, await requireViewer(ctx));
});
