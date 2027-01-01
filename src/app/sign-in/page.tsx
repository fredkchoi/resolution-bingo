"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Icon } from "@/components/Icon";
import { NEW_HERE, SignInBox } from "@/components/SignInBox";
import { useApi, useQueryParam, type Me } from "@/lib/client";
import { CENTER } from "@/lib/lines";

/** A card on its way to a bingo: the middle row fills in last. */
const FILLED = [0, 3, 6, 9, 17, 20, 23];
const ROW = [10, 11, 13, 14];

function CardArt() {
  return (
    <div className="signin-art" aria-hidden="true">
      {Array.from({ length: 25 }, (_, p) => {
        const late = ROW.indexOf(p);
        const on = late !== -1 || FILLED.includes(p);
        return (
          <i key={p} className={p === CENTER ? "center" : on ? "on" : ""} style={on ? { animationDelay: `${late === -1 ? 0.1 + (p % 7) * 0.07 : 0.9 + late * 0.18}s` } : undefined}>
            {p === CENTER && <Icon name="star" size={30} />}
          </i>
        );
      })}
    </div>
  );
}

export default function Page() {
  const bad = Boolean(useQueryParam("error"));
  // Someone who's already signed in, say from an old email link, goes straight on.
  const { data: me } = useApi<Me>("/api/me");
  useEffect(() => {
    // A full load: the front page this tab already has is the signed-out one.
    if (me) window.location.replace("/");
  }, [me]);
  return (
    <>
      <header className="topbar"><Link href="/" className="wordmark">Resolution Bingo</Link></header>
      <main className="page">
        <div className="signin-page">
          <CardArt />
          <div className="stack signin-form">
            <div className="stack" style={{ gap: "0.5rem" }}>
              <h1>Welcome back</h1>
              <p style={{ fontSize: "1.0625rem", lineHeight: 1.45, color: "var(--soft)" }}>Enter your email and we&rsquo;ll send you a sign-in link. No password to remember.</p>
            </div>
            {bad && <p className="error" role="alert">That sign-in link is no longer valid. Enter your email for a new one.</p>}
            <SignInBox />
            <p className="muted signin-new">{NEW_HERE}</p>
            <Link href="/" className="back">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 8H3M7 4L3 8l4 4" /></svg>
              <span>See how it works</span>
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}
