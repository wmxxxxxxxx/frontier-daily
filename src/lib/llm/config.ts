import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { maskSecret } from "@/lib/utils";
import {
  EFFORT_VALUES,
  PROVIDER_PRESETS,
  type ProviderId,
  type ReasoningEffort,
} from "./presets";

export interface EffectiveSettings {
  provider: ProviderId;
  baseUrl: string;
  apiKey: string;
  fastModel: string;
  smartModel: string;
  fastEffort: ReasoningEffort;
  smartEffort: ReasoningEffort;
  syncCron: string;
  skipCommunityTop5Summary: boolean;
  hideCuratedGithubLists: boolean;
  githubToken: string;
  openalexApiKey: string;
  artificialAnalysisApiKey: string;
  linuxdoApiKey: string;
  linuxdoApiUsername: string;
  linuxdoFeedUrl: string;
  linuxdoBaseUrl: string;
}

export interface MaskedSettings {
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

const SETTING_KEYS = [
  "llm_provider",
  "llm_base_url",
  "llm_api_key",
  "llm_fast_model",
  "llm_smart_model",
  "llm_fast_effort",
  "llm_smart_effort",
  "sync_cron",
  "skip_community_top5_summary",
  "hide_curated_github_lists",
  "github_token",
  "openalex_api_key",
  "artificial_analysis_api_key",
  "linuxdo_api_key",
  "linuxdo_api_username",
  "linuxdo_feed_url",
  "linuxdo_base_url",
  "horizon_config_json",
] as const;

function normalizeEffort(
  raw: string | undefined,
  fallback: ReasoningEffort
): ReasoningEffort {
  const val = (raw || "").trim().toLowerCase() as ReasoningEffort;
  return EFFORT_VALUES.includes(val) ? val : fallback;
}

export function getAllSettingRows(): Record<string, string> {
  const db = getDb();
  const rows = db.select().from(schema.appSettings).all();
  const map: Record<string, string> = {};
  for (const row of rows) {
    map[row.key] = row.value;
  }
  return map;
}

export function getEffectiveSettings(): EffectiveSettings {
  const saved = getAllSettingRows();
  const rawProvider = (
    saved.llm_provider ||
    process.env.LLM_PROVIDER ||
    "deepseek"
  ).toLowerCase() as ProviderId;
  const provider: ProviderId = rawProvider in PROVIDER_PRESETS ? rawProvider : "custom";
  const preset = PROVIDER_PRESETS[provider];

  const baseUrl = (
    saved.llm_base_url ||
    process.env.LLM_BASE_URL ||
    preset.baseUrl
  ).replace(/\/+$/, "");

  const apiKey = saved.llm_api_key ?? process.env.LLM_API_KEY ?? "";
  const fastModel =
    saved.llm_fast_model || process.env.LLM_FAST_MODEL || preset.fastModel;
  const smartModel =
    saved.llm_smart_model || process.env.LLM_SMART_MODEL || preset.smartModel;
  const fastEffort = normalizeEffort(
    saved.llm_fast_effort || process.env.LLM_FAST_EFFORT,
    preset.fastEffort
  );
  const smartEffort = normalizeEffort(
    saved.llm_smart_effort || process.env.LLM_SMART_EFFORT,
    preset.smartEffort
  );

  return {
    provider,
    baseUrl,
    apiKey: apiKey.trim(),
    fastModel: fastModel.trim(),
    smartModel: smartModel.trim(),
    fastEffort,
    smartEffort,
    syncCron: saved.sync_cron || process.env.SYNC_CRON || "30 7 * * *",
    skipCommunityTop5Summary: saved.skip_community_top5_summary === "1",
    hideCuratedGithubLists: saved.hide_curated_github_lists !== "0",
    githubToken: (saved.github_token ?? process.env.GITHUB_TOKEN ?? "").trim(),
    openalexApiKey: (
      saved.openalex_api_key ??
      process.env.OPENALEX_API_KEY ??
      ""
    ).trim(),
    artificialAnalysisApiKey: (
      saved.artificial_analysis_api_key ??
      process.env.ARTIFICIAL_ANALYSIS_API_KEY ??
      ""
    ).trim(),
    linuxdoApiKey: (
      saved.linuxdo_api_key ??
      process.env.LINUXDO_API_KEY ??
      ""
    ).trim(),
    linuxdoApiUsername: (
      saved.linuxdo_api_username ??
      process.env.LINUXDO_API_USERNAME ??
      ""
    ).trim(),
    linuxdoFeedUrl: (
      saved.linuxdo_feed_url ??
      process.env.LINUXDO_FEED_URL ??
      ""
    ).trim(),
    linuxdoBaseUrl: (
      saved.linuxdo_base_url ||
      process.env.LINUXDO_BASE_URL ||
      "https://linux.do"
    )
      .trim()
      .replace(/\/+$/, ""),
  };
}

export function getMaskedSettings(): MaskedSettings {
  const s = getEffectiveSettings();
  return {
    provider: s.provider,
    baseUrl: s.baseUrl,
    apiKeySet: Boolean(s.apiKey),
    apiKeyMasked: maskSecret(s.apiKey),
    fastModel: s.fastModel,
    smartModel: s.smartModel,
    fastEffort: s.fastEffort,
    smartEffort: s.smartEffort,
    syncCron: s.syncCron,
    skipCommunityTop5Summary: s.skipCommunityTop5Summary,
    hideCuratedGithubLists: s.hideCuratedGithubLists,
    githubTokenSet: Boolean(s.githubToken),
    githubTokenMasked: maskSecret(s.githubToken),
    openalexApiKeySet: Boolean(s.openalexApiKey),
    artificialAnalysisApiKeySet: Boolean(s.artificialAnalysisApiKey),
    artificialAnalysisApiKeyMasked: maskSecret(s.artificialAnalysisApiKey),
    linuxdoApiKeySet: Boolean(s.linuxdoApiKey),
    linuxdoApiUsername: s.linuxdoApiUsername,
    linuxdoFeedUrl: s.linuxdoFeedUrl,
    linuxdoBaseUrl: s.linuxdoBaseUrl,
  };
}

export function upsertSetting(key: (typeof SETTING_KEYS)[number], value: string) {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .select()
    .from(schema.appSettings)
    .where(eq(schema.appSettings.key, key))
    .get();
  if (existing) {
    db.update(schema.appSettings)
      .set({ value, updatedAt: now })
      .where(eq(schema.appSettings.key, key))
      .run();
  } else {
    db.insert(schema.appSettings)
      .values({ key, value, updatedAt: now })
      .run();
  }
}

export function isLlmConfigured(): boolean {
  const s = getEffectiveSettings();
  return Boolean(s.apiKey && s.baseUrl && (s.fastModel || s.smartModel));
}
