"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Sparkles,
  Trophy,
  BookText,
  TrendingUp,
  MessageSquare,
  ExternalLink,
  AlertTriangle,
  Calendar,
  RefreshCw,
} from "lucide-react";
import { useUi } from "@/components/UiContext";
import { formatCompactNumber, LANGUAGE_COLORS, TRACK_META } from "@/lib/utils";

interface TopModelItem {
  modelName: string;
  organization: string;
  score: number;
  rank: number;
  rankDelta: number | null;
  isOpenSource: number;
  track?: string;
}

interface BriefingData {
  llmConfigured: boolean;
  availableDates: string[];
  briefing: {
    briefingDate: string;
    headlineZh: string;
    highlights: Array<{ category: string; title: string; detail: string }>;
    stats: {
      breakoutsCount?: number;
      papersCount?: number;
      reposCount?: number;
      communityCount?: number;
    };
    generatedByLlm: boolean;
    updatedAt: string;
  } | null;
  breakouts: Array<{
    id: number;
    modelName: string;
    track: string;
    rank: number;
    score: number;
    headlineZh: string;
  }>;
  topModels: TopModelItem[];
  topModelsTrack?: "aa_intelligence" | "swe_bench" | "coding" | "agent" | "text";
  topAaModels?: TopModelItem[];
  topCodingModels?: {
    swe_bench: TopModelItem[];
    coding: TopModelItem[];
    agent: TopModelItem[];
  };
  topPapers: Array<{
    id: string;
    title: string;
    titleZh: string | null;
    upvotes: number;
    githubStars: number;
    url: string;
    tags: string[];
    hasAnalysis: boolean;
  }>;
  topRepos: Array<{
    repoId: string;
    rank: number;
    starsDelta: number;
    totalStars: number;
    description: string;
    descriptionZh: string | null;
    language: string | null;
    url: string;
    hasAnalysis: boolean;
  }>;
  communityPosts: Array<{
    id: string;
    source: string;
    title: string;
    titleZh: string | null;
    score: number;
    commentsCount: number;
    url: string;
    discussionUrl: string;
    takeawayZh: string | null;
  }>;
  horizonItems?: Array<{
    id: number;
    itemId: string;
    profileId: string;
    profileNameZh: string;
    sourceLabel: string;
    titleZh: string;
    summaryZh: string;
    score: number;
    url: string;
    discussionUrl: string;
  }>;
  horizonMeta?: {
    digestDate: string;
    modelLabel: string;
  } | null;
  topTrends: Array<{
    conceptKey: string;
    label: string;
    labelZh: string;
    penetrationPct: number;
    deltaPct: number;
  }>;
}

