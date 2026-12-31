import { after } from "next/server";
import { z } from "zod";
import { requestSignIn } from "@/server/auth";
import { api } from "@/server/runtime";

export const POST = api(async (ctx, req: Request) => {
  const { email } = z.object({ email: z.email() }).parse(await req.json());
  // Reply straight away and send afterwards: Gmail takes a few seconds, and the wait would
  // also give away which emails have an account.
  after(() => requestSignIn(ctx, email).catch((err) => console.error("sign-in request failed", err)));
});
