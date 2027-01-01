"use client";
import { useState } from "react";
import { Shell } from "@/components/Shell";
import { forgetDrafts } from "@/lib/drafts";
import { api, type Me } from "@/lib/client";

function Settings({ me, reload }: { me: Me; reload: () => void }) {
  const [name, setName] = useState(me.user.name);
  const [err, setErr] = useState<string | null>(null);
  const patch = async (body: Record<string, unknown>) => {
    try {
      await api("/api/me", { method: "PATCH", body });
      setErr(null);
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const signOut = async (everywhere: boolean) => {
    // Without a confirmed address, the emailed link may be the only way back, and it may have gone astray.
    if (!me.user.emailConfirmed && !confirm(`You haven't opened the link we sent to ${me.user.email} yet, and it's your only way back in. Sign out anyway?`)) return;
    await api("/api/auth/signout", { body: { everywhere } });
    forgetDrafts();
    // Full reload on purpose, so every cached screen is dropped.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/";
  };
  const check = (k: "largeText" | "emailOnTicks" | "emailMonthly", label: string, hint: string) => (
    <label className="card row" style={{ cursor: "pointer" }}>
      <input type="checkbox" checked={me.user[k]} onChange={(e) => patch({ [k]: e.target.checked })} style={{ width: "1.5rem", height: "1.5rem" }} />
      <span><strong style={{ display: "block" }}>{label}</strong><span className="muted">{hint}</span></span>
    </label>
  );
  return (
    <main className="page narrow">
      <h1>Me</h1>
      <span className="muted">{me.user.email}{!me.user.emailConfirmed && " · not confirmed yet"}</span>
      {err && <p className="error" role="alert">{err}</p>}
      <label className="field">
        Name
        <span className="row">
          <input className="grow" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <button className="btn" disabled={!name.trim() || name === me.user.name} onClick={() => patch({ name })}>Save</button>
        </span>
      </label>
      {check("largeText", "Large text", "Bigger type and buttons, and boards open as a list.")}
      {check("emailOnTicks", "Email me when someone ticks a square", "A short email when someone in your group finishes a resolution.")}
      {check("emailMonthly", "Monthly progress email", "Coming soon. A nudge with what's closest to a bingo.")}
      <div className="row wrap">
        <button className="btn" onClick={() => signOut(false)}>Sign out</button>
        <button className="btn" onClick={() => confirm("Sign out on every device and cancel all your emailed sign-in links?") && signOut(true)}>Sign out everywhere</button>
      </div>
    </main>
  );
}

export default function Page() {
  return <Shell>{(me, reload) => <Settings me={me} reload={reload} />}</Shell>;
}
