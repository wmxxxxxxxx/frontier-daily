import * as cheerio from "cheerio";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { chatCompletionJSON } from "@/lib/llm/client";
import { getEffectiveSettings, isLlmConfigured } from "@/lib/llm/config";
import {
  COMMUNITY_BATCH_SYSTEM,
  COMMUNITY_CROSS_CLUSTER_SYSTEM,
  COMMUNITY_TOP5_SYSTEM,
} from "@/lib/llm/prompts";
import {
  chunkArray,
  fetchWithTimeout,
  todayDateStr,
  truncateText,
} from "@/lib/utils";

export const COMMUNITY_DISPLAY_SOURCES = ["hn", "lobsters", "v2ex", "linuxdo"] as const;

interface RawCommunityPost {
  id: string;
  source: "hn" | "lobsters" | "v2ex" | "linuxdo";
  externalId: string;
  title: string;
  url: string;
  discussionUrl: string;
  author: string;
  nodeOrTag: string;
  score: number;
  commentsCount: number;
  publishedAt: string;
  isChineseSource: boolean;
}

const V2EX_TECH_NODES = new Set([
  "programmer",
  "create",
  "ai",
  "openai",
  "claude",
  "python",
  "golang",
  "rust",
  "js",
  "nodejs",
  "nextjs",
  "react",
  "linux",
  "macos",
  "apple",
  "share",
  "tech",
  "dev",
  "cloud",
  "database",
  "security",
]);

function normalizeIsoDate(raw?: string | null): string {
  if (raw) {
    const ts = Date.parse(raw);
    if (!Number.isNaN(ts)) return new Date(ts).toISOString();
  }
  return new Date().toISOString();
}

interface HnAlgoliaHit {
  objectID: string;
  title?: string;
  url?: string;
  author?: string;
  points?: number;
  num_comments?: number;
  created_at?: string;
}

async function fetchHnRange(
  sinceSec: number,
  minPoints: number,
  hitsPerPage: number,
  limit: number
): Promise<HnAlgoliaHit[]> {
  const url = `https://hn.algolia.com/api/v1/search?tags=story&numericFilters=created_at_i>${sinceSec},points>=${minPoints}&hitsPerPage=${hitsPerPage}`;
  const res = await fetchWithTimeout(url, { timeoutMs: 15000 });
  if (!res.ok) throw new Error(`HN Algolia HTTP ${res.status}`);
  const data = (await res.json()) as { hits?: HnAlgoliaHit[] };
  return (data.hits || [])
    .filter((h) => h.objectID && h.title)
    .sort((a, b) => (b.points ?? 0) - (a.points ?? 0))
    .slice(0, limit);
}

async function fetchHnTop(): Promise<RawCommunityPost[]> {
  const nowSec = Math.floor(Date.now() / 1000);
  const [recentRes, weekRes] = await Promise.allSettled([
    fetchHnRange(nowSec - 24 * 3600, 40, 20, 15),
    fetchHnRange(nowSec - 7 * 24 * 3600, 200, 25, 15),
  ]);

  if (recentRes.status === "rejected" && weekRes.status === "rejected") {
    throw recentRes.reason instanceof Error
      ? recentRes.reason
      : new Error(String(recentRes.reason));
  }

  const seen = new Set<string>();
  const combined: HnAlgoliaHit[] = [];
  for (const res of [recentRes, weekRes]) {
    if (res.status !== "fulfilled") continue;
    for (const h of res.value) {
      if (seen.has(h.objectID)) continue;
      seen.add(h.objectID);
      combined.push(h);
    }
  }

  return combined.map((h) => {
    const discussionUrl = `https://news.ycombinator.com/item?id=${h.objectID}`;
    return {
      id: `hn:${h.objectID}`,
      source: "hn" as const,
      externalId: String(h.objectID),
      title: h.title!.trim(),
      url: h.url || discussionUrl,
      discussionUrl,
      author: h.author || "",
      nodeOrTag: "Hacker News",
      score: h.points ?? 0,
      commentsCount: h.num_comments ?? 0,
      publishedAt: normalizeIsoDate(h.created_at),
      isChineseSource: false,
    };
  });
}

