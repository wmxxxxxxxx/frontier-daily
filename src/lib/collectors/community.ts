import { eq, desc, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { chatCompletionJSON } from "@/lib/llm/client";
import { getEffectiveSettings, isLlmConfigured } from "@/lib/llm/config";
import { COMMUNITY_BATCH_SYSTEM, COMMUNITY_TOP5_SYSTEM } from "@/lib/llm/prompts";
import {
  fetchWithTimeout,
  todayDateStr,
  truncateText,
} from "@/lib/utils";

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

async function fetchHnTop(): Promise<RawCommunityPost[]> {
  const sinceSec = Math.floor((Date.now() - 48 * 3600 * 1000) / 1000);
  const url = `https://hn.algolia.com/api/v1/search?tags=story&numericFilters=created_at_i>${sinceSec},points>=60&hitsPerPage=30`;
  const res = await fetchWithTimeout(url, { timeoutMs: 15000 });
  if (!res.ok) throw new Error(`HN Algolia HTTP ${res.status}`);
  const data = (await res.json()) as {
    hits?: Array<{
      objectID: string;
      title?: string;
      url?: string;
      author?: string;
      points?: number;
      num_comments?: number;
      created_at?: string;
    }>;
  };
  return (data.hits || [])
    .filter((h) => h.objectID && h.title)
    .sort((a, b) => (b.points ?? 0) - (a.points ?? 0))
    .slice(0, 20)
    .map((h) => {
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
        publishedAt: h.created_at || new Date().toISOString(),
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
    .slice(0, 10)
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
        publishedAt: i.created_at || new Date().toISOString(),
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
          ? new Date(i.created * 1000).toISOString()
          : new Date().toISOString(),
        isChineseSource: true,
      };
    });
}

async function fetchLinuxDo(): Promise<RawCommunityPost[]> {
  const settings = getEffectiveSettings();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (settings.linuxdoApiKey && settings.linuxdoApiUsername) {
    headers["Api-Key"] = settings.linuxdoApiKey;
    headers["Api-Username"] = settings.linuxdoApiUsername;
  }
  const res = await fetchWithTimeout("https://linux.do/top.json?period=daily", {
    timeoutMs: 8000,
    headers,
  });
  if (!res.ok) throw new Error(`Linux.do HTTP ${res.status}`);
  const data = (await res.json()) as {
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
  };
  return (data.topic_list?.topics || [])
    .filter((t) => t.id && t.title)
    .slice(0, 10)
    .map((t) => {
      const discussionUrl = `https://linux.do/t/${t.slug || "topic"}/${t.id}`;
      return {
        id: `linuxdo:${t.id}`,
        source: "linuxdo" as const,
        externalId: String(t.id),
        title: t.title.trim(),
        url: discussionUrl,
        discussionUrl,
        author: "",
        nodeOrTag: (t.tags || []).slice(0, 2).join(", ") || "Linux.do",
        score: t.like_count ?? t.views ?? 0,
        commentsCount: Math.max(0, (t.posts_count ?? 1) - 1),
        publishedAt: t.created_at || new Date().toISOString(),
        isChineseSource: true,
      };
    });
}

