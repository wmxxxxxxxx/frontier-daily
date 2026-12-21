import * as cheerio from "cheerio";
import { and, eq, isNull, desc } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { chatCompletionJSON } from "@/lib/llm/client";
import { getEffectiveSettings, isLlmConfigured } from "@/lib/llm/config";
import { REPO_BATCH_SYSTEM } from "@/lib/llm/prompts";
import {
  chunkArray,
  daysAgoDateStr,
  fetchWithTimeout,
  safeJsonParse,
  todayDateStr,
} from "@/lib/utils";

interface RepoApiMeta {
  description?: string;
  language?: string | null;
  topics?: string[];
  license?: string | null;
  totalStars?: number;
  forks?: number;
  openIssues?: number;
  defaultBranch?: string;
  createdAtRepo?: string;
  pushedAt?: string;
  archived?: boolean;
  disabled?: boolean;
  fork?: boolean;
}

interface TrendingItem {
  repoId: string; // owner/repo
  owner: string;
  name: string;
  url: string;
  description: string;
  language: string | null;
  totalStars: number;
  forks: number;
  starsDelta: number;
  source: "clickhouse" | "trending_html" | "search_breakout" | "community_buzz";
  trendingRank?: number;
  communityScore?: number;
  _meta?: RepoApiMeta;
}

function parseFormattedNumber(raw: string): number {
  const clean = raw.replace(/[^\d]/g, "");
  return clean ? parseInt(clean, 10) : 0;
}

const NSFW_FILTER_RE = /\b(hentai|porn|nsfw|jav|xxx|erotic|adult[- ]?(?:only|video|site|content))\b/i;

function isNsfwRepo(repoId: string, description: string, topics: string[]): boolean {
  return NSFW_FILTER_RE.test(`${repoId} ${description} ${topics.join(" ")}`);
}

