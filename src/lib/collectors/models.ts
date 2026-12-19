import { and, desc, eq } from "drizzle-orm";
import { parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { getDb, schema } from "@/db";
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
      url: "https://raw.githubusercontent.com/swe-bench/swe-bench.github.io/main/data/leaderboards.json",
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

  return { fetched, inserted, errors };
}
