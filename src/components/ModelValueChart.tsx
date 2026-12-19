"use client";

import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ZAxis,
} from "recharts";
import { Sparkles, Gauge, DollarSign, Settings2 } from "lucide-react";
import { useUi } from "@/components/UiContext";
import { formatCompactNumber } from "@/lib/utils";

export interface ValueMetricItem {
  slug: string;
  modelName: string;
  organization: string;
  isOpenSource: boolean;
  qualityScore: number;
  qualityMetric: string;
  codingScore: number | null;
  mathScore: number | null;
  priceInput1m: number;
  priceOutput1m: number;
  priceBlended1m: number;
  tokensPerSecond: number | null;
  ttftSeconds: number | null;
  contextLength: number | null;
  isParetoOptimal: boolean;
}

export interface ValueMetricsPayload {
  source: string | null;
  qualityMetric: string;
  snapshotDate: string | null;
  hasAaKey: boolean;
  items: ValueMetricItem[];
}

function formatPrice(val: number): string {
  if (val < 0.1) return `$${val.toFixed(3)}`;
  if (val < 1) return `$${val.toFixed(2)}`;
  if (val < 10) return `$${val.toFixed(2)}`;
  return `$${val.toFixed(1)}`;
}

const LOG_TICK_CANDIDATES = [0.05, 0.1, 0.2, 0.3, 0.5, 1, 2, 3, 5, 10, 20, 30, 50, 100];

