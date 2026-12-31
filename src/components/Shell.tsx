"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useApi, type Me } from "@/lib/client";
import { Landing } from "./Landing";

/** Page frame for signed-in screens: loads the user, applies large text, draws the nav. */
export function Shell({
  groupId,
  active,
  children,
}: {
  groupId?: string;
  active?: "board" | "family" | "me" | "admin";
  children: (me: Me, reloadMe: () => void) => React.ReactNode;
}) {
  const { data: me, error, reload } = useApi<Me>("/api/me");
  useEffect(() => {
    if (me) document.documentElement.dataset.large = String(me.user.largeText);
  }, [me]);
  if (error?.status === 401) return <Landing />;
  if (error) return <main className="page narrow"><p className="error">{error.message}</p></main>;
  if (!me) return <main className="page" aria-busy="true" />;
  const gid = groupId ?? me.groups[0]?.id;
  const cur = (k: string) => (active === k ? "page" : undefined);
  return (
    <>
      {me.viewingAs && <div className="banner">Viewing as {me.user.name}</div>}
      <header className="topbar">
        <Link href="/" className="wordmark">Resolution Bingo</Link>
        <nav className="nav" aria-label="Main">
          {gid && <Link href={`/g/${gid}`} aria-current={cur("board")}>My board</Link>}
          {gid && <Link href={`/g/${gid}/family`} aria-current={cur("family")}>Family</Link>}
          {me.isSiteAdmin && <Link href="/admin" aria-current={cur("admin")}>Admin</Link>}
          <Link href="/me" aria-current={cur("me")}>Me</Link>
        </nav>
      </header>
      {children(me, reload)}
    </>
  );
}
