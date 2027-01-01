"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cached, useApi, type Me } from "@/lib/client";
import { forgetCopies } from "@/lib/drafts";
import { ConfirmEmail, OtherBrowser } from "./ConfirmEmail";
import { Landing } from "./Landing";
import { OnHold } from "./OnHold";
import { forgetBoards, keepBoards, Skeleton, useKnownGroups } from "./Skeleton";

const LAST = "rb-group";
/** The group last looked at, so Me and Admin lead back to it. */
function lastGroup(me: Me): string | undefined {
  try {
    const id = localStorage.getItem(LAST);
    if (me.groups.some((g) => g.id === id)) return id!;
  } catch {
    // Storage can be switched off; the first group is a fine fallback.
  }
  return me.groups[0]?.id;
}

/** The group just picked, so the new page's switcher (and its loading screen's, before that) takes over the focus. */
let picked = { id: "", until: 0 };

/** For people in several groups: jump to the same page in another one. */
function GroupSwitcher({ me, current, onGroupPage }: { me: Me; current?: string; onGroupPage: boolean }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const now = me.groups.find((g) => g.id === current);
  useEffect(() => {
    if (picked.id === current && Date.now() < picked.until) button.current?.focus();
  }, [current]);
  return (
    <span
      className="switcher"
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        button.current?.focus();
      }}
    >
      {/* Safari doesn't focus a button on click, and the list closes when focus leaves it. */}
      <button ref={button} aria-expanded={open} onClick={(e) => (e.currentTarget.focus(), setOpen(!open))}>
        <span className="sr-only">Switch group. Now: </span>
        <span className="name">{now?.name ?? "Choose a group"}</span>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 4.5L6 8l3.5-3.5" /></svg>
      </button>
      {open && (
        <span className="menu" tabIndex={-1}>
          {me.groups.map((g) => (
            <Link key={g.id} href={`/g/${g.id}${onGroupPage ? "/group" : ""}`} aria-current={g.id === current ? "true" : undefined} onClick={() => {
                setOpen(false);
                picked = { id: g.id, until: Date.now() + 5000 };
                button.current?.focus();
              }}>
              {g.name}
            </Link>
          ))}
        </span>
      )}
    </span>
  );
}

const NAV_ICONS = {
  board: "M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM14 17l2 2 4-4.5",
  group: "M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c0-3.600 2.900-6 6.500-6s6.500 2.400 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.200.8 3.500 2.800 3.500 5.500",
  admin: "M4 7h9M19 7h1M4 17h1M11 17h9M16 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z",
  me: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c0-3.900 3.400-6.500 7.500-6.500s7.500 2.600 7.500 6.500",
};

/** Text in the top bar on a laptop; an icon tile with a label along the bottom of a phone. */
function NavItem({ href, on, icon, children }: { href: string; on: boolean; icon: keyof typeof NAV_ICONS; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={on ? "page" : undefined}>
      <span className="nav-icon" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={NAV_ICONS[icon]} /></svg>
      </span>
      {children}
    </Link>
  );
}

/** The title and menu. Drawn from the last known user while a page loads, so it never blinks. */
function TopBar({ me }: { me: Me | null }) {
  const path = usePathname();
  const inPath = path.match(/^\/g\/([^/]+)/)?.[1];
  const gid = inPath ?? (me ? lastGroup(me) : undefined);
  // A site admin can look at groups they don't play in; "My board" then leads to one of theirs.
  const mine = me && (me.groups.some((g) => g.id === gid) ? gid : lastGroup(me));
  const onGroupPage = Boolean(inPath && path !== `/g/${inPath}`);
  useEffect(() => {
    try {
      if (inPath) localStorage.setItem(LAST, inPath);
    } catch {
      // Nothing to do: see lastGroup.
    }
  }, [inPath]);
  return (
    <>
      {me?.viewingAs && <div className="banner">Viewing as {me.user.name}</div>}
      <header className="topbar">
        <span className="brand">
          <Link href="/" className="wordmark">Resolution Bingo</Link>
          {me && me.groups.length > 1 && <GroupSwitcher me={me} current={gid} onGroupPage={onGroupPage} />}
        </span>
        {me && (
          <nav className="nav" aria-label="Main">
            {mine && <NavItem href={`/g/${mine}`} on={path === `/g/${mine}`} icon="board">My board</NavItem>}
            {gid && <NavItem href={`/g/${gid}/group`} on={onGroupPage} icon="group">Group</NavItem>}
            {me.isSiteAdmin && <NavItem href="/admin" on={path === "/admin"} icon="admin">Admin</NavItem>}
            <NavItem href="/me" on={path === "/me"} icon="me">Me</NavItem>
          </nav>
        )}
      </header>
    </>
  );
}

/** What Next shows while the next page's code is on its way. */
export function PageLoading() {
  const me = cached<Me>("/api/me");
  const path = usePathname();
  const known = useKnownGroups();
  const router = useRouter();
  // In one group, the front page goes straight on to its board.
  const only = path === "/" && known.length === 1 ? known[0] : undefined;
  useEffect(() => {
    if (only) router.prefetch(`/g/${only}`);
  }, [only, router]);
  return (
    <>
      <TopBar me={me} />
      <Skeleton groupId={only} />
    </>
  );
}

/** Page frame for signed-in screens: loads the user, applies large text, draws the menu. */
export function Shell({ children }: { children: (me: Me, reloadMe: () => void) => React.ReactNode }) {
  const { data: me, error, reload } = useApi<Me>("/api/me");
  useEffect(() => {
    if (!me) return;
    document.documentElement.dataset.large = String(me.user.largeText);
    keepBoards(me.groups.map((g) => g.id));
  }, [me]);
  useEffect(() => {
    window.addEventListener("on-hold", reload);
    return () => window.removeEventListener("on-hold", reload);
  }, [reload]);
  const confirmed = me?.user.emailConfirmed && me.user.id;
  useEffect(() => {
    if (confirmed) forgetCopies(confirmed);
  }, [confirmed]);
  const onHold = error?.code === "on_hold";
  const signedOut = error?.status === 401 && !onHold;
  useEffect(() => {
    if (signedOut || onHold) forgetBoards();
    if (signedOut) forgetCopies();
  }, [signedOut, onHold]);
  if (onHold) return <OnHold problem={error.message} user={error.about} />;
  if (signedOut) return <Landing />;
  if (error && !me) return <><TopBar me={null} /><main className="page narrow"><p className="error">{error.message}</p></main></>;
  if (!me) return <PageLoading />;
  return (
    <>
      <TopBar me={me} />
      {!me.user.emailConfirmed ? <ConfirmEmail me={me} reload={reload} /> : me.otherBrowser && <OtherBrowser me={me} other={me.otherBrowser} reload={reload} />}
      {children(me, reload)}
    </>
  );
}
