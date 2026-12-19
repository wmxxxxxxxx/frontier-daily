"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  ExternalLink,
  MessageSquare,
  Search,
  Sparkles,
  Flame,
  Layers,
  X,
  AlertCircle,
  Settings2,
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
  debatePoints: string[];
  isChineseSource: boolean;
  hasAnalysis: boolean;
}

interface ClusterItem {
  id: number;
  topicZh: string;
  summaryZh: string;
  sources: string[];
  debatePoints: string[];
  isCrossPlatform: boolean;
  postIds: string[];
  postCount: number;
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
  const { openAnalysis, openSettings, refreshTick } = useUi();
  const [source, setSource] = useState("all");
  const [windowKey, setWindowKey] = useState<"24h" | "7d">("7d");
  const [search, setSearch] = useState("");
  const [activeClusterId, setActiveClusterId] = useState<number | null>(null);
  const [items, setItems] = useState<CommunityItem[]>([]);
  const [clusters, setClusters] = useState<ClusterItem[]>([]);
  const [sourceCounts, setSourceCounts] = useState<Record<string, number>>({});
  const [sourceStatus, setSourceStatus] = useState<
    Record<string, { ok: boolean; message: string | null }>
  >({});
  const [loading, setLoading] = useState(true);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        source,
        window: windowKey,
        q: search.trim(),
      });
      const res = await fetch(`/api/community?${qs.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const d = await res.json();
      if (seq !== reqSeqRef.current) return;
      setItems(d.items || []);
      setClusters(d.clusters || []);
      setSourceCounts(d.sourceCounts || {});
      setSourceStatus(d.sourceStatus || {});
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [source, windowKey, search]);

  useEffect(() => {
    load();
    return () => {
      abortRef.current?.abort();
    };
  }, [load, refreshTick]);

  const activeCluster = clusters.find((c) => c.id === activeClusterId) ?? null;

  const displayedItems = activeCluster
    ? items.filter((p) => activeCluster.postIds.includes(p.id))
    : items;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">技术社区讨论热点</h1>
        <p className="mt-1 text-xs text-ink-muted">
          采用三层省 Token 漏斗：列表页仅批量翻译新帖英文标题，Top 5 焦点自动提炼核心观点，其余讨论可一键按需 AI 总结或直接跳转原帖查看。
        </p>
      </div>

      {/* Topic Clusters Strip */}
      {clusters.length > 0 && (() => {
        const isDense = clusters.length >= 5;
        const gridCls =
          clusters.length >= 5
            ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
            : clusters.length === 4
              ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              : clusters.length === 3
                ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
                : clusters.length === 2
                  ? "grid gap-3 sm:grid-cols-2"
                  : "grid gap-3";
        return (
          <section className={gridCls}>
            {clusters.map((c) => {
              const selected = activeCluster?.id === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => setActiveClusterId(selected ? null : c.id)}
                  className={`flex flex-col rounded-xl border text-left transition ${
                    isDense ? "p-3.5" : "p-4"
                  } ${
                    selected
                      ? "border-accent bg-accent-soft/40 ring-1 ring-accent"
                      : "border-border bg-surface hover:border-accent"
                  }`}
                >
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold">
                  <span
                    className={`inline-flex items-center gap-1 ${
                      c.isCrossPlatform
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-accent"
                    }`}
                  >
                    {c.isCrossPlatform ? (
                      <Layers className="h-3.5 w-3.5" />
                    ) : (
                      <Flame className="h-3.5 w-3.5" />
                    )}
                    {c.isCrossPlatform ? "跨平台热议" : "焦点话题"}
                  </span>
                  <span className="font-mono text-[10px] font-normal tabular-nums text-ink-subtle">
                    {c.postCount || c.postIds.length} 帖
                  </span>
                </div>
                <div className="mt-1.5 text-sm font-semibold text-ink">{c.topicZh}</div>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                  {c.summaryZh}
                </p>
                {c.debatePoints && c.debatePoints.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-border/60 pt-2 text-[11px] leading-snug text-ink-muted">
                    {c.debatePoints.slice(0, 2).map((pt, idx) => (
                      <li key={idx} className="line-clamp-1">
                        · {pt}
                      </li>
                    ))}
                  </ul>
                )}
                  <div className="mt-auto flex flex-wrap gap-1 pt-2.5">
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
              );
            })}
          </section>
        );
      })()}

      {activeCluster && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/30 bg-accent-soft/60 px-3.5 py-2 text-xs">
          <span className="text-ink">
            当前话题筛选：<span className="font-semibold text-accent">{activeCluster.topicZh}</span>（显示 {displayedItems.length} 条关联讨论）
          </span>
          <button
            onClick={() => setActiveClusterId(null)}
            className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-muted hover:text-ink"
          >
            <X className="h-3 w-3" />
            清除话题筛选
          </button>
        </div>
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
        {loading && displayedItems.length === 0 ? (
          <div className="py-12 text-center text-xs text-ink-subtle">加载讨论中...</div>
        ) : displayedItems.length === 0 && (source === "linuxdo" || source === "v2ex") && !sourceStatus[source]?.ok ? (
          <div className="p-8 text-center">
            <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <AlertCircle className="h-4.5 w-4.5" />
            </div>
            <div className="text-sm font-semibold text-ink">
              {SOURCE_META[source]?.label || source} 暂未拉取到帖子
            </div>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
              {sourceStatus[source]?.message ||
                "当前网络环境下直连受限。你可以配置授权 RSS/镜像地址或本地代理后重新同步。"}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={openSettings}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover"
              >
                <Settings2 className="h-3.5 w-3.5" />
                去设置配置接入
              </button>
              <a
                href={source === "linuxdo" ? "https://linux.do" : "https://www.v2ex.com"}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-accent"
              >
                直接访问 {SOURCE_META[source]?.label}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="py-12 text-center text-xs text-ink-subtle">
            {windowKey === "24h"
              ? "最近 24 小时暂无符合条件的社区热帖，可点击右上角「更新数据」或切换至「近 7 天」。"
              : "暂无符合条件的社区热帖，可切换至「近 7 天」或清空筛选。"}
          </div>
        ) : (
          displayedItems.map((p) => {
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
                    <div className="mt-1.5 rounded-md bg-surface-subtle/70 px-2.5 py-2 text-xs leading-relaxed text-ink-muted">
                      <div>
                        <span className="font-medium text-ink">核心看点：</span>
                        {p.takeawayZh}
                      </div>
                      {p.debatePoints && p.debatePoints.length > 0 && (
                        <ul className="mt-1 space-y-0.5 border-t border-border/50 pt-1 text-[11px] text-ink-muted">
                          {p.debatePoints.slice(0, 3).map((pt, idx) => (
                            <li key={idx}>· {pt}</li>
                          ))}
                        </ul>
                      )}
                    </div>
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
                    {p.hasAnalysis ? "查看总结" : "AI 总结"}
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
