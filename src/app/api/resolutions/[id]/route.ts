import { z } from "zod";
import { editText, setDone } from "@/server/boards";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ id: string }> };

/** Tick or untick ({ done }) and/or fix wording ({ text }). */
export const PATCH = api(async (ctx, req: Request, { params }: P) => {
  const b = z
    .object({ done: z.boolean().optional(), text: z.string().optional() })
    .parse(await req.json());
  const viewer = await requireViewer(ctx);
  const { id } = await params;
  if (b.text !== undefined) await editText(ctx, viewer, id, b.text);
  if (b.done !== undefined) return setDone(ctx, viewer, id, b.done);
});
