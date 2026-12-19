import { getDb, schema } from "@/db";
import { and, eq } from "drizzle-orm";
import { streamChatCompletion } from "@/lib/llm/client";

export interface CachedAnalysisRow {
  provider: string;
  model: string;
  contentMarkdown: string;
  promptTokens: number;
  completionTokens: number;
  createdAt: string;
}

interface SseEvent {
  event: string;
  data: unknown;
}

interface InFlightAnalysisJob {
  key: string;
  text: string;
  thinkingChars: number;
  note?: string;
  done: boolean;
  error?: string;
  finalMeta?: {
    provider: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    createdAt: string;
  };
  listeners: Set<(evt: SseEvent) => void>;
}

type SseGlobal = typeof globalThis & {
  __frontierInFlightAnalyses?: Map<string, InFlightAnalysisJob>;
};
const globalForSse = globalThis as SseGlobal;

function getInFlightMap(): Map<string, InFlightAnalysisJob> {
  if (!globalForSse.__frontierInFlightAnalyses) {
    globalForSse.__frontierInFlightAnalyses = new Map();
  }
  return globalForSse.__frontierInFlightAnalyses;
}

function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-store, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};

export function getCachedAnalysis(params: {
  targetType: "paper" | "repo" | "community";
  targetId: string;
  mode: "abstract" | "fulltext" | "repo_deep" | "discussion";
  promptVersion?: string;
}): CachedAnalysisRow | null {
  const db = getDb();
  const row = db
    .select()
    .from(schema.aiAnalyses)
    .where(
      and(
        eq(schema.aiAnalyses.targetType, params.targetType),
        eq(schema.aiAnalyses.targetId, params.targetId),
        eq(schema.aiAnalyses.mode, params.mode),
        eq(schema.aiAnalyses.promptVersion, params.promptVersion || "v1")
      )
    )
    .get();
  if (!row) return null;
  return {
    provider: row.provider,
    model: row.model,
    contentMarkdown: row.contentMarkdown,
    promptTokens: row.promptTokens,
    completionTokens: row.completionTokens,
    createdAt: row.createdAt,
  };
}

export function saveCachedAnalysis(params: {
  targetType: "paper" | "repo" | "community";
  targetId: string;
  mode: "abstract" | "fulltext" | "repo_deep" | "discussion";
  promptVersion?: string;
  provider: string;
  model: string;
  contentMarkdown: string;
  promptTokens: number;
  completionTokens: number;
}) {
  const db = getDb();
  const now = new Date().toISOString();
  const pv = params.promptVersion || "v1";
  db.insert(schema.aiAnalyses)
    .values({
      targetType: params.targetType,
      targetId: params.targetId,
      mode: params.mode,
      promptVersion: pv,
      provider: params.provider,
      model: params.model,
      contentMarkdown: params.contentMarkdown,
      promptTokens: params.promptTokens,
      completionTokens: params.completionTokens,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: [
        schema.aiAnalyses.targetType,
        schema.aiAnalyses.targetId,
        schema.aiAnalyses.mode,
        schema.aiAnalyses.promptVersion,
      ],
      set: {
        provider: params.provider,
        model: params.model,
        contentMarkdown: params.contentMarkdown,
        promptTokens: params.promptTokens,
        completionTokens: params.completionTokens,
        createdAt: now,
      },
    })
    .run();
}

function broadcast(job: InFlightAnalysisJob, evt: SseEvent) {
  for (const listener of Array.from(job.listeners)) {
    try {
      listener(evt);
    } catch {
      job.listeners.delete(listener);
    }
  }
}

function attachClientToJob(job: InFlightAnalysisJob): Response {
  const encoder = new TextEncoder();
  let detach: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const closeSafe = () => {
        if (closed) return;
        closed = true;
        if (detach) {
          detach();
          detach = null;
        }
        try {
          controller.close();
        } catch {}
      };

      const sendRaw = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(formatSse(event, data)));
        } catch {
          closeSafe();
        }
      };

      const listener = (evt: SseEvent) => {
        sendRaw(evt.event, evt.data);
        if (evt.event === "done" || evt.event === "error") {
          closeSafe();
        }
      };

      detach = () => {
        job.listeners.delete(listener);
      };

      // Replay accumulated state so reopening mid-stream resumes seamlessly
      sendRaw("meta", { cached: false, note: job.note });
      if (!job.text && job.thinkingChars > 0) {
        sendRaw("thinking", { chars: job.thinkingChars });
      }
      if (job.text) {
        sendRaw("delta", { text: job.text });
      }

      if (job.done) {
        if (job.error) {
          sendRaw("error", { message: job.error });
        } else if (job.finalMeta) {
          sendRaw("done", { cached: false, ...job.finalMeta });
        }
        closeSafe();
        return;
      }

      job.listeners.add(listener);
    },
    cancel() {
      // Client disconnected — detach listener ONLY; background LLM job MUST keep running & save cache!
      if (detach) {
        detach();
        detach = null;
      }
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}

