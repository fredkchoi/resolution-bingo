"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "error", data.message ?? "Something went wrong.");
  return data as T;
}

/** Load JSON on mount; `reload` refetches. `error.status === 401` means signed out. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    api<T>(path)
      .then((d) => live && (setData(d), setError(null)))
      .catch((e) => live && setError(e));
    return () => {
      live = false;
    };
  }, [path, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { data, error, reload, setData };
}

export type Square = {
  id: string;
  text: string;
  difficulty: "easy" | "medium" | "hard";
  position: number | null;
  shortLabel: string | null;
  iconKey: string | null;
  completedAt: string | null;
};
export type Me = {
  user: { id: string; name: string; nameIsPlaceholder: boolean; email: string; avatarColor: string; largeText: boolean; emailOnTicks: boolean; emailMonthly: boolean };
  isSiteAdmin: boolean;
  viewingAs: boolean;
  groups: { id: string; name: string; role: "admin" | "member" }[];
};
export type GroupView = {
  group: { id: string; name: string; inviteCode?: string };
  season: { id: string; year: number; deadline: string };
  myRole: "admin" | "member" | null;
  myMembershipId: string | null;
  members: {
    membershipId: string;
    role: "admin" | "member";
    userId: string;
    name: string;
    avatarColor: string;
    board: null | { id: string; status: "draft" | "locked"; theme: string; entered: number; done: number; squares: Square[] | null };
  }[];
  removedMembers?: { membershipId: string; name: string }[];
};
export type MyBoard = {
  board: { id: string; status: "draft" | "locked"; theme: string; deadlineOverride: string | null };
  season: { year: number; deadline: string };
  resolutions: Square[];
};

/** YYYY-MM-DD in the viewer's own time zone, for date inputs. */
export const localDay = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

const noop = () => () => {};
/** A query-string value from the address bar (null while rendering on the server). */
export function useQueryParam(key: string): string | null {
  return useSyncExternalStore(
    noop,
    () => new URLSearchParams(window.location.search).get(key),
    () => null,
  );
}
