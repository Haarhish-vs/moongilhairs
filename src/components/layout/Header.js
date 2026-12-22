import Image from "next/image";
import LogoutButton from "@/components/auth/LogoutButton";

export default function Header({ title = "MOONGILHAIRS" }) {
  return (
    <header className="safe-top sticky top-0 z-20 border-b border-champagne bg-ivory/95 backdrop-blur">
      <div className="flex h-14 items-center gap-3 px-4">
        <Image src="/logo.png" alt="Moongil Hair Enterprises" width={36} height={36} className="rounded-full" priority />
        <h1 className="text-2xl font-semibold tracking-[0.12em] text-gold-deep">{title}</h1>
        <LogoutButton />
      </div>
    </header>
  );
}
