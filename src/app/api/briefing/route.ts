import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getLatestSyncStatus } from "@/lib/collectors/orchestrator";
import { isLlmConfigured } from "@/lib/llm/config";
import { safeJsonParse } from "@/lib/utils";

export const dynamic = "force-dynamic";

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

  // Top previews across all 4 dimensions
  const latestTextSnap = db
    .select({ d: schema.modelRankings.snapshotDate })
    .from(schema.modelRankings)
    .where(eq(schema.modelRankings.track, "text"))
    .orderBy(desc(schema.modelRankings.snapshotDate))
    .get();

  const topModels = latestTextSnap
    ? db
        .select()
        .from(schema.modelRankings)
        .where(eq(schema.modelRankings.track, "text"))
        .orderBy(desc(schema.modelRankings.snapshotDate), schema.modelRankings.rank)
        .all()
        .filter((r) => r.snapshotDate === latestTextSnap.d)
        .slice(0, 5)
    : [];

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
      topPapers,
      topRepos,
      communityPosts,
      topTrends,
      sync: getLatestSyncStatus(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
