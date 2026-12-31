import { cookies } from "next/headers";
import { z } from "zod";
import { signOut, signOutEverywhere } from "@/server/auth";
import { api, requireViewer, SESSION_COOKIE } from "@/server/runtime";

export const POST = api(async (ctx, req: Request) => {
  const { everywhere } = z
    .object({ everywhere: z.boolean().default(false) })
    .parse(await req.json().catch(() => ({})));
  const jar = await cookies();
  const viewer = await requireViewer(ctx);
  if (everywhere) await signOutEverywhere(ctx, viewer.actor.id);
  else await signOut(ctx, jar.get(SESSION_COOKIE)!.value);
  jar.delete(SESSION_COOKIE);
});
