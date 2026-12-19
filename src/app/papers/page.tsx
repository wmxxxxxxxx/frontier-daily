"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  LineChart,
  Line,
  CartesianGrid,
} from "recharts";
import {
  Sparkles,
  ExternalLink,
  Search,
  ChevronDown,
  ChevronUp,
  Code2,
  BookOpen,
} from "lucide-react";
import { useUi } from "@/components/UiContext";
import { formatCompactNumber } from "@/lib/utils";

interface TrendItem {
  conceptKey: string;
  label: string;
  labelZh: string;
  paperCount: number;
  totalPapers: number;
  penetrationPct: number;
  prevPenetrationPct: number;
  deltaPct: number;
  monthlySeries: Array<{ month: string; pct: number; count: number; total: number }>;
  samplePapers: Array<{ title: string; venue: string; publishedAt: string; url: string }>;
}

interface PaperItem {
  id: string;
  arxivId: string | null;
  title: string;
  titleZh: string | null;
  abstract: string;
  authors: string[];
  venue: string | null;
  publishedAt: string;
  upvotes: number;
  githubRepo: string | null;
  githubStars: number;
  communityMentions: number;
  heatScore: number;
  tags: string[];
  url: string;
  cachedModes: string[];
}

export default function PapersPage() {
  const { openAnalysis, refreshTick, darkMode } = useUi();

  // Trend Radar State
  const [trendWin, setTrendWin] = useState<"30d" | "90d" | "365d" | "venues">("365d");
  const [trends, setTrends] = useState<TrendItem[]>([]);
  const [trendTotal, setTrendTotal] = useState(0);
  const [selectedConcept, setSelectedConcept] = useState<string>("");

  // Hot Papers State
  const [paperWin, setPaperWin] = useState<"1d" | "7d" | "30d">("7d");
  const [tag, setTag] = useState("");
  const [search, setSearch] = useState("");
  const [papers, setPapers] = useState<PaperItem[]>([]);
  const [availableTags, setAvailableTags] = useState<Array<{ tag: string; count: number }>>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loadingPapers, setLoadingPapers] = useState(true);

  const loadTrends = useCallback(async () => {
    try {
      const res = await fetch(`/api/papers/trends?window=${trendWin}`);
      const d = await res.json();
      const items = (d.items || []) as TrendItem[];
      setTrends(items);
      setTrendTotal(d.totalPapers || 0);
      if (items.length > 0 && !items.some((i) => i.conceptKey === selectedConcept)) {
        setSelectedConcept(items[0].conceptKey);
      }
    } catch {}
  }, [trendWin, selectedConcept]);

  const loadPapers = useCallback(async () => {
    setLoadingPapers(true);
    try {
      const qs = new URLSearchParams({
        window: paperWin,
        tag,
        q: search.trim(),
      });
      const res = await fetch(`/api/papers?${qs.toString()}`);
      const d = await res.json();
      setPapers(d.items || []);
      setAvailableTags(d.availableTags || []);
    } catch {} finally {
      setLoadingPapers(false);
    }
  }, [paperWin, tag, search]);

  useEffect(() => {
    loadTrends();
  }, [loadTrends, refreshTick]);

  useEffect(() => {
    loadPapers();
  }, [loadPapers, refreshTick]);

  const top10Trends = trends.slice(0, 10).map((t) => ({
    ...t,
    shortName: t.labelZh.split(" / ")[0],
  }));
  const activeTrend = trends.find((t) => t.conceptKey === selectedConcept) || trends[0];
  const axisColor = darkMode ? "#9ca3af" : "#4b5563";
  const gridColor = darkMode ? "#26303d" : "#e5e7eb";
  const accentColor = darkMode ? "#60a5fa" : "#2563eb";
  const mutedBar = darkMode ? "#334155" : "#cbd5e1";

  return (
    <div className="space-y-8">
      {/* Upper Section: CS/AI Keyword Trend Radar */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">
              计算机 / AI 论文关键词趋势雷达
            </h1>
            <p className="mt-1 text-xs text-ink-muted">
              统计核心技术概念在样本论文中的渗透率（包含该概念的论文占比），帮你一眼看清过去一年大家都在研究什么。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-1">
            {(
              [
                { id: "30d", label: "近 30 天" },
                { id: "90d", label: "近 90 天" },
                { id: "365d", label: "近 1 年" },
                { id: "venues", label: "顶会顶刊精选" },
              ] as const
            ).map((w) => (
              <button
                key={w.id}
                onClick={() => setTrendWin(w.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  trendWin === w.id
                    ? "bg-accent text-white"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left: Penetration Bar Chart */}
          <div className="rounded-xl border border-border bg-surface p-5 lg:col-span-7">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="font-semibold text-ink">Top 10 关键词渗透率（%）</span>
              <span className="tabular-nums text-ink-subtle">样本池 {trendTotal} 篇 CS/AI 论文</span>
            </div>
            {top10Trends.length === 0 ? (
              <div className="flex h-72 items-center justify-center text-xs text-ink-subtle">
                暂无趋势数据，请点击右上角「更新数据」。
              </div>
            ) : (
              <div className="h-[320px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={top10Trends}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                  >
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11, fill: axisColor }}
                      unit="%"
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortName"
                      width={92}
                      tick={{ fontSize: 12, fill: axisColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(val: number) => [`${val}%`, "论文渗透率"]}
                      contentStyle={{
                        backgroundColor: darkMode ? "#151b23" : "#ffffff",
                        borderColor: gridColor,
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey="penetrationPct"
                      radius={[0, 4, 4, 0]}
                      barSize={18}
                      onClick={(d) => {
                        if (d?.conceptKey) setSelectedConcept(String(d.conceptKey));
                      }}
                      className="cursor-pointer"
                    >
                      {top10Trends.map((entry) => (
                        <Cell
                          key={entry.conceptKey}
                          fill={
                            entry.conceptKey === activeTrend?.conceptKey
                              ? accentColor
                              : mutedBar
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <p className="mt-2 text-[11px] text-ink-subtle">
              点击任意柱条可切换右侧的月度演变曲线与代表论文。
            </p>
          </div>

          {/* Right: Selected Concept Trend Detail */}
          <div className="flex flex-col rounded-xl border border-border bg-surface p-5 lg:col-span-5">
            {!activeTrend ? (
              <div className="flex flex-1 items-center justify-center text-xs text-ink-subtle">
                选择左侧关键词查看趋势详情
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-ink">{activeTrend.labelZh}</div>
                    <div className="text-[11px] text-ink-subtle">{activeTrend.label}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-2xl font-semibold tabular-nums text-accent">
                      {activeTrend.penetrationPct.toFixed(1)}%
                    </div>
                    <div
                      className={`font-mono text-[11px] tabular-nums ${
                        activeTrend.deltaPct > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : activeTrend.deltaPct < 0
                            ? "text-red-500"
                            : "text-ink-subtle"
                      }`}
                    >
                      {activeTrend.deltaPct > 0 ? `+${activeTrend.deltaPct.toFixed(1)}%` : `${activeTrend.deltaPct.toFixed(1)}%`} 环比 · {activeTrend.paperCount}/{activeTrend.totalPapers} 篇
                    </div>
                  </div>
                </div>

                <div className="mt-4 h-36 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activeTrend.monthlySeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 10, fill: axisColor }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        unit="%"
                        width={36}
                        tick={{ fontSize: 10, fill: axisColor }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(val: number) => [`${val}%`, "月度占比"]}
                        contentStyle={{
                          backgroundColor: darkMode ? "#151b23" : "#ffffff",
                          borderColor: gridColor,
                          borderRadius: 8,
                          fontSize: 11,
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="pct"
                        stroke={accentColor}
                        strokeWidth={2}
                        dot={{ r: 2.5 }}
                        activeDot={{ r: 4 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-4 flex-1 border-t border-border pt-3">
                  <div className="mb-2 text-[11px] font-semibold text-ink-subtle">
                    近期代表论文
                  </div>
                  <div className="space-y-2">
                    {activeTrend.samplePapers.slice(0, 4).map((sp, i) => (
                      <a
                        key={i}
                        href={sp.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block rounded-md px-2 py-1.5 transition hover:bg-surface-subtle"
                      >
                        <div className="line-clamp-1 text-xs font-medium text-ink group-hover:text-accent">
                          {sp.title}
                        </div>
                        <div className="text-[10px] text-ink-subtle">
                          {sp.venue} · {sp.publishedAt}
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Lower Section: Hot Papers List with One-Click AI Read */}
      <section className="space-y-4 border-t border-border pt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-ink">近期高热度论文榜</h2>
            <p className="mt-1 text-xs text-ink-muted">
              融合 HF Daily Papers 社区点赞、关联代码库 Star 与讨论提及综合排序；点击「AI 翻译与精读」流式生成中文摘要译文与四段式拆解（结果自动缓存）。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-border bg-surface p-0.5">
              {(
                [
                  { id: "1d", label: "今日" },
                  { id: "7d", label: "近 7 天" },
                  { id: "30d", label: "近 30 天" },
                ] as const
              ).map((w) => (
                <button
                  key={w.id}
                  onClick={() => setPaperWin(w.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    paperWin === w.id
                      ? "bg-accent text-white"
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
                placeholder="搜标题 / 摘要..."
                className="w-44 rounded-md border border-border bg-surface py-1.5 pl-8 pr-2.5 text-xs text-ink outline-none focus:border-accent"
              />
            </div>
          </div>
        </div>

        {/* Tag Pills */}
        {availableTags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setTag("")}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                tag === ""
                  ? "bg-ink text-surface"
                  : "bg-surface text-ink-muted ring-1 ring-border hover:text-ink"
              }`}
            >
              全部领域
            </button>
            {availableTags.map((t) => (
              <button
                key={t.tag}
                onClick={() => setTag(tag === t.tag ? "" : t.tag)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  tag === t.tag
                    ? "bg-accent text-white"
                    : "bg-surface text-ink-muted ring-1 ring-border hover:text-ink"
                }`}
              >
                {t.tag} ({t.count})
              </button>
            ))}
          </div>
        )}

        <div className="space-y-3">
          {loadingPapers && papers.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface py-10 text-center text-xs text-ink-subtle">
              加载论文中...
            </div>
          ) : papers.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface py-10 text-center text-xs text-ink-subtle">
              当前筛选条件下暂无论文，可切换至「近 30 天」或清空搜索。
            </div>
          ) : (
            papers.map((p, idx) => {
              const isExpanded = expandedId === p.id;
              const hasCached = p.cachedModes.length > 0;
              return (
                <article
                  key={p.id}
                  className="rounded-xl border border-border bg-surface p-4 transition hover:border-ink-subtle/50 sm:p-5"
                >
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-subtle">
                        <span className="font-mono font-semibold tabular-nums text-accent">
                          #{idx + 1}
                        </span>
                        <span className="rounded bg-surface-subtle px-1.5 py-0.5 tabular-nums">
                          {p.publishedAt.slice(0, 10)}
                        </span>
                        <span className="tabular-nums font-medium text-ink">
                          ▲ {p.upvotes}
                        </span>
                        {p.githubStars > 0 && (
                          <span className="tabular-nums">
                            ★ {formatCompactNumber(p.githubStars)}
                          </span>
                        )}
                        {p.communityMentions > 0 && (
                          <span className="tabular-nums">💬 {p.communityMentions}</span>
                        )}
                        {p.tags.map((tg) => (
                          <span
                            key={tg}
                            className="rounded-full bg-accent-soft px-2 py-0.5 font-medium text-accent"
                          >
                            {tg}
                          </span>
                        ))}
                      </div>

                      <h3 className="text-base font-semibold leading-snug text-ink">
                        {p.titleZh || p.title}
                      </h3>
                      {p.titleZh && (
                        <p className="mt-0.5 text-xs text-ink-subtle">{p.title}</p>
                      )}
                      {p.authors.length > 0 && (
                        <p className="mt-1.5 line-clamp-1 text-[11px] text-ink-subtle">
                          {p.authors.join(", ")}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        onClick={() =>
                          openAnalysis({
                            targetType: "paper",
                            targetId: p.id,
                            title: p.titleZh || p.title,
                            subtitle: p.title,
                            externalUrl: p.url,
                            externalLabel: "arXiv",
                            mode: "abstract",
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white transition hover:bg-accent-hover"
                      >
                        {hasCached && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                        )}
                        <Sparkles className="h-3.5 w-3.5" />
                        {hasCached ? "查看精读" : "AI 翻译与精读"}
                      </button>
                      <button
                        onClick={() =>
                          openAnalysis({
                            targetType: "paper",
                            targetId: p.id,
                            title: p.titleZh || p.title,
                            subtitle: p.title,
                            externalUrl: p.url,
                            externalLabel: "arXiv",
                            mode: "fulltext",
                          })
                        }
                        title="拉取 arXiv HTML 全文做更深入的方法与实验核验"
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted transition hover:text-ink"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        全文
                      </button>
                    </div>
                  </div>

                  {/* Abstract Toggle & Links */}
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border/60 pt-2.5 text-xs">
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : p.id)}
                      className="inline-flex items-center gap-1 text-ink-muted hover:text-ink"
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      {isExpanded ? "收起英文摘要" : "预览英文摘要"}
                    </button>
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-ink-muted hover:text-accent"
                    >
                      arXiv 原文 <ExternalLink className="h-3 w-3" />
                    </a>
                    {p.githubRepo && (
                      <a
                        href={p.githubRepo}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-ink-muted hover:text-accent"
                      >
                        <Code2 className="h-3.5 w-3.5" />
                        关联代码 <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  {isExpanded && (
                    <p className="mt-3 rounded-lg bg-surface-subtle/60 p-3 text-xs leading-relaxed text-ink-muted">
                      {p.abstract}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
