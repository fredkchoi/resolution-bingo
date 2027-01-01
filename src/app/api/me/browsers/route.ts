import { z } from "zod";
import { answerOtherBrowser } from "@/server/auth";
import { api, requireSameViewer } from "@/server/runtime";

/** "You're also signed in on another browser. Was that you?" */
export const POST = api(async (ctx, req: Request) => {
  const { mine, as } = z.object({ mine: z.boolean(), as: z.uuid() }).parse(await req.json());
  await answerOtherBrowser(ctx, await requireSameViewer(ctx, as), mine);
});
