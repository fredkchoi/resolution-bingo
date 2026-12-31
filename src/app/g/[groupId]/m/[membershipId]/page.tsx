"use client";
import Link from "next/link";
import { use } from "react";
import { Board } from "@/components/Board";
import { Shell } from "@/components/Shell";
import { useApi, type GroupView, type Me } from "@/lib/client";
import { themeColor } from "@/lib/themes";

function MemberBoard({ groupId, membershipId, me }: { groupId: string; membershipId: string; me: Me }) {
  const { data, error } = useApi<GroupView>(`/api/groups/${groupId}`);
  if (error) return <main className="page narrow"><p className="error">{error.message}</p></main>;
  if (!data) return <main className="page" aria-busy="true" />;
  const m = data.members.find((x) => x.membershipId === membershipId);
  if (!m) return <main className="page narrow"><p className="note">That person isn&rsquo;t in this group.</p></main>;
  return (
    <main className="page" style={{ ["--accent" as string]: themeColor(m.board?.theme) }}>
      <Link href={`/g/${groupId}/family`}>← {data.group.name}</Link>
      {m.board?.squares ? (
        // The site admin may tick on someone's behalf; everyone else just looks.
        <Board squares={m.board.squares} ownerName={m.name} canEdit={me.isSiteAdmin || m.userId === me.user.id} defaultList={me.user.largeText} />
      ) : (
        <p className="note">{m.name} is still writing their resolutions{m.board ? ` (${m.board.entered} of 24 entered)` : ""}. The board appears once it&rsquo;s locked.</p>
      )}
    </main>
  );
}

export default function Page({ params }: { params: Promise<{ groupId: string; membershipId: string }> }) {
  const { groupId, membershipId } = use(params);
  return <Shell groupId={groupId} active="family">{(me) => <MemberBoard groupId={groupId} membershipId={membershipId} me={me} />}</Shell>;
}