export async function fetchPostComments(
  source: string,
  externalId: string,
  maxComments = 6
): Promise<string[]> {
  try {
    if (source === "hn") {
      const res = await fetchWithTimeout(
        `https://hn.algolia.com/api/v1/items/${externalId}`,
        { timeoutMs: 12000 }
      );
      if (!res.ok) return [];
      const data = (await res.json()) as {
        children?: Array<{ text?: string; author?: string; points?: number }>;
      };
      return (data.children || [])
        .filter((c) => c.text && c.text.trim().length > 20)
        .slice(0, maxComments)
        .map((c) => {
          const clean = c
            .text!.replace(/<[^>]+>/g, " ")
            .replace(/&gt;/g, ">")
            .replace(/&lt;/g, "<")
            .replace(/&amp;/g, "&")
            .replace(/&#x27;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/\s+/g, " ")
            .trim();
          return truncateText(`[${c.author || "user"}]: ${clean}`, 500);
        });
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
          const txt = (c.comment_plain || c.comment || "")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
          return truncateText(`[${c.commenting_user || "user"}]: ${txt}`, 500);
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
            500
          )
        );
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

  // Layer 1: Single batched LLM call for untranslated English posts (including backfill) + newly ingested Chinese posts for clustering (~3k tokens total)
  if (isLlmConfigured()) {
    const untranslatedRows = db
      .select()
      .from(schema.communityPosts)
      .where(isNull(schema.communityPosts.titleZh))
      .orderBy(desc(schema.communityPosts.score))
      .limit(40)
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
    for (const p of newPosts) {
      if (p.isChineseSource && !processMap.has(p.id)) {
        processMap.set(p.id, {
          id: p.id,
          source: p.source,
          isChineseSource: true,
          title: p.title,
          nodeOrTag: p.nodeOrTag,
        });
      }
    }
    const postsToProcess = Array.from(processMap.values()).slice(0, 40);

    if (postsToProcess.length > 0) {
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
            postsToProcess.map((p) => ({
              id: p.id,
              source: p.source,
              isChinese: p.isChineseSource,
              title: p.title,
              tag: p.nodeOrTag,
            }))
          ),
          maxTokens: 2500,
        });

        for (const item of res.data?.items || []) {
          if (!item.id) continue;
          const orig = processMap.get(item.id);
          if (!orig) continue;
          db.update(schema.communityPosts)
            .set({
              titleZh: orig.isChineseSource
                ? orig.title
                : (item.titleZh || orig.title).trim(),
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
  }

  // Layer 2: Summarize comments ONLY for Top 5 hottest posts (unless disabled in Settings)
  if (isLlmConfigured() && !settings.skipCommunityTop5Summary) {
    const recent = db
      .select()
      .from(schema.communityPosts)
      .orderBy(desc(schema.communityPosts.fetchedAt))
      .limit(40)
      .all();

    const top5 = recent
      .sort((a, b) => heatValue(b) - heatValue(a))
      .slice(0, 5)
      .filter((p) => !p.takeawayZh);

    for (const post of top5) {
      const comments = await fetchPostComments(post.source, post.externalId, 5);
      if (comments.length === 0) continue;
      try {
        const res = await chatCompletionJSON<{
          takeawayZh?: string;
          debatePoints?: string[];
        }>({
          tier: "fast",
          taskType: "community_layer2_top5",
          system: COMMUNITY_TOP5_SYSTEM,
          user: `标题：${post.titleZh || post.title}\n来源：${post.source}\n高赞评论摘录：\n${comments.join("\n")}`,
          maxTokens: 600,
        });
        if (res.data?.takeawayZh) {
          db.update(schema.communityPosts)
            .set({ takeawayZh: res.data.takeawayZh.trim() })
            .where(eq(schema.communityPosts.id, post.id))
            .run();
        }
      } catch (err) {
        errors.push(
          `社区 Top5 摘要(${post.id}): ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  // Rebuild today's topic clusters from DB posts that share clusterTopic
  const latestPosts = db
    .select()
    .from(schema.communityPosts)
    .orderBy(desc(schema.communityPosts.fetchedAt))
    .limit(50)
    .all();

  const clusterGroups = new Map<string, typeof latestPosts>();
  for (const p of latestPosts) {
    const topic = (p.clusterTopic || "").trim();
    if (!topic) continue;
    const arr = clusterGroups.get(topic) || [];
    arr.push(p);
    clusterGroups.set(topic, arr);
  }

  db.delete(schema.communityClusters)
    .where(eq(schema.communityClusters.clusterDate, today))
    .run();

  const builtClusters = Array.from(clusterGroups.entries())
    .map(([topicZh, posts]) => ({
      topicZh,
      posts,
      totalHeat: posts.reduce((sum, p) => sum + heatValue(p), 0),
    }))
    .filter((c) => c.posts.length >= 2 || c.posts.some((p) => Boolean(p.takeawayZh)))
    .sort((a, b) => b.totalHeat - a.totalHeat)
    .slice(0, 4);

  for (const c of builtClusters) {
    const bestTakeaway =
      c.posts.find((p) => p.takeawayZh)?.takeawayZh ||
      c.posts.map((p) => p.titleZh || p.title).slice(0, 2).join("；");
    db.insert(schema.communityClusters)
      .values({
        clusterDate: today,
        topicZh: c.topicZh,
        summaryZh: bestTakeaway,
        debatePointsJson: JSON.stringify(
          Array.from(new Set(c.posts.map((p) => p.source)))
        ),
        postIdsJson: JSON.stringify(c.posts.map((p) => p.id)),
        totalHeat: Math.round(c.totalHeat),
        createdAt: now,
      })
      .run();
  }

  return { fetched: rawPosts.length, inserted, errors };
}
