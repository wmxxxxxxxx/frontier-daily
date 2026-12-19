import { NextResponse } from "next/server";
import { testLlmConnection } from "@/lib/llm/client";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
  };
  const result = await testLlmConnection({
    baseUrl: body.baseUrl?.trim() || undefined,
    apiKey: body.apiKey?.trim() || undefined,
    model: body.model?.trim() || undefined,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
