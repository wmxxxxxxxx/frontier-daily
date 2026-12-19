import { NextResponse } from "next/server";
import { getLatestSyncStatus } from "@/lib/collectors/orchestrator";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getLatestSyncStatus());
}
