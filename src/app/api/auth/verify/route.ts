import { safeScreen, signInWithToken } from "@/server/auth";
import { AppError } from "@/server/context";
import { getCtx, setSession } from "@/server/runtime";

/** Target of every emailed sign-in link: sets the session cookie and lands on the app. */
export async function GET(req: Request) {
  const here = new URL(req.url);
  try {
    await setSession(req, await signInWithToken(getCtx(), here.searchParams.get("token") ?? ""));
    return Response.redirect(new URL(safeScreen(here.searchParams.get("to")), here), 303);
  } catch (err) {
    if (err instanceof AppError) return Response.redirect(new URL(`/sign-in?error=${err.code}`, here), 303);
    throw err;
  }
}
