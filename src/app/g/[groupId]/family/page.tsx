"use client";
import Link from "next/link";
import { use, useState } from "react";
import { Avatar } from "@/components/Icon";
import { Shell } from "@/components/Shell";
import { api, fmtDate, localDay, useApi, type GroupView } from "@/lib/client";
import { CENTER, completedLines } from "@/lib/lines";
import { themeColor } from "@/lib/themes";

function AdminPanel({ view, reload }: { view: GroupView; reload: () => void }) {
  const gid = view.group.id;
  const [msg, setMsg] = useState<string | null>(null);
  const [date, setDate] = useState(localDay(view.season.deadline));
  const link = typeof window !== "undefined" ? `${window.location.origin}/join/${view.group.inviteCode}` : "";
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setMsg(ok);
      reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const endOfDay = (d: string) => new Date(`${d}T23:59:00`).toISOString();
  return (
    <div className="card dashed stack">
      <strong>Group admin</strong>
      <span className="muted">Only group admins see this. Entry deadline: {fmtDate(view.season.deadline)}.</span>
      <div className="row wrap">
        <button className="btn primary" onClick={() => navigator.clipboard.writeText(link).then(() => setMsg("Invite link copied."))}>Copy invite link</button>
        <button className="btn" onClick={() => confirm("Replace the invite link? The old one will stop working.") && run(() => api(`/api/groups/${gid}/invite`, { method: "POST", body: {} }), "New invite link ready. Copy it again.")}>Replace link</button>
      </div>
      <label className="field">
        Deadline for everyone
        <span className="row">
          <input type="date" className="grow" value={date} onChange={(e) => setDate(e.target.value)} />
          <button className="btn" disabled={!date} onClick={() => run(() => api(`/api/groups/${gid}/season`, { method: "PATCH", body: { deadline: endOfDay(date) } }), "Deadline updated.")}>Save</button>
        </span>
      </label>
      <div className="stack" style={{ gap: "0.375rem" }}>
        {view.members.map((m) => (
          <div key={m.membershipId} className="row between wrap">
            <span>{m.name}{m.role === "admin" && <span className="muted"> · admin</span>}</span>
            <span className="row wrap">
              {m.board?.status !== "locked" && (
                <button
                  className="btn text"
                  disabled={!date || endOfDay(date) <= view.season.deadline}
                  title="Pick a date later than the group deadline first"
                  onClick={() => run(() => api(`/api/groups/${gid}/season`, { method: "PATCH", body: { deadline: endOfDay(date), membershipId: m.membershipId } }), `${m.name} now has until ${fmtDate(endOfDay(date))}.`)}
                >
                  Give until date above
                </button>
              )}
              {m.role === "member" ? (
                <button className="btn text" onClick={() => confirm(`Make ${m.name} an admin? They'll be able to invite and remove people and change the deadline.`) && run(() => api(`/api/groups/${gid}/members/${m.membershipId}`, { method: "PATCH", body: { role: "admin" } }), `${m.name} is now an admin.`)}>Make admin</button>
              ) : (
                view.members.filter((x) => x.role === "admin").length > 1 && (
                  <button className="btn text" onClick={() => confirm(`Make ${m.name} a regular member?`) && run(() => api(`/api/groups/${gid}/members/${m.membershipId}`, { method: "PATCH", body: { role: "member" } }), `${m.name} is now a regular member.`)}>Make regular member</button>
                )
              )}
              {m.role === "member" && <button className="btn text" onClick={() => confirm(`Remove ${m.name} from the group? Their board is kept and you can add them back.`) && run(() => api(`/api/groups/${gid}/members/${m.membershipId}`, { method: "DELETE" }), `${m.name} removed.`)}>Remove</button>}
            </span>
          </div>
        ))}
        {view.removedMembers?.map((m) => (
          <div key={m.membershipId} className="row between">
            <span className="muted">{m.name} (removed)</span>
            <button className="btn text" onClick={() => run(() => api(`/api/groups/${gid}/members/${m.membershipId}`, { method: "POST", body: {} }), `${m.name} is back.`)}>Add back</button>
          </div>
        ))}
      </div>
      {msg && <p className="note" role="status">{msg}</p>}
    </div>
  );
}

function Family({ groupId }: { groupId: string }) {
  const { data, error, reload } = useApi<GroupView>(`/api/groups/${groupId}`);
  if (error) return <main className="page narrow"><p className="error">{error.message}</p></main>;
  if (!data) return <main className="page" aria-busy="true" />;
  return (
    <main className="page narrow">
      <span className="eyebrow">{data.season.year} · {data.members.length} {data.members.length === 1 ? "person" : "people"}</span>
      <h1>{data.group.name}</h1>
      {data.members.map((m) => {
        const color = themeColor(m.board?.theme);
        const sq = m.board?.squares ?? [];
        const ticked = new Set(sq.filter((s) => s.completedAt && s.position !== null).map((s) => s.position as number));
        const bingos = completedLines(ticked).length;
        return (
          <Link key={m.membershipId} href={`/g/${groupId}/m/${m.membershipId}`} className="card row" style={{ textDecoration: "none", color: "inherit", gap: "0.875rem" }}>
            <div className="mini" aria-hidden="true">
              {Array.from({ length: 25 }, (_, p) => (
                <i key={p} style={{ background: p === CENTER ? "var(--gold)" : ticked.has(p) ? color : undefined }} />
              ))}
            </div>
            <div className="stack grow" style={{ gap: "0.25rem" }}>
              <span className="row" style={{ gap: "0.5rem" }}>
                <Avatar name={m.name} color={color} small />
                <strong style={{ fontSize: "1.125rem" }}>{m.name}</strong>
              </span>
              {m.board?.status === "locked" ? (
                <strong>{m.board.done} of 24 · {bingos} {bingos === 1 ? "bingo" : "bingos"}</strong>
              ) : (
                <>
                  <strong>Still writing · {m.board?.entered ?? 0} of 24 entered</strong>
                  <span className="muted">Board appears once it is locked</span>
                </>
              )}
            </div>
          </Link>
        );
      })}
      {data.group.inviteCode && <AdminPanel view={data} reload={reload} />}
    </main>
  );
}

export default function Page({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = use(params);
  return <Shell groupId={groupId} active="family">{() => <Family groupId={groupId} />}</Shell>;
}
