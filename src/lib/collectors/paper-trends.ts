import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { detectEmergingTerms } from "@/lib/analysis/emerging-terms";
import { CS_AI_CONCEPTS, matchConcepts } from "@/lib/analysis/keywords";
import { getEffectiveSettings } from "@/lib/llm/config";
import {
  daysAgoDateStr,
  fetchWithTimeout,
  safeJsonParse,
} from "@/lib/utils";

interface OpenAlexWork {
  id?: string;
  title?: string;
  publication_date?: string;
  cited_by_count?: number;
  abstract_inverted_index?: Record<string, number[]> | null;
  primary_location?: {
    landing_page_url?: string;
    source?: { display_name?: string; type?: string } | null;
  } | null;
  keywords?: Array<{ display_name?: string; score?: number }>;
}

const TOP_CS_VENUE_REGEX =
  /(neurips|neural information processing|iclr|learning representations|icml|international conference on machine learning|cvpr|computer vision and pattern recognition|iccv|eccv|acl\b|association for computational linguistics|emnlp|empirical methods in natural language|aaai|ijcai|jmlr|journal of machine learning research|kdd|sigir|osdi|sosp|icra|corl|rss|ieee transactions on pattern analysis|tpami|nature machine intelligence)/i;

function rebuildAbstract(inv: Record<string, number[]> | null | undefined): string {
  if (!inv) return "";
  const words: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(inv)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (pos < 250) words.push([pos, word]);
    }
  }
  words.sort((a, b) => a[0] - b[0]);
  return words.map((w) => w[1]).join(" ");
}

const OPENREVIEW_VENUES: Array<{
  group: string;
  label: string;
  defaultDate: string;
  historical?: boolean;
}> = [
  { group: "ICLR.cc/2026/Conference", label: "ICLR 2026", defaultDate: "2026-04-15" },
  { group: "ICML.cc/2026/Conference", label: "ICML 2026", defaultDate: "2026-07-15" },
  { group: "NeurIPS.cc/2026/Conference", label: "NeurIPS 2026", defaultDate: "2026-12-01" },
  {
    group: "NeurIPS.cc/2025/Conference",
    label: "NeurIPS 2025",
    defaultDate: "2025-12-01",
    historical: true,
  },
];

