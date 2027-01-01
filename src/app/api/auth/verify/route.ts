import { cookies } from "next/headers";
import { safeScreen, signInWithToken } from "@/server/auth";
import { AppError } from "@/server/context";
import { getCtx, SESSION_COOKIE, setSession } from "@/server/runtime";

/** Some mail scanners knock on links like this. Only really opening one counts. */
export const HEAD = () => new Response(null);

/** Target of every emailed sign-in link: sets the session cookie and lands on the app. */
export async function GET(req: Request) {
  const here = new URL(req.url);
  try {
    const current = (await cookies()).get(SESSION_COOKIE)?.value;
    await setSession(req, await signInWithToken(getCtx(), here.searchParams.get("token") ?? "", current));
    return Response.redirect(new URL(safeScreen(here.searchParams.get("to")), here), 303);
  } catch (err) {
    if (err instanceof AppError) return Response.redirect(new URL(`/sign-in?error=${err.code}`, here), 303);
    throw err;
  }
}
