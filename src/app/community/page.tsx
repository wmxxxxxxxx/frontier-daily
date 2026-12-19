"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  ExternalLink,
  MessageSquare,
  Search,
  Sparkles,
  Flame,
} from "lucide-react";
import { useUi } from "@/components/UiContext";
import { formatRelativeDate } from "@/lib/utils";

interface CommunityItem {
  id: string;
  source: string;
  externalId: string;
  title: string;
  titleZh: string | null;
  url: string;
  discussionUrl: string;
  author: string;
  nodeOrTag: string;
  score: number;
  commentsCount: number;
  publishedAt: string;
  tags: string[];
  clusterTopic: string | null;
  takeawayZh: string | null;
  isChineseSource: boolean;
  hasAnalysis: boolean;
}

interface ClusterItem {
  id: number;
  topicZh: string;
  summaryZh: string;
  sources: string[];
  postIds: string[];
  totalHeat: number;
}

const SOURCE_META: Record<string, { label: string; cls: string }> = {
  hn: {
    label: "Hacker News",
    cls: "bg-orange-500/10 text-orange-700 dark:text-orange-400",
  },
  lobsters: {
    label: "Lobste.rs",
    cls: "bg-rose-500/10 text-rose-700 dark:text-rose-400",
  },
  v2ex: {
    label: "V2EX",
    cls: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  },
  linuxdo: {
    label: "Linux.do",
    cls: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  },
};

export default function CommunityPage() {
  const { openAnalysis, refreshTick } = useUi();
  const [source, setSource] = useState("all");
  const [windowKey, setWindowKey] = useState<"24h" | "7d">("7d");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<CommunityItem[]>([]);
  const [clusters, setClusters] = useState<ClusterItem[]>([]);
  const [sourceCounts, setSourceCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        source,
        window: windowKey,
        q: search.trim(),
      });
      const res = await fetch(`/api/community?${qs.toString()}`);
      const d = await res.json();
      setItems(d.items || []);
      setClusters(d.clusters || []);
      setSourceCounts(d.sourceCounts || {});
    } catch {} finally {
      setLoading(false);
    }
  }, [source, windowKey, search]);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">技术社区讨论热点</h1>
        <p className="mt-1 text-xs text-ink-muted">
          采用三层省 Token 漏斗：列表页仅批量翻译新帖英文标题，Top 5 焦点自动提炼核心观点，其余讨论可一键按需 AI 总结或直接跳转原帖查看。
        </p>
      </div>

      {/* Topic Clusters Strip */}
      {clusters.length > 0 && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {clusters.map((c) => (
            <button
              key={c.id}
              onClick={() => setSearch(c.topicZh)}
              className="rounded-xl border border-border bg-surface p-4 text-left transition hover:border-accent"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-accent">
                <Flame className="h-3.5 w-3.5" />
                <span>焦点话题</span>
              </div>
              <div className="mt-1 text-sm font-semibold text-ink">{c.topicZh}</div>
              <p className="mt-1 line-clamp-2 text-xs text-ink-muted">{c.summaryZh}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {c.sources.map((s) => (
                  <span
                    key={s}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      SOURCE_META[s]?.cls || "bg-surface-subtle text-ink-subtle"
                    }`}
                  >
                    {SOURCE_META[s]?.label || s}
                  </span>
                ))}
              </div>
            </button>
          ))}
        </section>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "all", label: "全部" },
            { id: "hn", label: "Hacker News" },
            { id: "lobsters", label: "Lobste.rs" },
            { id: "v2ex", label: "V2EX" },
            { id: "linuxdo", label: "Linux.do" },
          ].map((s) => {
            const count = sourceCounts[s.id] ?? 0;
            const active = source === s.id;
            return (
              <button
                key={s.id}
                onClick={() => setSource(s.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-accent text-white"
                    : "bg-surface-subtle/70 text-ink-muted hover:text-ink"
                }`}
              >
                {s.label}
                {count > 0 && <span className="ml-1 opacity-75">({count})</span>}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-border bg-canvas p-0.5">
            {(
              [
                { id: "24h", label: "24 小时" },
                { id: "7d", label: "近 7 天" },
              ] as const
            ).map((w) => (
              <button
                key={w.id}
                onClick={() => setWindowKey(w.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  windowKey === w.id
                    ? "bg-surface text-accent shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="筛选话题或标题..."
              className="w-40 rounded-md border border-border bg-canvas py-1.5 pl-8 pr-2.5 text-xs text-ink outline-none focus:border-accent"
            />
          </div>
        </div>
      </div>

      {/* Discussion Feed */}
      <div className="divide-y divide-border rounded-xl border border-border bg-surface">
        {loading && items.length === 0 ? (
          <div className="py-12 text-center text-xs text-ink-subtle">加载讨论中...</div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center text-xs text-ink-subtle">
            暂无符合条件的社区热帖，可切换至「近 7 天」或清空筛选。
          </div>
        ) : (
          items.map((p) => {
            const sm = SOURCE_META[p.source] || {
              label: p.source,
              cls: "bg-surface-subtle text-ink-muted",
            };
            const hasDistinctArticle = p.url && p.url !== p.discussionUrl;
            return (
              <article
                key={p.id}
                className="flex flex-col justify-between gap-3 px-4 py-3.5 transition hover:bg-surface-subtle/35 sm:flex-row sm:items-center sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-subtle">
                    <span className={`rounded px-1.5 py-0.5 font-medium ${sm.cls}`}>
                      {sm.label}
                    </span>
                    {p.nodeOrTag && p.nodeOrTag !== sm.label && (
                      <span>{p.nodeOrTag}</span>
                    )}
                    <span className="tabular-nums font-medium text-ink">▲ {p.score}</span>
                    <span className="inline-flex items-center gap-0.5 tabular-nums">
                      <MessageSquare className="h-3 w-3" />
                      {p.commentsCount}
                    </span>
                    <span>{formatRelativeDate(p.publishedAt)}</span>
                    {p.tags.map((t) => (
                      <span
                        key={t}
                        className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] text-ink-muted"
                      >
                        {t}
                      </span>
                    ))}
                  </div>

                  <a
                    href={p.discussionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-[15px] font-medium leading-snug text-ink hover:text-accent"
                  >
                    {p.titleZh || p.title}
                  </a>

                  {!p.isChineseSource && p.titleZh && p.titleZh !== p.title && (
                    <p className="mt-0.5 text-xs text-ink-subtle">{p.title}</p>
                  )}

                  {p.takeawayZh && (
                    <p className="mt-1.5 rounded-md bg-surface-subtle/70 px-2.5 py-1.5 text-xs leading-relaxed text-ink-muted">
                      <span className="font-medium text-ink">核心看点：</span>
                      {p.takeawayZh}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    onClick={() =>
                      openAnalysis({
                        targetType: "community",
                        targetId: p.id,
                        title: p.titleZh || p.title,
                        subtitle: `${sm.label} · ${p.commentsCount} 条评论`,
                        externalUrl: p.discussionUrl,
                        externalLabel: "原帖讨论",
                        mode: "discussion",
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted transition hover:border-accent hover:text-accent"
                  >
                    {p.hasAnalysis && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    )}
                    <Sparkles className="h-3 w-3" />
                    AI 总结
                  </button>

                  {hasDistinctArticle && (
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted transition hover:text-accent"
                    >
                      原文
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}

                  <a
                    href={p.discussionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-2.5 py-1.5 text-xs font-medium text-ink transition hover:bg-accent hover:text-white"
                  >
                    原帖讨论
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
