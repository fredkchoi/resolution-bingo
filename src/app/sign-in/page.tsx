"use client";
import Link from "next/link";
import { SignInBox } from "@/components/Landing";
import { useQueryParam } from "@/lib/client";

export default function Page() {
  const bad = useQueryParam("error") !== null;
  return (
    <>
      <header className="topbar"><Link href="/" className="wordmark">Resolution Bingo</Link></header>
      <main className="page narrow" style={{ paddingTop: "2rem" }}>
        <h1>Sign in</h1>
        {bad && <p className="error" role="alert">That sign-in link is no longer valid. Enter your email for a new one.</p>}
        <SignInBox />
      </main>
    </>
  );
}
