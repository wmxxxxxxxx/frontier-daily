"use client";

import React, { useEffect, useState } from "react";
import { X, CheckCircle2, AlertCircle, Loader2, Zap, Coins, RefreshCw } from "lucide-react";
import { useUi } from "./UiContext";
import { ModelCombobox } from "./ModelCombobox";
import { formatCompactNumber } from "@/lib/utils";
import type {
  ProviderPreset,
  ProviderId,
  ReasoningEffort,
  EffortOption,
} from "@/lib/llm/presets";

interface MaskedSettingsResp {
  provider: ProviderId;
  baseUrl: string;
  apiKeySet: boolean;
  apiKeyMasked: string;
  fastModel: string;
  smartModel: string;
  fastEffort: ReasoningEffort;
  smartEffort: ReasoningEffort;
  syncCron: string;
  skipCommunityTop5Summary: boolean;
  hideCuratedGithubLists: boolean;
  githubTokenSet: boolean;
  githubTokenMasked: string;
  openalexApiKeySet: boolean;
  artificialAnalysisApiKeySet: boolean;
  artificialAnalysisApiKeyMasked: string;
  linuxdoApiKeySet: boolean;
  linuxdoApiUsername: string;
  linuxdoFeedUrl: string;
  linuxdoBaseUrl: string;
}

interface UsageStats {
  todayTokens: number;
  todayCalls: number;
  monthTokens: number;
  monthCalls: number;
  byTask: Record<string, number>;
}

const TASK_LABELS: Record<string, string> = {
  papers_batch_translate: "论文标题批量翻译",
  github_batch_translate: "GitHub 简介批量翻译",
  community_layer1_batch: "社区标题批量翻译聚类",
  community_cross_cluster: "社区跨平台话题聚类",
  community_layer2_top5: "社区高赞评论摘要",
  daily_briefing: "每日晨报导读",
  analyze_paper: "按需论文精读",
  analyze_paper_fulltext: "按需论文全文精读",
  analyze_repo: "按需 GitHub 解析",
  analyze_community: "按需社区讨论总结",
};

