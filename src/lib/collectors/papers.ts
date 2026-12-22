import { eq, isNull, desc } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { matchConcepts, getConceptByKey } from "@/lib/analysis/keywords";
import { chatCompletionJSON } from "@/lib/llm/client";
import { isLlmConfigured } from "@/lib/llm/config";
import { PAPER_BATCH_SYSTEM } from "@/lib/llm/prompts";
import {
  chunkArray,
  daysAgoDateStr,
  fetchWithTimeout,
  safeJsonParse,
} from "@/lib/utils";

interface HfDailyPaperEntry {
  paper?: {
    id?: string;
    title?: string;
    summary?: string;
    upvotes?: number;
    githubRepo?: string | null;
    githubStars?: number | null;
    ai_summary?: string | null;
    authors?: Array<{ name?: string }>;
    publishedAt?: string;
    submittedOnDailyAt?: string;
    ai_keywords?: string[];
  };
  title?: string;
  summary?: string;
  publishedAt?: string;
  submittedOnDailyAt?: string;
}

async function fetchHfDailyByDate(dateStr?: string): Promise<HfDailyPaperEntry[]> {
  const qs = dateStr ? `?date=${dateStr}&limit=50` : "?limit=50";
  const urls = [
    `https://hf-mirror.com/api/daily_papers${qs}`,
    `https://huggingface.co/api/daily_papers${qs}`,
  ];
  let lastErr: unknown;
  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, { timeoutMs: 15000 });
      if (!res.ok) {
        lastErr = new Error(`${url} -> HTTP ${res.status}`);
        continue;
      }
      const data = await res.json();
      if (Array.isArray(data)) return data as HfDailyPaperEntry[];
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("HF Daily Papers 请求失败");
}

function computeHeatScore(params: {
  upvotes: number;
  githubStars: number;
  communityMentions: number;
  publishedAt: string;
}): number {
  const base =
    Math.log1p(Math.max(0, params.upvotes)) * 28 +
    Math.log1p(Math.max(0, params.githubStars)) * 11 +
    Math.log1p(Math.max(0, params.communityMentions)) * 22;
  const ageDays = Math.max(
    0,
    (Date.now() - Date.parse(params.publishedAt || new Date().toISOString())) /
      86400000
  );
  const decay = 1 / (1 + ageDays * 0.04);
  return Math.round(base * decay * 10) / 10;
}

