import { getDb, schema } from "@/db";
import { getEffectiveSettings, type EffectiveSettings } from "./config";
import type { ProviderId, ReasoningEffort } from "./presets";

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

function resolveEffort(
  settings: EffectiveSettings,
  tier: ModelTier
): ReasoningEffort {
  return tier === "smart" ? settings.smartEffort : settings.fastEffort;
}

function applyEffortParams(
  body: Record<string, unknown>,
  provider: ProviderId,
  effort: ReasoningEffort
) {
  if (!effort || effort === "default") return;
  if (provider === "qwen") {
    if (effort === "none") {
      body.enable_thinking = false;
    } else {
      body.enable_thinking = true;
      body.reasoning_effort =
        effort === "xhigh" || effort === "max"
          ? "high"
          : effort === "minimal"
            ? "low"
            : effort;
    }
    return;
  }
  if (provider === "deepseek") {
    const mapped =
      effort === "minimal"
        ? "low"
        : effort === "medium" || effort === "xhigh"
          ? "high"
          : effort;
    body.reasoning_effort = mapped;
    return;
  }
  // gemini, openai, custom
  body.reasoning_effort = effort;
}

function isEffortRejectedError(status: number, errText: string): boolean {
  if (status !== 400) return false;
  return /reasoning_effort|enable_thinking|\bthinking\b|\beffort\b/i.test(errText);
}

function chatEndpoint(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, "");
  if (clean.endsWith("/chat/completions")) return clean;
  return `${clean}/chat/completions`;
}

export function modelsEndpoint(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  return `${clean}/models`;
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
  const effort = resolveEffort(settings, params.tier);
  const messages: ChatMessage[] = [
    { role: "system", content: params.system },
    { role: "user", content: params.user },
  ];

  const isReasoningModel = /^(o[134]|deepseek-reasoner)/i.test(model);
  const isHighEffort = effort === "high" || effort === "xhigh" || effort === "max";
  const buildBody = (withEffort: boolean) => {
    const body: Record<string, unknown> = {
      model,
      messages,
      max_tokens: isHighEffort
        ? Math.max(params.maxTokens ?? 2048, 8192)
        : (params.maxTokens ?? 2048),
    };
    if (!isReasoningModel) {
      body.temperature = params.temperature ?? 0.2;
    }
    if (params.jsonMode && !isReasoningModel && settings.provider !== "qwen") {
      body.response_format = { type: "json_object" };
    }
    if (withEffort) {
      applyEffortParams(body, settings.provider, effort);
    }
    return body;
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    let res = await fetch(chatEndpoint(settings.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify(buildBody(true)),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      if (effort !== "default" && isEffortRejectedError(res.status, errBody)) {
        res = await fetch(chatEndpoint(settings.baseUrl), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${settings.apiKey}`,
          },
          body: JSON.stringify(buildBody(false)),
          signal: controller.signal,
        });
        if (!res.ok) {
          const retryErr = await res.text().catch(() => "");
          throw new Error(`LLM 请求失败 (${res.status}): ${retryErr.slice(0, 300)}`);
        }
      } else {
        throw new Error(`LLM 请求失败 (${res.status}): ${errBody.slice(0, 300)}`);
      }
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
  | { type: "thinking"; chars: number }
  | { type: "delta"; text: string }
  | { type: "done"; content: string; usage: TokenUsage; provider: string; model: string }
> {
  const settings = getEffectiveSettings();
  if (!settings.apiKey || !settings.baseUrl) {
    throw new Error("未配置大模型 API Key，请点击右上角「设置」进行配置。");
  }
  const model = resolveModel(settings, params.tier);
  const effort = resolveEffort(settings, params.tier);
  const isReasoningModel = /^(o[134]|deepseek-reasoner)/i.test(model);
  const isHighEffort = effort === "high" || effort === "xhigh" || effort === "max";

  const makeRequest = async (includeUsage: boolean, withEffort: boolean) => {
    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: params.system },
        { role: "user", content: params.user },
      ],
      stream: true,
      max_tokens: isHighEffort
        ? Math.max(params.maxTokens ?? 4096, 8192)
        : (params.maxTokens ?? 4096),
    };
    if (!isReasoningModel) {
      body.temperature = params.temperature ?? 0.3;
    }
    if (includeUsage) {
      body.stream_options = { include_usage: true };
    }
    if (withEffort) {
      applyEffortParams(body, settings.provider, effort);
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

  let res = await makeRequest(true, true);
  if (!res.ok && res.status === 400) {
    const firstErr = await res.text().catch(() => "");
    if (effort !== "default" && isEffortRejectedError(res.status, firstErr)) {
      res = await makeRequest(true, false);
    } else {
      // Some OpenAI-compatible gateways reject stream_options
      res = await makeRequest(false, true);
      if (!res.ok && res.status === 400 && effort !== "default") {
        const secondErr = await res.text().catch(() => "");
        if (isEffortRejectedError(res.status, secondErr)) {
          res = await makeRequest(false, false);
        } else {
          throw new Error(`LLM 流式请求失败 (${res.status}): ${secondErr.slice(0, 300)}`);
        }
      }
    }
  }
  if (!res.ok || !res.body) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`LLM 流式请求失败 (${res.status}): ${errBody.slice(0, 300)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullContent = "";
  let reasoningChars = 0;
  let lastReportedReasoning = 0;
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
          const reasoningDelta = parsed.choices?.[0]?.delta?.reasoning_content;
          if (reasoningDelta) {
            reasoningChars += reasoningDelta.length;
            if (reasoningChars - lastReportedReasoning >= 80) {
              lastReportedReasoning = reasoningChars;
              yield { type: "thinking", chars: reasoningChars };
            }
          }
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
  provider?: ProviderId;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  effort?: ReasoningEffort;
}): Promise<{ ok: boolean; latencyMs: number; model: string; message: string }> {
  const settings = getEffectiveSettings();
  const provider = override?.provider || settings.provider;
  const baseUrl = (override?.baseUrl || settings.baseUrl).replace(/\/+$/, "");
  const apiKey = (override?.apiKey || settings.apiKey).trim();
  const model = (override?.model || settings.fastModel || settings.smartModel).trim();
  const effort: ReasoningEffort = override?.effort || settings.fastEffort;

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
    const body: Record<string, unknown> = {
      model,
      messages: [{ role: "user", content: "Reply with OK only." }],
      max_tokens:
        effort === "high" || effort === "xhigh" || effort === "max" ? 512 : 64,
    };
    applyEffortParams(body, provider, effort);

    const res = await fetch(chatEndpoint(baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      const effortHint =
        effort !== "default" && isEffortRejectedError(res.status, txt)
          ? `（该模型可能不支持 effort="${effort}"，请调整思考深度后重试）`
          : "";
      return {
        ok: false,
        latencyMs,
        model,
        message: `HTTP ${res.status}${effortHint}: ${txt.slice(0, 200)}`,
      };
    }
    const json = (await res.json()) as {
      model?: string;
      system_fingerprint?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = (json.choices?.[0]?.message?.content || "").trim();
    const resolvedModel = json.model || model;
    const fpNote = json.system_fingerprint ? ` · fp:${json.system_fingerprint}` : "";
    const effortNote = effort !== "default" ? `，effort=${effort}` : "";
    return {
      ok: true,
      latencyMs,
      model: resolvedModel,
      message: `连接成功（${latencyMs}ms${effortNote}），实际返回模型：${resolvedModel}${fpNote}，响应：${reply || "OK"}`,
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
