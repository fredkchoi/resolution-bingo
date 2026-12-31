"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Shell } from "@/components/Shell";
import type { Me } from "@/lib/client";

function Home({ me }: { me: Me }) {
  const router = useRouter();
  const only = me.groups.length === 1 ? me.groups[0].id : null;
  useEffect(() => {
    if (only) router.replace(`/g/${only}`);
  }, [only, router]);
  if (only) return <main className="page" aria-busy="true" />;
  return (
    <main className="page narrow">
      <h1>Hi {me.user.name}</h1>
      {me.groups.length === 0 ? (
        <p className="note">You&rsquo;re signed in but not in a group yet. Ask your group admin for the invite link{me.isSiteAdmin ? ", or create a group link from the Admin page" : ""}.</p>
      ) : (
        <div className="stack">
          {me.groups.map((g) => (
            <Link key={g.id} className="btn big" href={`/g/${g.id}`}>{g.name}</Link>
          ))}
        </div>
      )}
    </main>
  );
}

/** Signed out: the landing page. Signed in: straight to your board. */
export default function Page() {
  return <Shell>{(me) => <Home me={me} />}</Shell>;
}
