"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Users, Tag, ShoppingBag, FileText, Settings } from "lucide-react";

const items = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/catalogue", label: "Prices", icon: Tag },
  { href: "/orders", label: "Orders", icon: ShoppingBag },
  { href: "/invoices", label: "Invoices", icon: FileText },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function BottomNavigation() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Primary"
      className="safe-bottom fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-md md:max-w-4xl border-t border-champagne bg-ivory/95 backdrop-blur"
    >
      <ul className="flex h-[var(--nav-height)] items-stretch justify-around">
        {items.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                  active ? "text-gold-deep" : "text-ink/55"
                }`}
              >
                <Icon size={22} strokeWidth={active ? 2.25 : 1.75} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