async function fetchLobsters(): Promise<RawCommunityPost[]> {
  const res = await fetchWithTimeout("https://lobste.rs/hottest.json", {
    timeoutMs: 15000,
  });
  if (!res.ok) throw new Error(`Lobsters HTTP ${res.status}`);
  const list = (await res.json()) as Array<{
    short_id: string;
    title: string;
    url?: string;
    comments_url?: string;
    submitter_user?: string;
    tags?: string[];
    score?: number;
    comment_count?: number;
    created_at?: string;
  }>;
  return list
    .filter((i) => i.short_id && i.title && (i.score ?? 0) >= 8)
    .slice(0, 15)
    .map((i) => {
      const discussionUrl =
        i.comments_url || `https://lobste.rs/s/${i.short_id}`;
      return {
        id: `lobsters:${i.short_id}`,
        source: "lobsters" as const,
        externalId: i.short_id,
        title: i.title.trim(),
        url: i.url || discussionUrl,
        discussionUrl,
        author: i.submitter_user || "",
        nodeOrTag: (i.tags || []).slice(0, 2).join(", "),
        score: i.score ?? 0,
        commentsCount: i.comment_count ?? 0,
        publishedAt: normalizeIsoDate(i.created_at),
        isChineseSource: false,
      };
    });
}

async function fetchV2ex(): Promise<RawCommunityPost[]> {
  const res = await fetchWithTimeout("https://www.v2ex.com/api/topics/hot.json", {
    timeoutMs: 8000,
  });
  if (!res.ok) throw new Error(`V2EX HTTP ${res.status}`);
  const list = (await res.json()) as Array<{
    id: number;
    title: string;
    url?: string;
    replies?: number;
    created?: number;
    member?: { username?: string };
    node?: { name?: string; title?: string };
  }>;
  return list
    .filter((i) => i.id && i.title && V2EX_TECH_NODES.has(i.node?.name || ""))
    .slice(0, 10)
    .map((i) => {
      const discussionUrl = i.url || `https://www.v2ex.com/t/${i.id}`;
      return {
        id: `v2ex:${i.id}`,
        source: "v2ex" as const,
        externalId: String(i.id),
        title: i.title.trim(),
        url: discussionUrl,
        discussionUrl,
        author: i.member?.username || "",
        nodeOrTag: i.node?.title || i.node?.name || "tech",
        score: i.replies ?? 0,
        commentsCount: i.replies ?? 0,
        publishedAt: i.created
          ? normalizeIsoDate(new Date(i.created * 1000).toISOString())
          : normalizeIsoDate(null),
        isChineseSource: true,
      };
    });
}

function isCloudflareChallenge(res: Response, bodyText: string): boolean {
  const server = (res.headers.get("server") || "").toLowerCase();
  const mitigated = res.headers.get("cf-mitigated") || "";
  if (mitigated) return true;
  if (
    res.status === 403 &&
    (bodyText.includes("Just a moment") ||
      bodyText.includes("cf-browser-verification") ||
      bodyText.includes("Enable JavaScript and cookies to continue") ||
      (server.includes("cloudflare") && bodyText.includes("<html")))
  ) {
    return true;
  }
  return false;
}

function parseDiscourseTopicsJson(
  data: {
    topic_list?: {
      topics?: Array<{
        id: number;
        title: string;
        slug?: string;
        posts_count?: number;
        like_count?: number;
        views?: number;
        created_at?: string;
        tags?: string[];
      }>;
    };
  },
  baseUrl: string
): RawCommunityPost[] {
  return (data.topic_list?.topics || [])
    .filter((t) => t.id && t.title)
    .slice(0, 15)
    .map((t) => {
      const discussionUrl = `${baseUrl}/t/${t.slug || "topic"}/${t.id}`;
      return {
        id: `linuxdo:${t.id}`,
        source: "linuxdo" as const,
        externalId: String(t.id),
        title: t.title.trim(),
        url: discussionUrl,
        discussionUrl,
        author: "",
        nodeOrTag: (t.tags || []).slice(0, 2).join(", ") || "Linux.do",
        score: t.like_count ?? Math.min(300, Math.round((t.views ?? 0) / 10)),
        commentsCount: Math.max(0, (t.posts_count ?? 1) - 1),
        publishedAt: normalizeIsoDate(t.created_at),
        isChineseSource: true,
      };
    });
}

