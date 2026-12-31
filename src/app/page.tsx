"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { Skeleton } from "@/components/Skeleton";
import { api, type Me } from "@/lib/client";

/** First visit for an account made from just an email: ask what to call them. */
function NamePrompt({ onSaved }: { onSaved: () => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("/api/me", { method: "PATCH", body: { name } });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <main className="page narrow">
      <h1>Welcome</h1>
      <form className="stack" onSubmit={submit}>
        {err && <p className="error" role="alert">{err}</p>}
        <label className="field">
          What should we call you?
          <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" autoFocus />
        </label>
        <button className="btn primary big" disabled={!name.trim()}>Continue</button>
      </form>
    </main>
  );
}

function Home({ me, reloadMe }: { me: Me; reloadMe: () => void }) {
  const router = useRouter();
  const needsName = me.user.nameIsPlaceholder;
  const only = !needsName && me.groups.length === 1 ? me.groups[0].id : null;
  useEffect(() => {
    if (only) router.replace(`/g/${only}`);
  }, [only, router]);
  if (needsName) return <NamePrompt onSaved={reloadMe} />;
  if (only) return <Skeleton />;
  return (
    <main className="page narrow">
      <h1>Hi {me.user.name}</h1>
      {me.groups.length === 0 ? (
        <p className="note">You&rsquo;re signed in but not in a group yet. Ask your group admin for the invite link{me.isSiteAdmin ? ", or create a group link from the Admin page" : ""}.</p>
      ) : (
        <div className="stack">
          {me.groups.map((g) => (
            <Link key={g.id} className="btn big" href={`/g/${g.id}`}>{g.name}{g.role === "admin" && <span className="muted" style={{ fontWeight: 500 }}>· admin</span>}</Link>
          ))}
        </div>
      )}
    </main>
  );
}

/** Signed out: the landing page. Signed in: straight to your board. */
export default function Page() {
  return <Shell>{(me, reloadMe) => <Home me={me} reloadMe={reloadMe} />}</Shell>;
}
