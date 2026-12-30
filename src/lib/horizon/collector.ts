import { desc, eq } from "drizzle-orm";
import { getDb, getSqlite, schema } from "@/db";
import {
  COMMUNITY_DISPLAY_SOURCES,
  translateUntranslatedCommunityPosts,
} from "@/lib/collectors/community";
import { logLlmUsage } from "@/lib/llm/client";
import { getEffectiveSettings, isLlmConfigured } from "@/lib/llm/config";
import { safeJsonParse, todayDateStr } from "@/lib/utils";
import {
  buildSidecarRunPayload,
  getHorizonConfig,
  type HorizonProfileId,
  type HorizonSourceItem,
  type SidecarRunPayload,
} from "./config";

export interface HorizonBlock {
  id: string;
  title: string;
  content: string;
  primary: boolean;
}

export interface HorizonReference {
  title: string;
  url: string;
}

export interface SidecarEnrichedItem {
  itemId: string;
  profileId: string;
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

export interface SidecarRawItem {
  id: string;
  sourceType: string;
  title: string;
  url: string;
  discussionUrl?: string;
  author?: string;
  sourceLabel?: string;
  score?: number;
  commentsCount?: number;
  publishedAt: string;
}

export interface SidecarSourceOutcome {
  source: string;
  status: string;
  count: number;
  failures: string[];
}

export interface SidecarRunResult {
  runId: string;
  digestDate: string;
  modelMode: string;
  modelLabel: string;
  totalFetched: number;
  selectedCount: number;
  tokenUsage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  fetchReport: {
    status: string;
    sources: SidecarSourceOutcome[];
  };
  enrichedItems: SidecarEnrichedItem[];
  rawItems: SidecarRawItem[];
}

export interface SourceCheckResult {
  id: string;
  label: string;
  type: string;
  ok: boolean;
  statusCode?: number;
  itemCount?: number;
  latencyMs: number;
  error?: string;
}

export interface RecommendedSourceCandidate {
  id: string;
  type: HorizonSourceItem["type"];
  label: string;
  description: string;
  origin: "preset" | "ai" | "search";
  profile: HorizonProfileId;
  category: string;
  config: Record<string, unknown>;
  reachable: boolean;
  checkNote: string;
}

export interface SidecarRecommendRequest {
  interests: string;
  existingSources: HorizonSourceItem[];
  runtimeCredentials: {
    provider: string;
    baseUrl: string;
    apiKey: string;
    model: string;
  };
}

export interface SidecarRecommendResult {
  sources: RecommendedSourceCandidate[];
}

export interface HorizonSidecarClient {
  health(): Promise<{ ok: boolean; version?: string; error?: string }>;
  run(payload: SidecarRunPayload): Promise<SidecarRunResult>;
  recommend(payload: SidecarRecommendRequest): Promise<SidecarRecommendResult>;
  checkSources(sources: HorizonSourceItem[]): Promise<SourceCheckResult[]>;
}

export function getSidecarBaseUrl(): string {
  return (process.env.HORIZON_SIDECAR_URL || "http://horizon:8100").replace(/\/+$/, "");
}

async function sidecarFetch(url: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

export function createHttpHorizonClient(baseUrl = getSidecarBaseUrl()): HorizonSidecarClient {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return {
    async health() {
      try {
        const res = await sidecarFetch(`${cleanBase}/health`, { method: "GET" }, 3500);
        if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
        const data = (await res.json()) as { ok?: boolean; version?: string };
        return { ok: Boolean(data.ok), version: data.version };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Horizon 容器未连接",
        };
      }
    },
    async run(payload) {
      // Horizon pipeline can take 2-5 min on large source sets
      const res = await sidecarFetch(
        `${cleanBase}/run`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        420000
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`Horizon 执行失败 (${res.status}): ${errText.slice(0, 300)}`);
      }
      return (await res.json()) as SidecarRunResult;
    },
    async recommend(payload) {
      const res = await sidecarFetch(
        `${cleanBase}/recommend`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        60000
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`源推荐失败 (${res.status}): ${errText.slice(0, 240)}`);
      }
      return (await res.json()) as SidecarRecommendResult;
    },
    async checkSources(sources) {
      const res = await sidecarFetch(
        `${cleanBase}/check-sources`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sources }),
        },
        45000
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`源连通性检测失败 (${res.status}): ${errText.slice(0, 240)}`);
      }
      const data = (await res.json()) as { results?: SourceCheckResult[] };
      return data.results || [];
    },
  };
}