function isPrimarilyChinese(text: string): boolean {
  const compact = text.replace(/\s+/g, "");
  if (compact.length < 2) return false;
  const cjkMatches = compact.match(/[\u4e00-\u9fff]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  return cjkCount >= 2 && cjkCount / compact.length >= 0.3;
}

const SPAM_DECOY_RE =
  /\b(crack(?:ed)?|keygen|activator|kms[-_ ]?pico|cheat[-_ ]?engine|aimbot|wallhack|hwid[-_ ]?spoofer|free[-_ ]?download|port[-_ ]?down[il]oad|lossless[-_ ]?scaling|gta[-_ ]?v?i|adobe[-_ ]?(?:crack|patch|free)|nitro[-_ ]?gen|stealer|rat[-_ ]?builder)\b/i;

const RESERVED_GITHUB_OWNERS = new Set([
  "sponsors",
  "topics",
  "orgs",
  "features",
  "settings",
  "marketplace",
  "collections",
  "trending",
  "blog",
  "about",
  "pricing",
  "apps",
  "explore",
  "search",
  "login",
  "join",
]);

function isSuspiciousSpamRepo(params: {
  repoId: string;
  name: string;
  description: string;
  language: string | null;
  topics: string[];
  totalStars: number;
  forks: number;
  archived?: boolean;
  disabled?: boolean;
  fork?: boolean;
}): boolean {
  if (params.name === ".github" || params.name.startsWith(".")) return true;
  if (params.archived || params.disabled || params.fork) return true;
  if (
    SPAM_DECOY_RE.test(
      `${params.repoId} ${params.description} ${params.topics.join(" ")}`
    )
  ) {
    return true;
  }
  if (!params.language && !params.description.trim()) return true;
  if (!params.language && params.totalStars < 1500 && params.forks < 10) {
    return true;
  }
  if (params.totalStars < 1000 && params.forks < 5) return true;
  return false;
}

function detectCuratedList(repoId: string, description: string, topics: string[]): boolean {
  const name = repoId.split("/")[1] || "";
  if (/^awesome[-_]/i.test(name)) return true;
  const hay = `${name} ${description} ${topics.join(" ")}`.toLowerCase();
  if (
    hay.includes("curated list") ||
    hay.includes("awesome list") ||
    hay.includes("collection of awesome") ||
    hay.includes("developer roadmap") ||
    hay.includes("interview questions") ||
    hay.includes("free programming books")
  ) {
    return true;
  }
  return false;
}

const SAFE_REPO_ID_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

async function fetchClickHouseStarHistory(
  repoIds: string[],
  days = 30
): Promise<Map<string, Array<{ date: string; delta: number }>>> {
  const result = new Map<string, Array<{ date: string; delta: number }>>();
  const safeIds = Array.from(new Set(repoIds.filter((id) => SAFE_REPO_ID_RE.test(id))));
  if (safeIds.length === 0) return result;

  for (const chunk of chunkArray(safeIds, 50)) {
    const inList = chunk.map((id) => `'${id}'`).join(", ");
    const sql = `
WITH (SELECT max(created_at) FROM github_events) AS latest_ts
SELECT
  repo_name,
  toDate(created_at) AS d,
  count() AS daily_stars
FROM github_events
WHERE created_at >= latest_ts - INTERVAL ${Math.max(7, Math.min(45, days))} DAY
  AND event_type = 'WatchEvent'
  AND repo_name IN (${inList})
GROUP BY repo_name, d
ORDER BY repo_name, d`;

    const res = await fetchWithTimeout(
      "https://play.clickhouse.com/?user=play&default_format=JSON",
      {
        method: "POST",
        body: sql,
        timeoutMs: 25000,
      }
    );
    if (!res.ok) throw new Error(`ClickHouse history HTTP ${res.status}`);
    const json = (await res.json()) as {
      data?: Array<{ repo_name?: string; d?: string; daily_stars?: string | number }>;
    };
    for (const row of json.data || []) {
      const repoName = String(row.repo_name || "").trim();
      const dateStr = String(row.d || "").slice(0, 10);
      const delta = Number(row.daily_stars || 0);
      if (!repoName || !dateStr || !Number.isFinite(delta)) continue;
      const arr = result.get(repoName) || [];
      arr.push({ date: dateStr, delta });
      result.set(repoName, arr);
    }
  }
  return result;
}

async function fetchClickHouseTrending(
  window: "1d" | "7d" | "30d"
): Promise<TrendingItem[]> {
  const intervalDays = window === "1d" ? 1 : window === "7d" ? 7 : 30;
  // Query relative to max(created_at) so a 1-3 day lag in GH Archive still works accurately
  const sql = `
WITH (SELECT max(created_at) FROM github_events) AS latest_ts
SELECT
  repo_name,
  countIf(event_type = 'WatchEvent') AS stars_delta
FROM github_events
WHERE created_at >= latest_ts - INTERVAL ${intervalDays} DAY
  AND event_type = 'WatchEvent'
GROUP BY repo_name
HAVING stars_delta > 20
ORDER BY stars_delta DESC
LIMIT 30`;

  const res = await fetchWithTimeout(
    "https://play.clickhouse.com/?user=play&default_format=JSON",
    {
      method: "POST",
      body: sql,
      timeoutMs: 25000,
    }
  );
  if (!res.ok) throw new Error(`ClickHouse HTTP ${res.status}`);
  const json = (await res.json()) as {
    data?: Array<{ repo_name?: string; stars_delta?: string | number }>;
  };
  const rows = json.data || [];
  return rows
    .filter((r) => r.repo_name && r.repo_name.includes("/"))
    .map((r) => {
      const repoId = String(r.repo_name).trim();
      const [owner, name] = repoId.split("/");
      return {
        repoId,
        owner,
        name,
        url: `https://github.com/${repoId}`,
        description: "",
        language: null,
        totalStars: 0,
        forks: 0,
        starsDelta: Number(r.stars_delta || 0),
        source: "clickhouse" as const,
      };
    });
}

async function fetchGithubTrendingHtml(
  window: "1d" | "7d" | "30d"
): Promise<TrendingItem[]> {
  const since =
    window === "1d" ? "daily" : window === "7d" ? "weekly" : "monthly";
  const url = `https://github.com/trending?since=${since}`;
  const res = await fetchWithTimeout(url, {
    timeoutMs: 20000,
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      Accept: "text/html",
    },
  });
  if (!res.ok) throw new Error(`GitHub Trending HTTP ${res.status}`);
  const html = await res.text();
  const $ = cheerio.load(html);
  const items: TrendingItem[] = [];

  $("article.Box-row").each((_, el) => {
    const href = $(el).find("h2 a").attr("href")?.trim() || "";
    const parts = href.replace(/^\//, "").split("/").filter(Boolean);
    if (parts.length < 2) return;
    const owner = parts[0];
    const name = parts[1];
    const repoId = `${owner}/${name}`;
    const description = $(el).find("p").first().text().replace(/\s+/g, " ").trim();
    const language =
      $(el).find('[itemprop="programmingLanguage"]').first().text().trim() || null;

    const starText = $(el).find('a[href$="/stargazers"]').first().text().trim();
    const forkText = $(el).find('a[href$="/forks"]').first().text().trim();
    const deltaText = $(el)
      .find("span.d-inline-block.float-sm-right")
      .first()
      .text()
      .trim();

    items.push({
      repoId,
      owner,
      name,
      url: `https://github.com/${repoId}`,
      description,
      language,
      totalStars: parseFormattedNumber(starText),
      forks: parseFormattedNumber(forkText),
      starsDelta: parseFormattedNumber(deltaText),
      source: "trending_html",
    });
  });

  return items.slice(0, 25);
}

async function enrichRepoFromGithubApi(
  repoId: string,
  token: string
): Promise<RepoApiMeta | null> {
  try {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetchWithTimeout(`https://api.github.com/repos/${repoId}`, {
      timeoutMs: 10000,
      headers,
    });
    if (!res.ok) return null;
    const d = (await res.json()) as {
      description?: string | null;
      language?: string | null;
      topics?: string[];
      license?: { spdx_id?: string | null } | null;
      stargazers_count?: number;
      forks_count?: number;
      open_issues_count?: number;
      default_branch?: string;
      created_at?: string;
      pushed_at?: string;
      archived?: boolean;
      disabled?: boolean;
      fork?: boolean;
    };
    return {
      description: d.description || "",
      language: d.language || null,
      topics: d.topics || [],
      license: d.license?.spdx_id || null,
      totalStars: d.stargazers_count ?? 0,
      forks: d.forks_count ?? 0,
      openIssues: d.open_issues_count ?? 0,
      defaultBranch: d.default_branch || "main",
      createdAtRepo: d.created_at || undefined,
      pushedAt: d.pushed_at || undefined,
      archived: Boolean(d.archived),
      disabled: Boolean(d.disabled),
      fork: Boolean(d.fork),
    };
  } catch {
    return null;
  }
}

async function fetchGithubSearchBreakouts(
  window: "1d" | "7d" | "30d",
  token: string
): Promise<TrendingItem[]> {
  const cfg =
    window === "1d"
      ? { q: `created:>=${daysAgoDateStr(2)} stars:>=150`, limit: 12 }
      : window === "7d"
        ? { q: `created:>=${daysAgoDateStr(7)} stars:>=300`, limit: 20 }
        : { q: `created:>=${daysAgoDateStr(30)} stars:>=500`, limit: 20 };

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(cfg.q)}&sort=stars&order=desc&per_page=25`;
  const res = await fetchWithTimeout(url, { timeoutMs: 15000, headers });
  if (!res.ok) throw new Error(`GitHub Search(${window}) HTTP ${res.status}`);
  const data = (await res.json()) as {
    items?: Array<{
      full_name?: string;
      owner?: { login?: string };
      name?: string;
      html_url?: string;
      description?: string | null;
      language?: string | null;
      topics?: string[];
      license?: { spdx_id?: string | null } | null;
      stargazers_count?: number;
      forks_count?: number;
      open_issues_count?: number;
      default_branch?: string;
      created_at?: string;
      pushed_at?: string;
      archived?: boolean;
      disabled?: boolean;
      fork?: boolean;
    }>;
  };

  const nowMs = Date.now();
  const out: TrendingItem[] = [];
  for (const r of data.items || []) {
    if (!r.full_name || !r.full_name.includes("/")) continue;
    const [owner, name] = r.full_name.split("/");
    const description = (r.description || "").trim();
    const language = r.language || null;
    const topics = r.topics || [];
    const totalStars = r.stargazers_count ?? 0;
    const forks = r.forks_count ?? 0;

    if (r.fork || isNsfwRepo(r.full_name, description, topics)) continue;
    if (
      isSuspiciousSpamRepo({
        repoId: r.full_name,
        name,
        description,
        language,
        topics,
        totalStars,
        forks,
        archived: Boolean(r.archived),
        disabled: Boolean(r.disabled),
        fork: Boolean(r.fork),
      })
    ) {
      continue;
    }

    let starsDelta = totalStars;
    if (window === "1d" && r.created_at) {
      const createdMs = Date.parse(r.created_at);
      if (!Number.isNaN(createdMs)) {
        const ageHours = Math.max(0, (nowMs - createdMs) / 3600_000);
        starsDelta =
          ageHours <= 24 ? totalStars : Math.round(totalStars / Math.max(1, ageHours / 24));
      }
    }

    out.push({
      repoId: r.full_name,
      owner: r.owner?.login || owner,
      name: r.name || name,
      url: r.html_url || `https://github.com/${r.full_name}`,
      description,
      language,
      totalStars,
      forks,
      starsDelta,
      source: "search_breakout",
      _meta: {
        description,
        language,
        topics,
        license: r.license?.spdx_id || null,
        totalStars,
        forks,
        openIssues: r.open_issues_count ?? 0,
        defaultBranch: r.default_branch || "main",
        createdAtRepo: r.created_at || undefined,
        pushedAt: r.pushed_at || undefined,
        archived: Boolean(r.archived),
        disabled: Boolean(r.disabled),
        fork: Boolean(r.fork),
      },
    });
    if (out.length >= cfg.limit) break;
  }
  return out;
}

