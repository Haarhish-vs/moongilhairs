"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

// Shows the business logo chosen under Settings -> Branding, falling back to the built-in logo.
// The settings request is made once per page load and shared by every instance.
let pending;
const load = () => (pending ??= fetch("/api/settings/business", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((b) => b?.data?.logo ?? null).catch(() => null));

export default function BusinessLogo({ size = 36 }) {
  const [custom, setCustom] = useState(null);
  useEffect(() => { let live = true; load().then((l) => live && l?.path && setCustom(`/api/settings/logo?v=${encodeURIComponent(l.version ?? "")}`)); return () => { live = false; }; }, []);
  // eslint-disable-next-line @next/next/no-img-element
  if (custom) return <img src={custom} alt="Moongil Hair Enterprises" width={size} height={size} className="rounded-full bg-white object-contain" />;
  return <Image src="/logo.png" alt="Moongil Hair Enterprises" width={size} height={size} className="rounded-full" priority />;
}
