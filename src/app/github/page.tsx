"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Sparkles, ExternalLink, Search, GitFork, Star, ArrowDownWideNarrow } from "lucide-react";
import { useUi } from "@/components/UiContext";
import { formatCompactNumber, LANGUAGE_COLORS } from "@/lib/utils";

interface RepoItem {
  repoId: string;
  owner: string;
  name: string;
  url: string;
  rank: number;
  starsDelta: number;
  totalStars: number;
  forks: number;
  source: string;
  description: string;
  descriptionZh: string | null;
  language: string | null;
  license: string | null;
  topics: string[];
  tags: string[];
  isCuratedList: boolean;
  hasAnalysis: boolean;
  sparkline: Array<{ date: string; stars: number; delta?: number }>;
  sparklineEstimated?: boolean;
}

const WINDOW_LABELS: Record<"1d" | "7d" | "30d", string> = {
  "1d": "近 24 小时",
  "7d": "近 1 周",
  "30d": "近 1 月",
};

type RepoSort = "trending" | "stars_delta" | "total_stars";

const SORT_OPTIONS: Array<{ id: RepoSort; label: string }> = [
  { id: "trending", label: "综合飙升" },
  { id: "stars_delta", label: "新增 Star" },
  { id: "total_stars", label: "总 Star" },
];

const SOURCE_LABELS: Record<string, string> = {
  trending_html: "GitHub Trending",
  search_breakout: "新建爆款",
  community_buzz: "社区热议",
  clickhouse: "GH Archive",
};

