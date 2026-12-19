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

export function createAnalysisSseResponse(params: {
  targetType: "paper" | "repo" | "community";
  targetId: string;
  mode: "abstract" | "fulltext" | "repo_deep" | "discussion";
  force?: boolean;
  metaNote?: string;
  buildPrompt: () => Promise<{ system: string; user: string; taskType: string; extraNote?: string }>;
}): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        if (!params.force) {
          const cached = getCachedAnalysis({
            targetType: params.targetType,
            targetId: params.targetId,
            mode: params.mode,
          });
          if (cached) {
            send("meta", {
              cached: true,
              provider: cached.provider,
              model: cached.model,
              createdAt: cached.createdAt,
              promptTokens: cached.promptTokens,
              completionTokens: cached.completionTokens,
              note: params.metaNote,
            });
            send("delta", { text: cached.contentMarkdown });
            send("done", {
              cached: true,
              provider: cached.provider,
              model: cached.model,
              promptTokens: cached.promptTokens,
              completionTokens: cached.completionTokens,
            });
            return;
          }
        }

        const prompt = await params.buildPrompt();
        send("meta", {
          cached: false,
          note: prompt.extraNote || params.metaNote,
        });

        for await (const chunk of streamChatCompletion({
          tier: "smart",
          system: prompt.system,
          user: prompt.user,
          taskType: prompt.taskType,
          maxTokens: 4096,
        })) {
          if (chunk.type === "thinking") {
            send("thinking", { chars: chunk.chars });
          } else if (chunk.type === "delta") {
            send("delta", { text: chunk.text });
          } else if (chunk.type === "done") {
            if (chunk.content.trim().length > 0) {
              saveCachedAnalysis({
                targetType: params.targetType,
                targetId: params.targetId,
                mode: params.mode,
                provider: chunk.provider,
                model: chunk.model,
                contentMarkdown: chunk.content,
                promptTokens: chunk.usage.promptTokens,
                completionTokens: chunk.usage.completionTokens,
              });
            }
            send("done", {
              cached: false,
              provider: chunk.provider,
              model: chunk.model,
              promptTokens: chunk.usage.promptTokens,
              completionTokens: chunk.usage.completionTokens,
              createdAt: new Date().toISOString(),
            });
          }
        }
      } catch (err) {
        send("error", {
          message: err instanceof Error ? err.message : "AI 解析失败",
        });
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
