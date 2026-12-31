import { z } from "zod";
import { requestSignIn } from "@/server/auth";
import { api } from "@/server/runtime";

export const POST = api(async (ctx, req: Request) => {
  const { email } = z.object({ email: z.email() }).parse(await req.json());
  await requestSignIn(ctx, email);
});
