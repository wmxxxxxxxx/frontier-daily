import * as cheerio from "cheerio";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getEffectiveSettings } from "@/lib/llm/config";
import { REPO_ANALYSIS_SYSTEM } from "@/lib/llm/prompts";
import { createAnalysisSseResponse } from "@/lib/sse";
import { fetchWithTimeout, safeJsonParse, truncateText } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type ReadmeSource = "github_api" | "raw_github" | "jsdelivr" | "github_html" | null;

const README_CANDIDATES = [
  "README.md",
  "readme.md",
  "Readme.md",
  "README.MD",
  "README.rst",
];

function isGithubRateLimited(res: Response, bodySnippet = ""): boolean {
  if (res.status === 429) return true;
  if (res.status === 403) {
    if (res.headers.get("x-ratelimit-remaining") === "0") return true;
    if (/rate limit/i.test(bodySnippet)) return true;
  }
  return false;
}

function cleanReadmeText(raw: string): string {
  return truncateText(
    raw
      .replace(/\r\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    12000
  );
}

function extractHtmlReadmeAndTree(
  html: string,
  repoId: string
): { readme: string; treeLines: string[] } {
  // Extract embedded JSON file entries (works without JS execution or API quota)
  const treeSet = new Set<string>();
  const entryRe = /"name":"([^"]+)","path":"([^"]+)","contentType":"(file|directory)"/g;
  for (const m of html.matchAll(entryRe)) {
    const p = m[2];
    const isDir = m[3] === "directory";
    if (!p || p.split("/").length > 2) continue;
    treeSet.add(isDir ? `${p}/` : p);
    if (treeSet.size >= 100) break;
  }

  const $ = cheerio.load(html);

  if (treeSet.size === 0) {
    const escapedRepo = repoId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const linkRe = new RegExp(`^/${escapedRepo}/(tree|blob)/[^/]+/([^?#]+)$`);
    $("a.Link--primary").each((_, el) => {
      if (treeSet.size >= 100) return;
      const href = $(el).attr("href") || "";
      const match = href.match(linkRe);
      if (!match) return;
      const isDir = match[1] === "tree";
      const relPath = decodeURIComponent(match[2]);
      if (relPath && relPath.split("/").length <= 2) {
        treeSet.add(isDir ? `${relPath}/` : relPath);
      }
    });
  }

  let readme = "";
  const article = $("article.markdown-body").first();
  if (article.length > 0) {
    article.find("script, style, svg").remove();
    article.find("h1, h2, h3, h4, h5, h6").each((_, el) => {
      $(el).prepend("\n\n").append("\n");
    });
    article.find("p, li, tr, pre, blockquote").each((_, el) => {
      $(el).append("\n");
    });
    article.find("br").replaceWith("\n");
    const text = article
      .text()
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (text.length > 40) {
      readme = cleanReadmeText(text);
    }
  }

  return { readme, treeLines: Array.from(treeSet) };
}

async function fetchRepoContext(repoId: string, dbDefaultBranch?: string | null) {
  const settings = getEffectiveSettings();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (settings.githubToken) {
    headers.Authorization = `Bearer ${settings.githubToken}`;
  }

  let readme = "";
  let readmeSource: ReadmeSource = null;
  let treeLines: string[] = [];
  let releaseNote = "";
  let metaSummary = "";
  let apiRateLimited = false;
  let detectedBranch = "";

  // Channel 1: GitHub REST API (rate-limit aware, parallel sub-requests)
  try {
    const res = await fetchWithTimeout(`https://api.github.com/repos/${repoId}`, {
      timeoutMs: 10000,
      headers,
    });
    if (res.ok) {
      const d = (await res.json()) as {
        description?: string;
        language?: string;
        stargazers_count?: number;
        forks_count?: number;
        license?: { spdx_id?: string };
        default_branch?: string;
        topics?: string[];
        pushed_at?: string;
        created_at?: string;
      };
      detectedBranch = d.default_branch || "";
      metaSummary = `描述: ${d.description || "无"}\n主语言: ${d.language || "未知"}\nStars: ${d.stargazers_count ?? 0} | Forks: ${d.forks_count ?? 0}\nLicense: ${d.license?.spdx_id || "未标注"}\nTopics: ${(d.topics || []).join(", ")}\n创建: ${(d.created_at || "").slice(0, 10)} | 最近更新: ${(d.pushed_at || "").slice(0, 10)}`;
    } else {
      const errText = await res.text().catch(() => "");
      if (isGithubRateLimited(res, errText)) {
        apiRateLimited = true;
      }
    }
  } catch {}

  if (!apiRateLimited) {
    const branch = detectedBranch || dbDefaultBranch || "HEAD";
    const [treeRes, readmeRes, relRes] = await Promise.allSettled([
      fetchWithTimeout(
        `https://api.github.com/repos/${repoId}/git/trees/${branch}?recursive=1`,
        { timeoutMs: 10000, headers }
      ),
      fetchWithTimeout(`https://api.github.com/repos/${repoId}/readme`, {
        timeoutMs: 12000,
        headers: {
          ...headers,
          Accept: "application/vnd.github.raw",
        },
      }),
      fetchWithTimeout(`https://api.github.com/repos/${repoId}/releases/latest`, {
        timeoutMs: 8000,
        headers,
      }),
    ]);

    if (treeRes.status === "fulfilled" && treeRes.value.ok) {
      try {
        const td = (await treeRes.value.json()) as {
          tree?: Array<{ path?: string; type?: string }>;
        };
        treeLines = (td.tree || [])
          .map((t) => (t.type === "tree" ? `${t.path || ""}/` : t.path || ""))
          .filter((p) => p && p !== "/" && p.replace(/\/$/, "").split("/").length <= 2)
          .slice(0, 100);
      } catch {}
    }

    if (readmeRes.status === "fulfilled") {
      if (readmeRes.value.ok) {
        try {
          const txt = await readmeRes.value.text();
          if (txt.trim().length > 40) {
            readme = cleanReadmeText(txt);
            readmeSource = "github_api";
          }
        } catch {}
      } else {
        const errText = await readmeRes.value.text().catch(() => "");
        if (isGithubRateLimited(readmeRes.value, errText)) {
          apiRateLimited = true;
        }
      }
    }

    if (relRes.status === "fulfilled" && relRes.value.ok) {
      try {
        const rel = (await relRes.value.json()) as {
          tag_name?: string;
          body?: string;
        };
        if (rel.tag_name) {
          releaseNote = `${rel.tag_name}: ${truncateText((rel.body || "").trim(), 800)}`;
        }
      } catch {}
    }
  }

  // Channel 2: Zero-rate-limit raw.githubusercontent.com README fallback
  if (!readme) {
    const rawRefs = Array.from(
      new Set(
        detectedBranch
          ? [detectedBranch, "HEAD"]
          : [dbDefaultBranch || "", "HEAD"].filter(Boolean)
      )
    );
    let rawNetworkFailed = false;
    for (const ref of rawRefs) {
      if (readme || rawNetworkFailed) break;
      for (const file of README_CANDIDATES) {
        try {
          const res = await fetchWithTimeout(
            `https://raw.githubusercontent.com/${repoId}/${encodeURIComponent(ref)}/${file}`,
            { timeoutMs: 10000 }
          );
          if (res.ok) {
            const txt = await res.text();
            if (txt.trim().length > 40) {
              readme = cleanReadmeText(txt);
              readmeSource = "raw_github";
              break;
            }
          } else if (res.status !== 404) {
            // Non-404 error (e.g. 403/5xx): skip straight to next channel
            rawNetworkFailed = true;
            break;
          }
        } catch {
          rawNetworkFailed = true;
          break;
        }
      }
    }
  }

  // Channel 3: Zero-rate-limit jsDelivr CDN README fallback
  if (!readme) {
    const jsdRef = detectedBranch || dbDefaultBranch || "HEAD";
    for (const file of ["README.md", "readme.md"]) {
      try {
        const res = await fetchWithTimeout(
          `https://cdn.jsdelivr.net/gh/${repoId}@${encodeURIComponent(jsdRef)}/${file}`,
          { timeoutMs: 10000 }
        );
        if (res.ok) {
          const txt = await res.text();
          if (txt.trim().length > 40) {
            readme = cleanReadmeText(txt);
            readmeSource = "jsdelivr";
            break;
          }
        } else if (res.status !== 404) {
          break;
        }
      } catch {
        break;
      }
    }
  }

  // Channel 4: Zero-rate-limit GitHub repo HTML fallback (README + root file tree)
  if (!readme || treeLines.length === 0) {
    try {
      const res = await fetchWithTimeout(`https://github.com/${repoId}`, {
        timeoutMs: 12000,
        headers: { Accept: "text/html,application/xhtml+xml" },
      });
      if (res.ok) {
        const html = await res.text();
        const extracted = extractHtmlReadmeAndTree(html, repoId);
        if (!readme && extracted.readme) {
          readme = extracted.readme;
          readmeSource = "github_html";
        }
        if (treeLines.length === 0 && extracted.treeLines.length > 0) {
          treeLines = extracted.treeLines;
        }
      }
    } catch {}
  }

  return {
    readme,
    readmeSource,
    treeLines,
    releaseNote,
    metaSummary,
    apiRateLimited,
  };
}

export async function POST(
  req: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  const { slug } = await context.params;
  const repoId = slug.map((s) => decodeURIComponent(s)).join("/");
  if (!repoId.includes("/")) {
    return new Response(JSON.stringify({ error: "仓库路径格式错误" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  const body = (await req.json().catch(() => ({}))) as { force?: boolean };

  const db = getDb();
  const repo = db
    .select()
    .from(schema.githubRepos)
    .where(eq(schema.githubRepos.id, repoId))
    .get();

  return createAnalysisSseResponse({
    targetType: "repo",
    targetId: repoId,
    mode: "repo_deep",
    force: Boolean(body.force),
    buildPrompt: async () => {
      const ctx = await fetchRepoContext(repoId, repo?.defaultBranch);
      const fallbackMeta = repo
        ? `描述: ${repo.description}\n主语言: ${repo.language || "未知"}\nStars: ${repo.totalStars} | Forks: ${repo.forks}\nTopics: ${safeJsonParse<string[]>(repo.topicsJson, []).join(", ")}`
        : "";

      let extraNote = "";
      if (ctx.readmeSource === "github_api") {
        extraNote =
          ctx.treeLines.length > 0
            ? "已结合仓库 README 与真实目录结构生成解析"
            : "已结合仓库 README 生成解析";
      } else if (ctx.readme) {
        const srcLabel =
          ctx.readmeSource === "raw_github"
            ? "Raw 直连"
            : ctx.readmeSource === "jsdelivr"
              ? "jsDelivr 镜像"
              : "GitHub 网页";
        const treePart = ctx.treeLines.length > 0 ? "与目录结构" : "";
        extraNote = ctx.apiRateLimited
          ? `GitHub API 匿名限流，已自动通过 ${srcLabel}兜底拉取 README ${treePart}生成解析`
          : `已通过 ${srcLabel}拉取 README ${treePart}生成解析`;
      } else {
        extraNote = ctx.apiRateLimited
          ? "GitHub API 限流且兜底通道未拉取到 README（建议在设置中配置只读 GitHub Token），基于元数据生成速览"
          : "未拉取到 README（仓库可能无 README 或网络超时），基于元数据生成速览";
      }

      return {
        system: REPO_ANALYSIS_SYSTEM,
        user: `仓库：${repoId}（https://github.com/${repoId}）

### 基本信息
${ctx.metaSummary || fallbackMeta}

${ctx.releaseNote ? `### 最新 Release\n${ctx.releaseNote}\n` : ""}
### 目录结构（前 2 层，最多 100 项）
${ctx.treeLines.length ? ctx.treeLines.join("\n") : "（未能拉取目录树）"}

### README 内容摘录
${ctx.readme || "（未能拉取 README，请基于元数据客观分析）"}`,
        taskType: "analyze_repo",
        extraNote,
      };
    },
  });
}
