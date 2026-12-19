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
      debatePoints: safeJsonParse<string[]>(p.debatePointsJson, []),
      isChineseSource: p.isChineseSource === 1,
      hasAnalysis: analyses.has(p.id),
    }));

  const latestClusterDate = db
    .select({ d: schema.communityClusters.clusterDate })
    .from(schema.communityClusters)
    .orderBy(desc(schema.communityClusters.clusterDate))
    .get();

  const KNOWN_SOURCES = new Set(["hn", "lobsters", "v2ex", "linuxdo"]);

  const clusters = latestClusterDate
    ? db
        .select()
        .from(schema.communityClusters)
        .where(eq(schema.communityClusters.clusterDate, latestClusterDate.d))
        .orderBy(desc(schema.communityClusters.totalHeat))
        .all()
        .map((c) => {
          const parsedSources = safeJsonParse<string[]>(c.sourcesJson, []);
          const legacyArr = safeJsonParse<string[]>(c.debatePointsJson, []);
          const isLegacySourceList =
            parsedSources.length === 0 &&
            legacyArr.length > 0 &&
            legacyArr.every((x) => KNOWN_SOURCES.has(x));
          const sources = isLegacySourceList ? legacyArr : parsedSources;
          const debatePoints = isLegacySourceList ? [] : legacyArr;
          const postIds = safeJsonParse<string[]>(c.postIdsJson, []);
          return {
            id: c.id,
            topicZh: c.topicZh,
            summaryZh: c.summaryZh,
            sources,
            debatePoints,
            isCrossPlatform: sources.length >= 2,
            postIds,
            postCount: postIds.length,
            totalHeat: c.totalHeat,
          };
        })
    : [];

  const latestRun = db
    .select()
    .from(schema.syncRuns)
    .where(eq(schema.syncRuns.source, "community"))
    .orderBy(desc(schema.syncRuns.id))
    .get();

  const errSegments = (latestRun?.errorMessage || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  const linuxdoErr =
    errSegments.find((s) => s.toLowerCase().includes("linux.do")) || null;
  const v2exErr =
    errSegments.find((s) => s.toLowerCase().includes("v2ex")) || null;

  const sourceStatus: Record<string, { ok: boolean; message: string | null }> = {
    hn: { ok: sourceCounts.hn > 0, message: null },
    lobsters: { ok: sourceCounts.lobsters > 0, message: null },
    v2ex: {
      ok: sourceCounts.v2ex > 0,
      message:
        sourceCounts.v2ex > 0
          ? null
          : v2exErr || "直连受限，可在 Docker Compose 中配置本地代理访问",
    },
    linuxdo: {
      ok: sourceCounts.linuxdo > 0,
      message:
        sourceCounts.linuxdo > 0
          ? null
          : linuxdoErr ||
            "尚未拉取到 Linux.do 帖子，可在设置中配置授权 RSS/镜像地址或本地代理",
    },
  };

  return NextResponse.json(
    {
      source,
      window,
      sourceCounts,
      sourceStatus,
      clusters,
      items,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
