"use client";
import Link from "next/link";
import { use } from "react";
import { Board } from "@/components/Board";
import { Shell } from "@/components/Shell";
import { Skeleton } from "@/components/Skeleton";
import { WritingBoard } from "@/components/WritingBoard";
import { useApi, type GroupView, type Me } from "@/lib/client";
import { themeColor } from "@/lib/themes";

function MemberBoard({ groupId, membershipId, me }: { groupId: string; membershipId: string; me: Me }) {
  const { data, error } = useApi<GroupView>(`/api/groups/${groupId}`);
  if (error) return <main className="page narrow"><p className="error">{error.message}</p></main>;
  if (!data) return <Skeleton />;
  const m = data.members.find((x) => x.membershipId === membershipId);
  if (!m) return <main className="page narrow"><p className="note">That person isn&rsquo;t in this group.</p></main>;
  return (
    <main className="page" style={{ ["--accent" as string]: themeColor(m.board?.theme) }}>
      <Link href={`/g/${groupId}/group`} className="back" aria-label={`Back to ${data.group.name}`}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 8H3M7 4L3 8l4 4" /></svg>
        <span>{data.group.name}</span>
      </Link>
      {m.board?.squares ? (
        // The site admin may tick on someone's behalf; everyone else just looks.
        <Board squares={m.board.squares} ownerName={m.name} canEdit={me.isSiteAdmin || m.userId === me.user.id} mine={m.userId === me.user.id} defaultList={me.user.largeText} />
      ) : (
        <WritingBoard name={m.name} entered={m.board?.entered ?? 0} />
      )}
    </main>
  );
}

export default function Page({ params }: { params: Promise<{ groupId: string; membershipId: string }> }) {
  const { groupId, membershipId } = use(params);
  return <Shell>{(me) => <MemberBoard groupId={groupId} membershipId={membershipId} me={me} />}</Shell>;
}