function parseLinuxDoRss(xml: string): RawCommunityPost[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const posts: RawCommunityPost[] = [];
  $("item, entry").each((_, el) => {
    if (posts.length >= 15) return;
    const title = $(el).find("title").first().text().trim();
    const rawLink =
      $(el).find("link").first().text().trim() ||
      $(el).find("link").first().attr("href")?.trim() ||
      "";
    const guid = $(el).find("guid, id").first().text().trim();
    const idMatch =
      rawLink.match(/\/t\/(?:[^/]+\/)?(\d+)/) || guid.match(/(\d{4,})/);
    const externalId = idMatch?.[1] || guid.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
    if (!title || !externalId || !rawLink) return;
    const author =
      $(el).find("dc\\:creator, creator, author name, author").first().text().trim() || "";
    const category = $(el).find("category").first().text().trim() || "Linux.do";
    const pubDateRaw = $(el).find("pubDate, updated, published").first().text().trim();
    posts.push({
      id: `linuxdo:${externalId}`,
      source: "linuxdo",
      externalId,
      title,
      url: rawLink,
      discussionUrl: rawLink,
      author,
      nodeOrTag: category.slice(0, 32),
      score: 10,
      commentsCount: 0,
      publishedAt: normalizeIsoDate(pubDateRaw),
      isChineseSource: true,
    });
  });
  return posts;
}

