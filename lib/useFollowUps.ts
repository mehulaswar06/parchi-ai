"use client";

import { useCallback, useEffect, useState } from "react";
import type { FollowUpItem } from "./followUps";

export type FollowUpsState = { kind: "loading" } | { kind: "ready"; items: FollowUpItem[] } | { kind: "unavailable"; message: string } | { kind: "error"; message: string };

/** End-of-course follow-up answers from Postgres. Refreshes on mount and every 60 s. */
export function useFollowUps() {
  const [state, setState] = useState<FollowUpsState>({ kind: "loading" });
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/followups", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (res.status === 503) setState({ kind: "unavailable", message: body.error ?? "Not available." });
      else if (!res.ok) setState({ kind: "error", message: body.error ?? `Could not load follow-ups (HTTP ${res.status}).` });
      else setState({ kind: "ready", items: (body as { items: FollowUpItem[] }).items });
    } catch { setState({ kind: "error", message: "Could not reach the server." }); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 60_000); return () => clearInterval(t); }, [load]);
  return state;
}
