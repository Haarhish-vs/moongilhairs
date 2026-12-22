import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth/guard";

export async function GET() {
  const s = await getAdminSession();
  return NextResponse.json({ authenticated: !!s, email: s?.sub ?? null });
}
