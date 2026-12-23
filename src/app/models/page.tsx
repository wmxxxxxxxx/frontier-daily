"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Search, AlertTriangle, CheckCircle2, ExternalLink, Settings2 } from "lucide-react";
import { useUi } from "@/components/UiContext";
import { ModelValueChart, type ValueMetricsPayload } from "@/components/ModelValueChart";
import { formatCompactNumber, TRACK_META } from "@/lib/utils";

type PrimaryTrack =
  | "aa_intelligence"
  | "coding_group"
  | "text"
  | "vision"
  | "text_to_image"
  | "text_to_video";
type CodingSubTrack = "coding" | "agent" | "swe_bench";

interface ModelRow {
  id: number;
  track: string;
  source: string;
  modelName: string;
  organization: string;
  license: string;
  isOpenSource: boolean;
  score: number;
  scoreLower: number | null;
  scoreUpper: number | null;
  votes: number | null;
  rank: number;
  rankDelta: number | null;
  isBreakout: boolean;
  publishDate: string | null;
  extra: {
    site?: string;
    checked?: boolean;
    marginToNext?: number;
    priceBlended1m?: number | null;
    tokensPerSecond?: number | null;
    indexVersion?: number | null;
  };
}

interface ModelsResp {
  track: string;
  publishDate: string | null;
  snapshotDate: string | null;
  trackCounts: Record<string, number>;
  breakouts: Array<{
    id: number;
    modelName: string;
    organization: string;
    track: string;
    rank: number;
    score: number;
    headlineZh: string;
    summaryZh: string;
  }>;
  valueMetrics?: ValueMetricsPayload;
  items: ModelRow[];
}

const PRIMARY_TABS: Array<{ id: PrimaryTrack; label: string; hint: string }> = [
  { id: "aa_intelligence", label: "Artificial Analysis", hint: "综合智商 · 价格 · 速度" },
  { id: "coding_group", label: "编程与 Agent", hint: "代码开发与软件工程" },
  { id: "text", label: "通用对话 / 办公", hint: "日常问答、写作、分析" },
  { id: "vision", label: "视觉理解", hint: "看图、图表、多模态" },
  { id: "text_to_image", label: "图像生成", hint: "文生图模型" },
  { id: "text_to_video", label: "视频生成", hint: "如 Seedance / Veo / Sora" },
];

function formatAaPrice(val: number): string {
  if (val < 0.1) return `$${val.toFixed(3)}`;
  if (val < 10) return `$${val.toFixed(2)}`;
  return `$${val.toFixed(1)}`;
}