function MiniSparkline({
  points,
  estimated,
  idSeed,
}: {
  points: Array<{ date: string; stars: number; delta?: number }>;
  estimated?: boolean;
  idSeed: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (points.length < 2) return null;

  const width = 116;
  const height = 34;
  const padX = 4;
  const padY = 4;
  const vals = points.map((p) => p.stars);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = Math.max(1, max - min);

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((p.stars - min) / range) * (height - padY * 2);
    return { x, y, ...p };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPoints = `${coords[0].x.toFixed(1)},${(height - 1).toFixed(1)} ${linePoints} ${coords[coords.length - 1].x.toFixed(1)},${(height - 1).toFixed(1)}`;
  const peakDelta = Math.max(0, ...points.map((p) => p.delta ?? 0));
  const last = coords[coords.length - 1];
  const activePt = hoverIdx !== null ? coords[hoverIdx] : null;
  const gradId = `sp-${idSeed.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

  return (
    <div
      className="flex w-[124px] shrink-0 flex-col items-end"
      onMouseLeave={() => setHoverIdx(null)}
    >
      <svg
        width={width}
        height={height}
        className="overflow-visible"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = e.clientX - rect.left - padX;
          const ratio = Math.max(0, Math.min(1, relX / (width - padX * 2)));
          const idx = Math.round(ratio * (coords.length - 1));
          setHoverIdx(idx);
        }}
      >
        <title>基于 GH Archive 趋势形态按真实区间增量校准</title>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <polygon points={areaPoints} fill={`url(#${gradId})`} />
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-emerald-500"
          points={linePoints}
        />
        {activePt ? (
          <>
            <line
              x1={activePt.x}
              x2={activePt.x}
              y1={0}
              y2={height}
              stroke="currentColor"
              strokeDasharray="2 2"
              className="text-border"
            />
            <circle
              cx={activePt.x}
              cy={activePt.y}
              r="3"
              className="fill-emerald-500 stroke-surface"
              strokeWidth="1.5"
            />
          </>
        ) : (
          <circle cx={last.x} cy={last.y} r="2.5" className="fill-emerald-500" />
        )}
      </svg>
      <div className="mt-0.5 truncate font-mono text-[10px] tabular-nums text-ink-subtle">
        {activePt ? (
          <span className="text-ink-muted">
            {activePt.date === "start" ? "起点" : activePt.date.slice(5)}
            {activePt.delta !== undefined && activePt.delta > 0
              ? ` · ~+${formatCompactNumber(activePt.delta)}`
              : ` · ${formatCompactNumber(activePt.stars)}`}
          </span>
        ) : estimated ? (
          <span>区间增量趋势</span>
        ) : peakDelta > 0 ? (
          <span>
            近 {points.length} 天 · 峰 ~+{formatCompactNumber(peakDelta)}
          </span>
        ) : (
          <span>近 {points.length} 天走势</span>
        )}
      </div>
    </div>
  );
}

export default function GithubPage() {
  const { openAnalysis, refreshTick } = useUi();
  const [windowKey, setWindowKey] = useState<"1d" | "7d" | "30d">("7d");
  const [sort, setSort] = useState<RepoSort>("trending");
  const [lang, setLang] = useState("");
  const [hideLists, setHideLists] = useState(true);
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<RepoItem[]>([]);
  const [languages, setLanguages] = useState<Array<{ name: string; count: number }>>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        window: windowKey,
        sort,
        lang,
        hideLists: hideLists ? "1" : "0",
        q: search.trim(),
      });
      const res = await fetch(`/api/github?${qs.toString()}`, { cache: "no-store" });
      const d = await res.json();
      setItems(d.items || []);
      setLanguages(d.languages || []);
      setSources(
        Array.isArray(d.sources) && d.sources.length > 0
          ? d.sources
          : d.source
            ? [d.source]
            : []
      );
    } catch {} finally {
      setLoading(false);
    }
  }, [windowKey, sort, lang, hideLists, search]);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            GitHub Star 飙升项目
          </h1>
          <p className="mt-1 text-xs text-ink-muted">
            融合 GitHub Trending、新建爆款雷达与社区热议，支持按 24 小时 / 1 周 / 1 月切换真实 Star 飙升榜，点击「AI 拆解项目」即可结合 README 与目录结构快速理解项目架构。
          </p>
        </div>
        {sources.length > 0 && (
          <span className="rounded-md bg-surface px-2.5 py-1 text-[11px] text-ink-subtle ring-1 ring-border">
            数据源：{sources.map((s) => SOURCE_LABELS[s] || s).join(" + ")}
          </span>
        )}
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border border-border bg-canvas p-0.5">
            {(["1d", "7d", "30d"] as const).map((w) => (
              <button
                key={w}
                onClick={() => setWindowKey(w)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  windowKey === w
                    ? "bg-accent text-white"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {WINDOW_LABELS[w]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <ArrowDownWideNarrow className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
            <div className="flex rounded-lg border border-border bg-canvas p-0.5">
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setSort(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    sort === opt.id
                      ? "bg-surface text-accent shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            className="rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
          >
            <option value="">全部语言</option>
            {languages.map((l) => (
              <option key={l.name} value={l.name}>
                {l.name} ({l.count})
              </option>
            ))}
          </select>

          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={hideLists}
              onChange={(e) => setHideLists(e.target.checked)}
              className="rounded border-border accent-accent"
            />
            隐藏 awesome/合集类仓库
          </label>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜仓库名或简介..."
            className="w-48 rounded-md border border-border bg-canvas py-1.5 pl-8 pr-2.5 text-xs text-ink outline-none focus:border-accent"
          />
        </div>
      </div>

      {/* Repo Cards */}
      <div className="space-y-3">
        {loading && items.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface py-12 text-center text-xs text-ink-subtle">
            加载飙升项目中...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface py-12 text-center text-xs text-ink-subtle">
            暂无符合条件的项目，可尝试取消勾选「隐藏合集类仓库」或切换时间粒度。
          </div>
        ) : (
          items.map((r, idx) => (
            <article
              key={r.repoId}
              className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-4 transition hover:border-ink-subtle/50 sm:flex-row sm:items-center sm:p-5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold tabular-nums text-ink-subtle">
                    #{sort === "trending" ? r.rank : idx + 1}
                  </span>
                  {sort !== "trending" && (
                    <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink-subtle">
                      综合 #{r.rank}
                    </span>
                  )}
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-base font-semibold text-ink hover:text-accent"
                  >
                    <span className="font-normal text-ink-muted">{r.owner}/</span>
                    <span>{r.name}</span>
                    <ExternalLink className="h-3.5 w-3.5 text-ink-subtle" />
                  </a>
                  {r.starsDelta > 0 && (
                    <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      +{formatCompactNumber(r.starsDelta)} ({WINDOW_LABELS[windowKey]})
                    </span>
                  )}
                  {r.source === "search_breakout" && (
                    <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-400">
                      新建爆款
                    </span>
                  )}
                  {r.source === "community_buzz" && (
                    <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                      社区热议
                    </span>
                  )}
                  {r.isCuratedList && (
                    <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] text-ink-subtle">
                      合集/清单
                    </span>
                  )}
                  {r.hasAnalysis && (
                    <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                      已缓存解析
                    </span>
                  )}
                </div>

                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                  {r.descriptionZh || r.description || "暂无项目简介"}
                </p>
                {r.descriptionZh &&
                  r.description &&
                  r.descriptionZh.trim() !== r.description.trim() && (
                  <p className="mt-0.5 line-clamp-1 text-xs text-ink-subtle">
                    {r.description}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-ink-subtle">
                  {r.language && (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{
                          backgroundColor: LANGUAGE_COLORS[r.language] || "#94a3b8",
                        }}
                      />
                      {r.language}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Star className="h-3.5 w-3.5" />
                    {formatCompactNumber(r.totalStars)}
                  </span>
                  {r.forks > 0 && (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <GitFork className="h-3.5 w-3.5" />
                      {formatCompactNumber(r.forks)}
                    </span>
                  )}
                  {r.license && <span>{r.license}</span>}
                  {r.tags.slice(0, 3).map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                <MiniSparkline
                  points={r.sparkline}
                  estimated={r.sparklineEstimated}
                  idSeed={`${windowKey}-${r.repoId}`}
                />
                <button
                  onClick={() =>
                    openAnalysis({
                      targetType: "repo",
                      targetId: r.repoId,
                      title: r.repoId,
                      subtitle: r.descriptionZh || r.description,
                      externalUrl: r.url,
                      externalLabel: "打开 GitHub",
                      mode: "repo_deep",
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-medium text-white transition hover:bg-accent-hover"
                >
                  {r.hasAnalysis && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                  )}
                  <Sparkles className="h-3.5 w-3.5" />
                  {r.hasAnalysis ? "查看解析" : "AI 拆解项目"}
                </button>
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
