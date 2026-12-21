import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { safeJsonParse } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const db = getDb();
  const url = new URL(req.url);
  const rawWin = url.searchParams.get("window") || "7d";
  const window = rawWin === "1d" || rawWin === "30d" ? rawWin : "7d";
  const rawSort = url.searchParams.get("sort") || "trending";
  const sort =
    rawSort === "stars_delta" || rawSort === "total_stars"
      ? rawSort
      : "trending";
  const langFilter = (url.searchParams.get("lang") || "").trim();
  const hideLists = url.searchParams.get("hideLists") !== "0";
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();

  const latestSnap = db
    .select({ d: schema.githubTrendingEntries.snapshotDate })
    .from(schema.githubTrendingEntries)
    .where(eq(schema.githubTrendingEntries.window, window))
    .orderBy(desc(schema.githubTrendingEntries.snapshotDate))
    .get();

  if (!latestSnap) {
    return NextResponse.json({
      window,
      snapshotDate: null,
      source: null,
      languages: [],
      items: [],
    });
  }

  const analyses = new Set(
    db
      .select({ targetId: schema.aiAnalyses.targetId })
      .from(schema.aiAnalyses)
      .where(eq(schema.aiAnalyses.targetType, "repo"))
      .all()
      .map((a) => a.targetId)
  );

  const rows = db
    .select({
      repoId: schema.githubTrendingEntries.repoId,
      rank: schema.githubTrendingEntries.rank,
      starsDelta: schema.githubTrendingEntries.starsDelta,
      totalStars: schema.githubTrendingEntries.totalStars,
      source: schema.githubTrendingEntries.source,
      owner: schema.githubRepos.owner,
      name: schema.githubRepos.name,
      url: schema.githubRepos.url,
      description: schema.githubRepos.description,
      descriptionZh: schema.githubRepos.descriptionZh,
      language: schema.githubRepos.language,
      topicsJson: schema.githubRepos.topicsJson,
      tagsJson: schema.githubRepos.tagsJson,
      license: schema.githubRepos.license,
      forks: schema.githubRepos.forks,
      isCuratedList: schema.githubRepos.isCuratedList,
    })
    .from(schema.githubTrendingEntries)
    .innerJoin(
      schema.githubRepos,
      eq(schema.githubTrendingEntries.repoId, schema.githubRepos.id)
    )
    .where(
      and(
        eq(schema.githubTrendingEntries.window, window),
        eq(schema.githubTrendingEntries.snapshotDate, latestSnap.d)
      )
    )
    .orderBy(schema.githubTrendingEntries.rank)
    .all();

  const langCounts = new Map<string, number>();
  for (const r of rows) {
    if (r.language) langCounts.set(r.language, (langCounts.get(r.language) || 0) + 1);
  }

  // Load star history snapshots for mini sparklines
  const sparkDays = window === "1d" ? 7 : window === "30d" ? 30 : 14;
  const snapshots = db
    .select()
    .from(schema.repoStarSnapshots)
    .orderBy(schema.repoStarSnapshots.snapshotDate)
    .all();
  const sparkMap = new Map<
    string,
    Array<{ date: string; stars: number; delta: number }>
  >();
  for (const s of snapshots) {
    const arr = sparkMap.get(s.repoId) || [];
    arr.push({ date: s.snapshotDate, stars: s.totalStars, delta: s.dailyDelta });
    sparkMap.set(s.repoId, arr);
  }

  const items = rows
    .filter((r) => !hideLists || r.isCuratedList === 0)
    .filter((r) => !langFilter || r.language === langFilter)
    .filter(
      (r) =>
        !q ||
        r.repoId.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.descriptionZh || "").toLowerCase().includes(q)
    )
    .map((r) => ({
      repoId: r.repoId,
      owner: r.owner,
      name: r.name,
      url: r.url,
      rank: r.rank,
      starsDelta: r.starsDelta,
      totalStars: r.totalStars,
      forks: r.forks,
      source: r.source,
      description: r.description,
      descriptionZh: r.descriptionZh,
      language: r.language,
      license: r.license,
      topics: safeJsonParse<string[]>(r.topicsJson, []),
      tags: safeJsonParse<string[]>(r.tagsJson, []),
      isCuratedList: r.isCuratedList === 1,
      hasAnalysis: analyses.has(r.repoId),
      sparkline: (() => {
        const pts = (sparkMap.get(r.repoId) || []).slice(-sparkDays);
        if (pts.length >= 2) return pts;
        if (r.starsDelta > 0 && r.totalStars > 0) {
          return [
            {
              date: "start",
              stars: Math.max(0, r.totalStars - r.starsDelta),
              delta: 0,
            },
            {
              date: latestSnap.d,
              stars: r.totalStars,
              delta: r.starsDelta,
            },
          ];
        }
        return pts;
      })(),
      sparklineEstimated: (sparkMap.get(r.repoId) || []).length < 2 && r.starsDelta > 0,
    }))
    .sort((a, b) => {
      if (sort === "stars_delta") {
        return b.starsDelta - a.starsDelta || a.rank - b.rank;
      }
      if (sort === "total_stars") {
        return b.totalStars - a.totalStars || a.rank - b.rank;
      }
      return a.rank - b.rank;
    });

  return NextResponse.json(
    {
      window,
      sort,
      snapshotDate: latestSnap.d,
      source: rows[0]?.source || null,
      sources: Array.from(new Set(rows.map((r) => r.source))),
      languages: Array.from(langCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => ({ name, count })),
      items,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