export function SettingsModal() {
  const { settingsOpen, closeSettings, setLlmConfigured, triggerRefresh } = useUi();
  const [presets, setPresets] = useState<ProviderPreset[]>([]);
  const [effortOptions, setEffortOptions] = useState<EffortOption[]>([]);
  const [remoteModels, setRemoteModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchModelsMsg, setFetchModelsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [current, setCurrent] = useState<MaskedSettingsResp | null>(null);
  const [usage, setUsage] = useState<UsageStats | null>(null);

  const [provider, setProvider] = useState<ProviderId>("deepseek");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [fastModel, setFastModel] = useState("");
  const [smartModel, setSmartModel] = useState("");
  const [fastEffort, setFastEffort] = useState<ReasoningEffort>("default");
  const [smartEffort, setSmartEffort] = useState<ReasoningEffort>("default");
  const [skipCommunityTop5, setSkipCommunityTop5] = useState(false);
  const [githubTokenInput, setGithubTokenInput] = useState("");
  const [openalexKeyInput, setOpenalexKeyInput] = useState("");
  const [aaKeyInput, setAaKeyInput] = useState("");
  const [linuxdoKeyInput, setLinuxdoKeyInput] = useState("");
  const [linuxdoUsername, setLinuxdoUsername] = useState("");
  const [linuxdoFeedUrl, setLinuxdoFeedUrl] = useState("");
  const [linuxdoBaseUrl, setLinuxdoBaseUrl] = useState("https://linux.do");
  const [syncCron, setSyncCron] = useState("30 7 * * *");

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saveNotice, setSaveNotice] = useState("");

  useEffect(() => {
    if (!settingsOpen) return;
    setTestResult(null);
    setSaveNotice("");
    setFetchModelsMsg(null);
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        setPresets(d.presets || []);
        setEffortOptions(d.effortOptions || []);
        setUsage(d.usage || null);
        const s: MaskedSettingsResp = d.settings;
        if (s) {
          setCurrent(s);
          setProvider(s.provider);
          setBaseUrl(s.baseUrl);
          setFastModel(s.fastModel);
          setSmartModel(s.smartModel);
          setFastEffort(s.fastEffort || "default");
          setSmartEffort(s.smartEffort || "default");
          setSyncCron(s.syncCron);
          setSkipCommunityTop5(s.skipCommunityTop5Summary);
          setLinuxdoUsername(s.linuxdoApiUsername || "");
          setLinuxdoFeedUrl(s.linuxdoFeedUrl || "");
          setLinuxdoBaseUrl(s.linuxdoBaseUrl || "https://linux.do");
          setApiKeyInput("");
          setGithubTokenInput("");
          setOpenalexKeyInput("");
          setAaKeyInput("");
          setLinuxdoKeyInput("");
        }
      })
      .catch(() => {});
  }, [settingsOpen]);

  if (!settingsOpen) return null;

  const activePreset = presets.find((p) => p.id === provider);
  const fastModelList = Array.from(
    new Set([...(activePreset?.fastOptions || []), ...remoteModels])
  );
  const smartModelList = Array.from(
    new Set([...(activePreset?.smartOptions || []), ...remoteModels])
  );

  const selectPreset = (p: ProviderPreset) => {
    setProvider(p.id);
    if (p.id !== "custom") {
      setBaseUrl(p.baseUrl);
      setFastModel(p.fastModel);
      setSmartModel(p.smartModel);
      setFastEffort(p.fastEffort);
      setSmartEffort(p.smartEffort);
    }
    setRemoteModels([]);
    setFetchModelsMsg(null);
    setTestResult(null);
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setFetchModelsMsg(null);
    try {
      const res = await fetch("/api/settings/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          apiKey: apiKeyInput || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) {
        setFetchModelsMsg({ ok: false, text: d.message || "拉取失败" });
      } else {
        setRemoteModels(Array.isArray(d.models) ? d.models : []);
        setFetchModelsMsg({ ok: true, text: d.message || "拉取成功" });
      }
    } catch (err) {
      setFetchModelsMsg({
        ok: false,
        text: err instanceof Error ? err.message : "拉取失败",
      });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveNotice("");
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          baseUrl,
          apiKey: apiKeyInput || undefined,
          fastModel,
          smartModel,
          fastEffort,
          smartEffort,
          syncCron,
          skipCommunityTop5Summary: skipCommunityTop5,
          githubToken: githubTokenInput || undefined,
          openalexApiKey: openalexKeyInput || undefined,
          artificialAnalysisApiKey: aaKeyInput || undefined,
          linuxdoApiKey: linuxdoKeyInput || undefined,
          linuxdoApiUsername: linuxdoUsername,
          linuxdoFeedUrl,
          linuxdoBaseUrl,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "保存失败");
      setCurrent(d.settings);
      setUsage(d.usage);
      setApiKeyInput("");
      setGithubTokenInput("");
      setOpenalexKeyInput("");
      setAaKeyInput("");
      setLinuxdoKeyInput("");
      setLlmConfigured(Boolean(d.settings?.apiKeySet));
      setSaveNotice("设置已保存");
      triggerRefresh();
    } catch (err) {
      setSaveNotice(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          baseUrl,
          apiKey: apiKeyInput || undefined,
          model: fastModel || smartModel,
          effort: fastEffort,
        }),
      });
      const d = await res.json();
      setTestResult({ ok: Boolean(d.ok), message: d.message || "测试完成" });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : "测试失败",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
        onClick={closeSettings}
      />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-ink">系统与大模型设置</h2>
            <p className="mt-0.5 text-xs text-ink-subtle">
              配置保存在本地 SQLite 数据库中，无需重启容器即可生效
            </p>
          </div>
          <button
            onClick={closeSettings}
            className="rounded-md p-1.5 text-ink-subtle hover:bg-surface-subtle hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5 text-sm">
          {/* Token Usage Ledger */}
          {usage && (
            <section className="rounded-lg border border-border bg-surface-subtle/50 p-4">
              <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Coins className="h-3.5 w-3.5 text-accent" />
                Token 用量账本
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-ink-subtle">今日消耗</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
                    {formatCompactNumber(usage.todayTokens)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-ink-subtle">今日调用</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
                    {usage.todayCalls} 次
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-ink-subtle">本月累计</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
                    {formatCompactNumber(usage.monthTokens)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-ink-subtle">本月调用</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
                    {usage.monthCalls} 次
                  </div>
                </div>
              </div>
              {Object.keys(usage.byTask).length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/70 pt-2.5">
                  {Object.entries(usage.byTask).map(([k, v]) => (
                    <span
                      key={k}
                      className="rounded bg-surface px-2 py-0.5 text-[11px] tabular-nums text-ink-muted ring-1 ring-border"
                    >
                      {TASK_LABELS[k] || k}: {formatCompactNumber(v)}
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* LLM Provider Presets */}
          <section className="space-y-3">
            <label className="block text-xs font-semibold text-ink">
              大模型服务商（OpenAI 兼容协议）
            </label>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <button
                  key={p.id}
                  onClick={() => selectPreset(p)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                    provider === p.id
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-border bg-surface text-ink-muted hover:text-ink"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {activePreset?.note && (
              <p className="text-xs text-ink-subtle">{activePreset.note}</p>
            )}

            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-ink-muted">API Key</label>
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={
                    current?.apiKeySet
                      ? `已配置（${current.apiKeyMasked}），留空保留原值`
                      : "输入 sk-..."
                  }
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-ink-muted">Base URL</label>
                <input
                  type="text"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.deepseek.com/v1"
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 font-mono text-xs text-ink outline-none focus:border-accent"
                />
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-medium text-ink-muted">
                  模型与思考深度（点 ▼ 展开全部模型，也可直接输入自定义 ID）
                </span>
                <div className="flex items-center gap-2">
                  {fetchModelsMsg && (
                    <span
                      className={`text-[11px] ${
                        fetchModelsMsg.ok
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-red-600 dark:text-red-400"
                      }`}
                    >
                      {fetchModelsMsg.text}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleFetchModels}
                    disabled={fetchingModels}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-muted transition hover:border-accent hover:text-accent disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${fetchingModels ? "animate-spin text-accent" : ""}`}
                    />
                    拉取远程模型列表
                  </button>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-surface-subtle/30 p-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    批处理轻量模型（每日翻译/晨报）
                  </label>
                  <ModelCombobox
                    value={fastModel}
                    onChange={setFastModel}
                    options={fastModelList}
                    hints={activePreset?.modelHints}
                    ariaLabel="批处理轻量模型"
                    placeholder="选择或输入轻量模型 ID..."
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-muted">
                    思考深度（Effort）
                  </label>
                  <select
                    value={fastEffort}
                    onChange={(e) => setFastEffort(e.target.value as ReasoningEffort)}
                    className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                  >
                    {effortOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label} — {opt.hint}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-surface-subtle/30 p-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    深度精读模型（按需点击触发）
                  </label>
                  <ModelCombobox
                    value={smartModel}
                    onChange={setSmartModel}
                    options={smartModelList}
                    hints={activePreset?.modelHints}
                    ariaLabel="深度精读模型"
                    placeholder="选择或输入深度模型 ID..."
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-muted">
                    思考深度（Effort）
                  </label>
                  <select
                    value={smartEffort}
                    onChange={(e) => setSmartEffort(e.target.value as ReasoningEffort)}
                    className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                  >
                    {effortOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label} — {opt.hint}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={handleTest}
                disabled={testing}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-surface-subtle disabled:opacity-60"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Zap className="h-3.5 w-3.5 text-accent" />
                )}
                测试连通性
              </button>
              {testResult && (
                <span
                  className={`inline-flex items-center gap-1 text-xs ${
                    testResult.ok
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5" />
                  )}
                  {testResult.message}
                </span>
              )}
            </div>
          </section>

          {/* Cost & Sync Controls */}
          <section className="space-y-3 border-t border-border pt-4">
            <label className="block text-xs font-semibold text-ink">
              省 Token 与同步策略
            </label>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border p-3">
              <input
                type="checkbox"
                checked={skipCommunityTop5}
                onChange={(e) => setSkipCommunityTop5(e.target.checked)}
                className="mt-0.5 rounded border-border accent-accent"
              />
              <div>
                <div className="text-xs font-medium text-ink">
                  极简省 Token 模式（跳过每日社区 Top 5 评论摘要）
                </div>
                <div className="text-[11px] text-ink-subtle">
                  开启后每日自动任务仅做批量英文标题翻译（~3k tokens/天），评论摘要仅在你点击按钮时按需触发
                </div>
              </div>
            </label>
            <div>
              <label className="mb-1 block text-xs text-ink-muted">
                每日自动抓取时间（Cron，重启后生效，默认北京时间 07:30）
              </label>
              <input
                type="text"
                value={syncCron}
                onChange={(e) => setSyncCron(e.target.value)}
                className="w-48 rounded-md border border-border bg-surface px-3 py-1.5 font-mono text-xs text-ink outline-none focus:border-accent"
              />
            </div>
          </section>

          {/* Optional Data Source Tokens */}
          <section className="space-y-3 border-t border-border pt-4">
            <label className="block text-xs font-semibold text-ink">
              数据源加速 Token（全部可选）
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-ink-muted">
                  GitHub Personal Access Token（提升 API 限额至 5000 次/时并启用 ClickHouse 实时增量）
                </label>
                <input
                  type="password"
                  value={githubTokenInput}
                  onChange={(e) => setGithubTokenInput(e.target.value)}
                  placeholder={
                    current?.githubTokenSet
                      ? `已配置（${current.githubTokenMasked}），留空保留`
                      : "ghp_...（可选）"
                  }
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-ink-muted">
                  Artificial Analysis API Key（免费申请，解锁 Intelligence Index、输出速度 tok/s 与首字延迟 TTFT；未填时自动使用 LMArena ELO × OpenRouter 公开定价）
                </label>
                <input
                  type="password"
                  value={aaKeyInput}
                  onChange={(e) => setAaKeyInput(e.target.value)}
                  placeholder={
                    current?.artificialAnalysisApiKeySet
                      ? `已配置（${current.artificialAnalysisApiKeyMasked}），留空保留`
                      : "aa_...（可选）"
                  }
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-ink-muted">
                  OpenAlex 免费 API Key
                </label>
                <input
                  type="password"
                  value={openalexKeyInput}
                  onChange={(e) => setOpenalexKeyInput(e.target.value)}
                  placeholder={current?.openalexApiKeySet ? "已配置，留空保留" : "可选"}
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-ink-muted">
                  Linux.do 用户名 / API Key（可选）
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={linuxdoUsername}
                    onChange={(e) => setLinuxdoUsername(e.target.value)}
                    placeholder="用户名"
                    className="w-28 rounded-md border border-border bg-surface px-2 py-2 text-xs text-ink outline-none focus:border-accent"
                  />
                  <input
                    type="password"
                    value={linuxdoKeyInput}
                    onChange={(e) => setLinuxdoKeyInput(e.target.value)}
                    placeholder={current?.linuxdoApiKeySet ? "已配置" : "Api-Key"}
                    className="flex-1 rounded-md border border-border bg-surface px-2 py-2 text-xs text-ink outline-none focus:border-accent"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-ink-muted">
                  Linux.do 自定义 RSS / JSON 镜像地址（直连如遇 Cloudflare 校验，可填授权 RSS（含 api_key）或自建 RSSHub / 镜像地址）
                </label>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={linuxdoFeedUrl}
                    onChange={(e) => setLinuxdoFeedUrl(e.target.value)}
                    placeholder="https://linux.do/latest.rss?api_key=..."
                    className="sm:col-span-2 rounded-md border border-border bg-surface px-3 py-2 font-mono text-xs text-ink outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    value={linuxdoBaseUrl}
                    onChange={(e) => setLinuxdoBaseUrl(e.target.value)}
                    placeholder="Base URL: https://linux.do"
                    className="rounded-md border border-border bg-surface px-3 py-2 font-mono text-xs text-ink outline-none focus:border-accent"
                  />
                </div>
              </div>
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between border-t border-border bg-surface-subtle/40 px-6 py-3">
          <span className="text-xs text-emerald-600 dark:text-emerald-400">
            {saveNotice}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={closeSettings}
              className="rounded-md border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
            >
              取消
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-1.5 text-xs font-medium text-white transition hover:bg-accent-hover disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存设置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
