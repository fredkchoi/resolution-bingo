import { z } from "zod";
import { confirmEmailAgain } from "@/server/auth";
import { api, requireSameViewer } from "@/server/runtime";

/** Before an address is confirmed: send the link again, or to a corrected address. `as`: whose page this came from. */
export const POST = api(async (ctx, req: Request) => {
  const { email, as } = z.object({ email: z.email().optional(), as: z.uuid() }).parse(await req.json());
  return confirmEmailAgain(ctx, await requireSameViewer(ctx, as), email);
});
