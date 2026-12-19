import { NextResponse } from "next/server";
import { gte } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { getMaskedSettings, upsertSetting } from "@/lib/llm/config";
import { EFFORT_OPTIONS, PROVIDER_LIST } from "@/lib/llm/presets";
import { todayDateStr } from "@/lib/utils";

export const dynamic = "force-dynamic";

const EffortEnum = z.enum([
  "default",
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

const UpdateSchema = z.object({
  provider: z.enum(["deepseek", "gemini", "openai", "qwen", "custom"]).optional(),
  baseUrl: z.string().optional(),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
  fastModel: z.string().optional(),
  smartModel: z.string().optional(),
  fastEffort: EffortEnum.optional(),
  smartEffort: EffortEnum.optional(),
  syncCron: z.string().optional(),
  skipCommunityTop5Summary: z.boolean().optional(),
  hideCuratedGithubLists: z.boolean().optional(),
  githubToken: z.string().optional(),
  clearGithubToken: z.boolean().optional(),
  openalexApiKey: z.string().optional(),
  artificialAnalysisApiKey: z.string().optional(),
  clearArtificialAnalysisApiKey: z.boolean().optional(),
  linuxdoApiKey: z.string().optional(),
  clearLinuxdoApiKey: z.boolean().optional(),
  linuxdoApiUsername: z.string().optional(),
  linuxdoFeedUrl: z.string().optional(),
  linuxdoBaseUrl: z.string().optional(),
});

function getTokenStats() {
  const db = getDb();
  const todayPrefix = todayDateStr();
  const monthPrefix = todayPrefix.slice(0, 7);
  const rows = db
    .select()
    .from(schema.llmUsageLogs)
    .where(gte(schema.llmUsageLogs.createdAt, `${monthPrefix}-01`))
    .all();

  let todayTokens = 0;
  let todayCalls = 0;
  let monthTokens = 0;
  let monthCalls = 0;
  const byTask: Record<string, number> = {};

  for (const r of rows) {
    monthTokens += r.totalTokens;
    monthCalls++;
    byTask[r.taskType] = (byTask[r.taskType] || 0) + r.totalTokens;
    if (r.createdAt.slice(0, 10) === todayPrefix) {
      todayTokens += r.totalTokens;
      todayCalls++;
    }
  }

  return {
    todayTokens,
    todayCalls,
    monthTokens,
    monthCalls,
    byTask,
  };
}

export async function GET() {
  return NextResponse.json({
    settings: getMaskedSettings(),
    presets: PROVIDER_LIST,
    effortOptions: EFFORT_OPTIONS,
    usage: getTokenStats(),
  });
}

export async function PUT(req: Request) {
  const raw = await req.json().catch(() => null);
  const parsed = UpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "参数格式不正确", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const d = parsed.data;
  if (d.provider !== undefined) upsertSetting("llm_provider", d.provider);
  if (d.baseUrl !== undefined) upsertSetting("llm_base_url", d.baseUrl.trim());
  if (d.clearApiKey) {
    upsertSetting("llm_api_key", "");
  } else if (d.apiKey !== undefined && d.apiKey.trim() !== "") {
    upsertSetting("llm_api_key", d.apiKey.trim());
  }
  if (d.fastModel !== undefined) upsertSetting("llm_fast_model", d.fastModel.trim());
  if (d.smartModel !== undefined) upsertSetting("llm_smart_model", d.smartModel.trim());
  if (d.fastEffort !== undefined) upsertSetting("llm_fast_effort", d.fastEffort);
  if (d.smartEffort !== undefined) upsertSetting("llm_smart_effort", d.smartEffort);
  if (d.syncCron !== undefined) upsertSetting("sync_cron", d.syncCron.trim());
  if (d.skipCommunityTop5Summary !== undefined) {
    upsertSetting(
      "skip_community_top5_summary",
      d.skipCommunityTop5Summary ? "1" : "0"
    );
  }
  if (d.hideCuratedGithubLists !== undefined) {
    upsertSetting(
      "hide_curated_github_lists",
      d.hideCuratedGithubLists ? "1" : "0"
    );
  }
  if (d.clearGithubToken) {
    upsertSetting("github_token", "");
  } else if (d.githubToken !== undefined && d.githubToken.trim() !== "") {
    upsertSetting("github_token", d.githubToken.trim());
  }
  if (d.openalexApiKey !== undefined && d.openalexApiKey.trim() !== "") {
    upsertSetting("openalex_api_key", d.openalexApiKey.trim());
  }
  if (d.clearArtificialAnalysisApiKey) {
    upsertSetting("artificial_analysis_api_key", "");
  } else if (
    d.artificialAnalysisApiKey !== undefined &&
    d.artificialAnalysisApiKey.trim() !== ""
  ) {
    upsertSetting("artificial_analysis_api_key", d.artificialAnalysisApiKey.trim());
  }
  if (d.clearLinuxdoApiKey) {
    upsertSetting("linuxdo_api_key", "");
  } else if (d.linuxdoApiKey !== undefined && d.linuxdoApiKey.trim() !== "") {
    upsertSetting("linuxdo_api_key", d.linuxdoApiKey.trim());
  }
  if (d.linuxdoApiUsername !== undefined) {
    upsertSetting("linuxdo_api_username", d.linuxdoApiUsername.trim());
  }
  if (d.linuxdoFeedUrl !== undefined) {
    upsertSetting("linuxdo_feed_url", d.linuxdoFeedUrl.trim());
  }
  if (d.linuxdoBaseUrl !== undefined) {
    upsertSetting(
      "linuxdo_base_url",
      d.linuxdoBaseUrl.trim() || "https://linux.do"
    );
  }

  return NextResponse.json({
    ok: true,
    settings: getMaskedSettings(),
    usage: getTokenStats(),
  });
}
