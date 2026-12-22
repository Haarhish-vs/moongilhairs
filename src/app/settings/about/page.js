import Link from "next/link";
import pkg from "../../../../package.json";
import { card } from "@/components/customers/ui";

export const metadata = { title: "Application Information · MOONGILHAIRS" };

const dep = (n) => String(pkg.dependencies?.[n] ?? "").replace(/^[\^~]/, "");

export default function Page() {
  const rows = [
    ["Application", "MOONGILHAIRS"],
    ["Business", "Moongil Hair Enterprises"],
    ["Version", pkg.version],
    ["Currency", "USD ($)"],
    ["Framework", `Next.js ${dep("next")} · React ${dep("react")}`],
    ["Database", "Supabase (PostgreSQL)"],
    ["Installable app", "Progressive Web App (add to the iPhone home screen)"],
  ];
  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/settings" className="mb-1 inline-block text-sm text-muted">← Settings</Link>
      <h2 className="mb-4 text-3xl font-semibold text-ink">Application Information</h2>
      <dl className={`${card} divide-y divide-line`}>
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-center text-xs text-muted">© {new Date().getFullYear()} Moongil Hair Enterprises. All rights reserved.</p>
    </div>
  );
}
