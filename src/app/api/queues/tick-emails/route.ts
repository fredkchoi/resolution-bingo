import { handleCallback } from "@vercel/queue";
import { getCtx } from "@/server/runtime";
import { sendTickEmails } from "@/server/tickEmails";

/**
 * Woken by Vercel's queue once a tick's undo time has passed (see `wakeForTickEmails`). The message is
 * only an alarm clock: what to send is decided from the database. On Vercel nobody else can call this
 * (`experimentalTriggers` in vercel.json makes it private).
 */
export const POST = handleCallback(async () => void (await sendTickEmails(getCtx())), {
  // Waits 2, 4, 8, 16 and 32 minutes, then gives up. Anything left goes out with the next tick.
  retry: (_error, { deliveryCount }) => (deliveryCount > 5 ? { acknowledge: true } : { afterSeconds: 60 * 2 ** deliveryCount }),
});