interface OpenReviewNote {
  id?: string;
  pdate?: number;
  cdate?: number;
  content?: {
    title?: { value?: string };
    abstract?: { value?: string };
    TLDR?: { value?: string };
    keywords?: { value?: string[] };
    venue?: { value?: string };
    primary_area?: { value?: string };
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOpenReviewVenue(cfg: (typeof OPENREVIEW_VENUES)[number]): Promise<
  Array<{
    id: string;
    venue: string;
    title: string;
    abstract: string;
    authorKeywords: string[];
    publishedAt: string;
    url: string;
  }>
> {
  const byId = new Map<string, OpenReviewNote>();
  const terms = ["we", "method"];

  for (const term of terms) {
    if (byId.size >= 85) break;
    const qs = new URLSearchParams({
      term,
      source: "forum",
      group: cfg.group,
      limit: "120",
    });
    const res = await fetchWithTimeout(
      `https://api2.openreview.net/notes/search?${qs.toString()}`,
      {
        timeoutMs: 18000,
        headers: { Accept: "application/json" },
      }
    );
    if (!res.ok) {
      throw new Error(`OpenReview(${cfg.label}) HTTP ${res.status}`);
    }
    const data = (await res.json()) as { notes?: OpenReviewNote[] };
    for (const note of data.notes || []) {
      const id = (note.id || "").trim();
      const title = (note.content?.title?.value || "").trim();
      const venueVal = (note.content?.venue?.value || "").toLowerCase();
      if (!id || !title) continue;
      if (
        venueVal.includes("withdrawn") ||
        venueVal.includes("rejected") ||
        venueVal.includes("desk reject")
      ) {
        continue;
      }
      if (!byId.has(id)) byId.set(id, note);
    }
    await sleep(250);
  }

  return Array.from(byId.values()).map((note) => {
    const id = note.id!.trim();
    const c = note.content || {};
    const title = (c.title?.value || "").trim();
    const abstract = (c.abstract?.value || c.TLDR?.value || "").trim();
    const kws = Array.isArray(c.keywords?.value)
      ? c.keywords!.value.map((k) => String(k).trim()).filter(Boolean)
      : [];
    const ts = note.pdate || note.cdate;
    const publishedAt =
      typeof ts === "number" && ts > 0
        ? new Date(ts).toISOString().slice(0, 10)
        : cfg.defaultDate;
    return {
      id: `or:${id}`,
      venue: cfg.label,
      title,
      abstract,
      authorKeywords: kws,
      publishedAt,
      url: `https://openreview.net/forum?id=${id}`,
    };
  });
}

async function fetchOpenAlexSlice(params: {
  fromDate: string;
  toDate?: string;
  perPage?: number;
  sort?: string;
  search?: string;
  apiKey?: string;
}): Promise<OpenAlexWork[]> {
  const filters = ["primary_topic.field.id:fields/17", `from_publication_date:${params.fromDate}`];
  if (params.toDate) filters.push(`to_publication_date:${params.toDate}`);

  const qs = new URLSearchParams({
    filter: filters.join(","),
    sort: params.sort || "cited_by_count:desc",
    "per-page": String(params.perPage ?? 100),
    select:
      "id,title,publication_date,cited_by_count,abstract_inverted_index,primary_location,keywords",
  });
  if (params.search) qs.set("search", params.search);
  if (params.apiKey) qs.set("api_key", params.apiKey);

  const url = `https://api.openalex.org/works?${qs.toString()}`;
  const res = await fetchWithTimeout(url, { timeoutMs: 20000 });
  if (!res.ok) {
    throw new Error(`OpenAlex HTTP ${res.status}`);
  }
  const data = (await res.json()) as { results?: OpenAlexWork[] };
  return data.results || [];
}

async function fetchArxivRecentSample(): Promise<
  Array<{
    id: string;
    title: string;
    abstract: string;
    publishedAt: string;
    url: string;
  }>
> {
  const url =
    "https://export.arxiv.org/api/query?search_query=cat:cs.AI+OR+cat:cs.LG+OR+cat:cs.CL+OR+cat:cs.SE&sortBy=submittedDate&sortOrder=descending&max_results=120";
  const res = await fetchWithTimeout(url, { timeoutMs: 20000 });
  if (!res.ok) throw new Error(`arXiv HTTP ${res.status}`);
  const xml = await res.text();
  const entries: Array<{
    id: string;
    title: string;
    abstract: string;
    publishedAt: string;
    url: string;
  }> = [];

  const blocks = xml.split("<entry>").slice(1);
  for (const block of blocks) {
    const rawId = block.match(/<id>([\s\S]*?)<\/id>/)?.[1]?.trim() || "";
    const idMatch = rawId.match(/(\d{4}\.\d{4,5})/);
    const title = (block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || "")
      .replace(/\s+/g, " ")
      .trim();
    const abstract = (block.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] || "")
      .replace(/\s+/g, " ")
      .trim();
    const published = (block.match(/<published>([\s\S]*?)<\/published>/)?.[1] || "")
      .trim()
      .slice(0, 10);
    if (idMatch?.[1] && title) {
      entries.push({
        id: `arxiv:${idMatch[1]}`,
        title,
        abstract,
        publishedAt: published || daysAgoDateStr(1),
        url: `https://arxiv.org/abs/${idMatch[1]}`,
      });
    }
  }
  return entries;
}

export async function collectPaperTrends(): Promise<{
  fetched: number;
  inserted: number;
  errors: string[];
}> {
  const db = getDb();
  const now = new Date().toISOString();
  const settings = getEffectiveSettings();
  const errors: string[] = [];
  let fetched = 0;
  let inserted = 0;

  const upsertVenuePaper = (item: {
    id: string;
    venue: string;
    venueType: "conference" | "journal" | "preprint";
    title: string;
    abstract: string;
    authorKeywords: string[];
    publishedAt: string;
    url: string;
  }) => {
    const textForMatch = `${item.title} ${item.authorKeywords.join(" ")} ${item.abstract}`;
    const matched = matchConcepts(textForMatch);
    const pubDate = item.publishedAt.slice(0, 10);
    const yearMonth = pubDate.slice(0, 7);

    db.insert(schema.venuePapers)
      .values({
        id: item.id,
        venue: item.venue,
        venueType: item.venueType,
        title: item.title,
        abstract: item.abstract.slice(0, 1800),
        authorKeywordsJson: JSON.stringify(item.authorKeywords.slice(0, 15)),
        matchedConceptsJson: JSON.stringify(matched),
        publishedAt: pubDate,
        yearMonth,
        url: item.url,
        fetchedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.venuePapers.id,
        set: {
          matchedConceptsJson: JSON.stringify(matched),
          venue: item.venue,
          venueType: item.venueType,
          fetchedAt: now,
        },
      })
      .run();
    inserted++;
  };

  // 1. Fetch CS/AI slices from OpenAlex across the past 12 months (strictly fields/17 = Computer Science)
  const existingVenueCount = db
    .select({ id: schema.venuePapers.id })
    .from(schema.venuePapers)
    .all().length;

  const slices =
    existingVenueCount < 150
      ? [
          { fromDate: daysAgoDateStr(365), toDate: daysAgoDateStr(180), perPage: 150 },
          { fromDate: daysAgoDateStr(180), toDate: daysAgoDateStr(90), perPage: 150 },
          { fromDate: daysAgoDateStr(90), toDate: daysAgoDateStr(30), perPage: 150 },
          { fromDate: daysAgoDateStr(30), perPage: 150 },
        ]
      : [{ fromDate: daysAgoDateStr(35), perPage: 120 }];

  for (const slice of slices) {
    try {
      const works = await fetchOpenAlexSlice({
        fromDate: slice.fromDate,
        toDate: slice.toDate,
        perPage: slice.perPage,
        sort: "cited_by_count:desc",
        apiKey: settings.openalexApiKey || undefined,
      });
      fetched += works.length;
      for (const w of works) {
        if (!w.id || !w.title || !w.publication_date) continue;
        const venueName = w.primary_location?.source?.display_name || "CS/AI";
        const srcType = (w.primary_location?.source?.type || "").toLowerCase();
        let venueType: "conference" | "journal" | "preprint" = "preprint";
        if (TOP_CS_VENUE_REGEX.test(venueName)) {
          venueType = srcType === "journal" ? "journal" : "conference";
        } else if (srcType === "journal") {
          venueType = "journal";
        }
        const authorKeywords = (w.keywords || [])
          .map((k) => (k.display_name || "").trim())
          .filter(Boolean);

        upsertVenuePaper({
          id: w.id.replace("https://openalex.org/", "oa:"),
          venue: venueName.slice(0, 80),
          venueType,
          title: w.title.trim(),
          abstract: rebuildAbstract(w.abstract_inverted_index),
          authorKeywords,
          publishedAt: w.publication_date,
          url: w.primary_location?.landing_page_url || w.id,
        });
      }
    } catch (err) {
      errors.push(`OpenAlex(${slice.fromDate}): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. Fetch structured author keywords from OpenReview top CS/AI venues (ICLR/ICML/NeurIPS)
  const existingByVenue = new Map<string, number>();
  for (const r of db.select({ venue: schema.venuePapers.venue }).from(schema.venuePapers).all()) {
    existingByVenue.set(r.venue, (existingByVenue.get(r.venue) || 0) + 1);
  }

  for (const cfg of OPENREVIEW_VENUES) {
    const existingCnt = existingByVenue.get(cfg.label) || 0;
    if (cfg.historical && existingCnt >= 80) continue;
    try {
      const orPapers = await fetchOpenReviewVenue(cfg);
      fetched += orPapers.length;
      for (const p of orPapers) {
        upsertVenuePaper({
          id: p.id,
          venue: p.venue,
          venueType: "conference",
          title: p.title,
          abstract: p.abstract,
          authorKeywords: p.authorKeywords,
          publishedAt: p.publishedAt,
          url: p.url,
        });
      }
    } catch (err) {
      errors.push(
        `OpenReview(${cfg.label}): ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // 3. Fetch recent CS/AI preprints from arXiv for ultra-fresh 30d trend coverage
  try {
    const arxivList = await fetchArxivRecentSample();
    fetched += arxivList.length;
    for (const p of arxivList) {
      upsertVenuePaper({
        id: p.id,
        venue: "arXiv CS/AI",
        venueType: "preprint",
        title: p.title,
        abstract: p.abstract,
        authorKeywords: [],
        publishedAt: p.publishedAt,
        url: p.url,
      });
    }
  } catch (err) {
    errors.push(`arXiv trends: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 3. Also pull our HF Daily Papers into the trend pool so community-hot AI papers count
  const hfPapers = db.select().from(schema.papers).all();
  for (const hp of hfPapers) {
    upsertVenuePaper({
      id: `hf:${hp.id}`,
      venue: hp.venue || "arXiv / HF Daily",
      venueType: "preprint",
      title: hp.title,
      abstract: hp.abstract,
      authorKeywords: safeJsonParse<string[]>(hp.tagsJson, []),
      publishedAt: hp.publishedAt.slice(0, 10),
      url: hp.url,
    });
  }

  // 4. Recompute pre-aggregated penetration snapshots for all windows
  const allRows = db.select().from(schema.venuePapers).all();
  const parsed = allRows.map((r) => ({
    ...r,
    authorKeywords: safeJsonParse<string[]>(r.authorKeywordsJson, []),
    concepts: safeJsonParse<string[]>(r.matchedConceptsJson, []),
  }));

  const windows: Array<{
    key: "30d" | "90d" | "365d" | "venues";
    filter: (r: (typeof parsed)[number]) => boolean;
    prevFilter: (r: (typeof parsed)[number]) => boolean;
  }> = [
    {
      key: "30d",
      filter: (r) => r.publishedAt >= daysAgoDateStr(30),
      prevFilter: (r) =>
        r.publishedAt >= daysAgoDateStr(60) && r.publishedAt < daysAgoDateStr(30),
    },
    {
      key: "90d",
      filter: (r) => r.publishedAt >= daysAgoDateStr(90),
      prevFilter: (r) =>
        r.publishedAt >= daysAgoDateStr(180) && r.publishedAt < daysAgoDateStr(90),
    },
    {
      key: "365d",
      filter: (r) => r.publishedAt >= daysAgoDateStr(365),
      prevFilter: (r) =>
        r.publishedAt >= daysAgoDateStr(365) && r.publishedAt < daysAgoDateStr(180),
    },
    {
      key: "venues",
      filter: (r) =>
        r.venueType === "conference" || r.venueType === "journal",
      prevFilter: (r) =>
        (r.venueType === "conference" || r.venueType === "journal") &&
        r.publishedAt < "2026-01-01",
    },
  ];

  // Build ordered list of last 12 months for sparklines
  const months: string[] = [];
  const d = new Date();
  for (let i = 11; i >= 0; i--) {
    const dt = new Date(d.getFullYear(), d.getMonth() - i, 1);
    months.push(dt.toISOString().slice(0, 7));
  }

  for (const w of windows) {
    const currentSet = parsed.filter(w.filter);
    const prevSet = parsed.filter(w.prevFilter);
    const total = currentSet.length;
    if (total === 0) continue;

    // Pre-group currentSet by month for series computation
    const monthTotals = new Map<string, number>();
    for (const r of parsed) {
      if (w.key === "venues" && r.venueType === "preprint") continue;
      monthTotals.set(r.yearMonth, (monthTotals.get(r.yearMonth) || 0) + 1);
    }

    for (const concept of CS_AI_CONCEPTS) {
      const matched = currentSet.filter((r) => r.concepts.includes(concept.key));
      const prevMatched = prevSet.filter((r) => r.concepts.includes(concept.key));
      const penetrationPct = Math.round((matched.length / total) * 1000) / 10;
      const prevPct =
        prevSet.length > 0
          ? Math.round((prevMatched.length / prevSet.length) * 1000) / 10
          : 0;
      const deltaPct = Math.round((penetrationPct - prevPct) * 10) / 10;

      const monthlySeries = months.map((ym) => {
        const mTotal = monthTotals.get(ym) || 0;
        const mMatched = parsed.filter(
          (r) =>
            r.yearMonth === ym &&
            (w.key !== "venues" || r.venueType !== "preprint") &&
            r.concepts.includes(concept.key)
        ).length;
        return {
          month: ym.slice(2), // YY-MM
          pct: mTotal > 0 ? Math.round((mMatched / mTotal) * 1000) / 10 : 0,
          count: mMatched,
          total: mTotal,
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

      db.insert(schema.keywordTrendSnapshots)
        .values({
          windowKey: w.key,
          conceptKey: concept.key,
          label: concept.label,
          labelZh: concept.labelZh,
          paperCount: matched.length,
          totalPapers: total,
          penetrationPct,
          prevPenetrationPct: prevPct,
          deltaPct,
          monthlySeriesJson: JSON.stringify(monthlySeries),
          samplePapersJson: JSON.stringify(samplePapers),
          computedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            schema.keywordTrendSnapshots.windowKey,
            schema.keywordTrendSnapshots.conceptKey,
          ],
          set: {
            label: concept.label,
            labelZh: concept.labelZh,
            paperCount: matched.length,
            totalPapers: total,
            penetrationPct,
            prevPenetrationPct: prevPct,
            deltaPct,
            monthlySeriesJson: JSON.stringify(monthlySeries),
            samplePapersJson: JSON.stringify(samplePapers),
            computedAt: now,
          },
        })
        .run();
    }

    // Detect strictly English emerging / bursting technical terms (0 LLM tokens)
    const emergingRecent =
      w.key === "venues"
        ? currentSet.filter((r) => r.publishedAt >= "2026-01-01")
        : currentSet;
    const emergingList = detectEmergingTerms({
      currentSet: emergingRecent.length >= 20 ? emergingRecent : currentSet,
      prevSet,
      minSupport: w.key === "30d" || w.key === "venues" ? 2 : 3,
      limit: 16,
    });

    db.delete(schema.emergingKeywords)
      .where(eq(schema.emergingKeywords.windowKey, w.key))
      .run();

    for (const term of emergingList) {
      db.insert(schema.emergingKeywords)
        .values({
          windowKey: w.key,
          termKey: term.termKey,
          term: term.term,
          paperCount: term.paperCount,
          totalPapers: term.totalPapers,
          penetrationPct: term.penetrationPct,
          prevPenetrationPct: term.prevPenetrationPct,
          deltaPct: term.deltaPct,
          growthRatio: term.growthRatio,
          isNew: term.isNew ? 1 : 0,
          venuesJson: JSON.stringify(term.venues),
          samplePapersJson: JSON.stringify(term.samplePapers),
          computedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            schema.emergingKeywords.windowKey,
            schema.emergingKeywords.termKey,
          ],
          set: {
            term: term.term,
            paperCount: term.paperCount,
            totalPapers: term.totalPapers,
            penetrationPct: term.penetrationPct,
            prevPenetrationPct: term.prevPenetrationPct,
            deltaPct: term.deltaPct,
            growthRatio: term.growthRatio,
            isNew: term.isNew ? 1 : 0,
            venuesJson: JSON.stringify(term.venues),
            samplePapersJson: JSON.stringify(term.samplePapers),
            computedAt: now,
          },
        })
        .run();
    }
  }

  return { fetched, inserted, errors };
}
