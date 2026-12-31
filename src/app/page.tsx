"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Home } from "@/components/Home";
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

function Start({ me, reloadMe }: { me: Me; reloadMe: () => void }) {
  const router = useRouter();
  const needsName = me.user.nameIsPlaceholder;
  const only = !needsName && me.groups.length === 1 ? me.groups[0].id : null;
  useEffect(() => {
    if (only) router.replace(`/g/${only}`);
  }, [only, router]);
  if (needsName) return <NamePrompt onSaved={reloadMe} />;
  if (only) return <Skeleton groupId={only} />;
  if (me.groups.length) return <Home me={me} />;
  return (
    <main className="page narrow">
      <h1>Hi {me.user.name}</h1>
      <p className="note">You&rsquo;re signed in but not in a group yet. {me.isSiteAdmin ? "Create one on the Admin page." : "Ask the person who's getting everyone together for the invite link."}</p>
    </main>
  );
}

/** Signed out: the landing page. In one group: straight to that board. In several: the home page. */
export default function Page() {
  return <Shell>{(me, reloadMe) => <Start me={me} reloadMe={reloadMe} />}</Shell>;
}
