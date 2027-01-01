import { z } from "zod";
import { getMyBoard, saveDraft, setTheme } from "@/server/boards";
import { api, requireViewer } from "@/server/runtime";

type P = { params: Promise<{ groupId: string }> };

export const GET = api(async (ctx, _req: Request, { params }: P) =>
  getMyBoard(ctx, await requireViewer(ctx), (await params).groupId),
);

const draft = z.object({
  items: z
    .array(z.object({ text: z.string(), difficulty: z.enum(["easy", "medium", "hard"]) }))
    .max(24),
  theme: z.string().optional(),
  boardId: z.string().optional(),
  /** Fingerprints of the versions the sender has seen; see draftVersion. */
  known: z.array(z.string().max(20)).max(50).optional(),
});

/** Autosave the draft. */
export const PUT = api(async (ctx, req: Request, { params }: P) =>
  saveDraft(ctx, await requireViewer(ctx), (await params).groupId, draft.parse(await req.json())),
);

/** Change board color; allowed before and after lock. */
export const PATCH = api(async (ctx, req: Request, { params }: P) => {
  const { theme } = z.object({ theme: z.string() }).parse(await req.json());
  await setTheme(ctx, await requireViewer(ctx), (await params).groupId, theme);
});
