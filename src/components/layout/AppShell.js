"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Header from "./Header";
import BottomNavigation from "./BottomNavigation";

export default function AppShell({ children }) {
  const pathname = usePathname();
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  if (pathname === "/login") return <div className="mx-auto w-full max-w-md md:max-w-4xl bg-cream">{children}</div>;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md md:max-w-4xl flex-col bg-cream">
      <Header />
      <main className="flex-1 px-4 pt-4 pb-[calc(var(--nav-height)+env(safe-area-inset-bottom)+1rem)]">
        {children}
      </main>
      <BottomNavigation />
    </div>
  );
}
