import { z } from "zod";
import { extendDeadlineFor, openSeason, setDeadline } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string }> };

/** Group admin: change or remove (null) the deadline for everyone, or extend it for one member. */
export const PATCH = api(async (ctx, req: Request, { params }: P) => {
  const b = z
    .object({ deadline: z.iso.datetime({ offset: true }).pipe(z.coerce.date()).nullable(), membershipId: z.uuid().optional() })
    .refine((b) => b.deadline || !b.membershipId)
    .parse(await req.json());
  const viewer = await requireViewer(ctx);
  const { groupId } = await params;
  if (b.membershipId && b.deadline) await extendDeadlineFor(ctx, viewer, groupId, b.membershipId, b.deadline);
  else await setDeadline(ctx, viewer, groupId, b.deadline);
});

/** Group admin: open the next year. */
export const POST = api(async (ctx, req: Request, { params }: P) => {
  const b = z
    .object({ year: z.number().int().min(2026).max(2100), deadline: z.iso.datetime({ offset: true }).pipe(z.coerce.date()).nullable().default(null) })
    .parse(await req.json());
  return openSeason(ctx, await requireViewer(ctx), (await params).groupId, b.year, b.deadline);
});