const CAT_BADGE: Record<string, { label: string; cls: string }> = {
  model: { label: "模型", cls: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400" },
  paper: { label: "论文", cls: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  github: { label: "开源", cls: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  community: { label: "热议", cls: "bg-amber-500/10 text-amber-700 dark:text-amber-400" },
};

const SRC_LABEL: Record<string, string> = {
  hn: "HN",
  lobsters: "Lobsters",
  v2ex: "V2EX",
  linuxdo: "Linux.do",
};

export default function BriefingPage() {
  const { openAnalysis, refreshTick, triggerRefresh } = useUi();
  const [data, setData] = useState<BriefingData | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [modelTab, setModelTab] = useState<
    "aa_intelligence" | "coding" | "swe_bench" | "agent"
  >("aa_intelligence");
  const [card4Tab, setCard4Tab] = useState<"horizon" | "community">("horizon");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncingEmpty, setSyncingEmpty] = useState(false);

  const load = useCallback(async (date?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = date ? `?date=${encodeURIComponent(date)}` : "";
      const res = await fetch(`/api/briefing${qs}`, { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`接口异常 (HTTP ${res.status})`);
      }
      const json = (await res.json()) as BriefingData;
      setData(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "加载晨报失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(selectedDate || undefined);
  }, [load, selectedDate, refreshTick]);

  const triggerInitialSync = async () => {
    setSyncingEmpty(true);
    try {
      await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "all" }),
      });
      triggerRefresh();
    } finally {
      setSyncingEmpty(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-xl border border-border bg-surface" />
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-64 animate-pulse rounded-xl border border-border bg-surface" />
          ))}
        </div>
      </div>
    );
  }

  if (errorMsg && !data) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-red-500/30 bg-red-500/5 p-8 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-red-500/10 text-red-600 dark:text-red-400">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h1 className="text-lg font-semibold text-ink">加载今日晨报失败</h1>
        <p className="mt-2 text-sm text-ink-muted">{errorMsg}</p>
        <p className="mt-1 text-xs text-ink-subtle">
          数据库文件可能暂时异常或后端服务正在重启，请稍后重试。
        </p>
        <button
          onClick={() => load(selectedDate || undefined)}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2 text-sm font-medium text-white transition hover:bg-accent-hover"
        >
          <RefreshCw className="h-4 w-4" />
          重新加载
        </button>
      </div>
    );
  }

  const isEmpty =
    !data ||
    (data.topModels.length === 0 &&
      data.topPapers.length === 0 &&
      data.topRepos.length === 0 &&
      data.communityPosts.length === 0);

  if (isEmpty) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-border bg-surface p-10 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent">
          <RefreshCw className={`h-5 w-5 ${syncingEmpty ? "animate-spin" : ""}`} />
        </div>
        <h1 className="text-lg font-semibold text-ink">欢迎使用 Frontier Daily</h1>
        <p className="mt-2 text-sm text-ink-muted">
          当前数据库尚无数据。点击下方按钮，立即从 LMArena、SWE-bench、Hugging Face Papers、OpenAlex、GitHub 与技术社区拉取今日真实前沿情报。
        </p>
        <button
          onClick={triggerInitialSync}
          disabled={syncingEmpty}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:bg-accent-hover disabled:opacity-60"
        >
          {syncingEmpty ? "正在抓取全维度真实数据..." : "立即抓取今日情报"}
        </button>
      </div>
    );
  }

  const MODEL_TAB_DEFS: Array<{
    id: "aa_intelligence" | "coding" | "swe_bench" | "agent";
    label: string;
    metricLabel: string;
    models: TopModelItem[];
  }> = [
    {
      id: "aa_intelligence",
      label: "Artificial Analysis",
      metricLabel: "Intelligence Index",
      models: data.topAaModels || [],
    },
    {
      id: "coding",
      label: "WebDev",
      metricLabel: "LMArena ELO",
      models: data.topCodingModels?.coding || [],
    },
    {
      id: "swe_bench",
      label: "SWE-bench",
      metricLabel: "真实代码库修复率 %",
      models: data.topCodingModels?.swe_bench || [],
    },
    {
      id: "agent",
      label: "Agent",
      metricLabel: "LMArena ELO",
      models: data.topCodingModels?.agent || [],
    },
  ];

  const availableModelTabs = MODEL_TAB_DEFS.filter((tab) => tab.models.length > 0);

  const activeModelTab = availableModelTabs.some((t) => t.id === modelTab)
    ? modelTab
    : availableModelTabs[0]?.id;

  const activeModelTabMeta = activeModelTab
    ? MODEL_TAB_DEFS.find((t) => t.id === activeModelTab)
    : undefined;

  const displayedModels =
    activeModelTabMeta && activeModelTabMeta.models.length > 0
      ? activeModelTabMeta.models
      : data.topModels;

  const isPercent = activeModelTab === "swe_bench";
  const isAaIndex = activeModelTab === "aa_intelligence";

  const featuredBreakout =
    (activeModelTab && data.breakouts.find((b) => b.track === activeModelTab)) ??
    data.breakouts.find(
      (b) =>
        b.track === "aa_intelligence" ||
        b.track === "coding" ||
        b.track === "swe_bench" ||
        b.track === "agent"
    ) ??
    data.breakouts[0];

  const modelsLinkHref =
    activeModelTab === "aa_intelligence"
      ? "/models?tab=aa_intelligence"
      : activeModelTab
        ? `/models?tab=coding_group&sub=${activeModelTab}`
        : data.topModelsTrack === "text"
          ? "/models?tab=text"
          : "/models?tab=aa_intelligence";

  return (
    <div className="space-y-6">
      {/* Header + Executive Digest */}
      <section className="rounded-xl border border-border bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="mb-2 flex items-center gap-2 text-xs text-ink-subtle">
              <span className="font-medium text-accent">今日 5 分钟晨报</span>
              <span>·</span>
              <span>{data.briefing?.briefingDate || "最新"}</span>
              {data.briefing?.generatedByLlm && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                  <Sparkles className="h-2.5 w-2.5" />
                  AI 主编提炼
                </span>
              )}
            </div>
            <h1 className="text-xl font-semibold leading-snug tracking-tight text-ink sm:text-2xl">
              {data.briefing?.headlineZh || "前沿计算机与 AI 每日情报汇总"}
            </h1>
          </div>

          {data.availableDates.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-md border border-border bg-surface-subtle/50 px-2.5 py-1.5 text-xs">
              <Calendar className="h-3.5 w-3.5 text-ink-subtle" />
              <select
                value={selectedDate || data.briefing?.briefingDate || ""}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-ink outline-none"
              >
                {data.availableDates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Highlights bullets */}
        {data.briefing?.highlights && data.briefing.highlights.length > 0 && (
          <div className="mt-5 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
            {data.briefing.highlights.map((h, i) => {
              const badge = CAT_BADGE[h.category] || CAT_BADGE.paper;
              return (
                <div key={i} className="flex items-start gap-2.5">
                  <span
                    className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-ink">{h.title}</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                      {h.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Compact KPI row */}
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-4">
          <Link href="/models" className="group rounded-lg bg-surface-subtle/60 px-3.5 py-2.5 transition hover:bg-surface-subtle">
            <div className="text-[11px] text-ink-subtle">模型领跑预警</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-ink group-hover:text-accent">
              {data.breakouts.length}
            </div>
          </Link>
          <Link href="/papers" className="group rounded-lg bg-surface-subtle/60 px-3.5 py-2.5 transition hover:bg-surface-subtle">
            <div className="text-[11px] text-ink-subtle">收录前沿论文</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-ink group-hover:text-accent">
              {data.briefing?.stats?.papersCount ?? data.topPapers.length}
            </div>
          </Link>
          <Link href="/github" className="group rounded-lg bg-surface-subtle/60 px-3.5 py-2.5 transition hover:bg-surface-subtle">
            <div className="text-[11px] text-ink-subtle">GitHub 飙升项目</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-ink group-hover:text-accent">
              {data.briefing?.stats?.reposCount ?? data.topRepos.length}
            </div>
          </Link>
          <Link href="/community" className="group rounded-lg bg-surface-subtle/60 px-3.5 py-2.5 transition hover:bg-surface-subtle">
            <div className="text-[11px] text-ink-subtle">社区高信噪热帖</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-ink group-hover:text-accent">
              {data.briefing?.stats?.communityCount ?? data.communityPosts.length}
            </div>
          </Link>
        </div>
      </section>

      {/* 2x2 Dimension Preview Grid */}
      <div className="grid gap-5 md:grid-cols-2">
        {/* Card 1: Models (Artificial Analysis / Coding & Agent) */}
        <section className="flex flex-col rounded-xl border border-border bg-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">
                {isAaIndex ? "Artificial Analysis Top 5" : "编程与 Agent Top 5"}
              </h2>
            </div>
            <Link
              href={modelsLinkHref}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              分赛道完整榜
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {availableModelTabs.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {availableModelTabs.map((tab) => {
                  const active = activeModelTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setModelTab(tab.id)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                        active
                          ? "bg-accent text-white"
                          : "bg-surface-subtle text-ink-muted hover:text-ink"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              {activeModelTabMeta && (
                <span className="text-[11px] text-ink-subtle">
                  {activeModelTabMeta.metricLabel}
                </span>
              )}
            </div>
          )}

          {featuredBreakout && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                [{TRACK_META[featuredBreakout.track]?.shortLabel || featuredBreakout.track}]{" "}
                {featuredBreakout.headlineZh}
              </span>
            </div>
          )}

          <div className="divide-y divide-border/70">
            {displayedModels.map((m) => (
              <div
                key={`${activeModelTab || data.topModelsTrack || "models"}-${m.rank}-${m.modelName}`}
                className="flex items-center justify-between gap-3 py-2.5 text-sm"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-5 font-mono text-xs font-semibold tabular-nums text-ink-subtle">
                    {m.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-medium text-ink">{m.modelName}</div>
                    <div className="text-[11px] text-ink-subtle">
                      {m.organization || "—"}
                      {m.isOpenSource === 1 && " · 开源"}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-ink">
                  {isPercent
                    ? `${m.score.toFixed(1)}%`
                    : isAaIndex
                      ? Number.isInteger(m.score)
                        ? m.score.toFixed(0)
                        : m.score.toFixed(1)
                      : m.score.toFixed(1)}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Card 2: Papers + Trend Strip */}
        <section className="flex flex-col rounded-xl border border-border bg-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookText className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">前沿高热论文 & 关键词趋势</h2>
            </div>
            <Link
              href="/papers"
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              论文雷达
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {data.topTrends.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {data.topTrends.slice(0, 4).map((t) => (
                <Link
                  key={t.conceptKey}
                  href="/papers"
                  className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-2 py-1 text-[11px] text-ink-muted transition hover:text-accent"
                >
                  <span>{t.label}</span>
                  <span className="font-mono font-semibold tabular-nums text-ink">
                    {t.penetrationPct.toFixed(0)}%
                  </span>
                </Link>
              ))}
            </div>
          )}

          <div className="divide-y divide-border/70">
            {data.topPapers.map((p) => (
              <div key={p.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="line-clamp-2 text-sm font-medium leading-snug text-ink">
                    {p.titleZh || p.title}
                  </div>
                  <div className="mt-1 flex items-center gap-2.5 text-[11px] tabular-nums text-ink-subtle">
                    <span>▲ {p.upvotes}</span>
                    {p.githubStars > 0 && <span>★ {formatCompactNumber(p.githubStars)}</span>}
                    {p.tags[0] && <span>{p.tags[0]}</span>}
                  </div>
                </div>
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
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface-subtle/60 px-2 py-1 text-[11px] font-medium text-ink-muted transition hover:border-accent hover:text-accent"
                >
                  {p.hasAnalysis && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                  <Sparkles className="h-3 w-3" />
                  {p.hasAnalysis ? "查看精读" : "精读"}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Card 3: GitHub Rising */}
        <section className="flex flex-col rounded-xl border border-border bg-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">近 1 周 GitHub 飙升项目</h2>
            </div>
            <Link
              href="/github"
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              切换 24h / 1 月
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="divide-y divide-border/70">
            {data.topRepos.map((r) => (
              <div key={r.repoId} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="truncate text-sm font-medium text-ink hover:text-accent"
                    >
                      {r.repoId}
                    </a>
                    {r.starsDelta > 0 && (
                      <span className="shrink-0 rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        +{formatCompactNumber(r.starsDelta)}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">
                    {r.descriptionZh || r.description || "暂无简介"}
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-ink-subtle">
                    {r.language && (
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: LANGUAGE_COLORS[r.language] || "#94a3b8" }}
                        />
                        {r.language}
                      </span>
                    )}
                    <span className="tabular-nums">★ {formatCompactNumber(r.totalStars)}</span>
                  </div>
                </div>
                <button
                  onClick={() =>
                    openAnalysis({
                      targetType: "repo",
                      targetId: r.repoId,
                      title: r.repoId,
                      subtitle: r.descriptionZh || r.description,
                      externalUrl: r.url,
                      externalLabel: "GitHub",
                      mode: "repo_deep",
                    })
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface-subtle/60 px-2 py-1 text-[11px] font-medium text-ink-muted transition hover:border-accent hover:text-accent"
                >
                  {r.hasAnalysis && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                  <Sparkles className="h-3 w-3" />
                  {r.hasAnalysis ? "查看解析" : "拆解"}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Card 4: Horizon Digest / Community Hotspots */}
        <section className="flex flex-col rounded-xl border border-border bg-surface p-5">
          {(() => {
            const hasHorizon = (data.horizonItems?.length ?? 0) > 0;
            const showHorizon = hasHorizon && card4Tab === "horizon";
            return (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-accent" />
                    <h2 className="text-sm font-semibold text-ink">
                      {showHorizon ? "Horizon 今日精选" : "技术社区高热讨论"}
                    </h2>
                    {hasHorizon && (
                      <div className="flex rounded-md border border-border bg-canvas p-0.5 text-[11px]">
                        <button
                          onClick={() => setCard4Tab("horizon")}
                          className={`rounded px-2 py-0.5 font-medium transition ${
                            showHorizon
                              ? "bg-surface text-accent shadow-sm"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          Horizon 精选
                        </button>
                        <button
                          onClick={() => setCard4Tab("community")}
                          className={`rounded px-2 py-0.5 font-medium transition ${
                            !showHorizon
                              ? "bg-surface text-accent shadow-sm"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          社区原帖
                        </button>
                      </div>
                    )}
                  </div>
                  <Link
                    href={showHorizon ? "/horizon" : "/community"}
                    className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                  >
                    {showHorizon ? "全部精选" : "全部热议"}
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>

                {showHorizon ? (
                  <div className="divide-y divide-border/70">
                    {(data.horizonItems || []).map((h) => (
                      <div key={h.id} className="flex items-start justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="line-clamp-2 text-sm font-medium leading-snug text-ink">
                            {h.titleZh}
                          </div>
                          {h.summaryZh && (
                            <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">{h.summaryZh}</p>
                          )}
                          <div className="mt-1 flex items-center gap-2 text-[11px] tabular-nums text-ink-subtle">
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              ★ {h.score.toFixed(1)}
                            </span>
                            <span>{h.profileNameZh}</span>
                            <span>· {h.sourceLabel}</span>
                          </div>
                        </div>
                        <a
                          href={h.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface-subtle/60 px-2 py-1 text-[11px] font-medium text-ink-muted transition hover:border-accent hover:text-accent"
                        >
                          原文
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="divide-y divide-border/70">
                    {data.communityPosts.map((p) => (
                      <div key={p.id} className="flex items-start justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="line-clamp-2 text-sm font-medium leading-snug text-ink">
                            {p.titleZh || p.title}
                          </div>
                          {p.takeawayZh && (
                            <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">{p.takeawayZh}</p>
                          )}
                          <div className="mt-1 flex items-center gap-2 text-[11px] tabular-nums text-ink-subtle">
                            <span className="font-medium uppercase">{SRC_LABEL[p.source] || p.source}</span>
                            <span>▲ {p.score}</span>
                            <span>💬 {p.commentsCount}</span>
                          </div>
                        </div>
                        <a
                          href={p.discussionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface-subtle/60 px-2 py-1 text-[11px] font-medium text-ink-muted transition hover:border-accent hover:text-accent"
                        >
                          原帖
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </>
            );
          })()}
        </section>
      </div>
    </div>
  );
}
