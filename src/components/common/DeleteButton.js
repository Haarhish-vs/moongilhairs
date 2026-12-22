"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/customers/client";
import { confirmMatches } from "@/lib/deletion/schema";
import { btnSecondary } from "@/components/customers/ui";

/**
 * Delete button + confirmation dialog. The admin must type the exact name/number shown before "Delete" turns on,
 * and the server checks the same text again. `consequences` lists what else disappears.
 */
export default function DeleteButton({ endpoint, confirmText, title, consequences = [], redirectTo, buttonLabel = "Delete" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef(null);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e) => { if (e.key === "Escape" && !busy) setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy]);

  const close = () => { if (!busy) { setOpen(false); setTyped(""); setError(""); } };
  const run = async () => {
    if (busy || !confirmMatches(typed, confirmText)) return;
    setBusy(true); setError("");
    try {
      await apiFetch(endpoint, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: typed }) });
      window.sessionStorage.setItem("flash", `${confirmText} was deleted.`);
      router.push(redirectTo);
      router.refresh();
    } catch (e) {
      setError(e.fields?.confirm ?? e.message);
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${btnSecondary} border-red-200 text-red-800`}><Trash2 size={16} />{buttonLabel}</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <div role="dialog" aria-modal="true" aria-labelledby="del-title" className="w-full max-w-md rounded-2xl bg-ivory p-5 shadow-xl">
            <h3 id="del-title" className="text-xl font-semibold text-red-800">{title}</h3>
            <p className="mt-2 text-sm text-ink">This cannot be undone from the app. The following will be permanently removed:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">{consequences.map((c) => <li key={c}>{c}</li>)}</ul>
            <label htmlFor="del-confirm" className="mt-4 block text-sm font-medium text-ink">Type <strong className="select-all break-all text-red-800">{confirmText}</strong> to confirm</label>
            <input ref={input} id="del-confirm" value={typed} onChange={(e) => { setTyped(e.target.value); setError(""); }} autoComplete="off" autoCapitalize="off" spellCheck={false}
              className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-base text-ink focus:border-red-400 focus:outline-none" />
            {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={close} disabled={busy} className={btnSecondary}>Cancel</button>
              <button type="button" onClick={run} disabled={busy || !confirmMatches(typed, confirmText)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{busy ? "Deleting…" : "Delete permanently"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
