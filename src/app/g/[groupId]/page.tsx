"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { Board } from "@/components/Board";
import { Entry } from "@/components/Entry";
import { Avatar } from "@/components/Icon";
import { Shell } from "@/components/Shell";
import { rememberBoard, Skeleton } from "@/components/Skeleton";
import { Toast } from "@/components/Toast";
import { api, useApi, type GroupView, type Me, type MyBoard } from "@/lib/client";
import { THEME_COLORS, themeColor } from "@/lib/themes";

function MyBoardScreen({ groupId, me }: { groupId: string; me: Me }) {
  const board = useApi<MyBoard>(`/api/groups/${groupId}/board`, (d) => d.board.status === "locked");
  const group = useApi<GroupView>(`/api/groups/${groupId}`);
  const status = board.data?.board.status;
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (status) rememberBoard(groupId, status);
  }, [groupId, status]);
  // A refresh that fails behind a card already on screen must not take the card away.
  if (board.error && !board.data) return <main className="page narrow"><p className="error">{board.error.message}</p></main>;
  if (!board.data) return <Skeleton />;
  if (board.data.board.status === "draft") {
    return <Entry groupId={groupId} initial={board.data} onLocked={(late) => (setLate(Boolean(late)), rememberBoard(groupId, "locked"), board.setData(null), board.reload(), group.reload())} />;
  }
  const theme = board.data.board.theme;
  const others = group.data?.members.filter((m) => m.membershipId !== group.data?.myMembershipId) ?? [];
  return (
    <main className="page" style={{ ["--accent" as string]: themeColor(theme) }}>
      <span className="eyebrow">{group.data?.group.name ?? ""} · {board.data.season.year}</span>
      <Board
        key={board.data.board.id}
        squares={board.data.resolutions}
        ownerName={me.user.name}
        canEdit
        mine
        defaultList={me.user.largeText}
        side={
          <>
            <div className="card stack">
              <div className="row between">
                <strong>{group.data?.group.name ?? "Group"}</strong>
                <Link href={`/g/${groupId}/group`}>See all boards</Link>
              </div>
              {others.length === 0 && <span className="muted">Nobody else has joined yet.</span>}
              {others.map((m) => (
                <Link key={m.membershipId} href={`/g/${groupId}/m/${m.membershipId}`} className="row" style={{ textDecoration: "none", color: "inherit" }}>
                  <Avatar name={m.name} color={themeColor(m.board?.theme)} small />
                  <span className="grow">
                    <strong style={{ display: "block" }}>{m.name}</strong>
                    <span className="muted">{m.board?.status === "locked" ? `${m.board.done} of 24` : "Still writing"}</span>
                  </span>
                </Link>
              ))}
            </div>
            <div className="card stack" style={{ gap: "0.5rem" }}>
              <strong>Board color</strong>
              <div className="swatches">
                {Object.entries(THEME_COLORS).map(([key, t]) => (
                  <button
                    key={key}
                    className="swatch"
                    style={{ background: t.color }}
                    aria-label={t.name}
                    aria-pressed={theme === key}
                    onClick={() =>
                      api(`/api/groups/${groupId}/board`, { method: "PATCH", body: { theme: key } })
                        .then(() => board.setData({ ...board.data!, board: { ...board.data!.board, theme: key } }))
                        .catch(() => {})
                    }
                  />
                ))}
              </div>
            </div>
          </>
        }
      />
      {late && <Toast seconds={8} text="This board was locked on another device, so your last change here wasn’t saved." onDone={() => setLate(false)} />}
    </main>
  );
}

export default function Page({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = use(params);
  return <Shell>{(me) => <MyBoardScreen groupId={groupId} me={me} />}</Shell>;
}
