import { and, desc, eq } from "drizzle-orm";
import { parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { getDb, schema } from "@/db";
import { getEffectiveSettings } from "@/lib/llm/config";
import {
  fetchWithTimeout,
  isOpenSourceLicense,
  todayDateStr,
} from "@/lib/utils";

interface LmArenaRow {
  model_name?: string;
  organization?: string;
  license?: string;
  rating?: number | bigint;
  rating_lower?: number | bigint;
  rating_upper?: number | bigint;
  vote_count?: number | bigint;
  rank?: number | bigint;
  category?: string;
  leaderboard_publish_date?: string;
}

interface SweBenchResult {
  name?: string;
  resolved?: number;
  date?: string;
  site?: string;
  verified?: boolean;
  checked?: boolean;
  oss?: boolean;
  agent?: string;
  agent_org?: string;
  instance_cost?: number;
  cost?: number;
  warning?: string | null;
}

const LMARENA_TRACKS: Array<{
  subset: string;
  track: string;
  categoryFilter: string;
  subCategory: string;
}> = [
  { subset: "text", track: "text", categoryFilter: "overall", subCategory: "overall" },
  { subset: "webdev", track: "coding", categoryFilter: "overall", subCategory: "overall" },
  { subset: "agent", track: "agent", categoryFilter: "overall", subCategory: "overall" },
  { subset: "vision", track: "vision", categoryFilter: "overall", subCategory: "overall" },
  {
    subset: "text_to_image",
    track: "text_to_image",
    categoryFilter: "overall",
    subCategory: "overall",
  },
  {
    subset: "text_to_video",
    track: "text_to_video",
    categoryFilter: "overall",
    subCategory: "overall",
  },
];

function toNum(v: number | bigint | undefined | null): number | null {
  if (v === undefined || v === null) return null;
  const n = typeof v === "bigint" ? Number(v) : Number(v);
  return Number.isFinite(n) ? n : null;
}

async function fetchParquetRows(subset: string): Promise<LmArenaRow[]> {
  const urls = [
    `https://hf-mirror.com/datasets/lmarena-ai/leaderboard-dataset/resolve/main/${subset}/latest-00000-of-00001.parquet`,
    `https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/resolve/main/${subset}/latest-00000-of-00001.parquet`,
  ];
  let lastErr: unknown;
  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, { timeoutMs: 25000 });
      if (!res.ok) {
        lastErr = new Error(`${url} -> HTTP ${res.status}`);
        continue;
      }
      const arrBuf = await res.arrayBuffer();
      const rows = (await parquetReadObjects({
        file: arrBuf,
        compressors,
      })) as LmArenaRow[];
      if (rows.length > 0) return rows;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(`无法加载 LMArena ${subset} 榜单数据`);
}

