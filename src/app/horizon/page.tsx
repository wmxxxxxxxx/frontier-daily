"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wifi,
  X,
  XCircle,
} from "lucide-react";
import { useUi } from "@/components/UiContext";
import { formatRelativeDate } from "@/lib/utils";
import type {
  HorizonDomainPreset,
  HorizonEffortMode,
  HorizonModelMode,
  HorizonProfileId,
  HorizonSourceItem,
  HorizonSourceType,
  HorizonUserConfig,
} from "@/lib/horizon/config";
import type {
  HorizonBlock,
  HorizonReference,
  RecommendedSourceCandidate,
  SidecarSourceOutcome,
  SourceCheckResult,
} from "@/lib/horizon/collector";

interface HorizonItemView {
  id: number;
  itemId: string;
  digestDate: string;
  profileId: HorizonProfileId;
  profileNameZh: string;
  category: string;
  sourceType: string;
  sourceLabel: string;
  titleZh: string;
  titleOrig: string;
  url: string;
  discussionUrl: string;
  author: string;
  publishedAt: string;
  score: number;
  scoreReason: string;
  summaryZh: string;
  blocks: HorizonBlock[];
  references: HorizonReference[];
  tags: string[];
}

interface HorizonDigestMeta {
  digestDate: string;
  runId: string;
  modelMode: string;
  modelLabel: string;
  totalFetched: number;
  selectedCount: number;
  sourceReport: { status?: string; sources?: SidecarSourceOutcome[] };
  tokenUsage: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  status: string;
  updatedAt: string;
}

interface HorizonApiResponse {
  availableDates: string[];
  selectedDate: string | null;
  digest: HorizonDigestMeta | null;
  profileCounts: Record<string, number>;
  items: HorizonItemView[];
  config: HorizonUserConfig;
  domainPresets: HorizonDomainPreset[];
  profileMeta: Record<HorizonProfileId, { nameZh: string; badgeCls: string }>;
  llmConfigured: boolean;
  modelChoices: {
    provider: string;
    fastModel: string;
    smartModel: string;
    fastEffort: string;
    smartEffort: string;
  };
  sidecarHealth: { ok: boolean; version?: string; error?: string };
}

function scoreBadgeClass(score: number): string {
  if (score >= 8.0) return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30";
  if (score >= 7.0) return "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30";
  return "bg-surface-subtle text-ink-muted border-border";
}

