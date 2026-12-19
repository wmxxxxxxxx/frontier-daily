import { getDb, schema } from "@/db";
import { getEffectiveSettings, type EffectiveSettings } from "./config";

export type ModelTier = "fast" | "smart";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

function resolveModel(settings: EffectiveSettings, tier: ModelTier): string {
  if (tier === "smart") {
    return settings.smartModel || settings.fastModel;
  }
  return settings.fastModel || settings.smartModel;
}

function chatEndpoint(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, "");
  if (clean.endsWith("/chat/completions")) return clean;
  return `${clean}/chat/completions`;
}

export function logLlmUsage(params: {
  taskType: string;
  provider: string;
  model: string;
  usage: TokenUsage;
}) {
  try {
    const db = getDb();
    db.insert(schema.llmUsageLogs)
      .values({
        taskType: params.taskType,
        provider: params.provider,
        model: params.model,
        promptTokens: params.usage.promptTokens,
        completionTokens: params.usage.completionTokens,
        totalTokens:
          params.usage.totalTokens ||
          params.usage.promptTokens + params.usage.completionTokens,
        createdAt: new Date().toISOString(),
      })
      .run();
  } catch (err) {
    console.warn("[llm] failed to log usage:", err);
  }
}

function extractJsonBlock(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const firstBracket = trimmed.indexOf("[");
  let start = -1;
  if (firstBrace >= 0 && firstBracket >= 0) {
    start = Math.min(firstBrace, firstBracket);
  } else {
    start = Math.max(firstBrace, firstBracket);
  }
  if (start >= 0) {
    const lastBrace = trimmed.lastIndexOf("}");
    const lastBracket = trimmed.lastIndexOf("]");
    const end = Math.max(lastBrace, lastBracket);
    if (end > start) return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

export async function chatCompletionText(params: {
  tier: ModelTier;
  system: string;
  user: string;
  taskType: string;
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
}): Promise<{ content: string; usage: TokenUsage; provider: string; model: string }> {
  const settings = getEffectiveSettings();
  if (!settings.apiKey || !settings.baseUrl) {
    throw new Error("未配置大模型 API Key，请点击右上角「设置」进行配置。");
  }
  const model = resolveModel(settings, params.tier);
  const messages: ChatMessage[] = [
    { role: "system", content: params.system },
    { role: "user", content: params.user },
  ];

  const isReasoningModel = /^(o[134]|deepseek-reasoner)/i.test(model);
  const body: Record<string, unknown> = {
    model,
    messages,
    max_tokens: params.maxTokens ?? 2048,
  };
  if (!isReasoningModel) {
    body.temperature = params.temperature ?? 0.2;
  }
  if (params.jsonMode && !isReasoningModel && settings.provider !== "qwen") {
    body.response_format = { type: "json_object" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const res = await fetch(chatEndpoint(settings.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`LLM 请求失败 (${res.status}): ${errBody.slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };
    const content = json.choices?.[0]?.message?.content ?? "";
    const usage: TokenUsage = {
      promptTokens: json.usage?.prompt_tokens ?? 0,
      completionTokens: json.usage?.completion_tokens ?? 0,
      totalTokens: json.usage?.total_tokens ?? 0,
    };
    logLlmUsage({
      taskType: params.taskType,
      provider: settings.provider,
      model,
      usage,
    });
    return { content, usage, provider: settings.provider, model };
  } finally {
    clearTimeout(timer);
  }
}

export async function chatCompletionJSON<T>(params: {
  tier: ModelTier;
  system: string;
  user: string;
  taskType: string;
  maxTokens?: number;
}): Promise<{ data: T; usage: TokenUsage; provider: string; model: string }> {
  const result = await chatCompletionText({
    ...params,
    jsonMode: true,
    temperature: 0.1,
  });
  const cleaned = extractJsonBlock(result.content);
  const data = JSON.parse(cleaned) as T;
  return {
    data,
    usage: result.usage,
    provider: result.provider,
    model: result.model,
  };
}

export async function* streamChatCompletion(params: {
  tier: ModelTier;
  system: string;
  user: string;
  taskType: string;
  maxTokens?: number;
  temperature?: number;
}): AsyncGenerator<
  | { type: "delta"; text: string }
  | { type: "done"; content: string; usage: TokenUsage; provider: string; model: string }
> {
  const settings = getEffectiveSettings();
  if (!settings.apiKey || !settings.baseUrl) {
    throw new Error("未配置大模型 API Key，请点击右上角「设置」进行配置。");
  }
  const model = resolveModel(settings, params.tier);
  const isReasoningModel = /^(o[134]|deepseek-reasoner)/i.test(model);

  const makeRequest = async (includeUsage: boolean) => {
    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: params.system },
        { role: "user", content: params.user },
      ],
      stream: true,
      max_tokens: params.maxTokens ?? 4096,
    };
    if (!isReasoningModel) {
      body.temperature = params.temperature ?? 0.3;
    }
    if (includeUsage) {
      body.stream_options = { include_usage: true };
    }
    return fetch(chatEndpoint(settings.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify(body),
    });
  };

  let res = await makeRequest(true);
  if (!res.ok && res.status === 400) {
    // Some OpenAI-compatible gateways reject stream_options
    res = await makeRequest(false);
  }
  if (!res.ok || !res.body) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`LLM 流式请求失败 (${res.status}): ${errBody.slice(0, 300)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullContent = "";
  let usage: TokenUsage = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string; reasoning_content?: string } }>;
            usage?: {
              prompt_tokens?: number;
              completion_tokens?: number;
              total_tokens?: number;
            };
          };
          const deltaText = parsed.choices?.[0]?.delta?.content;
          if (deltaText) {
            fullContent += deltaText;
            yield { type: "delta", text: deltaText };
          }
          if (parsed.usage) {
            usage = {
              promptTokens: parsed.usage.prompt_tokens ?? usage.promptTokens,
              completionTokens:
                parsed.usage.completion_tokens ?? usage.completionTokens,
              totalTokens: parsed.usage.total_tokens ?? usage.totalTokens,
            };
          }
        } catch {
          // ignore malformed SSE fragment
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  // Approximate tokens if provider omitted stream usage
  if (usage.totalTokens === 0 && fullContent.length > 0) {
    const estIn = Math.ceil((params.system.length + params.user.length) / 3);
    const estOut = Math.ceil(fullContent.length / 2);
    usage = {
      promptTokens: estIn,
      completionTokens: estOut,
      totalTokens: estIn + estOut,
    };
  }

  logLlmUsage({
    taskType: params.taskType,
    provider: settings.provider,
    model,
    usage,
  });

  yield {
    type: "done",
    content: fullContent,
    usage,
    provider: settings.provider,
    model,
  };
}

export async function testLlmConnection(override?: {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}): Promise<{ ok: boolean; latencyMs: number; model: string; message: string }> {
  const settings = getEffectiveSettings();
  const baseUrl = (override?.baseUrl || settings.baseUrl).replace(/\/+$/, "");
  const apiKey = (override?.apiKey || settings.apiKey).trim();
  const model = (override?.model || settings.fastModel || settings.smartModel).trim();

  if (!baseUrl || !apiKey || !model) {
    return {
      ok: false,
      latencyMs: 0,
      model,
      message: "请完整填写 Base URL、API Key 与模型名称",
    };
  }

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(chatEndpoint(baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with OK only." }],
        max_tokens: 16,
      }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return {
        ok: false,
        latencyMs,
        model,
        message: `HTTP ${res.status}: ${txt.slice(0, 200)}`,
      };
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = (json.choices?.[0]?.message?.content || "").trim();
    return {
      ok: true,
      latencyMs,
      model,
      message: `连接成功（${latencyMs}ms），响应：${reply || "OK"}`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      model,
      message: err instanceof Error ? err.message : "连接失败",
    };
  } finally {
    clearTimeout(timer);
  }
}