function isMostlyChinese(text: string): boolean {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  return cjk >= 4 && cjk >= text.length * 0.25;
}

function mapRawToCommunitySource(sourceType: string): string {
  if (sourceType === "hackernews") return "hn";
  return sourceType;
}

const DISPLAY_SOURCE_SET = new Set<string>(COMMUNITY_DISPLAY_SOURCES);

function backfillRawItemsToCommunity(
  rawItems: SidecarRawItem[],
  enrichedItems: SidecarEnrichedItem[],
  now: string
): number {
  const db = getDb();
  const enrichedTitleById = new Map<string, string>();
  const enrichedTitleByUrl = new Map<string, string>();
  for (const item of enrichedItems) {
    const titleZh = (item.titleZh || "").trim();
    if (!titleZh) continue;
    if (isMostlyChinese(titleZh) || titleZh !== (item.titleOrig || "").trim()) {
      if (item.itemId) enrichedTitleById.set(item.itemId, titleZh);
      if (item.url) enrichedTitleByUrl.set(item.url, titleZh);
    }
  }

  let untranslatedDisplayCount = 0;
  for (const raw of rawItems) {
    if (!raw.id || !raw.title || !raw.url) continue;
    const source = mapRawToCommunitySource(raw.sourceType);
    const hnNumericId = source === "hn" ? raw.id.split(":").pop() || raw.id : null;
    const id = source === "hn" && hnNumericId ? `hn:${hnNumericId}` : `hz:${raw.id}`;
    const externalId = source === "hn" && hnNumericId ? hnNumericId : raw.id;
    const rawTitle = raw.title.trim();
    const zh = isMostlyChinese(rawTitle);
    const enrichedTitle =
      enrichedTitleById.get(raw.id) ??
      enrichedTitleById.get(id) ??
      enrichedTitleByUrl.get(raw.url) ??
      null;
    const resolvedTitleZh = zh ? rawTitle : enrichedTitle;

    const existing = db
      .select({ id: schema.communityPosts.id, titleZh: schema.communityPosts.titleZh })
      .from(schema.communityPosts)
      .where(eq(schema.communityPosts.id, id))
      .get();
    if (existing) {
      db.update(schema.communityPosts)
        .set({
          externalId,
          score: raw.score ?? 0,
          commentsCount: raw.commentsCount ?? 0,
          ...(!existing.titleZh && resolvedTitleZh ? { titleZh: resolvedTitleZh } : {}),
        })
        .where(eq(schema.communityPosts.id, id))
        .run();
      if (DISPLAY_SOURCE_SET.has(source) && !existing.titleZh && !resolvedTitleZh) {
        untranslatedDisplayCount++;
      }
      continue;
    }
    db.insert(schema.communityPosts)
      .values({
        id,
        source,
        externalId,
        title: rawTitle,
        titleZh: resolvedTitleZh,
        url: raw.url,
        discussionUrl: raw.discussionUrl || raw.url,
        author: raw.author || "",
        nodeOrTag: raw.sourceLabel || source,
        score: raw.score ?? 0,
        commentsCount: raw.commentsCount ?? 0,
        publishedAt: raw.publishedAt || now,
        tagsJson: "[]",
        clusterTopic: null,
        takeawayZh: null,
        debatePointsJson: "[]",
        isChineseSource: zh ? 1 : 0,
        fetchedAt: now,
      })
      .run();
    if (DISPLAY_SOURCE_SET.has(source) && !resolvedTitleZh) {
      untranslatedDisplayCount++;
    }
  }
  return untranslatedDisplayCount;
}

