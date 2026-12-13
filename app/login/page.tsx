"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Logo } from "@/components/AppShell";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passcode }) }).catch(() => null);
    if (res?.ok) {
      const next = params.get("next");
      router.replace(next && /^\/(?![/\\])/.test(next) && !/[\u0000-\u001f]/.test(next) ? next : "/dashboard");
      router.refresh();
      return;
    }
    const j = res ? await res.json().catch(() => null) : null;
    setError(j?.error ?? "Could not reach the server.");
    setPasscode("");
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-white p-6 shadow-sm">
      <h1 className="font-display text-xl font-bold text-teal-950">Doctor sign-in</h1>
      <label className="block text-sm font-medium text-teal-900">
        Passcode
        <input
          type="password"
          autoComplete="current-password"
          autoFocus
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          className="mt-1 w-full rounded-xl border border-line px-3 py-2"
        />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button disabled={busy || !passcode} className="w-full rounded-xl bg-teal-900 px-4 py-2 font-medium text-white disabled:opacity-50">
        {busy ? "Checking…" : "Sign in"}
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="grid min-h-screen place-items-center gap-6 px-4">
      <div className="flex flex-col items-center gap-6">
        <Logo />
        <Suspense><LoginForm /></Suspense>
      </div>
    </main>
  );
}
