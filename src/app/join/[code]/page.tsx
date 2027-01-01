"use client";
import { use, useEffect, useState } from "react";
import { BusyButton } from "@/components/BusyButton";
import { BadLink, CheckInbox, InviteLoading, InvitePage, PersonFields, SignedInAs, type Emailed, type You } from "@/components/Invite";
import { api, useApi } from "@/lib/client";
import { keepInvite } from "@/lib/drafts";

/** Opened from a group's invite link. New people are signed in as they join; see letIn in server/groups. */
export default function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const preview = useApi<{ groupName: string; you: You | null; groupId: string | null }>(`/api/join?code=${encodeURIComponent(code)}`);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [asked, setAsked] = useState<Emailed | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { groupName, you, groupId } = preview.data ?? {};
  // Already in this group: nothing to fill in. A full load, so the app starts out knowing who's here.
  useEffect(() => {
    if (groupId) window.location.replace(`/g/${groupId}`);
  }, [groupId]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ groupId: string; signedIn: boolean; email: Emailed }>("/api/join", { body: { inviteCode: code, ...(you ? { as: you.id } : { person: { name, email } }) } });
      // Stays busy until the next page is here. `replace`, so Back doesn't lead to a form that's done with.
      if (r.signedIn) {
        keepInvite(`/join/${encodeURIComponent(code)}`);
        return window.location.replace(`/g/${r.groupId}`);
      }
      setAsked(r.email);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <InvitePage>
      {preview.error ? (
        <BadLink error={preview.error} retry={preview.reload} />
      ) : !preview.data || groupId ? (
        <InviteLoading />
      ) : asked ? (
        <CheckInbox email={email} emailed={asked} what={groupName!} />
      ) : (
        <form className="stack" onSubmit={submit}>
          <span className="eyebrow">You&rsquo;re invited</span>
          <h1>Join {groupName}</h1>
          <p className="muted">Write 24 resolutions for the year, get them shuffled onto a bingo card, and tick them off alongside everyone else.</p>
          {err && <p className="error" role="alert">{err}</p>}
          {you ? <SignedInAs you={you} onSignedOut={preview.reload} /> : <PersonFields name={name} email={email} onName={setName} onEmail={setEmail} />}
          <BusyButton busy={busy} busyLabel="Joining…">{you ? `Join as ${you.name}` : "Join and start my card"}</BusyButton>
        </form>
      )}
    </InvitePage>
  );
}