export default function HorizonPage() {
  const { openSettings, refreshTick, triggerRefresh } = useUi();
  const [data, setData] = useState<HorizonApiResponse | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [profileFilter, setProfileFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  // Config drawer state
  const [configOpen, setConfigOpen] = useState(false);
  const [draft, setDraft] = useState<HorizonUserConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Free-form AI recommendation state
  const [interestInput, setInterestInput] = useState("");
  const [recommending, setRecommending] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendedSourceCandidate[]>([]);

  // Live source reachability check state (Seam 5 UI)
  const [checkingSources, setCheckingSources] = useState(false);
  const [checkMap, setCheckMap] = useState<Record<string, SourceCheckResult>>({});

  // Manual source form
  const [manualType, setManualType] = useState<HorizonSourceType>("rss");
  const [manualValue, setManualValue] = useState("");
  const [manualLabel, setManualLabel] = useState("");
  const [manualProfile, setManualProfile] = useState<HorizonProfileId>("tech-news");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (selectedDate) qs.set("date", selectedDate);
      if (profileFilter && profileFilter !== "all") qs.set("profile", profileFilter);
      const res = await fetch(`/api/horizon?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as HorizonApiResponse;
      setData(json);
      if (!draft) setDraft(json.config);
    } finally {
      setLoading(false);
    }
  }, [selectedDate, profileFilter]);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const openConfigPanel = () => {
    if (data?.config) setDraft(structuredClone(data.config));
    setSaveNotice(null);
    setRecError(null);
    setConfigOpen(true);
  };

  const handleRunHorizon = async () => {
    if (running) return;
    setRunning(true);
    setRunError(null);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "horizon" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setRunError(json.error || `生成失败 (HTTP ${res.status})`);
      } else {
        const hzResult = (json.results || []).find(
          (r: { source?: string }) => r.source === "horizon"
        );
        if (hzResult?.status === "error" && hzResult.errors?.length) {
          setRunError(hzResult.errors.join("；"));
        }
        setSelectedDate("");
        triggerRefresh();
        await load();
      }
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "网络请求失败");
    } finally {
      setRunning(false);
    }
  };

  const toggleDomain = (preset: HorizonDomainPreset) => {
    if (!draft) return;
    const isEnabled = draft.enabledDomains.includes(preset.id);
    const nextDomains = isEnabled
      ? draft.enabledDomains.filter((d) => d !== preset.id)
      : [...draft.enabledDomains, preset.id];

    const existingIds = new Set(draft.sources.map((s) => s.id));
    let nextSources = draft.sources.map((s) =>
      s.domainId === preset.id ? { ...s, enabled: !isEnabled } : s
    );
    if (!isEnabled) {
      for (const ps of preset.sources) {
        if (!existingIds.has(ps.id)) {
          nextSources = [...nextSources, { ...ps, enabled: true, config: { ...ps.config } }];
        }
      }
    }
    setDraft({ ...draft, enabledDomains: nextDomains, sources: nextSources });
  };

  const handleSaveConfig = async () => {
    if (!draft) return;
    setSaving(true);
    setSaveNotice(null);
    try {
      const res = await fetch("/api/horizon/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const json = await res.json();
      if (!res.ok) {
        setSaveNotice(`保存失败：${json.error || "参数无效"}`);
      } else {
        setDraft(json.config);
        setSaveNotice("已保存配置，下次点击「生成今日精选」生效");
        await load();
      }
    } catch {
      setSaveNotice("保存失败：请求异常");
    } finally {
      setSaving(false);
    }
  };

  const handleRecommend = async () => {
    if (!interestInput.trim() || recommending) return;
    setRecommending(true);
    setRecError(null);
    setRecommendations([]);
    try {
      const res = await fetch("/api/horizon/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interests: interestInput.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setRecError(json.error || "AI 推荐失败");
      } else {
        setRecommendations(json.sources || []);
      }
    } catch (err) {
      setRecError(err instanceof Error ? err.message : "请求超时");
    } finally {
      setRecommending(false);
    }
  };

  const addRecommendedSource = (cand: RecommendedSourceCandidate) => {
    if (!draft) return;
    if (draft.sources.some((s) => s.id === cand.id)) return;
    const item: HorizonSourceItem = {
      id: cand.id,
      type: cand.type,
      label: cand.label,
      enabled: true,
      profile: cand.profile,
      category: cand.category,
      config: cand.config,
    };
    setDraft({ ...draft, sources: [...draft.sources, item] });
  };

  const handleAddManualSource = () => {
    if (!draft || !manualValue.trim()) return;
    const val = manualValue.trim();
    const label = manualLabel.trim() || val.slice(0, 40);
    const id = `custom:${manualType}:${Date.now()}`;
    let config: Record<string, unknown> = {};
    if (manualType === "rss") config = { name: label, url: val };
    else if (manualType === "reddit") config = { subreddit: val.replace(/^r\//i, ""), sort: "hot", time_filter: "day", fetch_limit: 12, min_score: 20 };
    else if (manualType === "telegram") config = { channel: val.replace(/^@/, ""), fetch_limit: 15 };
    else if (manualType === "google_news") config = { query: val, language: "en", country: "US" };
    else config = { fetch_top_stories: 25, min_score: 100 };

    const category = manualProfile === "crypto" ? "crypto" : manualProfile === "finance-news" ? "finance" : "ai-cs";
    setDraft({
      ...draft,
      sources: [
        ...draft.sources,
        { id, type: manualType, label, enabled: true, profile: manualProfile, category, config },
      ],
    });
    setManualValue("");
    setManualLabel("");
  };

  const handleCheckAllSources = async () => {
    if (!draft || checkingSources) return;
    const enabled = draft.sources.filter((s) => s.enabled);
    if (enabled.length === 0) return;
    setCheckingSources(true);
    try {
      const res = await fetch("/api/horizon/check-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sources: enabled }),
      });
      const json = await res.json();
      if (res.ok && Array.isArray(json.results)) {
        const next: Record<string, SourceCheckResult> = {};
        for (const r of json.results as SourceCheckResult[]) {
          next[r.id] = r;
        }
        setCheckMap(next);
      }
    } finally {
      setCheckingSources(false);
    }
  };

  const digest = data?.digest ?? null;
  const sourceOutcomes = digest?.sourceReport?.sources || [];
  const failedOutcomes = sourceOutcomes.filter((s) => s.failures && s.failures.length > 0);
  const activeSourcesCount = data?.config.sources.filter((s) => s.enabled).length ?? 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-ink">Horizon 精选</h1>
            {data?.sidecarHealth && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  data.sidecarHealth.ok
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    data.sidecarHealth.ok ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {data.sidecarHealth.ok
                  ? `引擎就绪 v${data.sidecarHealth.version || "2.0"}`
                  : "Horizon 容器未连接"}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            多领域全网信号深度精编中文日报：自动评分筛选、跨源去重、历史前情串联与社区观点汇总。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={openConfigPanel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            配置与模型 ({activeSourcesCount} 源)
          </button>

          <button
            onClick={handleRunHorizon}
            disabled={running || !data?.sidecarHealth.ok || !data?.llmConfigured}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-accent-hover disabled:opacity-60"
          >
            {running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {running ? "正在精编中文日报（约 1-2 分钟）..." : "生成今日精选"}
          </button>
        </div>
      </div>

      {runError && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3 text-xs text-red-700 dark:text-red-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{runError}</div>
        </div>
      )}

      {/* Digest Filter & Metadata Bar */}
      {digest && (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "all", label: "全部领域" },
                ...Object.entries(data?.profileMeta || {}).map(([id, m]) => ({
                  id,
                  label: m.nameZh,
                })),
              ].map((tab) => {
                const count = data?.profileCounts?.[tab.id] ?? 0;
                if (tab.id !== "all" && count === 0) return null;
                const active = profileFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setProfileFilter(tab.id)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "bg-accent text-white"
                        : "bg-surface-subtle/70 text-ink-muted hover:text-ink"
                    }`}
                  >
                    {tab.label}
                    <span className="ml-1 opacity-75">({count})</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(data?.availableDates?.length ?? 0) > 0 && (
                <select
                  value={selectedDate || data?.selectedDate || ""}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="rounded-md border border-border bg-canvas px-2.5 py-1 text-xs font-medium text-ink outline-none focus:border-accent"
                >
                  {data?.availableDates.map((d) => (
                    <option key={d} value={d}>
                      {d} 日报
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border/70 pt-2.5 text-[11px] text-ink-muted">
            <span className="inline-flex items-center gap-1 font-medium text-ink">
              <Cpu className="h-3.5 w-3.5 text-accent" />
              生成模型：{digest.modelLabel || "未记录"}
            </span>
            <span>
              漏斗筛选：从 <strong className="text-ink">{digest.totalFetched}</strong> 条原始信号精选{" "}
              <strong className="text-ink">{digest.selectedCount}</strong> 条
            </span>
            {(digest.tokenUsage?.totalTokens ?? 0) > 0 && (
              <span className="tabular-nums">
                本次消耗：{(digest.tokenUsage.totalTokens || 0).toLocaleString()} tokens
              </span>
            )}
            {sourceOutcomes.length > 0 && (
              <span
                className={`inline-flex items-center gap-1 ${
                  failedOutcomes.length === 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                <Wifi className="h-3 w-3" />
                渠道状态：{sourceOutcomes.length - failedOutcomes.length}/{sourceOutcomes.length} 正常
              </span>
            )}
          </div>

          {failedOutcomes.length > 0 && (
            <details className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
              <summary className="cursor-pointer font-medium">
                部分外部源抓取异常（已自动跳过，不影响其余渠道生成，点击查看详情）
              </summary>
              <ul className="mt-1.5 space-y-1 pl-4 list-disc">
                {failedOutcomes.flatMap((o) =>
                  o.failures.map((f, idx) => (
                    <li key={`${o.source}-${idx}`}>
                      <strong>{o.source}</strong>: {f}
                    </li>
                  ))
                )}
              </ul>
            </details>
          )}
        </div>
      )}

      {/* Main Content */}
      {loading && !data ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl border border-border bg-surface" />
          ))}
        </div>
      ) : !data?.items?.length ? (
        <div className="rounded-xl border border-border bg-surface p-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent">
            <Radar className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-ink">
            {!data?.sidecarHealth.ok
              ? "Horizon 引擎容器尚未启动"
              : !data?.llmConfigured
                ? "请先配置大模型 API Key"
                : "今日尚未生成 Horizon 中文精选"}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
            {!data?.sidecarHealth.ok
              ? `未能连接到 Horizon Sidecar（${data?.sidecarHealth.error || "请通过 docker compose up -d 同时拉起 horizon 容器"}）。`
              : !data?.llmConfigured
                ? "Horizon 需要调用你在系统设置中配置的大模型进行评分与中文精编。"
                : `当前已默认启用「AI / 计算机 + Crypto / Web3」（共 ${activeSourcesCount} 个渠道），模型模式：${
                    data?.config.modelMode === "fast"
                      ? data.modelChoices.fastModel
                      : data?.config.modelMode === "smart"
                        ? data.modelChoices.smartModel
                        : `${data?.modelChoices.fastModel} → ${data?.modelChoices.smartModel}`
                  }。点击下方按钮即可开始首次精编。`}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {!data?.llmConfigured ? (
              <button
                onClick={openSettings}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-hover"
              >
                <Settings2 className="h-3.5 w-3.5" />
                去配置大模型
              </button>
            ) : (
              <>
                <button
                  onClick={handleRunHorizon}
                  disabled={running || !data?.sidecarHealth.ok}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-60"
                >
                  {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {running ? "正在精编中..." : "立即生成今日中文精选"}
                </button>
                <button
                  onClick={openConfigPanel}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-medium text-ink-muted hover:border-accent hover:text-accent"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  调整模型与领域源
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {data.items.map((item) => {
            const pMeta = data.profileMeta[item.profileId] || {
              nameZh: item.profileNameZh,
              badgeCls: "bg-surface-subtle text-ink-muted",
            };
            const detailBlocks = item.blocks.filter((b) => !b.primary);
            const hasDistinctDiscussion =
              item.discussionUrl && item.discussionUrl !== item.url;

            return (
              <article
                key={item.id}
                className="rounded-xl border border-border bg-surface p-5 transition hover:border-accent/40"
              >
                {/* Meta Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono font-semibold tabular-nums ${scoreBadgeClass(
                        item.score
                      )}`}
                    >
                      ★ {item.score.toFixed(1)} / 10
                    </span>
                    <span className={`rounded px-2 py-0.5 font-medium ${pMeta.badgeCls}`}>
                      {pMeta.nameZh}
                    </span>
                    <span className="font-medium text-ink-muted">{item.sourceLabel}</span>
                    {item.author && item.author !== item.sourceLabel && (
                      <span className="text-ink-subtle">· {item.author}</span>
                    )}
                    <span className="text-ink-subtle">· {formatRelativeDate(item.publishedAt)}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {hasDistinctDiscussion && (
                      <a
                        href={item.discussionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle/60 px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-accent hover:text-accent"
                      >
                        社区讨论
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-accent hover:text-white"
                    >
                      阅读原文
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                {/* Title */}
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2.5 block text-base font-semibold leading-snug text-ink hover:text-accent"
                >
                  {item.titleZh}
                </a>
                {item.titleOrig && item.titleOrig !== item.titleZh && (
                  <p className="mt-0.5 text-xs text-ink-subtle">{item.titleOrig}</p>
                )}

                {/* Primary Summary */}
                {item.summaryZh && (
                  <p className="mt-2.5 text-sm leading-relaxed text-ink">{item.summaryZh}</p>
                )}

                {/* Structured Analysis Blocks */}
                {detailBlocks.length > 0 && (
                  <div className="mt-3 space-y-2 rounded-lg border border-border/70 bg-canvas/70 p-3.5 text-xs leading-relaxed text-ink-muted">
                    {detailBlocks.map((blk) => (
                      <div key={blk.id}>
                        <span className="font-semibold text-ink">「{blk.title}」</span>{" "}
                        <span>{blk.content}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* References + Tags */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap gap-1.5">
                    {item.tags.map((t) => (
                      <span
                        key={t}
                        className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-ink-muted"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>

                  {item.references.length > 0 && (
                    <details className="text-[11px] text-ink-muted">
                      <summary className="cursor-pointer font-medium hover:text-accent">
                        参考链接 ({item.references.length})
                      </summary>
                      <ul className="mt-1.5 space-y-1 text-right">
                        {item.references.map((ref, idx) => (
                          <li key={idx}>
                            <a
                              href={ref.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-accent hover:underline"
                            >
                              {ref.title}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Config & Model Modal */}
      {configOpen && draft && data && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-ink">Horizon 模型与雷达源配置</h2>
                <p className="text-[11px] text-ink-muted">
                  复用系统已配置的 API Key（绝不明文写盘），可按需切换生成模型与任意关注领域。
                </p>
              </div>
              <button
                onClick={() => setConfigOpen(false)}
                className="rounded-md p-1 text-ink-muted hover:bg-surface-subtle hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {/* 1. Model Selection */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-ink">1. 选择生成模型</h3>
                  <button
                    onClick={openSettings}
                    className="text-[11px] text-accent hover:underline"
                  >
                    修改底层模型 / API Key →
                  </button>
                </div>

                <div className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      {
                        mode: "fast" as HorizonModelMode,
                        title: "轻量模型全流程",
                        model: data.modelChoices.fastModel || "未配置",
                        desc: "最快最省 Token",
                      },
                      {
                        mode: "hybrid" as HorizonModelMode,
                        title: "混搭模式（推荐）",
                        model: `${data.modelChoices.fastModel} → ${data.modelChoices.smartModel}`,
                        desc: "轻量初筛 + 精读撰写",
                      },
                      {
                        mode: "smart" as HorizonModelMode,
                        title: "精读模型全流程",
                        model: data.modelChoices.smartModel || "未配置",
                        desc: "全程旗舰模型，质量最高",
                      },
                    ]
                  ).map((opt) => {
                    const active = draft.modelMode === opt.mode;
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        onClick={() => setDraft({ ...draft, modelMode: opt.mode })}
                        className={`rounded-xl border p-3 text-left transition ${
                          active
                            ? "border-accent bg-accent-soft/50 ring-1 ring-accent"
                            : "border-border bg-canvas hover:border-ink-subtle"
                        }`}
                      >
                        <div className="text-xs font-semibold text-ink">{opt.title}</div>
                        <div className="mt-1 truncate font-mono text-[11px] text-accent">
                          {opt.model}
                        </div>
                        <div className="mt-0.5 text-[11px] text-ink-muted">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-ink-muted">
                  <label className="inline-flex items-center gap-1.5">
                    <span>思考深度：</span>
                    <select
                      value={draft.effortMode}
                      onChange={(e) =>
                        setDraft({ ...draft, effortMode: e.target.value as HorizonEffortMode })
                      }
                      className="rounded-md border border-border bg-canvas px-2 py-1 text-xs text-ink"
                    >
                      <option value="off">关闭高思考（推荐，避免打分超时）</option>
                      <option value="inherit">跟随系统设置（{data.modelChoices.fastEffort} / {data.modelChoices.smartEffort}）</option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={draft.enableWebSearch}
                      onChange={(e) =>
                        setDraft({ ...draft, enableWebSearch: e.target.checked })
                      }
                      className="rounded border-border"
                    />
                    开启联网查背景（web_search）
                  </label>
                </div>
              </section>

              {/* 2. Domain Presets */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-ink">2. 快捷领域预设包</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {data.domainPresets.map((preset) => {
                    const checked = draft.enabledDomains.includes(preset.id);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => toggleDomain(preset)}
                        className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition ${
                          checked
                            ? "border-accent bg-accent-soft/40"
                            : "border-border bg-canvas hover:border-ink-subtle"
                        }`}
                      >
                        <div>
                          <div className="text-xs font-semibold text-ink">{preset.nameZh}</div>
                          <div className="mt-0.5 text-[11px] text-ink-muted">
                            {preset.descriptionZh}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            checked
                              ? "bg-accent text-white"
                              : "bg-surface-subtle text-ink-subtle"
                          }`}
                        >
                          {checked ? "已开启" : "未开启"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 3. Free-form AI Recommendation + Live Reachability */}
              <section className="space-y-2.5 rounded-xl border border-border bg-canvas/60 p-3.5">
                <h3 className="text-xs font-semibold text-ink">
                  3. 输入任意关注词，AI 自动推荐源并测活
                </h3>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                    <input
                      type="text"
                      value={interestInput}
                      onChange={(e) => setInterestInput(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleRecommend()}
                      placeholder="如：具身智能、美股半导体、Solana DeFi、宏观经济..."
                      className="w-full rounded-lg border border-border bg-surface py-1.5 pl-8 pr-3 text-xs text-ink outline-none focus:border-accent"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleRecommend}
                    disabled={recommending || !interestInput.trim()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-60"
                  >
                    {recommending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    AI 推荐并测活
                  </button>
                </div>

                {recError && <p className="text-[11px] text-red-600">{recError}</p>}

                {recommendations.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {recommendations.map((cand) => {
                      const alreadyAdded = draft.sources.some((s) => s.id === cand.id);
                      return (
                        <div
                          key={cand.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              {cand.reachable ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                              )}
                              <span className="font-medium text-ink">{cand.label}</span>
                              <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] uppercase text-ink-subtle">
                                {cand.type}
                              </span>
                              <span
                                className={`text-[10px] ${
                                  cand.reachable ? "text-emerald-600" : "text-amber-600"
                                }`}
                              >
                                {cand.checkNote}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                              {cand.description}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => addRecommendedSource(cand)}
                            className="shrink-0 rounded-md border border-border px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent hover:text-accent disabled:opacity-50"
                          >
                            {alreadyAdded ? "已加入" : "+ 加入"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 4. Configured Sources + Seam 5 Live Health Check */}
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-ink">
                    4. 渠道源列表（已启用 {draft.sources.filter((s) => s.enabled).length} / {draft.sources.length}）
                  </h3>
                  <button
                    type="button"
                    onClick={handleCheckAllSources}
                    disabled={checkingSources}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-accent hover:text-accent disabled:opacity-60"
                  >
                    {checkingSources ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Wifi className="h-3 w-3" />
                    )}
                    {checkingSources ? "正在实测所有启用源..." : "检测全部源连通性"}
                  </button>
                </div>

                <div className="max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-canvas/40">
                  {draft.sources.map((src) => {
                    const chk = checkMap[src.id];
                    return (
                      <div
                        key={src.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <label className="flex min-w-0 flex-1 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={src.enabled}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                sources: draft.sources.map((s) =>
                                  s.id === src.id ? { ...s, enabled: e.target.checked } : s
                                ),
                              })
                            }
                          />
                          <span className="truncate font-medium text-ink">{src.label}</span>
                          <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] uppercase text-ink-subtle">
                            {src.type}
                          </span>
                          <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] text-ink-muted">
                            {data.profileMeta[src.profile]?.nameZh || src.profile}
                          </span>
                          {chk && (
                            <span
                              className={`text-[10px] ${
                                chk.ok ? "text-emerald-600" : "text-red-600"
                              }`}
                            >
                              {chk.ok
                                ? `✓ ${chk.itemCount ?? ""}条 · ${chk.latencyMs}ms`
                                : `✗ ${chk.error || "失败"}`}
                            </span>
                          )}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            draft.sources.length > 1 &&
                            setDraft({
                              ...draft,
                              sources: draft.sources.filter((s) => s.id !== src.id),
                            })
                          }
                          title="删除此源"
                          className="rounded p-1 text-ink-subtle hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Inline manual add */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={manualType}
                    onChange={(e) => setManualType(e.target.value as HorizonSourceType)}
                    className="rounded-md border border-border bg-canvas px-2 py-1 text-xs text-ink"
                  >
                    <option value="rss">RSS URL</option>
                    <option value="reddit">Reddit 板块</option>
                    <option value="telegram">Telegram 频道</option>
                    <option value="google_news">Google News 词</option>
                  </select>
                  <input
                    type="text"
                    value={manualValue}
                    onChange={(e) => setManualValue(e.target.value)}
                    placeholder={
                      manualType === "rss"
                        ? "https://example.com/feed.xml"
                        : manualType === "reddit"
                          ? "如 LocalLLaMA"
                          : manualType === "telegram"
                            ? "如 wublockchainenglish"
                            : "如 AI chip investment"
                    }
                    className="min-w-[180px] flex-1 rounded-md border border-border bg-canvas px-2.5 py-1 text-xs text-ink outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    value={manualLabel}
                    onChange={(e) => setManualLabel(e.target.value)}
                    placeholder="名称（可选）"
                    className="w-28 rounded-md border border-border bg-canvas px-2 py-1 text-xs text-ink outline-none focus:border-accent"
                  />
                  <select
                    value={manualProfile}
                    onChange={(e) => setManualProfile(e.target.value as HorizonProfileId)}
                    className="rounded-md border border-border bg-canvas px-2 py-1 text-xs text-ink"
                  >
                    <option value="tech-news">科技新闻</option>
                    <option value="tech-blog">工程深读</option>
                    <option value="crypto">Crypto</option>
                    <option value="finance-news">财经投资</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddManualSource}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:border-accent hover:text-accent"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    添加
                  </button>
                </div>
              </section>

              {/* 5. Threshold & Quotas */}
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="space-y-1 text-[11px] text-ink-muted">
                  <span>评分门槛 (0-10)</span>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={10}
                    value={draft.threshold}
                    onChange={(e) =>
                      setDraft({ ...draft, threshold: Number(e.target.value) })
                    }
                    className="w-full rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-ink-muted">
                  <span>每日总条数上限</span>
                  <input
                    type="number"
                    min={3}
                    max={30}
                    value={draft.maxItems}
                    onChange={(e) =>
                      setDraft({ ...draft, maxItems: Number(e.target.value) })
                    }
                    className="w-full rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-ink-muted">
                  <span>单领域防刷屏上限</span>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={draft.perDomainLimit}
                    onChange={(e) =>
                      setDraft({ ...draft, perDomainLimit: Number(e.target.value) })
                    }
                    className="w-full rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-ink-muted">
                  <span>抓取时间窗 (小时)</span>
                  <input
                    type="number"
                    min={6}
                    max={72}
                    value={draft.timeWindowHours}
                    onChange={(e) =>
                      setDraft({ ...draft, timeWindowHours: Number(e.target.value) })
                    }
                    className="w-full rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink"
                  />
                </label>
              </section>
            </div>

            <div className="flex items-center justify-between border-t border-border px-5 py-3">
              <span className="text-xs text-ink-muted">{saveNotice || ""}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfigOpen(false)}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                >
                  关闭
                </button>
                <button
                  type="button"
                  onClick={handleSaveConfig}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  保存配置
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
