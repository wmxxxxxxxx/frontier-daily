import { NextResponse } from "next/server";
import { testLlmConnection } from "@/lib/llm/client";
import type { ProviderId, ReasoningEffort } from "@/lib/llm/presets";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    provider?: ProviderId;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    effort?: ReasoningEffort;
  };
  const result = await testLlmConnection({
    provider: body.provider || undefined,
    baseUrl: body.baseUrl?.trim() || undefined,
    apiKey: body.apiKey?.trim() || undefined,
    model: body.model?.trim() || undefined,
    effort: body.effort || undefined,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
