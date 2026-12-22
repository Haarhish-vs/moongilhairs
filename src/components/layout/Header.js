import LogoutButton from "@/components/auth/LogoutButton";
import BusinessLogo from "./BusinessLogo";

export default function Header({ title = "MOONGILHAIRS" }) {
  return (
    <header className="safe-top sticky top-0 z-20 border-b border-champagne bg-ivory/95 backdrop-blur">
      <div className="flex h-14 items-center gap-3 px-4">
        <BusinessLogo />
        <h1 className="text-2xl font-semibold tracking-[0.12em] text-gold-deep">{title}</h1>
        <LogoutButton />
      </div>
    </header>
  );
}
