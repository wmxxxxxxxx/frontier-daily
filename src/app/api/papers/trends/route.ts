import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { detectEmergingTerms } from "@/lib/analysis/emerging-terms";
import { CS_AI_CONCEPTS } from "@/lib/analysis/keywords";
import { safeJsonParse } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ALLOWED = new Set(["30d", "90d", "365d", "venues"]);

export async function GET(req: Request) {
  const db = getDb();
  const url = new URL(req.url);
  const raw = url.searchParams.get("window") || "365d";
  const windowKey = ALLOWED.has(raw) ? raw : "365d";
  const venueFilter = (url.searchParams.get("venue") || "").trim();

  const allVenueRows = db.select().from(schema.venuePapers).all();
  const venueCounts = new Map<string, number>();
  for (const r of allVenueRows) {
    if (r.venueType === "conference" || r.venueType === "journal") {
      venueCounts.set(r.venue, (venueCounts.get(r.venue) || 0) + 1);
    }
  }
  const venueBreakdown = Array.from(venueCounts.entries())
    .filter(([, count]) => count >= 5)
    .sort((a, b) => {
      const aOr = /^(ICLR|ICML|NeurIPS|CVPR|ACL)\s+202\d/i.test(a[0]) ? 1 : 0;
      const bOr = /^(ICLR|ICML|NeurIPS|CVPR|ACL)\s+202\d/i.test(b[0]) ? 1 : 0;
      if (aOr !== bOr) return bOr - aOr;
      return b[1] - a[1];
    })
    .slice(0, 8)
    .map(([venue, count]) => ({ venue, count }));

  // If filtering a specific top venue, compute concepts + emerging terms on the fly
  if (windowKey === "venues" && venueFilter && venueFilter !== "all") {
    const subset = allVenueRows
      .filter((r) => r.venue === venueFilter)
      .map((r) => ({
        ...r,
        authorKeywords: safeJsonParse<string[]>(r.authorKeywordsJson, []),
        concepts: safeJsonParse<string[]>(r.matchedConceptsJson, []),
      }));
    const baseline = allVenueRows
      .filter(
        (r) =>
          (r.venueType === "conference" || r.venueType === "journal") &&
          r.venue !== venueFilter
      )
      .map((r) => ({
        ...r,
        authorKeywords: safeJsonParse<string[]>(r.authorKeywordsJson, []),
      }));

    const total = subset.length;
    const months: string[] = [];
    const nowDt = new Date();
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(nowDt.getFullYear(), nowDt.getMonth() - i, 1);
      months.push(dt.toISOString().slice(0, 7));
    }

    const items = CS_AI_CONCEPTS.map((c) => {
      const matched = subset.filter((r) => r.concepts.includes(c.key));
      const penetrationPct =
        total > 0 ? Math.round((matched.length / total) * 1000) / 10 : 0;
      const monthlySeries = months.map((ym) => {
        const mRows = subset.filter((r) => r.yearMonth === ym);
        const mMatched = mRows.filter((r) => r.concepts.includes(c.key)).length;
        return {
          month: ym.slice(2),
          pct: mRows.length > 0 ? Math.round((mMatched / mRows.length) * 1000) / 10 : 0,
          count: mMatched,
          total: mRows.length,
        };
      });
      const samplePapers = matched
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
        .slice(0, 6)
        .map((r) => ({
          title: r.title,
          venue: r.venue,
          publishedAt: r.publishedAt,
          url: r.url,
        }));
      return {
        conceptKey: c.key,
        label: c.label,
        labelZh: c.labelZh,
        paperCount: matched.length,
        totalPapers: total,
        penetrationPct,
        prevPenetrationPct: 0,
        deltaPct: 0,
        monthlySeries,
        samplePapers,
        computedAt: new Date().toISOString(),
      };
    }).sort((a, b) => b.penetrationPct - a.penetrationPct);

    const emergingTerms = detectEmergingTerms({
      currentSet: subset,
      prevSet: baseline,
      minSupport: 2,
      limit: 14,
    });

    return NextResponse.json(
      {
        windowKey,
        venue: venueFilter,
        totalPapers: total,
        corpusTotal: allVenueRows.length,
        computedAt: new Date().toISOString(),
        venueBreakdown,
        emergingTerms,
        items,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const rows = db
    .select()
    .from(schema.keywordTrendSnapshots)
    .where(eq(schema.keywordTrendSnapshots.windowKey, windowKey))
    .orderBy(desc(schema.keywordTrendSnapshots.penetrationPct))
    .all();

  const items = rows.map((r) => ({
    conceptKey: r.conceptKey,
    label: r.label,
    labelZh: r.labelZh,
    paperCount: r.paperCount,
    totalPapers: r.totalPapers,
    penetrationPct: r.penetrationPct,
    prevPenetrationPct: r.prevPenetrationPct,
    deltaPct: r.deltaPct,
    monthlySeries: safeJsonParse<
      Array<{ month: string; pct: number; count: number; total: number }>
    >(r.monthlySeriesJson, []),
    samplePapers: safeJsonParse<
      Array<{ title: string; venue: string; publishedAt: string; url: string }>
    >(r.samplePapersJson, []),
    computedAt: r.computedAt,
  }));

  const emergingRows = db
    .select()
    .from(schema.emergingKeywords)
    .where(eq(schema.emergingKeywords.windowKey, windowKey))
    .all()
    .sort((a, b) => {
      const aScore =
        Math.max(0, a.deltaPct) * Math.log1p(a.paperCount) +
        Math.log(Math.max(1, a.growthRatio)) * a.paperCount * 0.45 +
        a.penetrationPct * 0.15 +
        (a.isNew === 1 ? 2.2 : 0);
      const bScore =
        Math.max(0, b.deltaPct) * Math.log1p(b.paperCount) +
        Math.log(Math.max(1, b.growthRatio)) * b.paperCount * 0.45 +
        b.penetrationPct * 0.15 +
        (b.isNew === 1 ? 2.2 : 0);
      return bScore - aScore || b.paperCount - a.paperCount;
    });

  const emergingTerms = emergingRows.slice(0, 14).map((e) => ({
    termKey: e.termKey,
    term: e.term,
    paperCount: e.paperCount,
    totalPapers: e.totalPapers,
    penetrationPct: e.penetrationPct,
    prevPenetrationPct: e.prevPenetrationPct,
    deltaPct: e.deltaPct,
    growthRatio: e.growthRatio,
    isNew: e.isNew === 1,
    venues: safeJsonParse<string[]>(e.venuesJson, []),
    samplePapers: safeJsonParse<
      Array<{ title: string; venue: string; publishedAt: string; url: string }>
    >(e.samplePapersJson, []),
  }));

  return NextResponse.json(
    {
      windowKey,
      venue: "all",
      totalPapers: items[0]?.totalPapers ?? 0,
      corpusTotal: allVenueRows.length,
      computedAt: items[0]?.computedAt ?? null,
      venueBreakdown,
      emergingTerms,
      items,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