export default function ModelsPage() {
  const { refreshTick, openSettings } = useUi();
  const [primaryTab, setPrimaryTab] = useState<PrimaryTrack>("aa_intelligence");
  const [codingSub, setCodingSub] = useState<CodingSubTrack>("coding");
  const [openSourceOnly, setOpenSourceOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [data, setData] = useState<ModelsResp | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (
      tab === "aa_intelligence" ||
      tab === "text" ||
      tab === "coding_group" ||
      tab === "vision" ||
      tab === "text_to_image" ||
      tab === "text_to_video"
    ) {
      setPrimaryTab(tab);
    }
    const sub = params.get("sub");
    if (sub === "swe_bench" || sub === "coding" || sub === "agent") {
      setCodingSub(sub);
    }
  }, []);

  const effectiveTrack = primaryTab === "coding_group" ? codingSub : primaryTab;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        track: effectiveTrack,
        openSourceOnly: openSourceOnly ? "1" : "0",
        q: search.trim(),
      });
      const res = await fetch(`/api/models?${qs.toString()}`, { cache: "no-store" });
      setData((await res.json()) as ModelsResp);
    } catch {} finally {
      setLoading(false);
    }
  }, [effectiveTrack, openSourceOnly, search]);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const meta = TRACK_META[effectiveTrack] || TRACK_META.text;
  const maxScore = data?.items[0]?.score ?? 100;
  const minScore = data?.items[data.items.length - 1]?.score ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">模型表现排名</h1>
          <p className="mt-1 text-xs text-ink-muted">
            按能力赛道严格分离：日常办公通用模型与图像 / 视频生成模型（如 Seedance）独立对比，避免跨赛道混淆。
          </p>
        </div>
        {data?.publishDate && (
          <span className="rounded-md bg-surface px-2.5 py-1 text-[11px] tabular-nums text-ink-subtle ring-1 ring-border">
            榜单发布：{data.publishDate}
          </span>
        )}
      </div>

      {/* Breakout Banner */}
      {data?.breakouts && data.breakouts.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.breakouts.slice(0, 3).map((b) => (
            <div
              key={b.id}
              className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-4 py-3"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{TRACK_META[b.track]?.label || b.track}</span>
              </div>
              <div className="mt-1 text-sm font-semibold text-ink">{b.headlineZh}</div>
              <div className="mt-0.5 text-xs text-ink-muted">{b.organization}</div>
            </div>
          ))}
        </div>
      )}

      {/* Segmented Category Tabs */}
      <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          {PRIMARY_TABS.map((t) => {
            const active = primaryTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setPrimaryTab(t.id)}
                className={`rounded-lg px-3.5 py-2 text-left transition ${
                  active
                    ? "bg-accent text-white shadow-sm"
                    : "bg-surface-subtle/60 text-ink-muted hover:bg-surface-subtle hover:text-ink"
                }`}
              >
                <div className="text-xs font-semibold">{t.label}</div>
                <div
                  className={`text-[10px] ${
                    active ? "text-white/80" : "text-ink-subtle"
                  }`}
                >
                  {t.hint}
                </div>
              </button>
            );
          })}
        </div>

        {/* Inner toggle for Coding & Agent */}
        {primaryTab === "coding_group" && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <span className="text-xs text-ink-subtle">子榜单：</span>
            {(
              [
                { id: "coding", label: "LMArena WebDev" },
                { id: "swe_bench", label: "SWE-bench Verified（真实代码库修复率）" },
                { id: "agent", label: "LMArena Agent" },
              ] as const
            ).map((sub) => (
              <button
                key={sub.id}
                onClick={() => setCodingSub(sub.id)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  codingSub === sub.id
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-border text-ink-muted hover:text-ink"
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <div className="text-xs text-ink-muted">{meta.description}</div>
          <div className="flex items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-muted">
              <input
                type="checkbox"
                checked={openSourceOnly}
                onChange={(e) => setOpenSourceOnly(e.target.checked)}
                className="rounded border-border accent-accent"
              />
              仅看开源
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="筛选模型或厂商..."
                className="w-44 rounded-md border border-border bg-canvas py-1.5 pl-8 pr-2.5 text-xs text-ink outline-none focus:border-accent"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Model Value Pareto Frontier Chart (for AA, general & coding tracks) */}
      {(primaryTab === "aa_intelligence" ||
        primaryTab === "text" ||
        primaryTab === "coding_group") &&
        data?.valueMetrics &&
        data.valueMetrics.items.length > 0 && (
          <ModelValueChart data={data.valueMetrics} />
        )}

      {/* Leaderboard Table */}
      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[680px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-surface-subtle/50 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              <th className="w-16 px-4 py-3">排名</th>
              <th className="px-4 py-3">模型 / 厂商</th>
              <th className="w-28 px-4 py-3">授权类型</th>
              <th className="w-60 px-4 py-3">
                {meta.unit === "%"
                  ? "解决率 (% Resolved)"
                  : meta.unit === "Index"
                    ? "Intelligence Index"
                    : "Arena 评分 (ELO)"}
              </th>
              <th className="w-36 px-4 py-3 text-right">
                {meta.unit === "%"
                  ? "提交日期"
                  : meta.unit === "Index"
                    ? "综合价 / 速度"
                    : "盲测票数"}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {loading && !data ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-xs text-ink-subtle">
                  加载中...
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-xs text-ink-subtle">
                  {effectiveTrack === "aa_intelligence" && !data?.valueMetrics?.hasAaKey ? (
                    <div className="flex flex-col items-center gap-3">
                      <span>
                        尚未配置 Artificial Analysis API Key（免费申请），配置后点击「更新数据」即可获取综合智商、价格与输出速度榜单。
                      </span>
                      <button
                        type="button"
                        onClick={openSettings}
                        className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-accent-hover"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        前往设置配置 AA API Key
                      </button>
                    </div>
                  ) : (
                    "暂无符合条件的模型数据，可尝试关闭「仅看开源」或点击右上角「更新数据」。"
                  )}
                </td>
              </tr>
            ) : (
              data.items.map((row) => {
                const span = Math.max(1, maxScore - minScore + 5);
                const pct =
                  meta.unit === "%"
                    ? Math.min(100, row.score)
                    : meta.unit === "Index"
                      ? Math.max(10, Math.min(100, (row.score / Math.max(maxScore, 1)) * 100))
                      : Math.max(8, Math.min(100, ((row.score - minScore + 5) / span) * 100));

                const scoreText =
                  meta.unit === "%"
                    ? `${row.score.toFixed(1)}%`
                    : meta.unit === "Index"
                      ? Number.isInteger(row.score)
                        ? row.score.toFixed(0)
                        : row.score.toFixed(1)
                      : row.score.toFixed(1);

                return (
                  <tr
                    key={`${row.track}-${row.modelName}`}
                    className="transition hover:bg-surface-subtle/40"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums ${
                            row.rank <= 3 ? "text-accent" : "text-ink-subtle"
                          }`}
                        >
                          {row.rank}
                        </span>
                        {row.rankDelta !== null && row.rankDelta !== 0 && (
                          <span
                            className={`text-[10px] font-semibold tabular-nums ${
                              row.rankDelta > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-red-500"
                            }`}
                          >
                            {row.rankDelta > 0 ? `↑${row.rankDelta}` : `↓${Math.abs(row.rankDelta)}`}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-ink">{row.modelName}</span>
                        {row.extra?.checked && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        )}
                        {row.extra?.site && (
                          <a
                            href={row.extra.site}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-ink-subtle hover:text-accent"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-ink-subtle">
                        {row.organization || "—"}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                          row.isOpenSource
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                            : "bg-surface-subtle text-ink-muted"
                        }`}
                      >
                        {row.isOpenSource ? "开源" : "闭源"}
                      </span>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="w-16 font-mono text-sm font-semibold tabular-nums text-ink">
                          {scoreText}
                        </span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className="h-full rounded-full bg-accent/80"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      {row.scoreLower !== null && row.scoreUpper !== null && (
                        <div className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-subtle">
                          95% CI: [{row.scoreLower.toFixed(0)}, {row.scoreUpper.toFixed(0)}]
                        </div>
                      )}
                      {meta.unit === "Index" && row.extra?.indexVersion && (
                        <div className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-subtle">
                          Index v{row.extra.indexVersion}
                          {row.publishDate ? ` · ${row.publishDate.slice(0, 10)}` : ""}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-ink-subtle">
                      {meta.unit === "%" ? (
                        (row.publishDate || "—").slice(0, 10)
                      ) : meta.unit === "Index" ? (
                        row.extra?.priceBlended1m != null || row.extra?.tokensPerSecond != null ? (
                          <div className="space-y-0.5">
                            {row.extra?.priceBlended1m != null && (
                              <div className="font-medium text-ink">
                                {formatAaPrice(row.extra.priceBlended1m)}/1M
                              </div>
                            )}
                            {row.extra?.tokensPerSecond != null && (
                              <div className="text-[11px] text-ink-subtle">
                                {Math.round(row.extra.tokensPerSecond)} tok/s
                              </div>
                            )}
                          </div>
                        ) : (
                          (row.publishDate || "—").slice(0, 10)
                        )
                      ) : row.votes ? (
                        formatCompactNumber(row.votes)
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
