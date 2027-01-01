"use client";
import { useEffect } from "react";
import { Landing } from "@/components/Landing";
import { forgetBoards } from "@/components/Skeleton";
import { useApi, type Me } from "@/lib/client";
import { forgetCopies } from "@/lib/drafts";

/**
 * The front page for a browser that isn't signed in (see `rewrites` in next.config). It's a page of
 * its own so it can arrive complete, instead of waiting for the app to start and ask who's there.
 */
export default function Page() {
  const { data: me, error } = useApi<Me>("/api/me");
  const signedOut = error?.status === 401 && error.code !== "on_hold";
  useEffect(() => {
    // Signed in from another tab since this one opened. A full load picks the right front page.
    if (me) window.location.replace("/");
    if (signedOut) {
      forgetBoards();
      forgetCopies();
    }
  }, [me, signedOut]);
  return <Landing />;
}