async function fetchSweBenchVerified(): Promise<SweBenchResult[]> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github.raw",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const urls = [
    {
      url: "https://api.github.com/repos/swe-bench/swe-bench.github.io/contents/data/leaderboards.json",
      headers,
    },
    {
      url: "https://raw.githubusercontent.com/swe-bench/swe-bench.github.io/master/data/leaderboards.json",
      headers: {},
    },
  ];
  let lastErr: unknown;
  for (const target of urls) {
    try {
      const res = await fetchWithTimeout(target.url, {
        timeoutMs: 20000,
        headers: target.headers,
      });
      if (!res.ok) {
        lastErr = new Error(`${target.url} -> HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as {
        leaderboards?: Array<{ name?: string; results?: SweBenchResult[] }>;
      };
      const verified = data.leaderboards?.find(
        (b) => (b.name || "").toLowerCase() === "verified"
      );
      if (verified?.results?.length) {
        return verified.results;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error("无法加载 SWE-bench Verified 榜单");
}

export async function collectModels(): Promise<{
  fetched: number;
  inserted: number;
  errors: string[];
}> {
  const db = getDb();
  const snapshotDate = todayDateStr();
  const now = new Date().toISOString();
  let fetched = 0;
  let inserted = 0;
  const errors: string[] = [];

  // Map previous snapshot ranks per track for delta calculation
  const prevRanksByTrack = new Map<string, Map<string, number>>();
  for (const track of [
    "text",
    "coding",
    "agent",
    "vision",
    "text_to_image",
    "text_to_video",
    "swe_bench",
  ]) {
    const prevDateRow = db
      .select({ snapshotDate: schema.modelRankings.snapshotDate })
      .from(schema.modelRankings)
      .where(eq(schema.modelRankings.track, track))
      .orderBy(desc(schema.modelRankings.snapshotDate))
      .all()
      .find((r) => r.snapshotDate < snapshotDate);

    if (prevDateRow) {
      const prevRows = db
        .select({
          modelName: schema.modelRankings.modelName,
          rank: schema.modelRankings.rank,
        })
        .from(schema.modelRankings)
        .where(
          and(
            eq(schema.modelRankings.track, track),
            eq(schema.modelRankings.snapshotDate, prevDateRow.snapshotDate)
          )
        )
        .all();
      const map = new Map<string, number>();
      for (const p of prevRows) map.set(p.modelName, p.rank);
      prevRanksByTrack.set(track, map);
    }
  }

  // Delete today's breakouts so re-running sync stays clean & idempotent
  db.delete(schema.modelBreakouts)
    .where(eq(schema.modelBreakouts.detectedDate, snapshotDate))
    .run();

  const breakoutsToInsert: Array<typeof schema.modelBreakouts.$inferInsert> = [];

  // 1. LMArena tracks
  for (const cfg of LMARENA_TRACKS) {
    try {
      const rows = await fetchParquetRows(cfg.subset);
      // Filter target category; fall back to first available category if 'overall' missing
      let filtered = rows.filter(
        (r) => (r.category || "overall").toLowerCase() === cfg.categoryFilter
      );
      if (filtered.length === 0 && rows.length > 0) {
        const firstCat = rows[0].category || "overall";
        filtered = rows.filter((r) => (r.category || "overall") === firstCat);
      }

      // Take latest publish date inside the parquet if multiple exist
      const dates = filtered
        .map((r) => String(r.leaderboard_publish_date || ""))
        .filter(Boolean)
        .sort();
      const latestPubDate = dates[dates.length - 1] || snapshotDate;
      if (dates.length > 0) {
        filtered = filtered.filter(
          (r) => String(r.leaderboard_publish_date || "") === latestPubDate
        );
      }

      // Deduplicate by model_name and sort by score DESC
      const byModel = new Map<string, LmArenaRow>();
      for (const r of filtered) {
        const name = (r.model_name || "").trim();
        if (!name) continue;
        const score = toNum(r.rating);
        if (score === null) continue;
        const existing = byModel.get(name);
        if (!existing || (toNum(existing.rating) ?? -Infinity) < score) {
          byModel.set(name, r);
        }
      }

      const sorted = Array.from(byModel.values())
        .sort((a, b) => (toNum(b.rating) ?? 0) - (toNum(a.rating) ?? 0))
        .slice(0, 35);

      fetched += sorted.length;
      const prevMap = prevRanksByTrack.get(cfg.track);

      for (let i = 0; i < sorted.length; i++) {
        const row = sorted[i];
        const modelName = String(row.model_name).trim();
        const score = Math.round((toNum(row.rating) ?? 0) * 10) / 10;
        const rank = i + 1;
        const prevRank = prevMap?.get(modelName);
        const rankDelta = prevRank !== undefined ? prevRank - rank : null;
        const nextScore = sorted[i + 1] ? toNum(sorted[i + 1].rating) ?? score : score;
        const marginToNext = score - nextScore;

        const isNewTop5 = prevMap !== undefined && prevRank === undefined && rank <= 5;
        const isJumpTop5 =
          prevRank !== undefined && rank <= 5 && prevRank - rank >= 3;
        const isDominantLeader =
          rank === 1 &&
          (cfg.track === "text" || cfg.track === "coding" || cfg.track === "text_to_video") &&
          marginToNext >= 6;
        const isBreakout = isNewTop5 || isJumpTop5 || isDominantLeader ? 1 : 0;

        const license = String(row.license || "Proprietary").trim();
        const values: typeof schema.modelRankings.$inferInsert = {
          track: cfg.track,
          source: "lmarena",
          subCategory: cfg.subCategory,
          modelName,
          organization: String(row.organization || "").trim(),
          license,
          isOpenSource: isOpenSourceLicense(license) ? 1 : 0,
          score,
          scoreLower:
            toNum(row.rating_lower) !== null
              ? Math.round((toNum(row.rating_lower) ?? 0) * 10) / 10
              : null,
          scoreUpper:
            toNum(row.rating_upper) !== null
              ? Math.round((toNum(row.rating_upper) ?? 0) * 10) / 10
              : null,
          votes: toNum(row.vote_count),
          rank,
          rankDelta,
          isBreakout,
          publishDate: latestPubDate,
          snapshotDate,
          extraJson: JSON.stringify({
            marginToNext: Math.round(marginToNext * 10) / 10,
          }),
          createdAt: now,
        };

        db.insert(schema.modelRankings)
          .values(values)
          .onConflictDoUpdate({
            target: [
              schema.modelRankings.track,
              schema.modelRankings.source,
              schema.modelRankings.subCategory,
              schema.modelRankings.modelName,
              schema.modelRankings.snapshotDate,
            ],
            set: {
              organization: values.organization,
              license: values.license,
              isOpenSource: values.isOpenSource,
              score: values.score,
              scoreLower: values.scoreLower,
              scoreUpper: values.scoreUpper,
              votes: values.votes,
              rank: values.rank,
              rankDelta: values.rankDelta,
              isBreakout: values.isBreakout,
              publishDate: values.publishDate,
              extraJson: values.extraJson,
              createdAt: now,
            },
          })
          .run();
        inserted++;

        if (isBreakout && rank <= 5) {
          const reason = isNewTop5
            ? `新晋空降 #${rank}`
            : isJumpTop5
              ? `跃升 ${rankDelta} 位至 #${rank}`
              : `领跑 #1，领先次名 +${marginToNext.toFixed(1)} ELO`;
          breakoutsToInsert.push({
            modelName,
            organization: values.organization || "",
            track: cfg.track,
            rank,
            score,
            headlineZh: `${modelName} · ${reason}`,
            summaryZh: `LMArena ${latestPubDate} 榜单更新：${modelName}（${values.organization || "未知厂商"}）当前评分 ${score.toFixed(1)} ELO。`,
            detectedDate: snapshotDate,
            createdAt: now,
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`LMArena(${cfg.subset}): ${msg}`);
    }
  }

  // 2. SWE-bench Verified
  try {
    const results = await fetchSweBenchVerified();
    const sorted = results
      .filter((r) => r.name && typeof r.resolved === "number")
      .sort((a, b) => (b.resolved ?? 0) - (a.resolved ?? 0))
      .slice(0, 35);

    fetched += sorted.length;
    const prevMap = prevRanksByTrack.get("swe_bench");

    for (let i = 0; i < sorted.length; i++) {
      const r = sorted[i];
      const modelName = String(r.name).trim();
      const score = Math.round((r.resolved ?? 0) * 100) / 100;
      const rank = i + 1;
      const prevRank = prevMap?.get(modelName);
      const rankDelta = prevRank !== undefined ? prevRank - rank : null;
      const isBreakout =
        (prevMap !== undefined && prevRank === undefined && rank <= 5) ||
        (prevRank !== undefined && rank <= 5 && prevRank - rank >= 3)
          ? 1
          : 0;

      const values: typeof schema.modelRankings.$inferInsert = {
        track: "swe_bench",
        source: "swebench",
        subCategory: "verified",
        modelName,
        organization: String(r.agent_org || r.agent || "").trim(),
        license: r.oss ? "Open Source" : "Proprietary",
        isOpenSource: r.oss ? 1 : 0,
        score,
        scoreLower: null,
        scoreUpper: null,
        votes: null,
        rank,
        rankDelta,
        isBreakout,
        publishDate: r.date || snapshotDate,
        snapshotDate,
        extraJson: JSON.stringify({
          site: r.site || null,
          agent: r.agent || null,
          checked: Boolean(r.checked ?? r.verified),
          instanceCost: r.instance_cost ?? null,
        }),
        createdAt: now,
      };

      db.insert(schema.modelRankings)
        .values(values)
        .onConflictDoUpdate({
          target: [
            schema.modelRankings.track,
            schema.modelRankings.source,
            schema.modelRankings.subCategory,
            schema.modelRankings.modelName,
            schema.modelRankings.snapshotDate,
          ],
          set: {
            organization: values.organization,
            license: values.license,
            isOpenSource: values.isOpenSource,
            score: values.score,
            rank: values.rank,
            rankDelta: values.rankDelta,
            isBreakout: values.isBreakout,
            publishDate: values.publishDate,
            extraJson: values.extraJson,
            createdAt: now,
          },
        })
        .run();
      inserted++;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push(`SWE-bench: ${msg}`);
  }

  for (const b of breakoutsToInsert.slice(0, 6)) {
    db.insert(schema.modelBreakouts).values(b).run();
  }

  // 3. Model Value Metrics (Artificial Analysis API v2 primary -> LMArena ELO x OpenRouter zero-key fallback)
  try {
    const valRes = await collectModelValueMetrics(snapshotDate);
    fetched += valRes.fetched;
    inserted += valRes.inserted;
    if (valRes.errors.length > 0) errors.push(...valRes.errors);
  } catch (err) {
    errors.push(
      `模型性价比指标: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return { fetched, inserted, errors };
}

interface ValueMetricDraft {
  source: "artificial_analysis" | "lmarena_openrouter";
  slug: string;
  modelName: string;
  organization: string;
  isOpenSource: number;
  qualityScore: number;
  qualityMetric: "aa_intelligence_index" | "lmarena_elo";
  codingScore: number | null;
  mathScore: number | null;
  priceInput1m: number;
  priceOutput1m: number;
  priceBlended1m: number;
  tokensPerSecond: number | null;
  ttftSeconds: number | null;
  contextLength: number | null;
}

function roundNum(v: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function markParetoFrontier(items: ValueMetricDraft[]) {
  const sorted = [...items].sort((a, b) => {
    if (a.priceBlended1m !== b.priceBlended1m) {
      return a.priceBlended1m - b.priceBlended1m;
    }
    return b.qualityScore - a.qualityScore;
  });
  let bestQuality = -Infinity;
  const paretoSlugs = new Set<string>();
  for (const item of sorted) {
    if (item.qualityScore > bestQuality) {
      bestQuality = item.qualityScore;
      paretoSlugs.add(item.slug);
    }
  }
  return paretoSlugs;
}

function normalizeModelKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[^/]+\//, "")
    .replace(/^~/, "")
    .replace(/\((max|xhigh|high|medium|low|minimal|thinking|non-thinking|latest|preview|experimental)\)/gi, "")
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/(\d)\.(\d)/g, "$1-$2")
    .replace(/^-+|-+$/g, "");
}

function stripEffortSuffix(name: string): string {
  return name
    .replace(/\s*\((max|xhigh|high|medium|low|minimal|thinking|non-thinking)\)\s*$/i, "")
    .trim();
}

const ORG_PREFIX_MAP: Record<string, string[]> = {
  openai: ["openai"],
  google: ["google"],
  anthropic: ["anthropic"],
  deepseek: ["deepseek"],
  alibaba: ["qwen"],
  qwen: ["qwen"],
  meta: ["meta-llama", "meta"],
  "x-ai": ["x-ai"],
  xai: ["x-ai"],
  mistral: ["mistralai"],
  mistralai: ["mistralai"],
  zhipu: ["z-ai", "thudm"],
  "z-ai": ["z-ai", "thudm"],
  minimax: ["minimax"],
  moonshot: ["moonshotai"],
  xiaomi: ["xiaomi"],
  bytedance: ["bytedance"],
  nvidia: ["nvidia"],
  amazon: ["amazon"],
  cohere: ["cohere"],
};

function tokenizeKey(s: string): string[] {
  return normalizeModelKey(s)
    .split("-")
    .filter((t) => t.length > 0 && t !== "latest" && t !== "preview" && t !== "instruct");
}

function matchOpenRouterPrice(
  baseName: string,
  org: string,
  orModels: Array<{
    id: string;
    name: string;
    provider: string;
    normId: string;
    normName: string;
    tokens: string[];
    priceIn: number;
    priceOut: number;
    priceBlended: number;
    contextLength: number | null;
  }>
) {
  const targetNorm = normalizeModelKey(baseName);
  const targetTokens = tokenizeKey(baseName);
  const orgLow = org.toLowerCase();
  const preferredProviders = ORG_PREFIX_MAP[orgLow] || (orgLow ? [orgLow] : []);

  let best: (typeof orModels)[number] | null = null;
  let bestScore = 0;

  for (const m of orModels) {
    let score = 0;
    const sameOrg =
      preferredProviders.length > 0 &&
      preferredProviders.some((p) => m.provider === p || m.provider.includes(p));

    if (m.normId === targetNorm || m.normName === targetNorm) {
      score = sameOrg ? 100 : 88;
    } else if (
      m.normId.startsWith(`${targetNorm}-`) &&
      /^\d{6,8}$/.test(m.normId.slice(targetNorm.length + 1))
    ) {
      score = sameOrg ? 95 : 82;
    } else if (targetTokens.length >= 2 && m.tokens.length >= 2) {
      const targetSet = new Set(targetTokens);
      const modelSet = new Set(m.tokens);
      let common = 0;
      for (const tok of targetSet) {
        if (modelSet.has(tok)) common++;
      }
      const overlap = common / Math.max(targetSet.size, modelSet.size);
      // Require exact match on all numeric version tokens to avoid matching e.g. GPT-5 to GPT-6
      const targetNums = targetTokens.filter((t) => /^\d+$/.test(t));
      const modelNums = m.tokens.filter((t) => /^\d+$/.test(t));
      const numsMatch =
        targetNums.length > 0 &&
        targetNums.length === modelNums.length &&
        targetNums.every((n, i) => modelNums[i] === n);

      if (numsMatch && overlap >= 0.72) {
        score = Math.round(overlap * 80) + (sameOrg ? 15 : 0);
      } else if (targetNums.length === 0 && modelNums.length === 0 && overlap >= 0.8) {
        score = Math.round(overlap * 75) + (sameOrg ? 15 : 0);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }

  return bestScore >= 72 ? best : null;
}

async function fetchArtificialAnalysisModels(
  apiKey: string
): Promise<ValueMetricDraft[]> {
  const endpoints = [
    "https://artificialanalysis.ai/api/v2/language/models",
    "https://artificialanalysis.ai/api/v2/data/llms/models",
  ];
  let lastErr: unknown;
  for (const url of endpoints) {
    try {
      const res = await fetchWithTimeout(url, {
        timeoutMs: 20000,
        headers: { "x-api-key": apiKey, Accept: "application/json" },
      });
      if (res.status === 404) {
        lastErr = new Error(`${url} -> HTTP 404`);
        continue;
      }
      if (!res.ok) {
        throw new Error(`Artificial Analysis HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        data?: Array<{
          slug?: string;
          id?: string;
          name?: string;
          model_creator?: { name?: string; slug?: string };
          open_weights?: boolean;
          is_open_source?: boolean;
          evaluations?: {
            artificial_analysis_intelligence_index?: number | null;
            artificial_analysis_coding_index?: number | null;
            artificial_analysis_math_index?: number | null;
          };
          pricing?: {
            price_1m_input_tokens?: number | null;
            price_1m_output_tokens?: number | null;
            price_1m_blended_3_to_1?: number | null;
          };
          performance_v3?: {
            mean_output_tokens_per_second?: number | null;
            median_output_tokens_per_second?: number | null;
            median_time_to_first_token_seconds?: number | null;
          };
          median_output_tokens_per_second?: number | null;
          median_time_to_first_token_seconds?: number | null;
          context_window_tokens?: number | null;
          context_length?: number | null;
        }>;
      };
      const rows = json.data || [];
      const out: ValueMetricDraft[] = [];
      for (const r of rows) {
        const quality = toNum(r.evaluations?.artificial_analysis_intelligence_index);
        const priceIn = toNum(r.pricing?.price_1m_input_tokens) ?? 0;
        const priceOut = toNum(r.pricing?.price_1m_output_tokens) ?? 0;
        const priceBlended =
          toNum(r.pricing?.price_1m_blended_3_to_1) ?? (3 * priceIn + priceOut) / 4;
        if (quality === null || quality <= 0 || !Number.isFinite(priceBlended) || priceBlended < 0.01) {
          continue;
        }
        const tps =
          toNum(r.performance_v3?.mean_output_tokens_per_second) ??
          toNum(r.performance_v3?.median_output_tokens_per_second) ??
          toNum(r.median_output_tokens_per_second);
        const ttft =
          toNum(r.performance_v3?.median_time_to_first_token_seconds) ??
          toNum(r.median_time_to_first_token_seconds);
        const slug = (r.slug || r.id || r.name || "").trim();
        if (!slug) continue;
        out.push({
          source: "artificial_analysis",
          slug,
          modelName: (r.name || slug).trim(),
          organization: (r.model_creator?.name || "").trim(),
          isOpenSource: r.open_weights || r.is_open_source ? 1 : 0,
          qualityScore: roundNum(quality, 1),
          qualityMetric: "aa_intelligence_index",
          codingScore: toNum(r.evaluations?.artificial_analysis_coding_index),
          mathScore: toNum(r.evaluations?.artificial_analysis_math_index),
          priceInput1m: roundNum(priceIn, 3),
          priceOutput1m: roundNum(priceOut, 3),
          priceBlended1m: roundNum(priceBlended, 3),
          tokensPerSecond: tps !== null && tps > 0 ? roundNum(tps, 1) : null,
          ttftSeconds: ttft !== null && ttft >= 0 ? roundNum(ttft, 2) : null,
          contextLength: toNum(r.context_window_tokens ?? r.context_length),
        });
      }
      return out;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error("Artificial Analysis API 请求失败");
}

async function fetchOpenRouterMatchedMetrics(
  snapshotDate: string
): Promise<ValueMetricDraft[]> {
  const db = getDb();
  const res = await fetchWithTimeout("https://openrouter.ai/api/v1/models", {
    timeoutMs: 20000,
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
  const json = (await res.json()) as {
    data?: Array<{
      id?: string;
      name?: string;
      context_length?: number;
      pricing?: { prompt?: string; completion?: string };
    }>;
  };
  const variantRe = /:(free|batch|extended|tee|nitro|floor|beta)$/i;
  const orModels = (json.data || [])
    .filter((m) => m.id && !variantRe.test(m.id))
    .map((m) => {
      const id = m.id!.trim();
      const [provider, ...rest] = id.split("/");
      const shortId = rest.join("/") || id;
      const pPrompt = Number(m.pricing?.prompt ?? NaN);
      const pComp = Number(m.pricing?.completion ?? NaN);
      if (!Number.isFinite(pPrompt) || !Number.isFinite(pComp)) return null;
      const priceIn = pPrompt * 1_000_000;
      const priceOut = pComp * 1_000_000;
      const priceBlended = (3 * priceIn + priceOut) / 4;
      if (priceBlended < 0.01 || priceBlended > 500) return null;
      const cleanName = (m.name || shortId).replace(/^[^:]+:\s*/, "").trim();
      return {
        id,
        name: cleanName,
        provider: (provider || "").toLowerCase(),
        normId: normalizeModelKey(shortId),
        normName: normalizeModelKey(cleanName),
        tokens: tokenizeKey(shortId),
        priceIn,
        priceOut,
        priceBlended,
        contextLength: typeof m.context_length === "number" ? m.context_length : null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Use latest LMArena text rankings
  const latestSnap = db
    .select({ d: schema.modelRankings.snapshotDate })
    .from(schema.modelRankings)
    .where(eq(schema.modelRankings.track, "text"))
    .orderBy(desc(schema.modelRankings.snapshotDate))
    .get();
  if (!latestSnap) return [];

  const textRows = db
    .select()
    .from(schema.modelRankings)
    .where(
      and(
        eq(schema.modelRankings.track, "text"),
        eq(schema.modelRankings.snapshotDate, latestSnap.d)
      )
    )
    .orderBy(schema.modelRankings.rank)
    .all();

  // Deduplicate by base model name (keep highest ELO)
  const byBase = new Map<string, (typeof textRows)[number]>();
  for (const r of textRows) {
    const base = stripEffortSuffix(r.modelName);
    const key = normalizeModelKey(base);
    const prev = byBase.get(key);
    if (!prev || r.score > prev.score) {
      byBase.set(key, { ...r, modelName: base });
    }
  }

  const out: ValueMetricDraft[] = [];
  const usedSlugs = new Set<string>();
  for (const row of byBase.values()) {
    const matched = matchOpenRouterPrice(row.modelName, row.organization, orModels);
    if (!matched) continue;
    const slug = `${normalizeModelKey(row.modelName)}@${matched.id}`.slice(0, 120);
    if (usedSlugs.has(slug)) continue;
    usedSlugs.add(slug);
    out.push({
      source: "lmarena_openrouter",
      slug,
      modelName: row.modelName,
      organization: row.organization || matched.provider,
      isOpenSource: row.isOpenSource,
      qualityScore: roundNum(row.score, 1),
      qualityMetric: "lmarena_elo",
      codingScore: null,
      mathScore: null,
      priceInput1m: roundNum(matched.priceIn, 3),
      priceOutput1m: roundNum(matched.priceOut, 3),
      priceBlended1m: roundNum(matched.priceBlended, 3),
      tokensPerSecond: null,
      ttftSeconds: null,
      contextLength: matched.contextLength,
    });
  }
  void snapshotDate;
  return out;
}

export async function collectModelValueMetrics(snapshotDate = todayDateStr()): Promise<{
  fetched: number;
  inserted: number;
  errors: string[];
}> {
  const db = getDb();
  const settings = getEffectiveSettings();
  const now = new Date().toISOString();
  const errors: string[] = [];
  let drafts: ValueMetricDraft[] = [];

  if (settings.artificialAnalysisApiKey) {
    try {
      drafts = await fetchArtificialAnalysisModels(settings.artificialAnalysisApiKey);
    } catch (err) {
      errors.push(
        `Artificial Analysis API: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (drafts.length === 0) {
    try {
      drafts = await fetchOpenRouterMatchedMetrics(snapshotDate);
    } catch (err) {
      errors.push(
        `OpenRouter 定价匹配: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (drafts.length === 0) {
    return { fetched: 0, inserted: 0, errors };
  }

  const paretoSet = markParetoFrontier(drafts);
  let inserted = 0;

  for (const item of drafts) {
    const isParetoOptimal = paretoSet.has(item.slug) ? 1 : 0;
    db.insert(schema.modelValueMetrics)
      .values({
        source: item.source,
        slug: item.slug,
        modelName: item.modelName,
        organization: item.organization,
        isOpenSource: item.isOpenSource,
        qualityScore: item.qualityScore,
        qualityMetric: item.qualityMetric,
        codingScore: item.codingScore,
        mathScore: item.mathScore,
        priceInput1m: item.priceInput1m,
        priceOutput1m: item.priceOutput1m,
        priceBlended1m: item.priceBlended1m,
        tokensPerSecond: item.tokensPerSecond,
        ttftSeconds: item.ttftSeconds,
        contextLength: item.contextLength,
        isParetoOptimal,
        snapshotDate,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: [
          schema.modelValueMetrics.source,
          schema.modelValueMetrics.slug,
          schema.modelValueMetrics.snapshotDate,
        ],
        set: {
          modelName: item.modelName,
          organization: item.organization,
          isOpenSource: item.isOpenSource,
          qualityScore: item.qualityScore,
          qualityMetric: item.qualityMetric,
          codingScore: item.codingScore,
          mathScore: item.mathScore,
          priceInput1m: item.priceInput1m,
          priceOutput1m: item.priceOutput1m,
          priceBlended1m: item.priceBlended1m,
          tokensPerSecond: item.tokensPerSecond,
          ttftSeconds: item.ttftSeconds,
          contextLength: item.contextLength,
          isParetoOptimal,
          createdAt: now,
        },
      })
      .run();
    inserted++;
  }

  return { fetched: drafts.length, inserted, errors };
}
