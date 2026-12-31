"use client";
import Link from "next/link";
import { useState } from "react";
import { CreateGroup } from "@/components/CreateGroup";
import { Shell } from "@/components/Shell";
import { Skeleton } from "@/components/Skeleton";
import { api, fmtDate, fmtDue, useApi, type GroupView } from "@/lib/client";

type Overview = { groups: GroupView[]; groupLinks: { id: string; note: string | null; usedAt: string | null; expiresAt: string }[] };

function Dashboard({ reloadMe }: { reloadMe: () => void }) {
  const { data, error, reload } = useApi<Overview>("/api/admin/overview");
  const [note, setNote] = useState("");
  const [link, setLink] = useState<string | null>(null);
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
      <CreateGroup onCreated={() => (reload(), reloadMe())} />
      <div className="card dashed stack" style={{ maxWidth: "36rem" }}>
        <strong>Or let someone else set one up</strong>
        <span className="muted">Makes a one-time link, valid for 30 days. Whoever uses it becomes that group&rsquo;s admin.</span>
        <label className="field">Who is it for? (optional)<input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
        <button className="btn primary" onClick={async () => { const r = await api<{ url: string }>("/api/admin/group-links", { body: { note: note || undefined } }); setLink(r.url); reload(); }}>Make a create-a-group link</button>
        {link && (
          <p className="note" role="status" style={{ overflowWrap: "anywhere" }}>
            {link}{" "}
            <button className="btn text" onClick={() => navigator.clipboard.writeText(link)}>Copy</button>
          </p>
        )}
        {data.groupLinks.length > 0 && (
          <span className="muted">Links so far: {data.groupLinks.map((l) => `${l.note ?? "no note"} (${l.usedAt ? "used" : `unused, expires ${fmtDate(l.expiresAt)}`})`).join("; ")}</span>
        )}
      </div>
      </div>
      {data.groups.map((g) => (
        <section key={g.group.id} className="stack">
          <h2 style={{ fontSize: "1.5rem" }}>{g.group.name} · {g.season.year}</h2>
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
