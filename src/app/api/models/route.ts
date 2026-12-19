import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { safeJsonParse, TRACK_META } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ALLOWED_TRACKS = new Set([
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
  const rawTrack = url.searchParams.get("track") || "text";
  const track = ALLOWED_TRACKS.has(rawTrack) ? rawTrack : "text";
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

    publishDate = rows[0]?.publishDate || latestSnap.d;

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

  return NextResponse.json({
    track,
    meta: TRACK_META[track],
    publishDate,
    snapshotDate: latestSnap?.d || null,
    trackCounts,
    breakouts,
    items,
  });
}
