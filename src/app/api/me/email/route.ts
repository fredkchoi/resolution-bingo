import { z } from "zod";
import { confirmEmailAgain } from "@/server/auth";
import { api, requireViewer } from "@/server/runtime";

/** Before an address is confirmed: send the link again, or to a corrected address. */
export const POST = api(async (ctx, req: Request) => {
  const { email } = z.object({ email: z.email().optional() }).parse(await req.json());
  return confirmEmailAgain(ctx, await requireViewer(ctx), email);
});
