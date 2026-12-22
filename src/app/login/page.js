"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
    });
    if (res.ok) {
      router.replace("/dashboard");
      router.refresh();
      return;
    }
    const data = await res.json().catch(() => ({}));
    setError(data.error || "Sign-in failed");
    setBusy(false);
  }

  const field = "w-full rounded-xl border border-champagne bg-ivory px-4 py-3 text-base text-ink outline-none focus:border-gold-deep";
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-6">
      <Image src="/logo.png" alt="Moongil Hair Enterprises" width={96} height={96} className="rounded-full" priority />
      <h1 className="mt-4 text-3xl font-semibold text-gold-deep">Admin sign in</h1>
      <form onSubmit={onSubmit} className="mt-6 w-full space-y-3">
        <input name="email" type="email" autoComplete="username" placeholder="Email" required className={field} />
        <input name="password" type="password" autoComplete="current-password" placeholder="Password" required className={field} />
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-gold-deep py-3 font-medium text-ivory disabled:opacity-60">
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
