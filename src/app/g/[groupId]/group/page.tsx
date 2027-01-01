"use client";
import Link from "next/link";
import { use, useState } from "react";
import { Avatar } from "@/components/Icon";
import { Shell } from "@/components/Shell";
import { Skeleton } from "@/components/Skeleton";
import { api, endOfDay, fmtDate, fmtDue, localDay, MAX_DAY, MIN_DAY, useApi, type GroupView } from "@/lib/client";
import { CENTER, completedLines } from "@/lib/lines";
import { themeColor } from "@/lib/themes";

function AdminPanel({ view, reload }: { view: GroupView; reload: () => void }) {
  const gid = view.group.id;
  const [msg, setMsg] = useState<string | null>(null);
  // What's typed counts only until the group's date changes, by this Save or by another admin.
  const [typed, setTyped] = useState<{ value: string; half: boolean; over: string | null } | null>(null);
  const current = typed?.over === view.season.deadline ? typed : null;
  const date = current?.value ?? (view.season.deadline ? localDay(view.season.deadline) : "");
  const end = endOfDay(date);
  // A date past the group's own can also be given to just one person.
  const later = end && view.season.deadline && end > view.season.deadline ? end : null;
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
  return (
    <div className="card dashed stack">
      <strong>Group admin</strong>
      <span className="muted">Only group admins see this. {view.season.deadline ? `Resolutions are due ${fmtDue(view.season.deadline)}.` : "There's no due date."} Each person&rsquo;s game starts when they lock their own board.</span>
      <div className="row wrap">
        <button className="btn primary" onClick={() => navigator.clipboard.writeText(link).then(() => setMsg("Invite link copied."))}>Copy invite link</button>
        <button className="btn" onClick={() => confirm("Replace the invite link? The old one will stop working.") && run(() => api(`/api/groups/${gid}/invite`, { method: "POST", body: {} }), "New invite link ready. Copy it again.")}>Replace link</button>
      </div>
      <label className="field">
        Due date for everyone (optional)
        <span className="row">
          <input type="date" className="grow" min={MIN_DAY} max={MAX_DAY} value={date} onChange={(e) => setTyped({ value: e.target.value, half: e.target.validity.badInput, over: view.season.deadline })} onBlur={(e) => (current || e.target.validity.badInput) && setTyped({ value: e.target.value, half: e.target.validity.badInput, over: view.season.deadline })} />
          <button className="btn" disabled={end === view.season.deadline || Boolean(date && !end) || Boolean(current?.half)} onClick={() => run(() => api(`/api/groups/${gid}/season`, { method: "PATCH", body: { deadline: end } }), end ? `Due date is now ${fmtDate(end)}.` : "Due date removed.")}>Save</button>
        </span>
      </label>
      <div className="stack" style={{ gap: "0.375rem" }}>
        {view.members.map((m) => (
          <div key={m.membershipId} className="row between wrap">
            <span>{m.name}{m.role === "admin" && <span className="muted"> · admin</span>}</span>
            <span className="row wrap">
              {m.board?.status !== "locked" && later && (
                <button
                  className="btn text"
                  onClick={() => run(() => api(`/api/groups/${gid}/season`, { method: "PATCH", body: { deadline: later, membershipId: m.membershipId } }), `${m.name} now has until ${fmtDate(later)}.`)}
                >
                  Give until {fmtDate(later)}
                </button>
              )}
              {m.role === "member" ? (
                <button className="btn text" onClick={() => confirm(`Make ${m.name} an admin? They'll be able to invite and remove people and change the due date.`) && run(() => api(`/api/groups/${gid}/members/${m.membershipId}`, { method: "PATCH", body: { role: "admin" } }), `${m.name} is now an admin.`)}>Make admin</button>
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

function Group({ groupId }: { groupId: string }) {
  const { data, error, reload } = useApi<GroupView>(`/api/groups/${groupId}`);
  if (error) return <main className="page narrow"><p className="error">{error.message}</p></main>;
  if (!data) return <Skeleton />;
  return (
    <main className="page">
      <span className="eyebrow">{data.season.year} · {data.members.length} {data.members.length === 1 ? "person" : "people"}</span>
      <h1>{data.group.name}</h1>
      <div className="group-layout">
      <div className="group-boards">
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
                <strong>{m.board.done === 24 ? "Full card! All 24 done" : `${m.board.done} of 24 · ${bingos} ${bingos === 1 ? "bingo" : "bingos"}`}</strong>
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
      </div>
      {data.group.inviteCode && <AdminPanel view={data} reload={reload} />}
      </div>
    </main>
  );
}

export default function Page({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = use(params);
  return <Shell>{() => <Group groupId={groupId} />}</Shell>;
}
