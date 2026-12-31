import { cookies } from "next/headers";
import { signInWithToken } from "@/server/auth";
import { AppError } from "@/server/context";
import { getCtx, SESSION_COOKIE } from "@/server/runtime";
import { SESSION_TTL } from "@/server/tokens";

/** Target of every emailed sign-in link: sets the session cookie and lands on the app. */
export async function GET(req: Request) {
  const ctx = getCtx();
  const token = new URL(req.url).searchParams.get("token") ?? "";
  try {
    const session = await signInWithToken(ctx, token);
    (await cookies()).set(SESSION_COOKIE, session, {
      httpOnly: true,
      secure: ctx.appUrl.startsWith("https"),
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL / 1000,
    });
    return Response.redirect(`${ctx.appUrl}/`, 303);
  } catch (err) {
    if (err instanceof AppError) return Response.redirect(`${ctx.appUrl}/sign-in?error=${err.code}`, 303);
    throw err;
  }
}
