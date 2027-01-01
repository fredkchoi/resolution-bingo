"use client";
import Link from "next/link";
import { useState } from "react";
import { api, endOfDay } from "@/lib/client";
import { BusyButton } from "./BusyButton";
import { DateInput } from "./DateInput";

type Result = { groupId: string; groupName: string; emailSent: boolean | null };

/** Site admin: start a group on the spot, run by you or by someone you name. */
export function CreateGroup({ groupIds, onCreated }: { groupIds: string[]; onCreated: () => void }) {
  const now = new Date();
  const [f, setF] = useState({
    groupName: "",
    year: String(now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear()),
    deadline: "",
    name: "",
    email: "",
  });
  const [who, setWho] = useState<"me" | "other">("me");
  const [join, setJoin] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<(Result & { admin: string }) | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setDone(null);
    try {
      const r = await api<Result>("/api/admin/groups", {
        body: {
          groupName: f.groupName,
          year: Number(f.year),
          deadline: endOfDay(f.deadline),
          admin: who === "other" ? { name: f.name, email: f.email } : undefined,
          join,
        },
      });
      setDone({ ...r, admin: f.name });
      setF({ ...f, groupName: "", name: "", email: "" });
      onCreated();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <form className="card stack" style={{ maxWidth: "36rem" }} onSubmit={submit}>
      <h2 style={{ fontSize: "1.375rem" }}>Create a group</h2>
      <label className="field">Group name<input required maxLength={80} placeholder="The Smiths, Book club" value={f.groupName} onChange={set("groupName")} /></label>
      <div className="row wrap" style={{ alignItems: "flex-end" }}>
        <label className="field" style={{ flex: "1 1 7rem" }}>Year<input type="number" required min={2026} max={2100} value={f.year} onChange={set("year")} style={{ width: "100%" }} /></label>
        <label className="field" style={{ flex: "3 1 14rem" }}>Resolutions due by (optional)<DateInput value={f.deadline} onChange={set("deadline")} /></label>
      </div>
      <fieldset className="choices">
        <legend>Who runs it?</legend>
        <label><input type="radio" name="who" checked={who === "me"} onChange={() => setWho("me")} /> Me</label>
        <label><input type="radio" name="who" checked={who === "other"} onChange={() => setWho("other")} /> Someone else</label>
      </fieldset>
      {who === "other" && (
        <>
          <label className="field">Their name<input required maxLength={80} value={f.name} onChange={set("name")} autoComplete="off" /></label>
          <label className="field">Their email<input type="email" required value={f.email} onChange={set("email")} autoComplete="off" /></label>
          <label className="row"><input type="checkbox" className="check" checked={join} onChange={(e) => setJoin(e.target.checked)} /> I&rsquo;m playing in this group too</label>
          <span className="muted" style={{ fontSize: "0.9375rem" }}>They&rsquo;ll get an email with a sign-in link, and can invite people and set or change the due date.</span>
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      <BusyButton busy={busy} busyLabel="Creating…">Create group</BusyButton>
      {done && groupIds.includes(done.groupId) && (
        <p className="note" role="status">
          {done.groupName} is ready.{" "}
          {done.emailSent === true && `We've emailed ${done.admin} a sign-in link. `}
          {done.emailSent === false && `The email to ${done.admin} didn't send, so ask them to ask for one on the sign-in page. `}
          <Link href={`/g/${done.groupId}/group`}>Open it to get the invite link</Link>
        </p>
      )}
    </form>
  );
}