export function ModelValueChart({ data }: { data: ValueMetricsPayload }) {
  const { darkMode, openSettings } = useUi();
  const [xMode, setXMode] = useState<"price" | "speed">("price");
  const [paretoOnly, setParetoOnly] = useState(false);

  const hasSpeedData = useMemo(
    () => data.items.some((i) => i.tokensPerSecond !== null && i.tokensPerSecond > 0),
    [data.items]
  );
  const effectiveMode = xMode === "speed" && hasSpeedData ? "speed" : "price";

  const filtered = useMemo(() => {
    return data.items.filter((i) => {
      if (paretoOnly && !i.isParetoOptimal) return false;
      if (effectiveMode === "price") return i.priceBlended1m >= 0.01 && Number.isFinite(i.qualityScore);
      return i.tokensPerSecond !== null && i.tokensPerSecond > 0 && Number.isFinite(i.qualityScore);
    });
  }, [data.items, paretoOnly, effectiveMode]);

  const series = useMemo(() => {
    const mapPoint = (i: ValueMetricItem) => ({
      ...i,
      x: effectiveMode === "price" ? i.priceBlended1m : (i.tokensPerSecond ?? 0),
      y: i.qualityScore,
    });
    return {
      paretoClosed: filtered.filter((i) => i.isParetoOptimal && !i.isOpenSource).map(mapPoint),
      paretoOpen: filtered.filter((i) => i.isParetoOptimal && i.isOpenSource).map(mapPoint),
      regularClosed: filtered.filter((i) => !i.isParetoOptimal && !i.isOpenSource).map(mapPoint),
      regularOpen: filtered.filter((i) => !i.isParetoOptimal && i.isOpenSource).map(mapPoint),
    };
  }, [filtered, effectiveMode]);

  const { xDomain, xTicks, yDomain } = useMemo(() => {
    if (filtered.length === 0) {
      return {
        xDomain: [0.1, 20] as [number, number],
        xTicks: [0.1, 1, 10],
        yDomain: [1300, 1550] as [number, number],
      };
    }
    const xs = filtered.map((i) =>
      effectiveMode === "price" ? i.priceBlended1m : (i.tokensPerSecond ?? 1)
    );
    const ys = filtered.map((i) => i.qualityScore);
    const rawMinY = Math.min(...ys);
    const rawMaxY = Math.max(...ys);
    const padY = Math.max(data.qualityMetric === "aa_intelligence_index" ? 2 : 8, (rawMaxY - rawMinY) * 0.12);

    if (effectiveMode === "price") {
      const minX = Math.max(0.01, Math.min(...xs) * 0.72);
      const maxX = Math.max(minX * 2, Math.max(...xs) * 1.38);
      const ticks = LOG_TICK_CANDIDATES.filter((t) => t >= minX && t <= maxX);
      return {
        xDomain: [minX, maxX] as [number, number],
        xTicks: ticks.length >= 2 ? ticks : [Number(minX.toFixed(2)), Number(maxX.toFixed(1))],
        yDomain: [Math.floor(rawMinY - padY), Math.ceil(rawMaxY + padY)] as [number, number],
      };
    }

    const minX = Math.max(0, Math.floor(Math.min(...xs) * 0.85));
    const maxX = Math.ceil(Math.max(...xs) * 1.12);
    return {
      xDomain: [minX, maxX] as [number, number],
      xTicks: undefined,
      yDomain: [Math.floor(rawMinY - padY), Math.ceil(rawMaxY + padY)] as [number, number],
    };
  }, [filtered, effectiveMode, data.qualityMetric]);

  const tierPicks = useMemo(() => {
    const pickBest = (fn: (m: ValueMetricItem) => boolean) =>
      data.items
        .filter((m) => m.priceBlended1m >= 0.01 && fn(m))
        .sort((a, b) => b.qualityScore - a.qualityScore)[0] || null;
    return [
      { label: "高性价比 (<$1/1M)", item: pickBest((m) => m.priceBlended1m < 1) },
      {
        label: "均衡主力 ($1–$5/1M)",
        item: pickBest((m) => m.priceBlended1m >= 1 && m.priceBlended1m <= 5),
      },
      { label: "旗舰性能 (>$5/1M)", item: pickBest((m) => m.priceBlended1m > 5) },
    ];
  }, [data.items]);

  if (!data || data.items.length === 0) return null;

  const isAa = data.source === "artificial_analysis";
  const qualityUnit = data.qualityMetric === "aa_intelligence_index" ? "AA Index" : "ELO";
  const axisColor = darkMode ? "#9ca3af" : "#4b5563";
  const gridColor = darkMode ? "#26303d" : "#e5e7eb";
  const paretoClosedColor = darkMode ? "#60a5fa" : "#2563eb";
  const paretoOpenColor = darkMode ? "#34d399" : "#10b981";
  const regularClosedColor = darkMode ? "rgba(148,163,184,0.45)" : "rgba(100,116,139,0.38)";
  const regularOpenColor = darkMode ? "rgba(52,211,153,0.45)" : "rgba(16,185,129,0.38)";

  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-ink">模型性价比前沿</h2>
            <span className="rounded bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted ring-1 ring-border">
              {isAa ? "Artificial Analysis API v2" : "LMArena ELO × OpenRouter 公开定价"}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            纵轴为能力评分（{qualityUnit}），横轴为综合成本（3:1 输入/输出 $/1M tokens）{hasSpeedData ? "或输出速度 (tok/s)" : ""}；高亮节点位于帕累托最优前沿（无更便宜且更强的替代）。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-border bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setXMode("price")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                effectiveMode === "price"
                  ? "bg-surface text-accent shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <DollarSign className="h-3 w-3" />
              价格 (对数)
            </button>
            <button
              type="button"
              disabled={!hasSpeedData}
              onClick={() => setXMode("speed")}
              title={
                hasSpeedData
                  ? "切换为输出速度 (tok/s)"
                  : "需在设置中配置 Artificial Analysis API Key 解锁输出速度与 TTFT"
              }
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                effectiveMode === "speed"
                  ? "bg-surface text-accent shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Gauge className="h-3 w-3" />
              速度 tok/s
            </button>
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={paretoOnly}
              onChange={(e) => setParetoOnly(e.target.checked)}
              className="rounded border-border accent-accent"
            />
            仅看帕累托前沿
          </label>

          {!data.hasAaKey && (
            <button
              type="button"
              onClick={openSettings}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-muted transition hover:border-accent hover:text-accent"
            >
              <Settings2 className="h-3 w-3" />
              配置 AA Key 解锁速度/TTFT
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 h-[310px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 12, right: 20, bottom: 16, left: 6 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
            <XAxis
              type="number"
              dataKey="x"
              scale={effectiveMode === "price" ? "log" : "linear"}
              domain={xDomain}
              ticks={xTicks}
              allowDataOverflow
              tickFormatter={(v) =>
                effectiveMode === "price" ? `$${v}` : `${Math.round(Number(v))}`
              }
              tick={{ fontSize: 11, fill: axisColor }}
              axisLine={{ stroke: gridColor }}
              tickLine={false}
              label={{
                value:
                  effectiveMode === "price"
                    ? "综合价格 ($/1M tokens, 3:1 加权 · 越左越便宜)"
                    : "输出吞吐速度 (tokens/s · 越右越快)",
                position: "insideBottom",
                offset: -10,
                fontSize: 11,
                fill: axisColor,
              }}
            />
            <YAxis
              type="number"
              dataKey="y"
              domain={yDomain}
              width={48}
              tick={{ fontSize: 11, fill: axisColor }}
              axisLine={false}
              tickLine={false}
              label={{
                value: qualityUnit,
                angle: -90,
                position: "insideLeft",
                offset: 10,
                fontSize: 11,
                fill: axisColor,
              }}
            />
            <ZAxis range={[48, 86]} />
            <Tooltip
              cursor={{ strokeDasharray: "3 3", stroke: gridColor }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as ValueMetricItem;
                return (
                  <div className="max-w-xs rounded-lg border border-border bg-surface p-3 text-xs shadow-lg">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{d.modelName}</span>
                      {d.isParetoOptimal && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                          <Sparkles className="h-2.5 w-2.5" />
                          帕累托最优
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-ink-subtle">
                      {d.organization || "—"} · {d.isOpenSource ? "开源" : "闭源"}
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
                      <span className="text-ink-subtle">{qualityUnit}</span>
                      <span className="text-right font-semibold text-ink">
                        {d.qualityScore.toFixed(1)}
                      </span>
                      <span className="text-ink-subtle">综合价 (3:1)</span>
                      <span className="text-right text-ink">
                        {formatPrice(d.priceBlended1m)} / 1M
                      </span>
                      <span className="text-ink-subtle">输入 / 输出</span>
                      <span className="text-right text-ink-muted">
                        {formatPrice(d.priceInput1m)} / {formatPrice(d.priceOutput1m)}
                      </span>
                      {d.tokensPerSecond !== null && (
                        <>
                          <span className="text-ink-subtle">输出速度</span>
                          <span className="text-right text-ink">
                            {d.tokensPerSecond.toFixed(1)} tok/s
                          </span>
                        </>
                      )}
                      {d.ttftSeconds !== null && (
                        <>
                          <span className="text-ink-subtle">首字延迟 TTFT</span>
                          <span className="text-right text-ink">
                            {d.ttftSeconds.toFixed(2)} s
                          </span>
                        </>
                      )}
                      {d.contextLength !== null && d.contextLength > 0 && (
                        <>
                          <span className="text-ink-subtle">上下文窗口</span>
                          <span className="text-right text-ink-muted">
                            {formatCompactNumber(d.contextLength)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              }}
            />
            <Scatter
              name="闭源模型"
              data={series.regularClosed}
              fill={regularClosedColor}
            />
            <Scatter
              name="开源模型"
              data={series.regularOpen}
              fill={regularOpenColor}
            />
            <Scatter
              name="帕累托最优（闭源）"
              data={series.paretoClosed}
              fill={paretoClosedColor}
              stroke={darkMode ? "#151b23" : "#ffffff"}
              strokeWidth={1.5}
            />
            <Scatter
              name="帕累托最优（开源）"
              data={series.paretoOpen}
              fill={paretoOpenColor}
              stroke={darkMode ? "#151b23" : "#ffffff"}
              strokeWidth={1.5}
            />
          </ScatterChart>
        </ResponsiveContainer>
      </div>

      {/* Legend */}
      <div className="mt-1 flex flex-wrap items-center gap-4 text-[11px] text-ink-subtle">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: paretoClosedColor }} />
          帕累托最优（闭源）
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: paretoOpenColor }} />
          帕累托最优（开源）
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: regularClosedColor }} />
          其余模型（{filtered.length} 个匹配）
        </span>
      </div>

      {/* 3-Tier Price Picks */}
      <div className="mt-4 grid gap-3 border-t border-border pt-3.5 sm:grid-cols-3">
        {tierPicks.map((tier) => (
          <div
            key={tier.label}
            className="rounded-lg bg-surface-subtle/55 px-3.5 py-2.5"
          >
            <div className="text-[11px] font-medium text-ink-subtle">{tier.label}</div>
            {tier.item ? (
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="truncate text-xs font-semibold text-ink">
                  {tier.item.modelName}
                </span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-accent">
                  {tier.item.qualityScore.toFixed(1)} · {formatPrice(tier.item.priceBlended1m)}
                </span>
              </div>
            ) : (
              <div className="mt-1 text-xs text-ink-subtle">暂无匹配模型</div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
