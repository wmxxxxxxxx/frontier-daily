import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getLatestSyncStatus } from "@/lib/collectors/orchestrator";
import { isLlmConfigured } from "@/lib/llm/config";
import { safeJsonParse } from "@/lib/utils";

export const dynamic = "force-dynamic";

function getTopModelsByTrack(db: ReturnType<typeof getDb>, track: string) {
  const latestSnap = db
    .select({ d: schema.modelRankings.snapshotDate })
    .from(schema.modelRankings)
    .where(eq(schema.modelRankings.track, track))
    .orderBy(desc(schema.modelRankings.snapshotDate))
    .get();

  if (!latestSnap) return [];
  return db
    .select()
    .from(schema.modelRankings)
    .where(
      and(
        eq(schema.modelRankings.track, track),
        eq(schema.modelRankings.snapshotDate, latestSnap.d)
      )
    )
    .orderBy(schema.modelRankings.rank)
    .limit(5)
    .all();
}

export async function GET(req: Request) {
  const db = getDb();
  const url = new URL(req.url);
  const requestedDate = url.searchParams.get("date");

  const availableDates = db
    .select({ date: schema.dailyBriefings.briefingDate })
    .from(schema.dailyBriefings)
    .orderBy(desc(schema.dailyBriefings.briefingDate))
    .limit(30)
    .all()
    .map((r) => r.date);

  const briefingRow = requestedDate
    ? db
        .select()
        .from(schema.dailyBriefings)
        .where(eq(schema.dailyBriefings.briefingDate, requestedDate))
        .get()
    : db
        .select()
        .from(schema.dailyBriefings)
        .orderBy(desc(schema.dailyBriefings.briefingDate))
        .get();

  // Top previews across all 4 dimensions (prefer Artificial Analysis, then coding/agent leaderboards)
  const aaTop = getTopModelsByTrack(db, "aa_intelligence");
  const sweBenchTop = getTopModelsByTrack(db, "swe_bench");
  const codingTop = getTopModelsByTrack(db, "coding");
  const agentTop = getTopModelsByTrack(db, "agent");

  const topModelsTrack: "aa_intelligence" | "coding" | "swe_bench" | "agent" | "text" =
    aaTop.length > 0
      ? "aa_intelligence"
      : codingTop.length > 0
        ? "coding"
        : sweBenchTop.length > 0
          ? "swe_bench"
          : agentTop.length > 0
            ? "agent"
            : "text";

  const topModels =
    topModelsTrack === "aa_intelligence"
      ? aaTop
      : topModelsTrack === "coding"
        ? codingTop
        : topModelsTrack === "swe_bench"
          ? sweBenchTop
          : topModelsTrack === "agent"
            ? agentTop
            : getTopModelsByTrack(db, "text");

  const topCodingModels = {
    coding: codingTop,
    swe_bench: sweBenchTop,
    agent: agentTop,
  };

  const breakouts = db
    .select()
    .from(schema.modelBreakouts)
    .orderBy(desc(schema.modelBreakouts.detectedDate), desc(schema.modelBreakouts.score))
    .limit(4)
    .all();

  const paperAnalyses = new Set(
    db
      .select({ targetId: schema.aiAnalyses.targetId })
      .from(schema.aiAnalyses)
      .where(eq(schema.aiAnalyses.targetType, "paper"))
      .all()
      .map((a) => a.targetId)
  );

  const topPapers = db
    .select()
    .from(schema.papers)
    .orderBy(desc(schema.papers.heatScore))
    .limit(4)
    .all()
    .map((p) => ({
      id: p.id,
      title: p.title,
      titleZh: p.titleZh,
      upvotes: p.upvotes,
      githubStars: p.githubStars,
      heatScore: p.heatScore,
      tags: safeJsonParse<string[]>(p.tagsJson, []),
      url: p.url,
      publishedAt: p.publishedAt,
      hasAnalysis: paperAnalyses.has(p.id),
    }));

  const latestGhSnap = db
    .select({ d: schema.githubTrendingEntries.snapshotDate })
    .from(schema.githubTrendingEntries)
    .where(eq(schema.githubTrendingEntries.window, "7d"))
    .orderBy(desc(schema.githubTrendingEntries.snapshotDate))
    .get();

  const repoAnalyses = new Set(
    db
      .select({ targetId: schema.aiAnalyses.targetId })
      .from(schema.aiAnalyses)
      .where(eq(schema.aiAnalyses.targetType, "repo"))
      .all()
      .map((a) => a.targetId)
  );

  const topRepos = latestGhSnap
    ? db
        .select({
          repoId: schema.githubTrendingEntries.repoId,
          rank: schema.githubTrendingEntries.rank,
          starsDelta: schema.githubTrendingEntries.starsDelta,
          totalStars: schema.githubTrendingEntries.totalStars,
          description: schema.githubRepos.description,
          descriptionZh: schema.githubRepos.descriptionZh,
          language: schema.githubRepos.language,
          url: schema.githubRepos.url,
          isCuratedList: schema.githubRepos.isCuratedList,
          snapshotDate: schema.githubTrendingEntries.snapshotDate,
        })
        .from(schema.githubTrendingEntries)
        .innerJoin(
          schema.githubRepos,
          eq(schema.githubTrendingEntries.repoId, schema.githubRepos.id)
        )
        .where(eq(schema.githubTrendingEntries.window, "7d"))
        .orderBy(schema.githubTrendingEntries.rank)
        .all()
        .filter((r) => r.snapshotDate === latestGhSnap.d && r.isCuratedList === 0)
        .slice(0, 4)
        .map((r) => ({ ...r, hasAnalysis: repoAnalyses.has(r.repoId) }))
    : [];

  const communityPosts = db
    .select()
    .from(schema.communityPosts)
    .orderBy(desc(schema.communityPosts.score))
    .limit(5)
    .all()
    .map((p) => ({
      id: p.id,
      source: p.source,
      title: p.title,
      titleZh: p.titleZh,
      score: p.score,
      commentsCount: p.commentsCount,
      url: p.url,
      discussionUrl: p.discussionUrl,
      takeawayZh: p.takeawayZh,
      publishedAt: p.publishedAt,
    }));

  const topTrends = db
    .select()
    .from(schema.keywordTrendSnapshots)
    .where(eq(schema.keywordTrendSnapshots.windowKey, "365d"))
    .orderBy(desc(schema.keywordTrendSnapshots.penetrationPct))
    .limit(5)
    .all()
    .map((t) => ({
      conceptKey: t.conceptKey,
      label: t.label,
      labelZh: t.labelZh,
      penetrationPct: t.penetrationPct,
      deltaPct: t.deltaPct,
      paperCount: t.paperCount,
      totalPapers: t.totalPapers,
    }));

  const latestHorizonDigest = db
    .select()
    .from(schema.horizonDigests)
    .orderBy(desc(schema.horizonDigests.digestDate))
    .get();

  const horizonItems = latestHorizonDigest
    ? db
        .select()
        .from(schema.horizonItems)
        .where(eq(schema.horizonItems.digestDate, latestHorizonDigest.digestDate))
        .orderBy(desc(schema.horizonItems.score))
        .limit(5)
        .all()
        .map((h) => ({
          id: h.id,
          itemId: h.itemId,
          profileId: h.profileId,
          profileNameZh: h.profileNameZh,
          sourceLabel: h.sourceLabel,
          titleZh: h.titleZh,
          summaryZh: h.summaryZh,
          score: h.score,
          url: h.url,
          discussionUrl: h.discussionUrl,
        }))
    : [];

  return NextResponse.json(
    {
      llmConfigured: isLlmConfigured(),
      availableDates,
      briefing: briefingRow
        ? {
            briefingDate: briefingRow.briefingDate,
            headlineZh: briefingRow.headlineZh,
            highlights: safeJsonParse(briefingRow.highlightsJson, []),
            stats: safeJsonParse(briefingRow.statsJson, {}),
            generatedByLlm: Boolean(briefingRow.generatedByLlm),
            updatedAt: briefingRow.updatedAt,
          }
        : null,
      breakouts,
      topModels,
      topModelsTrack,
      topAaModels: aaTop,
      topCodingModels,
      topPapers,
      topRepos,
      communityPosts,
      horizonItems,
      horizonMeta: latestHorizonDigest
        ? {
            digestDate: latestHorizonDigest.digestDate,
            modelLabel: latestHorizonDigest.modelLabel,
          }
        : null,
      topTrends,
      sync: getLatestSyncStatus(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
