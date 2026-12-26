"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Newspaper,
  Trophy,
  BookText,
  TrendingUp,
  MessageSquare,
  Radar,
  RefreshCw,
  Settings,
  Sun,
  Moon,
  Sparkles,
} from "lucide-react";
import { useUi } from "./UiContext";
import { AnalysisDrawer } from "./AnalysisDrawer";
import { SettingsModal } from "./SettingsModal";

const NAV_ITEMS = [
  { href: "/", label: "今日晨报", icon: Newspaper },
  { href: "/models", label: "模型榜单", icon: Trophy },
  { href: "/papers", label: "论文雷达", icon: BookText },
  { href: "/github", label: "GitHub 飙升", icon: TrendingUp },
  { href: "/community", label: "社区热议", icon: MessageSquare },
  { href: "/horizon", label: "Horizon 精选", icon: Radar },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    openSettings,
    llmConfigured,
    darkMode,
    toggleDarkMode,
    triggerRefresh,
  } = useUi();

  const [syncing, setSyncing] = useState(false);
  const [syncStep, setSyncStep] = useState<string | null>(null);
  const [healthDot, setHealthDot] = useState<"ok" | "partial" | "error" | "idle">("idle");

  const checkSyncStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/sync/status");
      const d = await res.json();
      setSyncing(Boolean(d?.state?.running));
      setSyncStep(d?.state?.currentStep || null);
      const latest = Object.values(d?.latestBySource || {}) as Array<{ status?: string }>;
      if (latest.length === 0) setHealthDot("idle");
      else if (latest.some((r) => r.status === "error")) setHealthDot("error");
      else if (latest.some((r) => r.status === "partial")) setHealthDot("partial");
      else setHealthDot("ok");
    } catch {}
  }, []);

  useEffect(() => {
    checkSyncStatus();
  }, [checkSyncStatus]);

  const handleSyncAll = async () => {
    if (syncing) return;
    setSyncing(true);
    setSyncStep("启动同步...");
    const poll = setInterval(checkSyncStatus, 1800);
    try {
      await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "all" }),
      });
      triggerRefresh();
    } catch {} finally {
      clearInterval(poll);
      await checkSyncStatus();
      setSyncing(false);
      setSyncStep(null);
    }
  };

  const dotColor =
    healthDot === "ok"
      ? "bg-emerald-500"
      : healthDot === "partial"
        ? "bg-amber-500"
        : healthDot === "error"
          ? "bg-red-500"
          : "bg-gray-400";

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Brand + Nav */}
          <div className="flex min-w-0 items-center gap-6">
            <Link href="/" className="flex shrink-0 items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-md bg-ink text-xs font-bold text-surface">
                FD
              </span>
              <span className="hidden text-sm font-semibold tracking-tight text-ink sm:inline">
                Frontier Daily
              </span>
            </Link>

            <nav className="flex items-center gap-1 overflow-x-auto">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                      active
                        ? "bg-accent-soft text-accent"
                        : "text-ink-muted hover:bg-surface-subtle hover:text-ink"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right actions */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={handleSyncAll}
              disabled={syncing}
              title="立即抓取并更新全部 4 个维度的数据"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted transition hover:border-ink-subtle hover:text-ink disabled:opacity-70"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin text-accent" : ""}`} />
              <span className="hidden md:inline">
                {syncing ? syncStep || "同步中..." : "更新数据"}
              </span>
            </button>

            <button
              onClick={openSettings}
              title="大模型与系统设置"
              className="rounded-md p-1.5 text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              onClick={toggleDarkMode}
              title={darkMode ? "切换浅色模式" : "切换深色模式"}
              className="rounded-md p-1.5 text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Non-intrusive notice bar when LLM API key is not configured */}
      {!llmConfigured && (
        <div className="border-b border-amber-500/20 bg-amber-500/5">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>
                尚未配置大模型 API Key，当前可正常浏览原始榜单与热点；配置后即可解锁中文标题翻译、每日晨报总结及一键 AI 精读。
              </span>
            </div>
            <button
              onClick={openSettings}
              className="shrink-0 rounded-md bg-amber-600/15 px-2.5 py-1 font-medium text-amber-900 transition hover:bg-amber-600/25 dark:text-amber-200"
            >
              立即配置
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">{children}</main>

      <footer className="mt-8 border-t border-border py-5 text-center text-[11px] text-ink-subtle">
        Frontier Daily · 本地私有化部署 · 专注计算机与 AI 前沿情报（LMArena · SWE-bench · HF Daily Papers · OpenAlex · GitHub · HN · Lobste.rs · V2EX）
      </footer>

      <AnalysisDrawer />
      <SettingsModal />
    </div>
  );
}
