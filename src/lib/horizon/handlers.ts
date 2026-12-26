import { NextResponse } from "next/server";
import { z } from "zod";
import { getEffectiveSettings, isLlmConfigured } from "@/lib/llm/config";
import {
  getHorizonConfig,
  HORIZON_DOMAIN_PRESETS,
  HORIZON_PROFILE_META,
  HorizonSourceItemSchema,
  saveHorizonConfig,
} from "./config";
import {
  createHttpHorizonClient,
  getHorizonDigestView,
  type HorizonSidecarClient,
} from "./collector";

export async function handleHorizonGet(
  req: Request,
  client: HorizonSidecarClient = createHttpHorizonClient()
) {
  const url = new URL(req.url);
  const date = url.searchParams.get("date") || undefined;
  const profile = url.searchParams.get("profile") || "all";

  const view = getHorizonDigestView({ date, profile });
  const config = getHorizonConfig();
  const llm = getEffectiveSettings();
  const sidecarHealth = await client.health();

  return NextResponse.json(
    {
      ...view,
      config,
      domainPresets: HORIZON_DOMAIN_PRESETS,
      profileMeta: HORIZON_PROFILE_META,
      llmConfigured: isLlmConfigured(),
      modelChoices: {
        provider: llm.provider,
        fastModel: llm.fastModel,
        smartModel: llm.smartModel,
        fastEffort: llm.fastEffort,
        smartEffort: llm.smartEffort,
      },
      sidecarHealth,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function handleHorizonConfigPut(req: Request) {
  const raw = await req.json().catch(() => null);
  if (!raw || typeof raw !== "object") {
    return NextResponse.json({ error: "请求体必须是合法 JSON 对象" }, { status: 400 });
  }
  try {
    const saved = saveHorizonConfig(raw);
    return NextResponse.json({ ok: true, config: saved });
  } catch (err) {
    return NextResponse.json(
      {
        error: "Horizon 配置格式不正确",
        details: err instanceof Error ? err.message : String(err),
      },
      { status: 400 }
    );
  }
}

const RecommendBodySchema = z.object({
  interests: z.string().trim().min(1, "请输入至少一个兴趣关键词").max(300),
});

export async function handleHorizonRecommendPost(
  req: Request,
  client: HorizonSidecarClient = createHttpHorizonClient()
) {
  const raw = await req.json().catch(() => null);
  const parsed = RecommendBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "请输入想要关注的领域或关键词" },
      { status: 400 }
    );
  }
  if (!isLlmConfigured()) {
    return NextResponse.json(
      { error: "请先在右上角「设置」中配置大模型 API Key，再使用 AI 推荐源" },
      { status: 400 }
    );
  }

  const llm = getEffectiveSettings();
  const cfg = getHorizonConfig();
  try {
    const res = await client.recommend({
      interests: parsed.data.interests,
      existingSources: cfg.sources,
      runtimeCredentials: {
        provider: llm.provider,
        baseUrl: llm.baseUrl,
        apiKey: llm.apiKey,
        model: llm.fastModel || llm.smartModel,
      },
    });
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI 推荐源失败" },
      { status: 502 }
    );
  }
}

const CheckSourcesBodySchema = z.object({
  sources: z.array(HorizonSourceItemSchema).optional(),
});

export async function handleHorizonCheckSourcesPost(
  req: Request,
  client: HorizonSidecarClient = createHttpHorizonClient()
) {
  const raw = await req.json().catch(() => ({}));
  const parsed = CheckSourcesBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "源列表参数格式不正确" }, { status: 400 });
  }
  const targetSources =
    parsed.data.sources && parsed.data.sources.length > 0
      ? parsed.data.sources
      : getHorizonConfig().sources.filter((s) => s.enabled);

  try {
    const results = await client.checkSources(targetSources);
    return NextResponse.json({ results });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "连通性检测失败" },
      { status: 502 }
    );
  }
}
