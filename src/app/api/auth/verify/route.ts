import { cookies } from "next/headers";
import { safeScreen, signInWithToken } from "@/server/auth";
import { AppError } from "@/server/context";
import { getCtx, SESSION_COOKIE } from "@/server/runtime";
import { SESSION_TTL } from "@/server/tokens";

/** Target of every emailed sign-in link: sets the session cookie and lands on the app. */
export async function GET(req: Request) {
  const ctx = getCtx();
  const here = new URL(req.url);
  const token = here.searchParams.get("token") ?? "";
  try {
    const session = await signInWithToken(ctx, token);
    (await cookies()).set(SESSION_COOKIE, session, {
      httpOnly: true,
      secure: here.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL / 1000,
    });
    return Response.redirect(new URL(safeScreen(here.searchParams.get("to")), here), 303);
  } catch (err) {
    if (err instanceof AppError) return Response.redirect(new URL(`/sign-in?error=${err.code}`, here), 303);
    throw err;
  }
}
