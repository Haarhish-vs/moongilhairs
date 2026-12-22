import Link from "next/link";

export const card = "rounded-2xl border border-line bg-ivory shadow-[0_1px_3px_rgba(53,42,24,0.06)]";
export const btnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-gold-deep px-4 py-2.5 text-sm font-semibold text-ivory shadow-sm active:bg-gold disabled:opacity-60";
export const btnSecondary =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-ivory px-4 py-2.5 text-sm font-semibold text-ink active:bg-cream disabled:opacity-60";

export function PageHeader({ title, subtitle, action, back }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-sm text-muted">← {back.label}</Link>
        )}
        <h2 className="break-words text-3xl font-semibold leading-tight text-ink">{title}</h2>
        {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorBox({ message, onRetry }) {
  return (
    <div role="alert" className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p className="flex-1">{message}</p>
      {onRetry && <button onClick={onRetry} className="rounded-lg bg-red-800 px-3 py-1.5 text-ivory">Retry</button>}
    </div>
  );
}

export function Banner({ children, onClose }) {
  return (
    <div role="status" className="mb-4 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
      <span>{children}</span>
      <button onClick={onClose} aria-label="Dismiss" className="ml-3 text-emerald-900/70">✕</button>
    </div>
  );
}
