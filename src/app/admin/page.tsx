"use client";
import Link from "next/link";
import { useState } from "react";
import { CreateGroup } from "@/components/CreateGroup";
import { DeleteGroup } from "@/components/DeleteGroup";
import { Shell } from "@/components/Shell";
import { Skeleton } from "@/components/Skeleton";
import { api, fmtDate, fmtDue, useApi, type GroupView } from "@/lib/client";

type GroupLink = { id: string; note: string | null; state: "waiting" | "used" | "expired"; url: string | null; usedAt: string | null; expiresAt: string; groupName: string | null };
type Overview = { groups: GroupView[]; groupLinks: GroupLink[] };

/** One-time links that let someone else name and run a group. They stay listed, so nothing gets lost. */
function GroupLinks({ links, reload }: { links: GroupLink[]; reload: () => void }) {
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      setMsg(ok);
      reload();
      return true;
    } catch (e) {
      setMsg((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const detail = (l: GroupLink) =>
    l.state === "used"
      ? `Used ${fmtDate(l.usedAt!)}${l.groupName ? ` to create ${l.groupName}` : ""}`
      : l.state === "expired"
        ? `Expired ${fmtDate(l.expiresAt)} without being used`
        : `Not used yet. Works until ${fmtDate(l.expiresAt)}.${l.url ? "" : " Made before links were saved, so it can't be copied again."}`;
  const waiting = links.filter((l) => l.state === "waiting");
  const old = links.filter((l) => l.state !== "waiting");
  const [all, setAll] = useState(false);
  const shown = all ? waiting : waiting.slice(0, 5);
  const row = (l: GroupLink) => (
    <li key={l.id}>
      <span>
        <strong>{l.note ?? "No name"}</strong>
        <small>{detail(l)}</small>
      </span>
      {l.state === "waiting" && (
        <span className="row" style={{ gap: "0.25rem" }}>
          {l.url && (
            <button className="btn text" onClick={() => navigator.clipboard.writeText(l.url!).then(() => setCopied(l.id), () => setMsg(l.url))}>
              {copied === l.id ? "Copied" : "Copy link"}
            </button>
          )}
          <button className="btn text" disabled={busy} onClick={() => confirm(`Cancel the link for ${l.note ?? "this person"}? It will stop working.`) && run(() => api(`/api/admin/group-links/${l.id}`, { method: "DELETE" }), "Link cancelled.")}>Cancel</button>
        </span>
      )}
    </li>
  );
  return (
    <div className="card dashed stack" style={{ maxWidth: "36rem" }}>
      <h2 style={{ fontSize: "1.375rem" }}>Let someone else set one up</h2>
      <span className="muted">Send them a link and they name the group, run it and invite people. Each link works once, for 30 days.</span>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("/api/admin/group-links", { body: { note: who } }), `The link for ${who.trim()} is ready. Copy it below.`).then((done) => done && setWho(""));
        }}
      >
        <label className="field">Who is it for?<input required value={who} maxLength={80} onChange={(e) => setWho(e.target.value)} autoComplete="off" /></label>
        <button className="btn primary" disabled={busy || !who.trim()}>Make a link</button>
      </form>
      {msg && <p className="note" role="status" style={{ overflowWrap: "anywhere" }}>{msg}</p>}
      {waiting.length > 0 && <ul className="links">{shown.map(row)}</ul>}
      {waiting.length > shown.length && <button className="btn text" style={{ alignSelf: "flex-start" }} onClick={() => setAll(true)}>Show all {waiting.length} waiting</button>}
      {old.length > 0 && (
        <details className="old-links">
          <summary>{old.length} used or expired</summary>
          <ul className="links">{old.map(row)}</ul>
          <button className="btn text" disabled={busy} onClick={() => run(() => api("/api/admin/group-links", { method: "DELETE" }), "Cleared. The groups themselves are untouched.")}>Clear these</button>
        </details>
      )}
    </div>
  );
}

function Dashboard({ reloadMe }: { reloadMe: () => void }) {
  const { data, error, reload } = useApi<Overview>("/api/admin/overview");
  const [deleted, setDeleted] = useState<string | null>(null);
  if (error) return <main className="page narrow"><p className="error">{error.message}</p></main>;
  if (!data) return <Skeleton />;
  const people = data.groups.reduce((n, g) => n + g.members.length, 0);
  const locked = data.groups.reduce((n, g) => n + g.members.filter((m) => m.board?.status === "locked").length, 0);
  return (
    <main className="page">
      <h1>Admin</h1>
      <span className="muted">Only you see this. {data.groups.length} {data.groups.length === 1 ? "group" : "groups"} · {people} {people === 1 ? "person" : "people"} · {locked} {locked === 1 ? "board" : "boards"} locked.</span>
      <div className="admin-forms">
      {/* The menu needs to hear about a new group too, for the group switcher. */}
      <CreateGroup groupIds={data.groups.map((g) => g.group.id)} onCreated={() => (reload(), reloadMe())} />
      <GroupLinks links={data.groupLinks} reload={reload} />
      </div>
      {deleted && <p className="note" role="status">{deleted} is deleted.</p>}
      {data.groups.map((g) => (
        <section key={g.group.id} className="stack">
          <div className="row between wrap">
            <h2 style={{ fontSize: "1.5rem", minWidth: 0, overflowWrap: "anywhere" }}>{g.group.name} · {g.season.year}</h2>
            <DeleteGroup group={g.group} onDeleted={(name) => (setDeleted(name), reload(), reloadMe())} />
          </div>
          <span className="muted">{g.season.deadline ? `Due ${fmtDue(g.season.deadline)}` : "No due date"}</span>
          <div className="scroll-x">
            <table>
              <thead><tr><th>Person</th><th>Role</th><th>Board</th><th>Progress</th><th></th></tr></thead>
              <tbody>
                {g.members.map((m) => (
                  <tr key={m.membershipId}>
                    <td>{m.name}</td>
                    <td>{m.role === "admin" ? "Group admin" : "Member"}</td>
                    <td>{m.board ? (m.board.status === "locked" ? "Locked" : "Draft") : "Not started"}</td>
                    <td>{m.board ? (m.board.status === "locked" ? `${m.board.done} of 24 done` : `${m.board.entered} of 24 entered`) : ""}</td>
                    <td><Link href={`/g/${g.group.id}/m/${m.membershipId}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </main>
  );
}

export default function Page() {
  return <Shell>{(me, reloadMe) => (me.isSiteAdmin ? <Dashboard reloadMe={reloadMe} /> : <main className="page narrow"><p className="error">Site admin only.</p></main>)}</Shell>;
}
