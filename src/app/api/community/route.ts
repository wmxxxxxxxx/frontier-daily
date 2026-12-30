import { NextResponse } from "next/server";
import { desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { COMMUNITY_DISPLAY_SOURCES } from "@/lib/collectors/community";
import { safeJsonParse } from "@/lib/utils";

export const dynamic = "force-dynamic";

function parsePostTimestamp(publishedAt: string, fetchedAt: string): number {
  const pubTs = Date.parse(publishedAt);
  if (!Number.isNaN(pubTs)) return pubTs;
  const fetchTs = Date.parse(fetchedAt);
  if (!Number.isNaN(fetchTs)) return fetchTs;
  return 0;
}

function clusterHeatValue(p: {
  source: string;
  score: number;
  commentsCount: number;
}): number {
  if (p.source === "lobsters") return p.score * 6 + p.commentsCount * 5;
  if (p.source === "v2ex") return p.commentsCount * 4;
  if (p.source === "linuxdo") return p.commentsCount * 3 + Math.min(200, p.score);
  return p.score + p.commentsCount * 2;
}

export async function GET(req: Request) {
  const db = getDb();
  const url = new URL(req.url);
  const source = url.searchParams.get("source") || "all";
  const window = url.searchParams.get("window") === "24h" ? "24h" : "7d";
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();

  const nowMs = Date.now();
  const cutoff24hMs = nowMs - 24 * 60 * 60 * 1000;
  const cutoff7dMs = nowMs - 7 * 24 * 60 * 60 * 1000;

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
    .where(inArray(schema.communityPosts.source, [...COMMUNITY_DISPLAY_SOURCES]))
    .orderBy(desc(schema.communityPosts.publishedAt), desc(schema.communityPosts.score))
    .all();

  const sourceCounts: Record<string, number> = {
    all: 0,
    hn: 0,
    lobsters: 0,
    v2ex: 0,
    linuxdo: 0,
  };

  const sourceCounts7d: Record<string, number> = {
    all: 0,
    hn: 0,
    lobsters: 0,
    v2ex: 0,
    linuxdo: 0,
  };

  const posts7d = allPosts.filter(
    (p) => parsePostTimestamp(p.publishedAt, p.fetchedAt) >= cutoff7dMs
  );
  for (const p of posts7d) {
    sourceCounts7d.all++;
    sourceCounts7d[p.source] = (sourceCounts7d[p.source] || 0) + 1;
  }

  const recentPosts =
    window === "24h"
      ? posts7d.filter(
          (p) => parsePostTimestamp(p.publishedAt, p.fetchedAt) >= cutoff24hMs
        )
      : posts7d;
  for (const p of recentPosts) {
    sourceCounts.all++;
    sourceCounts[p.source] = (sourceCounts[p.source] || 0) + 1;
  }

  const recentPostMap = new Map(recentPosts.map((p) => [p.id, p]));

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

  const KNOWN_SOURCES = new Set<string>(COMMUNITY_DISPLAY_SOURCES);

  const clusters = latestClusterDate
    ? db
        .select()
        .from(schema.communityClusters)
        .where(eq(schema.communityClusters.clusterDate, latestClusterDate.d))
        .orderBy(desc(schema.communityClusters.totalHeat))
        .all()
        .map((c) => {
          const postIds = safeJsonParse<string[]>(c.postIdsJson, []);
          const filteredPostIds = postIds.filter((id) => recentPostMap.has(id));
          if (filteredPostIds.length === 0) return null;
          const matchedPosts = filteredPostIds.map((id) => recentPostMap.get(id)!);
          const sources = Array.from(new Set(matchedPosts.map((p) => p.source)));
          const legacyArr = safeJsonParse<string[]>(c.debatePointsJson, []);
          const parsedSources = safeJsonParse<string[]>(c.sourcesJson, []);
          const isLegacySourceList =
            parsedSources.length === 0 &&
            legacyArr.length > 0 &&
            legacyArr.every((x) => KNOWN_SOURCES.has(x));
          const debatePoints = isLegacySourceList ? [] : legacyArr;
          const totalHeat = Math.round(
            matchedPosts.reduce((sum, p) => sum + clusterHeatValue(p), 0)
          );
          return {
            id: c.id,
            topicZh: c.topicZh,
            summaryZh: c.summaryZh,
            sources,
            debatePoints,
            isCrossPlatform: sources.length >= 2,
            postIds: filteredPostIds,
            postCount: filteredPostIds.length,
            totalHeat,
          };
        })
        .filter((c): c is NonNullable<typeof c> => c !== null)
        .sort((a, b) => {
          if (a.isCrossPlatform !== b.isCrossPlatform) {
            return a.isCrossPlatform ? -1 : 1;
          }
          return b.totalHeat - a.totalHeat;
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
    hn: { ok: sourceCounts7d.hn > 0, message: null },
    lobsters: { ok: sourceCounts7d.lobsters > 0, message: null },
    v2ex: {
      ok: sourceCounts7d.v2ex > 0,
      message:
        sourceCounts7d.v2ex > 0
          ? null
          : v2exErr || "直连受限，可在 Docker Compose 中配置本地代理访问",
    },
    linuxdo: {
      ok: sourceCounts7d.linuxdo > 0,
      message:
        sourceCounts7d.linuxdo > 0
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
