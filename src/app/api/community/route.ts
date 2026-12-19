import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { daysAgoDateStr, safeJsonParse } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const db = getDb();
  const url = new URL(req.url);
  const source = url.searchParams.get("source") || "all";
  const window = url.searchParams.get("window") || "7d"; // 24h | 7d
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();

  const cutoff = window === "24h" ? daysAgoDateStr(2) : daysAgoDateStr(8);

  const analyses = new Set(
    db
      .select({ targetId: schema.aiAnalyses.targetId })
      .from(schema.aiAnalyses)
      .where(eq(schema.aiAnalyses.targetType, "community"))
      .all()
      .map((a) => a.targetId)
  );

  const allPosts = db
    .select()
    .from(schema.communityPosts)
    .orderBy(desc(schema.communityPosts.publishedAt), desc(schema.communityPosts.score))
    .all();

  const sourceCounts: Record<string, number> = {
    all: 0,
    hn: 0,
    lobsters: 0,
    v2ex: 0,
    linuxdo: 0,
  };

  const recentPosts = allPosts.filter((p) => p.publishedAt.slice(0, 10) >= cutoff);
  for (const p of recentPosts) {
    sourceCounts.all++;
    sourceCounts[p.source] = (sourceCounts[p.source] || 0) + 1;
  }

  const items = recentPosts
    .filter((p) => source === "all" || p.source === source)
    .filter(
      (p) =>
        !q ||
        p.title.toLowerCase().includes(q) ||
        (p.titleZh || "").toLowerCase().includes(q) ||
        (p.clusterTopic || "").toLowerCase().includes(q)
    )
    .sort((a, b) => {
      const ha =
        a.source === "lobsters" ? a.score * 6 : a.source === "v2ex" ? a.commentsCount * 4 : a.score;
      const hb =
        b.source === "lobsters" ? b.score * 6 : b.source === "v2ex" ? b.commentsCount * 4 : b.score;
      return hb - ha;
    })
    .slice(0, 80)
    .map((p) => ({
      id: p.id,
      source: p.source,
      externalId: p.externalId,
      title: p.title,
      titleZh: p.titleZh,
      url: p.url,
      discussionUrl: p.discussionUrl,
      author: p.author,
      nodeOrTag: p.nodeOrTag,
      score: p.score,
      commentsCount: p.commentsCount,
      publishedAt: p.publishedAt,
      tags: safeJsonParse<string[]>(p.tagsJson, []),
      clusterTopic: p.clusterTopic,
      takeawayZh: p.takeawayZh,
      isChineseSource: p.isChineseSource === 1,
      hasAnalysis: analyses.has(p.id),
    }));

  const latestClusterDate = db
    .select({ d: schema.communityClusters.clusterDate })
    .from(schema.communityClusters)
    .orderBy(desc(schema.communityClusters.clusterDate))
    .get();

  const clusters = latestClusterDate
    ? db
        .select()
        .from(schema.communityClusters)
        .where(eq(schema.communityClusters.clusterDate, latestClusterDate.d))
        .orderBy(desc(schema.communityClusters.totalHeat))
        .all()
        .map((c) => ({
          id: c.id,
          topicZh: c.topicZh,
          summaryZh: c.summaryZh,
          sources: safeJsonParse<string[]>(c.debatePointsJson, []),
          postIds: safeJsonParse<string[]>(c.postIdsJson, []),
          totalHeat: c.totalHeat,
        }))
    : [];

  return NextResponse.json(
    {
      source,
      window,
      sourceCounts,
      clusters,
      items,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
