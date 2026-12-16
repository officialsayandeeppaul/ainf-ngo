import { NextResponse } from "next/server";
import { clearLocalSessionCookie } from "@/lib/session-cookie";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  return clearLocalSessionCookie(NextResponse.json({ ok: true }));
}
