"use client";

import { useCallback, useEffect, useState } from "react";
import type { AssistanceQueue } from "./assistance";

export type AssistanceState = { kind: "loading" } | { kind: "ready"; queue: AssistanceQueue } | { kind: "unavailable"; message: string } | { kind: "error"; message: string };

/** Open help requests from Postgres (not the browser store). Refreshes on mount and every 30 s. `resolve` closes one and reloads. */
export function useAssistance() {
  const [state, setState] = useState<AssistanceState>({ kind: "loading" });
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/assistance", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (res.status === 503) setState({ kind: "unavailable", message: body.error ?? "The database is not configured." });
      else if (!res.ok) setState({ kind: "error", message: body.error ?? `Could not load help requests (HTTP ${res.status}).` });
      else setState({ kind: "ready", queue: body as AssistanceQueue });
    } catch { setState({ kind: "error", message: "Could not reach the server." }); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30_000); return () => clearInterval(t); }, [load]);
  const resolve = useCallback(async (id: string) => {
    const res = await fetch("/api/assistance", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, action: "resolve" }) });
    if (!res.ok) throw new Error("Could not resolve the request.");
    await load();
  }, [load]);
  return { state, reload: load, resolve };
}
