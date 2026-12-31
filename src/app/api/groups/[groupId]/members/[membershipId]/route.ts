import { z } from "zod";
import { removeMember, restoreMember, setRole } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string; membershipId: string }> };

/** Group admin: remove someone (their past boards are kept). */
export const DELETE = api(async (ctx, _req: Request, { params }: P) => {
  const { groupId, membershipId } = await params;
  await removeMember(ctx, await requireViewer(ctx), groupId, membershipId);
});

/** Group admin: add a removed person back. */
export const POST = api(async (ctx, _req: Request, { params }: P) => {
  const { groupId, membershipId } = await params;
  await restoreMember(ctx, await requireViewer(ctx), groupId, membershipId);
});

/** Group admin: make someone an admin, or a regular member again. */
export const PATCH = api(async (ctx, req: Request, { params }: P) => {
  const { role } = z.object({ role: z.enum(["admin", "member"]) }).parse(await req.json());
  const { groupId, membershipId } = await params;
  await setRole(ctx, await requireViewer(ctx), groupId, membershipId, role);
});