export async function collectHorizon(options?: {
  client?: HorizonSidecarClient;
  digestDate?: string;
  translateCommunity?: () => Promise<string[]>;
}): Promise<{
  fetched: number;
  inserted: number;
  errors: string[];
  digestDate?: string;
  runId?: string;
}> {
  if (!isLlmConfigured()) {
    return {
      fetched: 0,
      inserted: 0,
      errors: ["未配置大模型 API Key，请先在右上角「设置」中配置后再生成 Horizon 精选。"],
    };
  }

  const client = options?.client ?? createHttpHorizonClient();
  const horizonCfg = getHorizonConfig();
  const llm = getEffectiveSettings();
  const payload = buildSidecarRunPayload(horizonCfg, llm);
  const now = new Date().toISOString();

  let runResult: SidecarRunResult;
  try {
    runResult = await client.run(payload);
  } catch (err) {
    return {
      fetched: 0,
      inserted: 0,
      errors: [err instanceof Error ? err.message : String(err)],
    };
  }

  const digestDate = options?.digestDate || runResult.digestDate || todayDateStr();
  const sourceErrors = (runResult.fetchReport?.sources || []).flatMap((s) =>
    (s.failures || []).map((f) => `${s.source}: ${f}`)
  );

  const db = getDb();
  const sqlite = getSqlite();

  // Atomic per-day replacement ensures same-day reruns never leave partial/duplicate rows
  const tx = sqlite.transaction(() => {
    db.delete(schema.horizonItems)
      .where(eq(schema.horizonItems.digestDate, digestDate))
      .run();

    const existingDigest = db
      .select({ digestDate: schema.horizonDigests.digestDate })
      .from(schema.horizonDigests)
      .where(eq(schema.horizonDigests.digestDate, digestDate))
      .get();

    const digestValues = {
      digestDate,
      runId: runResult.runId,
      modelMode: runResult.modelMode || payload.modelMode,
      modelLabel: runResult.modelLabel || payload.modelLabel,
      totalFetched: runResult.totalFetched ?? 0,
      selectedCount: runResult.enrichedItems.length,
      sourceReportJson: JSON.stringify(runResult.fetchReport || {}),
      tokenUsageJson: JSON.stringify(runResult.tokenUsage || {}),
      status: sourceErrors.length > 0 ? "partial" : "success",
      updatedAt: now,
    };

    if (existingDigest) {
      db.update(schema.horizonDigests)
        .set(digestValues)
        .where(eq(schema.horizonDigests.digestDate, digestDate))
        .run();
    } else {
      db.insert(schema.horizonDigests)
        .values({ ...digestValues, createdAt: now })
        .run();
    }

    for (const item of runResult.enrichedItems) {
      db.insert(schema.horizonItems)
        .values({
          digestDate,
          itemId: item.itemId,
          profileId: item.profileId || "tech-news",
          profileNameZh: item.profileNameZh || "科技新闻",
          category: item.category || "ai-cs",
          sourceType: item.sourceType || "rss",
          sourceLabel: item.sourceLabel || item.sourceType || "",
          titleZh: item.titleZh || item.titleOrig,
          titleOrig: item.titleOrig || "",
          url: item.url,
          discussionUrl: item.discussionUrl || item.url,
          author: item.author || "",
          publishedAt: item.publishedAt || now,
          score: Number(item.score ?? 0),
          scoreReason: item.scoreReason || "",
          summaryZh: item.summaryZh || "",
          blocksJson: JSON.stringify(item.blocks || []),
          referencesJson: JSON.stringify(item.references || []),
          tagsJson: JSON.stringify(item.tags || []),
          createdAt: now,
        })
        .run();
    }

    return backfillRawItemsToCommunity(
      runResult.rawItems || [],
      runResult.enrichedItems || [],
      now
    );
  });
  const untranslatedCommunityCount = tx();

  const translateErrors =
    untranslatedCommunityCount > 0
      ? await (options?.translateCommunity ?? translateUntranslatedCommunityPosts)()
      : [];

  if (runResult.tokenUsage && runResult.tokenUsage.totalTokens > 0) {
    logLlmUsage({
      taskType: "horizon_pipeline",
      provider: llm.provider,
      model: runResult.modelLabel || payload.modelLabel,
      usage: {
        promptTokens: runResult.tokenUsage.inputTokens || 0,
        completionTokens: runResult.tokenUsage.outputTokens || 0,
        totalTokens: runResult.tokenUsage.totalTokens || 0,
      },
    });
  }

  return {
    fetched: runResult.totalFetched ?? runResult.rawItems?.length ?? 0,
    inserted: runResult.enrichedItems.length,
    errors: [...sourceErrors, ...translateErrors],
    digestDate,
    runId: runResult.runId,
  };
}

