import { cookies } from "next/headers";
import { z } from "zod";
import { signOut, signOutEverywhere } from "@/server/auth";
import { api, requireViewer, SESSION_COOKIE } from "@/server/runtime";

export const POST = api(async (ctx, req: Request) => {
  const { everywhere } = z
    .object({ everywhere: z.boolean().default(false) })
    .parse(await req.json().catch(() => ({})));
  const jar = await cookies();
  const session = jar.get(SESSION_COOKIE)?.value;
  if (everywhere) await signOutEverywhere(ctx, (await requireViewer(ctx)).actor.id);
  // Works for a browser that's on hold too.
  else if (session) await signOut(ctx, session);
  // No cookie came along: another site may be asking, so leave this browser as it is.
  if (session) jar.delete(SESSION_COOKIE);
});