async function fetchLinuxDo(): Promise<RawCommunityPost[]> {
  const settings = getEffectiveSettings();
  const baseUrl = (settings.linuxdoBaseUrl || "https://linux.do").replace(/\/+$/, "");
  const headers: Record<string, string> = { Accept: "application/json, application/rss+xml, text/xml" };
  if (settings.linuxdoApiKey && settings.linuxdoApiUsername) {
    headers["Api-Key"] = settings.linuxdoApiKey;
    headers["Api-Username"] = settings.linuxdoApiUsername;
  }

  // 1. User-configured custom RSS / Atom / JSON feed (e.g. authorized RSS with api_key or self-hosted RSSHub/mirror)
  if (settings.linuxdoFeedUrl) {
    const res = await fetchWithTimeout(settings.linuxdoFeedUrl, {
      timeoutMs: 10000,
      headers,
    });
    const text = await res.text();
    if (isCloudflareChallenge(res, text)) {
      throw new Error(
        "Cloudflare 人机校验拦截了自定义 Linux.do 地址（请检查镜像或本地代理配置）"
      );
    }
    if (!res.ok) throw new Error(`Linux.do Feed HTTP ${res.status}`);
    const trimmed = text.trim();
    if (trimmed.startsWith("{")) {
      const parsed = parseDiscourseTopicsJson(JSON.parse(trimmed), baseUrl);
      if (parsed.length > 0) return parsed;
    }
    const rssParsed = parseLinuxDoRss(text);
    if (rssParsed.length > 0) return rssParsed;
    throw new Error("自定义 Linux.do Feed 未解析出有效帖子");
  }

  // 2. Discourse JSON endpoints (/top.json -> /latest.json)
  let lastErr: Error | null = null;
  let hitCloudflare = false;
  for (const path of ["/top.json?period=daily", "/latest.json"]) {
    try {
      const res = await fetchWithTimeout(`${baseUrl}${path}`, {
        timeoutMs: 8000,
        headers: { ...headers, Accept: "application/json" },
      });
      const text = await res.text();
      if (isCloudflareChallenge(res, text)) {
        hitCloudflare = true;
        break;
      }
      if (!res.ok) {
        lastErr = new Error(`Linux.do HTTP ${res.status}`);
        continue;
      }
      const data = JSON.parse(text);
      const parsed = parseDiscourseTopicsJson(data, baseUrl);
      if (parsed.length > 0) return parsed;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  if (hitCloudflare) {
    throw new Error(
      "Cloudflare 人机校验拦截了匿名直连（请在设置中配置 Linux.do 授权 RSS/镜像地址、API Key 或本地代理）"
    );
  }

  // 3. Native Discourse RSS fallback (when JSON returned non-CF 401/403 or empty)
  for (const path of ["/top.rss", "/latest.rss"]) {
    try {
      const qs = settings.linuxdoApiKey
        ? `?api_key=${encodeURIComponent(settings.linuxdoApiKey)}`
        : "";
      const res = await fetchWithTimeout(`${baseUrl}${path}${qs}`, {
        timeoutMs: 8000,
        headers: { Accept: "application/rss+xml, text/xml" },
      });
      const text = await res.text();
      if (isCloudflareChallenge(res, text)) {
        throw new Error(
          "Cloudflare 人机校验拦截了匿名直连（请在设置中配置 Linux.do 授权 RSS/镜像地址、API Key 或本地代理）"
        );
      }
      if (!res.ok) {
        lastErr = new Error(`Linux.do RSS HTTP ${res.status}`);
        continue;
      }
      const parsed = parseLinuxDoRss(text);
      if (parsed.length > 0) return parsed;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr || new Error("Linux.do 暂无可用数据");
}

function cleanHtmlComment(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

interface HnItemNode {
  text?: string;
  author?: string;
  points?: number | null;
  children?: HnItemNode[];
}

function countDescendants(node: HnItemNode): number {
  if (!Array.isArray(node.children) || node.children.length === 0) return 0;
  let total = 0;
  for (const child of node.children) {
    if (child.text) total++;
    total += countDescendants(child);
  }
  return total;
}

export async function fetchPostComments(
  source: string,
  externalId: string,
  maxComments = 6
): Promise<string[]> {
  try {
    if (source === "hn") {
      const hnItemId = externalId.split(":").pop() || externalId;
      const res = await fetchWithTimeout(
        `https://hn.algolia.com/api/v1/items/${hnItemId}`,
        { timeoutMs: 12000 }
      );
      if (!res.ok) return [];
      const data = (await res.json()) as HnItemNode;
      const out: string[] = [];

      // Include OP self-text for Ask HN / Show HN posts
      if (data.text && data.text.trim().length > 20) {
        out.push(
          truncateText(`[OP ${data.author || "author"}]: ${cleanHtmlComment(data.text)}`, 500)
        );
      }

      // Rank top-level comments by reply thread activity + substance
      const ranked = (data.children || [])
        .filter((c) => c.text && cleanHtmlComment(c.text).length > 25)
        .map((c) => {
          const descCount = countDescendants(c);
          const clean = cleanHtmlComment(c.text!);
          const score = descCount * 10 + Math.min(8, clean.length / 120) + (c.points ?? 0);
          return { node: c, clean, descCount, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, maxComments);

      for (let i = 0; i < ranked.length; i++) {
        const item = ranked[i];
        const replyMeta = item.descCount > 0 ? ` (${item.descCount} 回复)` : "";
        out.push(
          truncateText(`[${item.node.author || "user"}${replyMeta}]: ${item.clean}`, 460)
        );
        // Include highest-activity direct reply on top 3 threads to surface real debate
        if (i < 3 && Array.isArray(item.node.children) && item.node.children.length > 0) {
          const bestReply = item.node.children
            .filter((r) => r.text && cleanHtmlComment(r.text).length > 20)
            .map((r) => ({
              author: r.author || "user",
              clean: cleanHtmlComment(r.text!),
              weight: countDescendants(r) * 5 + Math.min(4, r.text!.length / 120),
            }))
            .sort((a, b) => b.weight - a.weight)[0];
          if (bestReply) {
            out.push(
              truncateText(`  ↳ [${bestReply.author}]: ${bestReply.clean}`, 300)
            );
          }
        }
      }
      return out;
    }
    if (source === "lobsters") {
      const res = await fetchWithTimeout(
        `https://lobste.rs/s/${externalId}.json`,
        { timeoutMs: 12000 }
      );
      if (!res.ok) return [];
      const data = (await res.json()) as {
        comments?: Array<{
          comment_plain?: string;
          comment?: string;
          commenting_user?: string;
          score?: number;
        }>;
      };
      return (data.comments || [])
        .filter((c) => (c.comment_plain || c.comment || "").length > 20)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, maxComments)
        .map((c) => {
          const txt = cleanHtmlComment(c.comment_plain || c.comment || "");
          return truncateText(`[${c.commenting_user || "user"}]: ${txt}`, 460);
        });
    }
    if (source === "v2ex") {
      const res = await fetchWithTimeout(
        `https://www.v2ex.com/api/replies/show.json?topic_id=${externalId}`,
        { timeoutMs: 8000 }
      );
      if (!res.ok) return [];
      const list = (await res.json()) as Array<{
        content?: string;
        member?: { username?: string };
      }>;
      return list
        .filter((r) => r.content && r.content.length > 10)
        .slice(0, maxComments)
        .map((r) =>
          truncateText(
            `[${r.member?.username || "user"}]: ${r.content!.replace(/\s+/g, " ")}`,
            460
          )
        );
    }
    if (source === "linuxdo") {
      const settings = getEffectiveSettings();
      const baseUrl = (settings.linuxdoBaseUrl || "https://linux.do").replace(/\/+$/, "");
      const headers: Record<string, string> = { Accept: "application/json" };
      if (settings.linuxdoApiKey && settings.linuxdoApiUsername) {
        headers["Api-Key"] = settings.linuxdoApiKey;
        headers["Api-Username"] = settings.linuxdoApiUsername;
      }
      const res = await fetchWithTimeout(`${baseUrl}/t/${externalId}.json`, {
        timeoutMs: 10000,
        headers,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        post_stream?: {
          posts?: Array<{
            post_number?: number;
            username?: string;
            cooked?: string;
            score?: number;
            reads?: number;
            actions_summary?: Array<{ id?: number; count?: number }>;
          }>;
        };
      };
      const posts = data.post_stream?.posts || [];
      const out: string[] = [];
      const op = posts.find((p) => p.post_number === 1);
      if (op?.cooked) {
        out.push(truncateText(`[OP ${op.username || "author"}]: ${cleanHtmlComment(op.cooked)}`, 460));
      }
      const replies = posts
        .filter((p) => (p.post_number ?? 1) > 1 && p.cooked)
        .map((p) => {
          const likes =
            p.actions_summary?.find((a) => a.id === 2)?.count ?? p.score ?? 0;
          return {
            username: p.username || "user",
            text: cleanHtmlComment(p.cooked!),
            likes,
          };
        })
        .filter((r) => r.text.length > 15)
        .sort((a, b) => b.likes - a.likes)
        .slice(0, maxComments);
      for (const r of replies) {
        out.push(
          truncateText(
            `[${r.username}${r.likes > 0 ? ` ♥${r.likes}` : ""}]: ${r.text}`,
            420
          )
        );
      }
      return out;
    }
  } catch {
    return [];
  }
  return [];
}

function heatValue(p: { source: string; score: number; commentsCount: number }): number {
  if (p.source === "lobsters") return p.score * 6 + p.commentsCount * 5;
  if (p.source === "v2ex") return p.commentsCount * 4;
  if (p.source === "linuxdo") return p.commentsCount * 3 + Math.min(200, p.score);
  return p.score + p.commentsCount * 2;
}

export async function translateUntranslatedCommunityPosts(
  extraChinesePosts: Array<{
    id: string;
    source: string;
    title: string;
    nodeOrTag: string;
  }> = []
): Promise<string[]> {
  if (!isLlmConfigured()) return [];

  const db = getDb();
  const errors: string[] = [];

  // Prioritize newest posts so fresh 24h items are never starved by older high-score rows
  const untranslatedRows = db
    .select()
    .from(schema.communityPosts)
    .where(
      and(
        isNull(schema.communityPosts.titleZh),
        inArray(schema.communityPosts.source, [...COMMUNITY_DISPLAY_SOURCES])
      )
    )
    .orderBy(desc(schema.communityPosts.publishedAt), desc(schema.communityPosts.score))
    .limit(80)
    .all();

  const processMap = new Map<
    string,
    {
      id: string;
      source: string;
      isChineseSource: boolean;
      title: string;
      nodeOrTag: string;
    }
  >();
  for (const r of untranslatedRows) {
    processMap.set(r.id, {
      id: r.id,
      source: r.source,
      isChineseSource: r.isChineseSource === 1,
      title: r.title,
      nodeOrTag: r.nodeOrTag,
    });
  }
  for (const p of extraChinesePosts) {
    if (!processMap.has(p.id)) {
      processMap.set(p.id, {
        id: p.id,
        source: p.source,
        isChineseSource: true,
        title: p.title,
        nodeOrTag: p.nodeOrTag,
      });
    }
  }

  const postsToProcess = Array.from(processMap.values());
  if (postsToProcess.length === 0) return [];

  for (const batch of chunkArray(postsToProcess, 15)) {
    try {
      const res = await chatCompletionJSON<{
        items: Array<{
          id: string;
          titleZh?: string;
          tags?: string[];
          clusterTopic?: string;
        }>;
      }>({
        tier: "fast",
        taskType: "community_layer1_batch",
        system: COMMUNITY_BATCH_SYSTEM,
        user: JSON.stringify(
          batch.map((p) => ({
            id: p.id,
            source: p.source,
            isChinese: p.isChineseSource,
            title: p.title,
            tag: p.nodeOrTag,
          }))
        ),
        maxTokens: 2048,
      });

      for (const item of res.data?.items || []) {
        if (!item.id) continue;
        const orig = processMap.get(item.id);
        if (!orig) continue;
        const translated = (item.titleZh || "").trim();
        if (!orig.isChineseSource && !translated) continue;
        db.update(schema.communityPosts)
          .set({
            titleZh: orig.isChineseSource ? orig.title : translated,
            tagsJson: JSON.stringify((item.tags || []).slice(0, 2)),
            clusterTopic: (item.clusterTopic || "").trim() || null,
          })
          .where(eq(schema.communityPosts.id, item.id))
          .run();
      }
    } catch (err) {
      errors.push(
        `社区批量标题翻译: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return errors;
}

export async function collectCommunity(): Promise<{
  fetched: number;
  inserted: number;
  errors: string[];
}> {
  const db = getDb();
  const settings = getEffectiveSettings();
  const now = new Date().toISOString();
  const today = todayDateStr();
  const errors: string[] = [];

  // Layer 0: fetch in parallel with independent fault tolerance
  const results = await Promise.allSettled([
    fetchHnTop(),
    fetchLobsters(),
    fetchV2ex(),
    fetchLinuxDo(),
  ]);
  const labels = ["Hacker News", "Lobste.rs", "V2EX", "Linux.do"];
  const rawPosts: RawCommunityPost[] = [];

  results.forEach((res, idx) => {
    if (res.status === "fulfilled") {
      rawPosts.push(...res.value);
    } else {
      const reason =
        res.reason instanceof Error ? res.reason.message : String(res.reason);
      errors.push(`${labels[idx]}: ${reason}`);
    }
  });

  // Deduplicate against DB so multi-day trending posts are NEVER re-translated
  const newPosts: RawCommunityPost[] = [];
  let inserted = 0;

  for (const p of rawPosts) {
    const existing = db
      .select({ id: schema.communityPosts.id })
      .from(schema.communityPosts)
      .where(eq(schema.communityPosts.id, p.id))
      .get();

    if (existing) {
      db.update(schema.communityPosts)
        .set({
          score: p.score,
          commentsCount: p.commentsCount,
          publishedAt: p.publishedAt,
        })
        .where(eq(schema.communityPosts.id, p.id))
        .run();
    } else {
      db.insert(schema.communityPosts)
        .values({
          id: p.id,
          source: p.source,
          externalId: p.externalId,
          title: p.title,
          titleZh: p.isChineseSource ? p.title : null,
          url: p.url,
          discussionUrl: p.discussionUrl,
          author: p.author,
          nodeOrTag: p.nodeOrTag,
          score: p.score,
          commentsCount: p.commentsCount,
          publishedAt: p.publishedAt,
          tagsJson: "[]",
          clusterTopic: null,
          takeawayZh: null,
          isChineseSource: p.isChineseSource ? 1 : 0,
          fetchedAt: now,
        })
        .run();
      newPosts.push(p);
      inserted++;
    }
  }

  // Layer 1: Batched LLM translation for untranslated community posts + newly ingested Chinese posts for clustering
  const translateErrors = await translateUntranslatedCommunityPosts(
    newPosts
      .filter((p) => p.isChineseSource)
      .map((p) => ({
        id: p.id,
        source: p.source,
        title: p.title,
        nodeOrTag: p.nodeOrTag,
      }))
  );
  errors.push(...translateErrors);

  // Layer 2: Summarize high-voted comments & debate points for Top 6 hottest posts (unless disabled in Settings)
  if (isLlmConfigured() && !settings.skipCommunityTop5Summary) {
    const recent = db
      .select()
      .from(schema.communityPosts)
      .where(inArray(schema.communityPosts.source, [...COMMUNITY_DISPLAY_SOURCES]))
      .orderBy(desc(schema.communityPosts.fetchedAt))
      .limit(50)
      .all();

    const prioritized = recent
      .filter((p) => {
        if (!p.takeawayZh) return true;
        try {
          const dp = JSON.parse(p.debatePointsJson || "[]");
          return !Array.isArray(dp) || dp.length === 0;
        } catch {
          return true;
        }
      })
      .sort((a, b) => {
        const aHnBonus = a.source === "hn" && a.commentsCount >= 30 ? 220 : 0;
        const bHnBonus = b.source === "hn" && b.commentsCount >= 30 ? 220 : 0;
        return heatValue(b) + bHnBonus - (heatValue(a) + aHnBonus);
      })
      .slice(0, 6);

    for (const post of prioritized) {
      const comments = await fetchPostComments(post.source, post.externalId, 6);
      if (comments.length === 0) continue;
      try {
        const res = await chatCompletionJSON<{
          takeawayZh?: string;
          debatePoints?: string[];
        }>({
          tier: "fast",
          taskType: "community_layer2_top5",
          system: COMMUNITY_TOP5_SYSTEM,
          user: `标题：${post.titleZh || post.title}\n来源：${post.source}\n高赞评论与回复交锋摘录：\n${comments.join("\n")}`,
          maxTokens: 700,
        });
        if (res.data?.takeawayZh) {
          const pts = Array.isArray(res.data.debatePoints)
            ? res.data.debatePoints
                .map((x) => String(x).trim())
                .filter(Boolean)
                .slice(0, 3)
            : [];
          db.update(schema.communityPosts)
            .set({
              takeawayZh: res.data.takeawayZh.trim(),
              debatePointsJson: JSON.stringify(pts),
            })
            .where(eq(schema.communityPosts.id, post.id))
            .run();
        }
      } catch (err) {
        errors.push(
          `社区热评摘要(${post.id}): ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  // Layer 1.5: Cross-platform topic clustering (balanced 24h + 7d pool, up to 32 posts)
  const nowMs = Date.now();
  const cutoff24hMs = nowMs - 24 * 3600 * 1000;
  const cutoff7dMs = nowMs - 7 * 24 * 3600 * 1000;
  const pool7d = db
    .select()
    .from(schema.communityPosts)
    .where(inArray(schema.communityPosts.source, [...COMMUNITY_DISPLAY_SOURCES]))
    .orderBy(desc(schema.communityPosts.fetchedAt))
    .limit(100)
    .all()
    .map((p) => {
      const pubTs = Date.parse(p.publishedAt);
      const fetchTs = Date.parse(p.fetchedAt);
      const ts = !Number.isNaN(pubTs)
        ? pubTs
        : !Number.isNaN(fetchTs)
          ? fetchTs
          : 0;
      return { post: p, ts };
    })
    .filter((x) => x.ts >= cutoff7dMs);

  const in24h = pool7d
    .filter((x) => x.ts >= cutoff24hMs)
    .sort((a, b) => heatValue(b.post) - heatValue(a.post))
    .slice(0, 18)
    .map((x) => x.post);
  const olderIn7d = pool7d
    .filter((x) => x.ts < cutoff24hMs)
    .sort((a, b) => heatValue(b.post) - heatValue(a.post))
    .slice(0, 14)
    .map((x) => x.post);
  const recentForCluster = [...in24h, ...olderIn7d].slice(0, 32);

  const postById = new Map(recentForCluster.map((p) => [p.id, p]));
  let builtClusters: Array<{
    topicZh: string;
    summaryZh: string;
    debatePoints: string[];
    sources: string[];
    postIds: string[];
    totalHeat: number;
  }> = [];

  if (isLlmConfigured() && recentForCluster.length >= 6) {
    try {
      const res = await chatCompletionJSON<{
        clusters?: Array<{
          topicZh?: string;
          summaryZh?: string;
          debatePoints?: string[];
          postIds?: string[];
        }>;
      }>({
        tier: "fast",
        taskType: "community_cross_cluster",
        system: COMMUNITY_CROSS_CLUSTER_SYSTEM,
        user: JSON.stringify(
          recentForCluster.map((p) => ({
            id: p.id,
            source: p.source,
            title: p.titleZh || p.title,
            score: p.score,
            comments: p.commentsCount,
            url: p.url,
          }))
        ),
        maxTokens: 1400,
      });

      const rawClusters = res.data?.clusters || [];
      builtClusters = rawClusters
        .map((c) => {
          const validIds = Array.from(
            new Set((c.postIds || []).filter((id) => postById.has(id)))
          );
          if (!c.topicZh || validIds.length === 0) return null;
          const posts = validIds.map((id) => postById.get(id)!);
          const sources = Array.from(new Set(posts.map((p) => p.source)));
          const debatePoints = Array.isArray(c.debatePoints)
            ? c.debatePoints
                .map((x) => String(x).trim())
                .filter(Boolean)
                .slice(0, 3)
            : [];
          return {
            topicZh: c.topicZh.trim(),
            summaryZh: (c.summaryZh || "").trim(),
            debatePoints,
            sources,
            postIds: validIds,
            totalHeat: Math.round(posts.reduce((sum, p) => sum + heatValue(p), 0)),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => {
          const aCross = a.sources.length >= 2 ? 1 : 0;
          const bCross = b.sources.length >= 2 ? 1 : 0;
          if (aCross !== bCross) return bCross - aCross;
          return b.totalHeat - a.totalHeat;
        })
        .slice(0, 5);
    } catch (err) {
      errors.push(
        `跨平台话题聚类: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // Zero-token deterministic fallback (same normalized URL / arXiv ID / GitHub repo / clusterTopic)
  if (builtClusters.length === 0) {
    const groups = new Map<string, typeof recentForCluster>();
    const normalizeKey = (p: (typeof recentForCluster)[number]) => {
      const url = p.url || "";
      const arxiv = url.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/i);
      if (arxiv?.[1]) return `arXiv ${arxiv[1]}`;
      const gh = url.match(/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
      if (gh?.[1]) return gh[1];
      if (p.clusterTopic && p.clusterTopic.trim()) return p.clusterTopic.trim();
      return "";
    };
    for (const p of recentForCluster) {
      const key = normalizeKey(p);
      if (!key) continue;
      const arr = groups.get(key) || [];
      arr.push(p);
      groups.set(key, arr);
    }
    builtClusters = Array.from(groups.entries())
      .map(([topicZh, posts]) => ({
        topicZh,
      summaryZh:
        posts.find((p) => p.takeawayZh)?.takeawayZh ||
        Array.from(new Set(posts.map((p) => p.titleZh || p.title))).slice(0, 2).join("；"),
        debatePoints: [] as string[],
        sources: Array.from(new Set(posts.map((p) => p.source))),
        postIds: posts.map((p) => p.id),
        totalHeat: Math.round(posts.reduce((sum, p) => sum + heatValue(p), 0)),
      }))
      .filter((c) => c.postIds.length >= 2 || c.sources.length >= 2)
      .sort((a, b) => b.totalHeat - a.totalHeat)
      .slice(0, 4);
  }

  db.delete(schema.communityClusters)
    .where(eq(schema.communityClusters.clusterDate, today))
    .run();

  for (const c of builtClusters) {
    db.insert(schema.communityClusters)
      .values({
        clusterDate: today,
        topicZh: c.topicZh,
        summaryZh: c.summaryZh,
        sourcesJson: JSON.stringify(c.sources),
        debatePointsJson: JSON.stringify(c.debatePoints),
        postIdsJson: JSON.stringify(c.postIds),
        totalHeat: c.totalHeat,
        createdAt: now,
      })
      .run();

    for (const pid of c.postIds) {
      db.update(schema.communityPosts)
        .set({ clusterTopic: c.topicZh })
        .where(eq(schema.communityPosts.id, pid))
        .run();
    }
  }

  return { fetched: rawPosts.length, inserted, errors };
}