export async function collectPapers(): Promise<{
  fetched: number;
  inserted: number;
  errors: string[];
}> {
  const db = getDb();
  const now = new Date().toISOString();
  const errors: string[] = [];

  // Seed last 7 days on first run; otherwise check latest + past 2 days
  const existingCount = db.select({ id: schema.papers.id }).from(schema.papers).all().length;
  const daysToFetch = existingCount < 15 ? 7 : 3;

  const byId = new Map<string, HfDailyPaperEntry>();
  try {
    const latest = await fetchHfDailyByDate();
    for (const entry of latest) {
      if (entry.paper?.id) byId.set(entry.paper.id, entry);
    }
  } catch (err) {
    errors.push(`HF Daily (latest): ${err instanceof Error ? err.message : String(err)}`);
  }

  for (let d = 0; d < daysToFetch; d++) {
    const dateStr = daysAgoDateStr(d);
    try {
      const list = await fetchHfDailyByDate(dateStr);
      for (const entry of list) {
        if (entry.paper?.id && !byId.has(entry.paper.id)) {
          byId.set(entry.paper.id, entry);
        }
      }
    } catch {
      // weekend / no papers on date is harmless
    }
  }

  // Cross-reference community mentions by arXiv ID
  const recentPosts = db
    .select({ url: schema.communityPosts.url, title: schema.communityPosts.title })
    .from(schema.communityPosts)
    .all();
  const mentionMap = new Map<string, number>();
  const arxivRe = /arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/i;
  for (const post of recentPosts) {
    const m = (post.url || "").match(arxivRe) || (post.title || "").match(/(\d{4}\.\d{4,5})/);
    if (m?.[1]) {
      mentionMap.set(m[1], (mentionMap.get(m[1]) || 0) + 1);
    }
  }

  let inserted = 0;
  for (const [paperId, entry] of byId.entries()) {
    const p = entry.paper!;
    const title = (p.title || entry.title || "").trim();
    if (!title) continue;
    const abstract = (p.summary || entry.summary || "").trim();
    const publishedAt =
      p.submittedOnDailyAt ||
      entry.submittedOnDailyAt ||
      p.publishedAt ||
      entry.publishedAt ||
      now;
    const upvotes = p.upvotes ?? 0;
    const githubStars = p.githubStars ?? 0;
    const communityMentions = mentionMap.get(paperId) ?? 0;
    const heatScore = computeHeatScore({
      upvotes,
      githubStars,
      communityMentions,
      publishedAt,
    });

    const conceptKeys = matchConcepts(`${title} ${abstract}`);
    const defaultTags = conceptKeys
      .slice(0, 2)
      .map((k) => getConceptByKey(k)?.label.split(" / ")[0] || k);

    const existing = db
      .select({
        id: schema.papers.id,
        titleZh: schema.papers.titleZh,
        tagsJson: schema.papers.tagsJson,
      })
      .from(schema.papers)
      .where(eq(schema.papers.id, paperId))
      .get();

    const authors = (p.authors || [])
      .map((a) => (a.name || "").trim())
      .filter(Boolean)
      .slice(0, 10);

    if (existing) {
      db.update(schema.papers)
        .set({
          publishedAt,
          upvotes,
          githubRepo: p.githubRepo || null,
          githubStars,
          communityMentions,
          heatScore,
          hfAiSummary: p.ai_summary || null,
          updatedAt: now,
        })
        .where(eq(schema.papers.id, paperId))
        .run();
    } else {
      db.insert(schema.papers)
        .values({
          id: paperId,
          arxivId: paperId,
          title,
          titleZh: null,
          abstract,
          authorsJson: JSON.stringify(authors),
          venue: "arXiv / HF Daily",
          source: "hf_daily",
          publishedAt,
          upvotes,
          githubRepo: p.githubRepo || null,
          githubStars,
          communityMentions,
          citations: 0,
          heatScore,
          tagsJson: JSON.stringify(defaultTags),
          hfAiSummary: p.ai_summary || null,
          url: `https://arxiv.org/abs/${paperId}`,
          pdfUrl: `https://arxiv.org/pdf/${paperId}`,
          fetchedAt: now,
          updatedAt: now,
        })
        .run();
      inserted++;
    }
  }

  // Batch translate ONLY papers missing titleZh (limit to top 30 by heat to protect token budget)
  if (isLlmConfigured()) {
    const untranslated = db
      .select({
        id: schema.papers.id,
        title: schema.papers.title,
        tagsJson: schema.papers.tagsJson,
      })
      .from(schema.papers)
      .where(isNull(schema.papers.titleZh))
      .orderBy(desc(schema.papers.heatScore))
      .limit(60)
      .all();

    for (const batch of chunkArray(untranslated, 15)) {
      try {
        const res = await chatCompletionJSON<{
          items: Array<{ id: string; titleZh?: string; tags?: string[] }>;
        }>({
          tier: "fast",
          taskType: "papers_batch_translate",
          system: PAPER_BATCH_SYSTEM,
          user: JSON.stringify(
            batch.map((b) => ({ id: b.id, title: b.title }))
          ),
          maxTokens: 2048,
        });
        for (const item of res.data?.items || []) {
          if (!item.id || !item.titleZh) continue;
          const prevTags = safeJsonParse<string[]>(
            batch.find((b) => b.id === item.id)?.tagsJson,
            []
          );
          const mergedTags =
            item.tags && item.tags.length > 0 ? item.tags.slice(0, 3) : prevTags;
          db.update(schema.papers)
            .set({
              titleZh: item.titleZh.trim(),
              tagsJson: JSON.stringify(mergedTags),
              updatedAt: new Date().toISOString(),
            })
            .where(eq(schema.papers.id, item.id))
            .run();
        }
      } catch (err) {
        errors.push(`论文批量翻译: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  return { fetched: byId.size, inserted, errors };
}
