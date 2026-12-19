import { NextResponse } from "next/server";
import { modelsEndpoint } from "@/lib/llm/client";
import { getEffectiveSettings } from "@/lib/llm/config";

export const dynamic = "force-dynamic";

const NON_CHAT_RE =
  /(embed|embedding|whisper|tts|audio-preview|transcribe|dall-e|imagen|veo|sora|moderation|rerank|bge-|text-similarity|text-search|davinci|babbage)/i;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    baseUrl?: string;
    apiKey?: string;
  };
  const settings = getEffectiveSettings();
  const baseUrl = (body.baseUrl || settings.baseUrl || "").trim().replace(/\/+$/, "");
  const apiKey = (body.apiKey || settings.apiKey || "").trim();

  if (!baseUrl || !apiKey) {
    return NextResponse.json(
      { ok: false, models: [], message: "请先填写 Base URL 和 API Key" },
      { status: 400 }
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(modelsEndpoint(baseUrl), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      return NextResponse.json(
        {
          ok: false,
          models: [],
          message: `HTTP ${res.status}: ${errTxt.slice(0, 180)}`,
        },
        { status: 400 }
      );
    }

    const json = (await res.json()) as {
      data?: Array<{ id?: string }>;
      models?: Array<{ name?: string; id?: string }>;
    };

    const rawIds: string[] = [];
    if (Array.isArray(json.data)) {
      for (const m of json.data) {
        if (m?.id) rawIds.push(m.id);
      }
    } else if (Array.isArray(json.models)) {
      for (const m of json.models) {
        const val = m?.id || m?.name;
        if (val) rawIds.push(val);
      }
    }

    const cleaned = Array.from(
      new Set(
        rawIds
          .map((id) => id.trim().replace(/^models\//, ""))
          .filter((id) => id && !NON_CHAT_RE.test(id))
      )
    ).sort((a, b) => a.localeCompare(b));

    return NextResponse.json({
      ok: true,
      models: cleaned,
      message: `已拉取 ${cleaned.length} 个可用模型`,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        models: [],
        message: err instanceof Error ? err.message : "拉取模型列表失败",
      },
      { status: 500 }
    );
  } finally {
    clearTimeout(timer);
  }
}
