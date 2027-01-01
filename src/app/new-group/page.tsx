"use client";
import { useState } from "react";
import { BusyButton } from "@/components/BusyButton";
import { DateInput } from "@/components/DateInput";
import { BadLink, CheckInbox, InviteLoading, InvitePage, PersonFields, SignedInAs, type Emailed, type You } from "@/components/Invite";
import { api, endOfDay, useApi, useQueryParam } from "@/lib/client";

/** Opened from a one-time link made by the site admin. New people are signed in as they create the group. */
function NewGroup({ token }: { token: string }) {
  const preview = useApi<{ you: You | null }>(`/api/groups?token=${encodeURIComponent(token)}`);
  const thisYear = new Date().getFullYear();
  const [f, setF] = useState({ groupName: "", name: "", email: "", year: new Date().getMonth() >= 9 ? thisYear + 1 : thisYear, deadline: "" });
  const [asked, setAsked] = useState<Emailed | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((now) => ({ ...now, [k]: v }));
  const you = preview.data?.you;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ groupId: string; signedIn: boolean; email: Emailed }>("/api/groups", {
        body: { token, groupName: f.groupName, ...(you ? { as: you.id } : { person: { name: f.name, email: f.email } }), year: Number(f.year), deadline: endOfDay(f.deadline) },
      });
      // To the group page, where the invite link is: that's the next thing they'll want.
      if (r.signedIn) return window.location.replace(`/g/${r.groupId}/group`);
      setAsked(r.email);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }
  if (preview.error) return <BadLink error={preview.error} retry={preview.reload} />;
  if (!preview.data) return <InviteLoading />;
  if (asked) return <CheckInbox email={f.email} emailed={asked} what={f.groupName} />;
  return (
    <form className="stack" onSubmit={submit}>
      <h1>Start a group</h1>
      <p className="muted">You&rsquo;ll be the group admin: you share the invite link and can set a date for resolutions to be written by.</p>
      {err && <p className="error" role="alert">{err}</p>}
      <label className="field">Group name<input required maxLength={80} placeholder="The Smiths, Book club" value={f.groupName} onChange={(e) => set("groupName")(e.target.value)} /></label>
      {you ? <SignedInAs you={you} onSignedOut={preview.reload} /> : <PersonFields name={f.name} email={f.email} onName={set("name")} onEmail={set("email")} />}
      <label className="field">Year<input type="number" required min={2026} max={2100} value={f.year} onChange={(e) => set("year")(e.target.value)} /></label>
      <label className="field">Resolutions due by (optional)<DateInput value={f.deadline} onChange={(e) => set("deadline")(e.target.value)} /></label>
      <BusyButton busy={busy} busyLabel="Creating your group…">Create group</BusyButton>
    </form>
  );
}

export default function Page() {
  const token = useQueryParam("token");
  return <InvitePage>{token === null ? <BadLink error={{ status: 404, message: "Part of the address is missing. Try opening the link again from the message it came in." }} /> : token === undefined ? <InviteLoading /> : <NewGroup token={token} />}</InvitePage>;
}