export function createAnalysisSseResponse(params: {
  targetType: "paper" | "repo" | "community";
  targetId: string;
  mode: "abstract" | "fulltext" | "repo_deep" | "discussion";
  promptVersion?: string;
  force?: boolean;
  metaNote?: string;
  maxTokens?: number;
  buildPrompt: () => Promise<{
    system: string;
    user: string;
    taskType: string;
    extraNote?: string;
  }>;
}): Response {
  const promptVersion = params.promptVersion || "v1";
  const jobKey = `${params.targetType}:${params.targetId}:${params.mode}:${promptVersion}`;

  // 1. Instant single-shot response from persistent SQLite cache
  if (!params.force) {
    const cached = getCachedAnalysis({
      targetType: params.targetType,
      targetId: params.targetId,
      mode: params.mode,
      promptVersion,
    });
    if (cached) {
      const body =
        formatSse("meta", {
          cached: true,
          provider: cached.provider,
          model: cached.model,
          createdAt: cached.createdAt,
          promptTokens: cached.promptTokens,
          completionTokens: cached.completionTokens,
          note: params.metaNote,
        }) +
        formatSse("delta", { text: cached.contentMarkdown }) +
        formatSse("done", {
          cached: true,
          provider: cached.provider,
          model: cached.model,
          promptTokens: cached.promptTokens,
          completionTokens: cached.completionTokens,
        });
      return new Response(body, { headers: SSE_HEADERS });
    }
  }

  // 2. Deduplicate concurrent or reopened mid-flight requests (never bill twice!)
  const inFlight = getInFlightMap();
  if (!params.force) {
    const existing = inFlight.get(jobKey);
    if (existing && !existing.done) {
      return attachClientToJob(existing);
    }
  }

  // 3. Start decoupled background generation that ALWAYS finishes & persists to SQLite
  const job: InFlightAnalysisJob = {
    key: jobKey,
    text: "",
    thinkingChars: 0,
    note: params.metaNote,
    done: false,
    listeners: new Set(),
  };
  inFlight.set(jobKey, job);

  (async () => {
    try {
      const prompt = await params.buildPrompt();
      job.note = prompt.extraNote || params.metaNote;
      broadcast(job, {
        event: "meta",
        data: { cached: false, note: job.note },
      });

      for await (const chunk of streamChatCompletion({
        tier: "smart",
        system: prompt.system,
        user: prompt.user,
        taskType: prompt.taskType,
        maxTokens: params.maxTokens ?? 4096,
      })) {
        if (chunk.type === "thinking") {
          job.thinkingChars = chunk.chars;
          broadcast(job, { event: "thinking", data: { chars: chunk.chars } });
        } else if (chunk.type === "delta") {
          job.text += chunk.text;
          broadcast(job, { event: "delta", data: { text: chunk.text } });
        } else if (chunk.type === "done") {
          const finalContent = chunk.content || job.text;
          const createdAt = new Date().toISOString();
          if (finalContent.trim().length > 0) {
            saveCachedAnalysis({
              targetType: params.targetType,
              targetId: params.targetId,
              mode: params.mode,
              promptVersion,
              provider: chunk.provider,
              model: chunk.model,
              contentMarkdown: finalContent,
              promptTokens: chunk.usage.promptTokens,
              completionTokens: chunk.usage.completionTokens,
            });
          }
          job.finalMeta = {
            provider: chunk.provider,
            model: chunk.model,
            promptTokens: chunk.usage.promptTokens,
            completionTokens: chunk.usage.completionTokens,
            createdAt,
          };
          job.done = true;
          broadcast(job, {
            event: "done",
            data: { cached: false, ...job.finalMeta },
          });
        }
      }

      if (!job.done) {
        job.done = true;
        broadcast(job, { event: "done", data: { cached: false, ...job.finalMeta } });
      }
    } catch (err) {
      job.error = err instanceof Error ? err.message : "AI 解析失败";
      job.done = true;
      broadcast(job, { event: "error", data: { message: job.error } });
    } finally {
      if (inFlight.get(jobKey) === job) {
        inFlight.delete(jobKey);
      }
    }
  })();

  return attachClientToJob(job);
}
