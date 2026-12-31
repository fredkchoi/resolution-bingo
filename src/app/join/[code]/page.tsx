"use client";
import Link from "next/link";
import { use, useState } from "react";
import { BusyButton } from "@/components/BusyButton";
import { api, useApi } from "@/lib/client";

export default function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const preview = useApi<{ groupName: string }>(`/api/join?code=${encodeURIComponent(code)}`);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<{ emailSent: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      setResult(await api("/api/join", { body: { inviteCode: code, name, email } }));
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <>
      <header className="topbar"><Link href="/" className="wordmark">Resolution Bingo</Link></header>
      <main className="page narrow" style={{ paddingTop: "2rem" }}>
        {preview.error ? (
          <p className="error">{preview.error.message}</p>
        ) : result ? (
          <>
            <h1>You&rsquo;re in</h1>
            <p className="note" role="status">
              {result.emailSent
                ? `We've emailed a sign-in link to ${email}. Open it on this device to start writing your resolutions.`
                : "You've joined, but the sign-in email didn't send. Go to the home page and ask for a sign-in link."}
            </p>
            <Link className="btn" href="/">Home</Link>
          </>
        ) : (
          <form className="stack" onSubmit={submit}>
            <span className="eyebrow">You&rsquo;re invited</span>
            <h1>Join {preview.data?.groupName ?? "…"}</h1>
            <p className="muted">Write 24 resolutions for the year, get them shuffled onto a bingo card, and tick them off alongside everyone else.</p>
            {err && <p className="error" role="alert">{err}</p>}
            <label className="field">Your name<input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" /></label>
            <label className="field">Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
            <BusyButton busy={busy} busyLabel="Joining…">Join and email me a sign-in link</BusyButton>
          </form>
        )}
      </main>
    </>
  );
}
