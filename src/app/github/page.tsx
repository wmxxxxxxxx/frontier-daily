"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Sparkles, ExternalLink, Search, GitFork, Star } from "lucide-react";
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
  sparkline: Array<{ date: string; stars: number }>;
}

const WINDOW_LABELS: Record<"1d" | "7d" | "30d", string> = {
  "1d": "近 24 小时",
  "7d": "近 1 周",
  "30d": "近 1 月",
};

function MiniSparkline({ points }: { points: Array<{ stars: number }> }) {
  if (points.length < 2) return null;
  const vals = points.map((p) => p.stars);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = Math.max(1, max - min);
  const coords = vals
    .map((v, i) => {
      const x = (i / (vals.length - 1)) * 68;
      const y = 22 - ((v - min) / range) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width="72" height="24" className="shrink-0 overflow-visible">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-emerald-500"
        points={coords}
      />
    </svg>
  );
}

export default function GithubPage() {
  const { openAnalysis, refreshTick } = useUi();
  const [windowKey, setWindowKey] = useState<"1d" | "7d" | "30d">("7d");
  const [lang, setLang] = useState("");
  const [hideLists, setHideLists] = useState(true);
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<RepoItem[]>([]);
  const [languages, setLanguages] = useState<Array<{ name: string; count: number }>>([]);
  const [source, setSource] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        window: windowKey,
        lang,
        hideLists: hideLists ? "1" : "0",
        q: search.trim(),
      });
      const res = await fetch(`/api/github?${qs.toString()}`, { cache: "no-store" });
      const d = await res.json();
      setItems(d.items || []);
      setLanguages(d.languages || []);
      setSource(d.source || null);
    } catch {} finally {
      setLoading(false);
    }
  }, [windowKey, lang, hideLists, search]);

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
            支持按 24 小时 / 1 周 / 1 月切换真实 Star 增量榜单，点击「AI 拆解项目」即可结合 README 与目录结构快速理解项目架构。
          </p>
        </div>
        {source && (
          <span className="rounded-md bg-surface px-2.5 py-1 text-[11px] text-ink-subtle ring-1 ring-border">
            数据源：{source === "clickhouse" ? "GH Archive (ClickHouse)" : "GitHub Trending"}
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
          items.map((r) => (
            <article
              key={r.repoId}
              className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-4 transition hover:border-ink-subtle/50 sm:flex-row sm:items-center sm:p-5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold tabular-nums text-ink-subtle">
                    #{r.rank}
                  </span>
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
                {r.descriptionZh && r.description && (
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
                <MiniSparkline points={r.sparkline} />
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
