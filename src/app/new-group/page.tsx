"use client";
import Link from "next/link";
import { useState } from "react";
import { BusyButton } from "@/components/BusyButton";
import { api, endOfDay, MAX_DAY, MIN_DAY, useQueryParam } from "@/lib/client";

/** Opened from a one-time link made by the site admin. */
export default function Page() {
  const token = useQueryParam("token") ?? "";
  const thisYear = new Date().getFullYear();
  const [f, setF] = useState({ groupName: "", name: "", email: "", year: new Date().getMonth() >= 9 ? thisYear + 1 : thisYear, deadline: "" });
  const [result, setResult] = useState<{ emailSent: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      setResult(await api("/api/groups", { body: { token, groupName: f.groupName, name: f.name, email: f.email, year: Number(f.year), deadline: endOfDay(f.deadline) } }));
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <>
      <header className="topbar"><Link href="/" className="wordmark">Resolution Bingo</Link></header>
      <main className="page narrow" style={{ paddingTop: "2rem" }}>
        {result ? (
          <>
            <h1>Group created</h1>
            <p className="note" role="status">
              {result.emailSent
                ? `We've emailed a sign-in link to ${f.email}. Once you're in, the Group page has the invite link to share.`
                : "The group exists, but the sign-in email didn't send. Go to the home page and ask for a sign-in link."}
            </p>
            <Link className="btn" href="/">Home</Link>
          </>
        ) : (
          <form className="stack" onSubmit={submit}>
            <h1>Start a group</h1>
            <p className="muted">You&rsquo;ll be the group admin: you share the invite link and can set a date for resolutions to be written by.</p>
            {err && <p className="error" role="alert">{err}</p>}
            <label className="field">Group name<input required maxLength={80} placeholder="The Smiths, Book club" value={f.groupName} onChange={set("groupName")} /></label>
            <label className="field">Your name<input required maxLength={80} value={f.name} onChange={set("name")} /></label>
            <label className="field">Email<input type="email" required value={f.email} onChange={set("email")} /></label>
            <label className="field">Year<input type="number" required min={2026} max={2100} value={f.year} onChange={set("year")} /></label>
            <label className="field">Resolutions due by (optional)<input type="date" min={MIN_DAY} max={MAX_DAY} value={f.deadline} onChange={set("deadline")} /></label>
            <BusyButton busy={busy} busyLabel="Creating your group…" disabled={!token}>Create group</BusyButton>
          </form>
        )}
      </main>
    </>
  );
}
