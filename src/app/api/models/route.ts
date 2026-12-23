import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getEffectiveSettings } from "@/lib/llm/config";
import { safeJsonParse, TRACK_META } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ALLOWED_TRACKS = new Set([
  "aa_intelligence",
  "text",
  "coding",
  "agent",
  "swe_bench",
  "vision",
  "text_to_image",
  "text_to_video",
]);

export async function GET(req: Request) {
  const db = getDb();
  const url = new URL(req.url);
  const rawTrack = url.searchParams.get("track") || "aa_intelligence";
  const track = ALLOWED_TRACKS.has(rawTrack) ? rawTrack : "aa_intelligence";
  const openSourceOnly = url.searchParams.get("openSourceOnly") === "1";
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();

  // Compute counts per track for UI badges
  const trackCounts: Record<string, number> = {};
  for (const t of ALLOWED_TRACKS) {
    const latest = db
      .select({ d: schema.modelRankings.snapshotDate })
      .from(schema.modelRankings)
      .where(eq(schema.modelRankings.track, t))
      .orderBy(desc(schema.modelRankings.snapshotDate))
      .get();
    if (!latest) {
      trackCounts[t] = 0;
      continue;
    }
    const rows = db
      .select({ id: schema.modelRankings.id })
      .from(schema.modelRankings)
      .where(
        and(
          eq(schema.modelRankings.track, t),
          eq(schema.modelRankings.snapshotDate, latest.d)
        )
      )
      .all();
    trackCounts[t] = rows.length;
  }

  const latestSnap = db
    .select({ d: schema.modelRankings.snapshotDate })
    .from(schema.modelRankings)
    .where(eq(schema.modelRankings.track, track))
    .orderBy(desc(schema.modelRankings.snapshotDate))
    .get();

  let items: Array<{
    id: number;
    track: string;
    source: string;
    modelName: string;
    organization: string;
    license: string;
    isOpenSource: boolean;
    score: number;
    scoreLower: number | null;
    scoreUpper: number | null;
    votes: number | null;
    rank: number;
    rankDelta: number | null;
    isBreakout: boolean;
    publishDate: string | null;
    extra: Record<string, unknown>;
  }> = [];

  let publishDate: string | null = null;
  if (latestSnap) {
    const rows = db
      .select()
      .from(schema.modelRankings)
      .where(
        and(
          eq(schema.modelRankings.track, track),
          eq(schema.modelRankings.snapshotDate, latestSnap.d)
        )
      )
      .orderBy(schema.modelRankings.rank)
      .all();

    if (track === "aa_intelligence") {
      const dates = rows
        .map((r) => r.publishDate || "")
        .filter(Boolean)
        .sort();
      publishDate = dates[dates.length - 1] || latestSnap.d;
    } else {
      publishDate = rows[0]?.publishDate || latestSnap.d;
    }

    items = rows
      .filter((r) => (!openSourceOnly || r.isOpenSource === 1))
      .filter(
        (r) =>
          !q ||
          r.modelName.toLowerCase().includes(q) ||
          r.organization.toLowerCase().includes(q)
      )
      .map((r) => ({
        id: r.id,
        track: r.track,
        source: r.source,
        modelName: r.modelName,
        organization: r.organization,
        license: r.license,
        isOpenSource: r.isOpenSource === 1,
        score: r.score,
        scoreLower: r.scoreLower,
        scoreUpper: r.scoreUpper,
        votes: r.votes,
        rank: r.rank,
        rankDelta: r.rankDelta,
        isBreakout: r.isBreakout === 1,
        publishDate: r.publishDate,
        extra: safeJsonParse<Record<string, unknown>>(r.extraJson, {}),
      }));
  }

  const breakouts = db
    .select()
    .from(schema.modelBreakouts)
    .orderBy(desc(schema.modelBreakouts.detectedDate), desc(schema.modelBreakouts.score))
    .limit(6)
    .all();

  const settings = getEffectiveSettings();
  const pickValueSource = (source: string) => {
    const snap = db
      .select({ d: schema.modelValueMetrics.snapshotDate })
      .from(schema.modelValueMetrics)
      .where(eq(schema.modelValueMetrics.source, source))
      .orderBy(desc(schema.modelValueMetrics.snapshotDate))
      .get();
    if (!snap) return null;
    const rows = db
      .select()
      .from(schema.modelValueMetrics)
      .where(
        and(
          eq(schema.modelValueMetrics.source, source),
          eq(schema.modelValueMetrics.snapshotDate, snap.d)
        )
      )
      .orderBy(desc(schema.modelValueMetrics.qualityScore))
      .all();
    return rows.length > 0 ? { source, snapshotDate: snap.d, rows } : null;
  };

  const pickedValue =
    pickValueSource("artificial_analysis") ||
    pickValueSource("lmarena_openrouter");

  const valueMetrics = {
    source: pickedValue?.source || null,
    qualityMetric: pickedValue?.rows[0]?.qualityMetric || "lmarena_elo",
    snapshotDate: pickedValue?.snapshotDate || null,
    hasAaKey: Boolean(settings.artificialAnalysisApiKey),
    items: (pickedValue?.rows || []).map((r) => ({
      slug: r.slug,
      modelName: r.modelName,
      organization: r.organization,
      isOpenSource: r.isOpenSource === 1,
      qualityScore: r.qualityScore,
      qualityMetric: r.qualityMetric,
      codingScore: r.codingScore,
      mathScore: r.mathScore,
      priceInput1m: r.priceInput1m,
      priceOutput1m: r.priceOutput1m,
      priceBlended1m: r.priceBlended1m,
      tokensPerSecond: r.tokensPerSecond,
      ttftSeconds: r.ttftSeconds,
      contextLength: r.contextLength,
      isParetoOptimal: r.isParetoOptimal === 1,
    })),
  };

  return NextResponse.json(
    {
      track,
      meta: TRACK_META[track],
      publishDate,
      snapshotDate: latestSnap?.d || null,
      trackCounts,
      breakouts,
      valueMetrics,
      items,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