async function fetchCommunityBuzzRepos(
  db: ReturnType<typeof getDb>,
  token: string,
  existingLower: Set<string>
): Promise<Array<{ item: TrendingItem; isWithin24h: boolean; createdAtMs: number }>> {
  const nowMs = Date.now();
  const cutoff7dMs = nowMs - 7 * 86400 * 1000;
  const cutoff24hMs = nowMs - 24 * 3600 * 1000;
  const cutoff90dMs = nowMs - 90 * 86400 * 1000;

  const posts = db
    .select({
      source: schema.communityPosts.source,
      url: schema.communityPosts.url,
      score: schema.communityPosts.score,
      commentsCount: schema.communityPosts.commentsCount,
      publishedAt: schema.communityPosts.publishedAt,
    })
    .from(schema.communityPosts)
    .orderBy(desc(schema.communityPosts.publishedAt))
    .limit(100)
    .all();

  const ghRe = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i;
  const candidateMap = new Map<
    string,
    { repoId: string; communityScore: number; isWithin24h: boolean }
  >();

  for (const p of posts) {
    const pubMs = Date.parse(p.publishedAt);
    if (Number.isNaN(pubMs) || pubMs < cutoff7dMs) continue;

    const qualified =
      (p.source === "hn" && p.score >= 120) ||
      (p.source === "lobsters" && p.score >= 25) ||
      ((p.source === "v2ex" || p.source === "linuxdo") && p.commentsCount >= 20);
    if (!qualified) continue;

    const m = (p.url || "").match(ghRe);
    if (!m) continue;
    const owner = m[1];
    const name = m[2].replace(/\.git$/i, "");
    if (!owner || !name || RESERVED_GITHUB_OWNERS.has(owner.toLowerCase())) continue;
    if (name === ".github" || name.startsWith(".")) continue;

    const repoId = `${owner}/${name}`;
    const key = repoId.toLowerCase();
    if (existingLower.has(key)) continue;

    const normalizedHeat =
      p.source === "lobsters"
        ? p.score * 6 + p.commentsCount * 5
        : p.source === "v2ex" || p.source === "linuxdo"
          ? p.commentsCount * 4
          : p.score + p.commentsCount * 2;
    const isWithin24h = pubMs >= cutoff24hMs;

    const prev = candidateMap.get(key);
    if (!prev) {
      candidateMap.set(key, { repoId, communityScore: normalizedHeat, isWithin24h });
    } else {
      prev.communityScore = Math.max(prev.communityScore, normalizedHeat);
      prev.isWithin24h = prev.isWithin24h || isWithin24h;
    }
  }

  const topCandidates = Array.from(candidateMap.values())
    .sort((a, b) => b.communityScore - a.communityScore)
    .slice(0, 8);

  if (topCandidates.length === 0) return [];

  const enriched = await Promise.all(
    topCandidates.map(async (c) => ({
      candidate: c,
      meta: await enrichRepoFromGithubApi(c.repoId, token),
    }))
  );

  const out: Array<{ item: TrendingItem; isWithin24h: boolean; createdAtMs: number }> = [];
  for (const { candidate, meta } of enriched) {
    if (!meta || meta.archived || meta.disabled || meta.fork) continue;
    const totalStars = meta.totalStars ?? 0;
    if (totalStars < 100) continue;

    const pushedMs = meta.pushedAt ? Date.parse(meta.pushedAt) : NaN;
    if (Number.isNaN(pushedMs) || pushedMs < cutoff90dMs) continue;

    const [owner, name] = candidate.repoId.split("/");
    const description = meta.description || "";
    const language = meta.language || null;
    const topics = meta.topics || [];
    const forks = meta.forks ?? 0;

    if (isNsfwRepo(candidate.repoId, description, topics)) continue;
    if (
      isSuspiciousSpamRepo({
        repoId: candidate.repoId,
        name,
        description,
        language,
        topics,
        totalStars,
        forks,
        archived: meta.archived,
        disabled: meta.disabled,
        fork: meta.fork,
      })
    ) {
      continue;
    }

    const createdAtMs = meta.createdAtRepo ? Date.parse(meta.createdAtRepo) : NaN;
    out.push({
      item: {
        repoId: candidate.repoId,
        owner,
        name,
        url: `https://github.com/${candidate.repoId}`,
        description,
        language,
        totalStars,
        forks,
        starsDelta: 0,
        source: "community_buzz",
        communityScore: candidate.communityScore,
        _meta: meta,
      },
      isWithin24h: candidate.isWithin24h,
      createdAtMs: Number.isNaN(createdAtMs) ? 0 : createdAtMs,
    });
  }
  return out;
}

