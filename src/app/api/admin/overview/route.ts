import { adminOverview } from "@/server/groups";
import { api, requireViewer } from "@/server/runtime";

export const GET = api(async (ctx) => adminOverview(ctx, await requireViewer(ctx)));
