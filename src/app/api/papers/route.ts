import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { daysAgoDateStr, safeJsonParse } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const db = getDb();
  const url = new URL(req.url);
  const rawWin = url.searchParams.get("window") || "7d"; // 1d | 7d | 30d
  const window = rawWin === "1d" || rawWin === "30d" ? rawWin : "7d";
  const rawSort = url.searchParams.get("sort") || "heat";
  const sort =
    rawSort === "latest" || rawSort === "upvotes" || rawSort === "stars"
      ? rawSort
      : "heat";
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();
  const tagFilter = (url.searchParams.get("tag") || "").trim().toLowerCase();

  const cutoff =
    window === "1d"
      ? daysAgoDateStr(2)
      : window === "30d"
        ? daysAgoDateStr(35)
        : daysAgoDateStr(8);

  const analyses = db
    .select({
      targetId: schema.aiAnalyses.targetId,
      mode: schema.aiAnalyses.mode,
      promptVersion: schema.aiAnalyses.promptVersion,
    })
    .from(schema.aiAnalyses)
    .where(eq(schema.aiAnalyses.targetType, "paper"))
    .all();

  const analysisModes = new Map<string, string[]>();
  for (const a of analyses) {
    // Match active promptVersion per mode (abstract=v1, fulltext=v2)
    if (a.mode === "fulltext" && a.promptVersion !== "v2") continue;
    if (a.mode === "abstract" && a.promptVersion !== "v1") continue;
    const arr = analysisModes.get(a.targetId) || [];
    if (!arr.includes(a.mode)) arr.push(a.mode);
    analysisModes.set(a.targetId, arr);
  }

  const rows = db
    .select()
    .from(schema.papers)
    .orderBy(desc(schema.papers.heatScore))
    .all();

  const allTags = new Map<string, number>();
  for (const r of rows) {
    for (const t of safeJsonParse<string[]>(r.tagsJson, [])) {
      allTags.set(t, (allTags.get(t) || 0) + 1);
    }
  }

  let fallbackDate: string | null = null;
  let windowRows = rows.filter((r) => r.publishedAt.slice(0, 10) >= cutoff);
  if (window === "1d" && windowRows.length === 0 && rows.length > 0) {
    const latestDate = rows.reduce(
      (max, r) => {
        const d = r.publishedAt.slice(0, 10);
        return d > max ? d : max;
      },
      rows[0].publishedAt.slice(0, 10)
    );
    windowRows = rows.filter((r) => r.publishedAt.slice(0, 10) === latestDate);
    fallbackDate = latestDate;
  }

  const filtered = windowRows
    .map((r) => ({
      id: r.id,
      arxivId: r.arxivId,
      title: r.title,
      titleZh: r.titleZh,
      abstract: r.abstract,
      authors: safeJsonParse<string[]>(r.authorsJson, []),
      venue: r.venue,
      publishedAt: r.publishedAt,
      upvotes: r.upvotes,
      githubRepo: r.githubRepo,
      githubStars: r.githubStars,
      communityMentions: r.communityMentions,
      heatScore: r.heatScore,
      tags: safeJsonParse<string[]>(r.tagsJson, []),
      url: r.url,
      pdfUrl: r.pdfUrl,
      cachedModes: analysisModes.get(r.id) || [],
    }))
    .filter((p) => {
      if (tagFilter && !p.tags.some((t) => t.toLowerCase().includes(tagFilter))) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.titleZh || "").toLowerCase().includes(q) ||
        p.abstract.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      if (sort === "latest") {
        return b.publishedAt.localeCompare(a.publishedAt) || b.heatScore - a.heatScore;
      }
      if (sort === "upvotes") {
        return b.upvotes - a.upvotes || b.heatScore - a.heatScore;
      }
      if (sort === "stars") {
        return b.githubStars - a.githubStars || b.heatScore - a.heatScore;
      }
      return b.heatScore - a.heatScore;
    })
    .slice(0, 60);

  return NextResponse.json(
    {
      window,
      sort,
      fallbackDate,
      total: filtered.length,
      availableTags: Array.from(allTags.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([tag, count]) => ({ tag, count })),
      items: filtered,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