export async function collectGithubTrending(): Promise<{
  fetched: number;
  inserted: number;
  errors: string[];
}> {
  const db = getDb();
  const settings = getEffectiveSettings();
  const snapshotDate = todayDateStr();
  const now = new Date().toISOString();
  const nowMs = Date.now();
  const errors: string[] = [];
  let fetched = 0;
  let inserted = 0;

  const windows: Array<"1d" | "7d" | "30d"> = ["1d", "7d", "30d"];
  const allByRepo = new Map<string, TrendingItem>();
  const allLowerKeys = new Set<string>();
  const windowLists = new Map<"1d" | "7d" | "30d", TrendingItem[]>();

  // Fused discovery: GitHub Trending HTML (catches revivals/established surges)
  // + GitHub Search API (deterministically catches newly created viral repos like freefall/rattle)
  // ClickHouse GH Archive is used strictly as fallback when both return 0 items & for sparkline shapes.
  for (const w of windows) {
    const [htmlRes, searchRes] = await Promise.allSettled([
      fetchGithubTrendingHtml(w),
      fetchGithubSearchBreakouts(w, settings.githubToken),
    ]);

    const htmlItems =
      htmlRes.status === "fulfilled"
        ? htmlRes.value.filter((it) => !isNsfwRepo(it.repoId, it.description, []))
        : [];
    if (htmlRes.status === "rejected") {
      errors.push(
        `GitHub Trending(${w}): ${htmlRes.reason instanceof Error ? htmlRes.reason.message : String(htmlRes.reason)}`
      );
    }

    const searchItems = searchRes.status === "fulfilled" ? searchRes.value : [];
    if (searchRes.status === "rejected") {
      errors.push(
        `GitHub Search(${w}): ${searchRes.reason instanceof Error ? searchRes.reason.message : String(searchRes.reason)}`
      );
    }

    const merged = new Map<string, TrendingItem>();
    htmlItems.forEach((it, idx) => {
      const key = it.repoId.toLowerCase();
      merged.set(key, { ...it, trendingRank: idx + 1 });
    });

    for (const sItem of searchItems) {
      const key = sItem.repoId.toLowerCase();
      const prev = merged.get(key);
      if (prev) {
        merged.set(key, {
          ...prev,
          source: "trending_html",
          trendingRank: prev.trendingRank,
          description: prev.description || sItem.description,
          language: prev.language || sItem.language,
          totalStars: Math.max(prev.totalStars, sItem.totalStars),
          forks: Math.max(prev.forks, sItem.forks),
          starsDelta: Math.max(prev.starsDelta, sItem.starsDelta),
          _meta: sItem._meta || prev._meta,
        });
      } else {
        merged.set(key, { ...sItem });
      }
    }

    let items = Array.from(merged.values());
    if (items.length === 0) {
      try {
        items = (await fetchClickHouseTrending(w)).filter(
          (it) => !isNsfwRepo(it.repoId, it.description, [])
        );
      } catch (err) {
        errors.push(
          `ClickHouse fallback(${w}): ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    fetched += items.length;
    windowLists.set(w, items);

    for (const item of items) {
      const key = item.repoId.toLowerCase();
      allLowerKeys.add(key);
      const prev = allByRepo.get(item.repoId);
      if (
        !prev ||
        (!prev.description && item.description) ||
        item.totalStars > prev.totalStars ||
        (!prev._meta && item._meta)
      ) {
        allByRepo.set(item.repoId, {
          ...item,
          _meta: item._meta || prev?._meta,
        });
      }
    }
  }

  // Channel C: Community Buzz cross-discovery (non-fatal)
  try {
    const buzzRepos = await fetchCommunityBuzzRepos(db, settings.githubToken, allLowerKeys);
    fetched += buzzRepos.length;
    for (const { item, isWithin24h, createdAtMs } of buzzRepos) {
      const ageDays = createdAtMs > 0 ? (nowMs - createdAtMs) / 86400_000 : Infinity;
      const targetWindows: Array<"1d" | "7d" | "30d"> = isWithin24h
        ? ["1d", "7d", "30d"]
        : ["7d", "30d"];
      for (const w of targetWindows) {
        const list = windowLists.get(w) || [];
        const maxDays = w === "1d" ? 1 : w === "7d" ? 7 : 30;
        const delta = ageDays <= maxDays ? item.totalStars : 0;
        list.push({ ...item, starsDelta: delta });
        windowLists.set(w, list);
      }
      if (!allByRepo.has(item.repoId)) {
        allByRepo.set(item.repoId, item);
      }
    }
  } catch (err) {
    errors.push(`社区联动发现: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Composite momentum sort per window & cap at top 30
  for (const w of windows) {
    const list = windowLists.get(w) || [];
    const scored = list
      .map((item) => {
        const trendingBonus = item.trendingRank
          ? Math.max(0, (25 - item.trendingRank) * 15)
          : 0;
        const buzzBonus =
          item.source === "community_buzz" && item.starsDelta === 0
            ? Math.min(400, (item.communityScore ?? 0) * 0.5)
            : 0;
        return {
          item,
          score: item.starsDelta + trendingBonus + buzzBonus,
        };
      })
      .sort((a, b) => b.score - a.score || b.item.totalStars - a.item.totalStars)
      .slice(0, 30)
      .map((x) => x.item);
    windowLists.set(w, scored);
  }

  // Enrich missing metadata from GitHub REST API (skip items already enriched by Search API / Buzz)
  const needsEnrich = Array.from(allByRepo.values()).filter(
    (r) => !r._meta && (!r.description || r.totalStars === 0)
  );
  const enrichLimit = settings.githubToken ? 60 : 20;
  for (const chunk of chunkArray(needsEnrich.slice(0, enrichLimit), 6)) {
    const results = await Promise.all(
      chunk.map(async (item) => ({
        repoId: item.repoId,
        meta: await enrichRepoFromGithubApi(item.repoId, settings.githubToken),
      }))
    );
    for (const { repoId, meta } of results) {
      if (!meta) continue;
      const target = allByRepo.get(repoId);
      if (!target) continue;
      if (meta.description !== undefined) target.description = meta.description;
      if (meta.language !== undefined) target.language = meta.language;
      if (meta.totalStars) target.totalStars = meta.totalStars;
      if (meta.forks) target.forks = meta.forks;
      (target as TrendingItem & { _meta?: typeof meta })._meta = meta;
    }
  }

  // Upsert repos + star snapshots
  for (const item of allByRepo.values()) {
    const meta = (
      item as TrendingItem & {
        _meta?: Awaited<ReturnType<typeof enrichRepoFromGithubApi>>;
      }
    )._meta;
    const topics = meta?.topics || [];
    if (isNsfwRepo(item.repoId, item.description, topics)) {
      db.delete(schema.githubRepos).where(eq(schema.githubRepos.id, item.repoId)).run();
      continue;
    }
    const isList = detectCuratedList(item.repoId, item.description, topics);

    const existing = db
      .select({
        id: schema.githubRepos.id,
        description: schema.githubRepos.description,
        totalStars: schema.githubRepos.totalStars,
      })
      .from(schema.githubRepos)
      .where(eq(schema.githubRepos.id, item.repoId))
      .get();

    if (existing) {
      db.update(schema.githubRepos)
        .set({
          description: item.description || existing.description,
          language: item.language,
          topicsJson: topics.length ? JSON.stringify(topics.slice(0, 8)) : undefined,
          license: meta?.license ?? undefined,
          totalStars: Math.max(item.totalStars, existing.totalStars),
          forks: item.forks,
          openIssues: meta?.openIssues ?? undefined,
          defaultBranch: meta?.defaultBranch ?? undefined,
          createdAtRepo: meta?.createdAtRepo ?? undefined,
          pushedAt: meta?.pushedAt ?? undefined,
          isCuratedList: isList ? 1 : 0,
          updatedAt: now,
        })
        .where(eq(schema.githubRepos.id, item.repoId))
        .run();
    } else {
      db.insert(schema.githubRepos)
        .values({
          id: item.repoId,
          owner: item.owner,
          name: item.name,
          url: item.url,
          description: item.description,
          descriptionZh: null,
          language: item.language,
          topicsJson: JSON.stringify(topics.slice(0, 8)),
          license: meta?.license || null,
          totalStars: item.totalStars,
          forks: item.forks,
          openIssues: meta?.openIssues ?? 0,
          defaultBranch: meta?.defaultBranch || "main",
          createdAtRepo: meta?.createdAtRepo || null,
          pushedAt: meta?.pushedAt || null,
          isCuratedList: isList ? 1 : 0,
          tagsJson: JSON.stringify(topics.slice(0, 2)),
          updatedAt: now,
        })
        .run();
    }

    if (item.totalStars > 0) {
      db.insert(schema.repoStarSnapshots)
        .values({
          repoId: item.repoId,
          totalStars: item.totalStars,
          dailyDelta: item.starsDelta > 0 && windowLists.get("1d")?.some((x) => x.repoId === item.repoId) ? item.starsDelta : 0,
          snapshotDate,
        })
        .onConflictDoUpdate({
          target: [
            schema.repoStarSnapshots.repoId,
            schema.repoStarSnapshots.snapshotDate,
          ],
          set: { totalStars: item.totalStars },
        })
        .run();
    }
  }

  // Batch backfill 30-day star trend shape via ClickHouse GH Archive (non-fatal)
  // Note: public `github_events` on play.clickhouse.com is ~1% sampled with a 2-3 day lag,
  // so we scale its relative daily shape to match the exact GitHub Trending starsDelta.
  try {
    const repoIds = Array.from(allByRepo.keys());
    const historyMap = await fetchClickHouseStarHistory(repoIds, 30);

    const pickRealRef = (repoId: string): { refDays: number; realDelta: number } | null => {
      for (const [w, refDays] of [
        ["30d", 30],
        ["7d", 7],
        ["1d", 1],
      ] as const) {
        const hit = windowLists.get(w)?.find((x) => x.repoId === repoId);
        if (
          hit &&
          (hit.source === "trending_html" || hit.source === "search_breakout") &&
          hit.starsDelta > 0
        ) {
          return { refDays, realDelta: hit.starsDelta };
        }
      }
      return null;
    };

    for (const [repoId, rows] of historyMap.entries()) {
      const anchor = allByRepo.get(repoId)?.totalStars || 0;
      if (rows.length === 0 || anchor <= 0) continue;

      const byDate = new Map<string, number>();
      let maxDate = rows[0].date;
      for (const r of rows) {
        byDate.set(r.date, r.delta);
        if (r.date > maxDate) maxDate = r.date;
      }

      // Build continuous 30-day series ending at maxDate (no lagging flat-zero tail)
      const endMs = Date.parse(`${maxDate}T00:00:00Z`);
      if (Number.isNaN(endMs)) continue;
      const seriesDates: string[] = [];
      for (let i = 29; i >= 0; i--) {
        seriesDates.push(new Date(endMs - i * 86400 * 1000).toISOString().slice(0, 10));
      }

      const ref = pickRealRef(repoId);
      let scale = 1;
      if (ref) {
        const refDates = seriesDates.slice(-ref.refDays);
        const rawRefSum = refDates.reduce((sum, dt) => sum + (byDate.get(dt) ?? 0), 0);
        if (rawRefSum > 0 && ref.realDelta > rawRefSum * 1.5) {
          scale = ref.realDelta / rawRefSum;
        }
      }

      let runningTotal = anchor;
      const snapshotsToWrite: Array<{ date: string; totalStars: number; dailyDelta: number }> = [];
      for (let i = seriesDates.length - 1; i >= 0; i--) {
        const dt = seriesDates[i];
        const rawDelta = byDate.get(dt) ?? 0;
        const delta = Math.round(rawDelta * scale);
        snapshotsToWrite.push({
          date: dt,
          totalStars: Math.max(0, Math.round(runningTotal)),
          dailyDelta: delta,
        });
        runningTotal = Math.max(0, runningTotal - delta);
      }

      // Replace snapshots cleanly for this repo so stale uncalibrated zero-tail rows don't linger
      db.delete(schema.repoStarSnapshots)
        .where(eq(schema.repoStarSnapshots.repoId, repoId))
        .run();

      for (const snap of snapshotsToWrite) {
        db.insert(schema.repoStarSnapshots)
          .values({
            repoId,
            totalStars: snap.totalStars,
            dailyDelta: snap.dailyDelta,
            snapshotDate: snap.date,
          })
          .onConflictDoUpdate({
            target: [
              schema.repoStarSnapshots.repoId,
              schema.repoStarSnapshots.snapshotDate,
            ],
            set: {
              totalStars: snap.totalStars,
              dailyDelta: snap.dailyDelta,
            },
          })
          .run();
      }
    }
  } catch (err) {
    errors.push(
      `ClickHouse 历史走势: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  // Upsert window entries (clear same-day snapshot per window first to keep ranks contiguous)
  for (const w of windows) {
    db.delete(schema.githubTrendingEntries)
      .where(
        and(
          eq(schema.githubTrendingEntries.window, w),
          eq(schema.githubTrendingEntries.snapshotDate, snapshotDate)
        )
      )
      .run();

    const list = windowLists.get(w) || [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const latestTotal = allByRepo.get(item.repoId)?.totalStars ?? item.totalStars;
      db.insert(schema.githubTrendingEntries)
        .values({
          repoId: item.repoId,
          window: w,
          rank: i + 1,
          starsDelta: item.starsDelta,
          totalStars: latestTotal,
          source: item.source,
          snapshotDate,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [
            schema.githubTrendingEntries.repoId,
            schema.githubTrendingEntries.window,
            schema.githubTrendingEntries.snapshotDate,
          ],
          set: {
            rank: i + 1,
            starsDelta: item.starsDelta,
            totalStars: latestTotal,
            source: item.source,
            createdAt: now,
          },
        })
        .run();
      inserted++;
    }
  }

  // Backfill already-Chinese descriptions locally (0 LLM tokens) and queue remaining repos for batch translation
  const untranslatedCandidates = db
    .select({
      id: schema.githubRepos.id,
      description: schema.githubRepos.description,
      topicsJson: schema.githubRepos.topicsJson,
      totalStars: schema.githubRepos.totalStars,
    })
    .from(schema.githubRepos)
    .where(isNull(schema.githubRepos.descriptionZh))
    .orderBy(desc(schema.githubRepos.totalStars))
    .all();

  const needsLlmTranslate: typeof untranslatedCandidates = [];
  for (const r of untranslatedCandidates) {
    if (r.description && isPrimarilyChinese(r.description)) {
      db.update(schema.githubRepos)
        .set({
          descriptionZh: r.description.trim(),
          updatedAt: new Date().toISOString(),
        })
        .where(eq(schema.githubRepos.id, r.id))
        .run();
    } else {
      needsLlmTranslate.push(r);
    }
  }

  // Batch translate ONLY new non-Chinese repos missing descriptionZh (prioritize currently ranked window repos, cap 150)
  if (isLlmConfigured() && needsLlmTranslate.length > 0) {
    const activeRepoIds = new Set<string>();
    for (const list of windowLists.values()) {
      for (const item of list) activeRepoIds.add(item.repoId);
    }

    const untranslated = needsLlmTranslate
      .sort((a, b) => {
        const aActive = activeRepoIds.has(a.id) ? 1 : 0;
        const bActive = activeRepoIds.has(b.id) ? 1 : 0;
        if (aActive !== bActive) return bActive - aActive;
        return b.totalStars - a.totalStars;
      })
      .slice(0, 150);

    for (const batch of chunkArray(untranslated, 15)) {
      try {
        const res = await chatCompletionJSON<{
          items: Array<{ id: string; descriptionZh?: string; tags?: string[] }>;
        }>({
          tier: "fast",
          taskType: "github_batch_translate",
          system: REPO_BATCH_SYSTEM,
          user: JSON.stringify(
            batch.map((r) => ({
              id: r.id,
              description: r.description,
              topics: safeJsonParse<string[]>(r.topicsJson, []),
            }))
          ),
          maxTokens: 2048,
        });
        for (const item of res.data?.items || []) {
          if (!item.id || !item.descriptionZh) continue;
          db.update(schema.githubRepos)
            .set({
              descriptionZh: item.descriptionZh.trim(),
              tagsJson:
                item.tags && item.tags.length > 0
                  ? JSON.stringify(item.tags.slice(0, 3))
                  : undefined,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(schema.githubRepos.id, item.id))
            .run();
        }
      } catch (err) {
        errors.push(`仓库批量翻译: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  return { fetched, inserted, errors };
}
