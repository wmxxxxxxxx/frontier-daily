"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  X,
  ExternalLink,
  RefreshCw,
  Sparkles,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { useUi } from "./UiContext";

interface StreamMeta {
  cached?: boolean;
  provider?: string;
  model?: string;
  promptTokens?: number;
  completionTokens?: number;
  createdAt?: string;
  note?: string;
}

export function AnalysisDrawer() {
  const { analysisRequest, closeAnalysis, openSettings, triggerRefresh } = useUi();
  const [content, setContent] = useState("");
  const [thinkingChars, setThinkingChars] = useState(0);
  const [status, setStatus] = useState<"idle" | "loading" | "streaming" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [meta, setMeta] = useState<StreamMeta | null>(null);
  const [activeMode, setActiveMode] = useState<"abstract" | "fulltext" | "repo_deep" | "discussion">("abstract");
  const abortRef = useRef<AbortController | null>(null);

  const runStream = useCallback(
    async (
      req: NonNullable<typeof analysisRequest>,
      mode: "abstract" | "fulltext" | "repo_deep" | "discussion",
      force: boolean
    ) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setActiveMode(mode);
      setContent("");
      setThinkingChars(0);
      setErrorMsg("");
      setMeta(null);
      setStatus("loading");

      let endpoint = "";
      let body: Record<string, unknown> = { force };
      if (req.targetType === "paper") {
        endpoint = `/api/analyze/paper/${encodeURIComponent(req.targetId)}`;
        body = { mode: mode === "fulltext" ? "fulltext" : "abstract", force };
      } else if (req.targetType === "repo") {
        const parts = req.targetId.split("/").map(encodeURIComponent).join("/");
        endpoint = `/api/analyze/repo/${parts}`;
      } else {
        endpoint = `/api/analyze/community/${encodeURIComponent(req.targetId)}`;
      }

      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });

        if (!res.ok || !res.body) {
          const errText = await res.text().catch(() => "");
          throw new Error(errText || `HTTP ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let eventName = "message";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() ?? "";

          for (const block of blocks) {
            const lines = block.split("\n");
            eventName = "message";
            let dataStr = "";
            for (const line of lines) {
              if (line.startsWith("event:")) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                dataStr += line.slice(5).trim();
              }
            }
            if (!dataStr) continue;
            try {
              const payload = JSON.parse(dataStr);
              if (eventName === "meta") {
                setMeta((prev) => ({ ...prev, ...payload }));
                setStatus("streaming");
              } else if (eventName === "thinking" && typeof payload.chars === "number") {
                setThinkingChars(payload.chars);
                setStatus("streaming");
              } else if (eventName === "delta" && payload.text) {
                setThinkingChars(0);
                setContent((prev) => prev + payload.text);
                setStatus("streaming");
              } else if (eventName === "done") {
                setMeta((prev) => ({ ...prev, ...payload }));
                setStatus("done");
                triggerRefresh();
              } else if (eventName === "error") {
                setErrorMsg(payload.message || "AI 解析失败");
                setStatus("error");
              }
            } catch {}
          }
        }

        setStatus((prev) => (prev === "error" ? "error" : "done"));
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setErrorMsg(err instanceof Error ? err.message : "请求失败");
        setStatus("error");
      }
    },
    [triggerRefresh]
  );

  useEffect(() => {
    if (!analysisRequest) {
      abortRef.current?.abort();
      return;
    }
    const defaultMode =
      analysisRequest.mode ||
      (analysisRequest.targetType === "paper"
        ? "abstract"
        : analysisRequest.targetType === "repo"
          ? "repo_deep"
          : "discussion");
    runStream(analysisRequest, defaultMode, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [analysisRequest, runStream]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && analysisRequest) closeAnalysis();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [analysisRequest, closeAnalysis]);

  if (!analysisRequest) return null;

  const typeLabel =
    analysisRequest.targetType === "paper"
      ? "论文精读"
      : analysisRequest.targetType === "repo"
        ? "GitHub 项目解析"
        : "社区讨论总结";

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[1px] transition-opacity"
        onClick={closeAnalysis}
      />
      <aside className="relative z-10 flex h-full w-full max-w-[600px] flex-col border-l border-border bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
                <Sparkles className="h-3 w-3" />
                {typeLabel}
              </span>
              {meta?.cached && status === "done" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  已缓存 · 秒开
                </span>
              )}
              {(status === "loading" || status === "streaming") && (
                <span className="inline-flex items-center gap-1 text-xs text-ink-subtle">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {status === "loading"
                    ? "正在准备上下文..."
                    : !content && thinkingChars > 0
                      ? `深度思考中（${thinkingChars} 字）...`
                      : "正在流式生成..."}
                </span>
              )}
            </div>
            <h2 className="text-base font-semibold leading-snug text-ink">
              {analysisRequest.title}
            </h2>
            {analysisRequest.subtitle && (
              <p className="mt-1 truncate text-xs text-ink-subtle">
                {analysisRequest.subtitle}
              </p>
            )}
          </div>
          <button
            onClick={closeAnalysis}
            className="rounded-md p-1.5 text-ink-subtle transition hover:bg-surface-subtle hover:text-ink"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/50 px-6 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            {analysisRequest.targetType === "paper" && (
              <>
                <button
                  onClick={() => runStream(analysisRequest, "abstract", false)}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    activeMode === "abstract"
                      ? "bg-surface text-accent shadow-sm ring-1 ring-border"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  摘要精读
                </button>
                <button
                  onClick={() => runStream(analysisRequest, "fulltext", false)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                    activeMode === "fulltext"
                      ? "bg-surface text-accent shadow-sm ring-1 ring-border"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <BookOpen className="h-3 w-3" />
                  全文深度精读
                </button>
              </>
            )}
            {meta?.note && (
              <span className="text-ink-subtle">{meta.note}</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => runStream(analysisRequest, activeMode, true)}
              disabled={status === "loading" || status === "streaming"}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 font-medium text-ink-muted transition hover:text-ink disabled:opacity-50"
            >
              <RefreshCw className="h-3 w-3" />
              重新生成
            </button>
            {analysisRequest.externalUrl && (
              <a
                href={analysisRequest.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 font-medium text-ink-muted transition hover:text-accent"
              >
                {analysisRequest.externalLabel || "打开原文"}
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {status === "error" ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm">
              <div className="flex items-center gap-2 font-medium text-red-600 dark:text-red-400">
                <AlertCircle className="h-4 w-4" />
                无法生成 AI 解析
              </div>
              <p className="mt-2 whitespace-pre-wrap text-xs text-ink-muted">
                {errorMsg}
              </p>
              <div className="mt-3 flex items-center gap-2">
                {errorMsg.includes("API Key") && (
                  <button
                    onClick={() => {
                      closeAnalysis();
                      openSettings();
                    }}
                    className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover"
                  >
                    去设置 API Key
                  </button>
                )}
                <button
                  onClick={() => runStream(analysisRequest, activeMode, true)}
                  className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink"
                >
                  重试
                </button>
              </div>
            </div>
          ) : !content && (status === "loading" || status === "streaming") ? (
            <div className="space-y-3 py-4">
              {thinkingChars > 0 && (
                <div className="mb-4 flex items-center gap-2 rounded-lg border border-accent/20 bg-accent-soft px-3 py-2 text-xs text-accent">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>模型正在深度思考中（已思考 {thinkingChars} 字），完成后将立即输出正文...</span>
                </div>
              )}
              <div className="h-4 w-1/3 animate-pulse rounded bg-surface-subtle" />
              <div className="h-3 w-full animate-pulse rounded bg-surface-subtle" />
              <div className="h-3 w-11/12 animate-pulse rounded bg-surface-subtle" />
              <div className="h-3 w-4/5 animate-pulse rounded bg-surface-subtle" />
              <div className="mt-6 h-4 w-1/4 animate-pulse rounded bg-surface-subtle" />
              <div className="h-3 w-full animate-pulse rounded bg-surface-subtle" />
              <div className="h-3 w-5/6 animate-pulse rounded bg-surface-subtle" />
            </div>
          ) : (
            <article className="prose-brief">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  table: ({ children }) => (
                    <div className="prose-table-wrap">
                      <table>{children}</table>
                    </div>
                  ),
                }}
              >
                {content}
              </ReactMarkdown>
              {status === "streaming" && (
                <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-accent align-middle" />
              )}
            </article>
          )}
        </div>

        {/* Footer metadata */}
        {meta?.model && (
          <div className="flex items-center justify-between border-t border-border bg-surface-subtle/40 px-6 py-2.5 text-[11px] text-ink-subtle">
            <span>
              模型：{meta.provider ? `${meta.provider} / ` : ""}
              <code className="font-mono">{meta.model}</code>
            </span>
            <span className="tabular-nums">
              {meta.promptTokens || meta.completionTokens
                ? `消耗 ${meta.promptTokens ?? 0} in / ${meta.completionTokens ?? 0} out tokens`
                : ""}
            </span>
          </div>
        )}
      </aside>
    </div>
  );
}