export function getHorizonDigestView(options?: {
  date?: string;
  profile?: string;
}) {
  const db = getDb();
  const digestRows = db
    .select()
    .from(schema.horizonDigests)
    .orderBy(desc(schema.horizonDigests.digestDate))
    .limit(30)
    .all();

  const availableDates = digestRows.map((d) => d.digestDate);
  const selectedDate =
    options?.date && availableDates.includes(options.date)
      ? options.date
      : availableDates[0] || null;

  const digestRow = selectedDate
    ? digestRows.find((d) => d.digestDate === selectedDate) ?? null
    : null;

  const profileFilter = options?.profile && options.profile !== "all" ? options.profile : null;

  const rawItems = selectedDate
    ? db
        .select()
        .from(schema.horizonItems)
        .where(eq(schema.horizonItems.digestDate, selectedDate))
        .orderBy(desc(schema.horizonItems.score), desc(schema.horizonItems.publishedAt))
        .all()
    : [];

  const profileCounts: Record<string, number> = { all: rawItems.length };
  for (const r of rawItems) {
    profileCounts[r.profileId] = (profileCounts[r.profileId] || 0) + 1;
  }

  const items = rawItems
    .filter((r) => !profileFilter || r.profileId === profileFilter)
    .map((r) => ({
      id: r.id,
      itemId: r.itemId,
      digestDate: r.digestDate,
      profileId: r.profileId,
      profileNameZh: r.profileNameZh,
      category: r.category,
      sourceType: r.sourceType,
      sourceLabel: r.sourceLabel,
      titleZh: r.titleZh,
      titleOrig: r.titleOrig,
      url: r.url,
      discussionUrl: r.discussionUrl,
      author: r.author,
      publishedAt: r.publishedAt,
      score: r.score,
      scoreReason: r.scoreReason,
      summaryZh: r.summaryZh,
      blocks: safeJsonParse<HorizonBlock[]>(r.blocksJson, []),
      references: safeJsonParse<HorizonReference[]>(r.referencesJson, []),
      tags: safeJsonParse<string[]>(r.tagsJson, []),
    }));

  const digest = digestRow
    ? {
        digestDate: digestRow.digestDate,
        runId: digestRow.runId,
        modelMode: digestRow.modelMode,
        modelLabel: digestRow.modelLabel,
        totalFetched: digestRow.totalFetched,
        selectedCount: digestRow.selectedCount,
        sourceReport: safeJsonParse<{
          status?: string;
          sources?: SidecarSourceOutcome[];
        }>(digestRow.sourceReportJson, {}),
        tokenUsage: safeJsonParse<{
          inputTokens?: number;
          outputTokens?: number;
          totalTokens?: number;
        }>(digestRow.tokenUsageJson, {}),
        status: digestRow.status,
        updatedAt: digestRow.updatedAt,
      }
    : null;

  return {
    availableDates,
    selectedDate,
    digest,
    profileCounts,
    items,
  };
}
