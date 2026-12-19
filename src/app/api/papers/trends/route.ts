import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { safeJsonParse } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ALLOWED = new Set(["30d", "90d", "365d", "venues"]);

export async function GET(req: Request) {
  const db = getDb();
  const url = new URL(req.url);
  const raw = url.searchParams.get("window") || "365d";
  const windowKey = ALLOWED.has(raw) ? raw : "365d";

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

  const venuePaperTotal = db
    .select({ id: schema.venuePapers.id })
    .from(schema.venuePapers)
    .all().length;

  return NextResponse.json({
    windowKey,
    totalPapers: items[0]?.totalPapers ?? 0,
    corpusTotal: venuePaperTotal,
    computedAt: items[0]?.computedAt ?? null,
    items,
  });
}
