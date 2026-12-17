import { NextResponse } from "next/server";
import { noStore } from "@/lib/http";
import { getPublicTeamMembers } from "@/lib/public-team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = noStore(async function GET() {
  const members = await getPublicTeamMembers(12);
  return NextResponse.json(
    { members },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
});
