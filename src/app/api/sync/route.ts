import { NextResponse } from "next/server";
import { z } from "zod";
import { runSync, type SyncScope } from "@/lib/collectors/orchestrator";

export const dynamic = "force-dynamic";
export const maxDuration = 420;

const BodySchema = z.object({
  scope: z
    .enum([
      "all",
      "models",
      "papers",
      "paper_trends",
      "github",
      "community",
      "horizon",
      "briefing",
    ])
    .optional(),
});

export async function POST(req: Request) {
  try {
    const raw = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(raw);
    const scope: SyncScope = parsed.success ? parsed.data.scope || "all" : "all";
    const result = await runSync(scope);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
