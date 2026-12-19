import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getEffectiveSettings } from "@/lib/llm/config";
import { REPO_ANALYSIS_SYSTEM } from "@/lib/llm/prompts";
import { createAnalysisSseResponse } from "@/lib/sse";
import { fetchWithTimeout, safeJsonParse, truncateText } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function fetchRepoContext(repoId: string) {
  const settings = getEffectiveSettings();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (settings.githubToken) {
    headers.Authorization = `Bearer ${settings.githubToken}`;
  }

  let readme = "";
  let treeLines: string[] = [];
  let releaseNote = "";
  let metaSummary = "";

  // 1. Metadata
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
      metaSummary = `描述: ${d.description || "无"}\n主语言: ${d.language || "未知"}\nStars: ${d.stargazers_count ?? 0} | Forks: ${d.forks_count ?? 0}\nLicense: ${d.license?.spdx_id || "未标注"}\nTopics: ${(d.topics || []).join(", ")}\n创建: ${(d.created_at || "").slice(0, 10)} | 最近更新: ${(d.pushed_at || "").slice(0, 10)}`;

      // 2. Top 2 levels file tree
      const branch = d.default_branch || "main";
      try {
        const treeRes = await fetchWithTimeout(
          `https://api.github.com/repos/${repoId}/git/trees/${branch}?recursive=1`,
          { timeoutMs: 10000, headers }
        );
        if (treeRes.ok) {
          const td = (await treeRes.json()) as {
            tree?: Array<{ path?: string; type?: string }>;
          };
          treeLines = (td.tree || [])
            .map((t) => t.path || "")
            .filter((p) => p && p.split("/").length <= 2)
            .slice(0, 100);
        }
      } catch {}
    }
  } catch {}

  // 3. README (via GitHub API raw accept — works without raw.githubusercontent.com!)
  try {
    const readmeRes = await fetchWithTimeout(
      `https://api.github.com/repos/${repoId}/readme`,
      {
        timeoutMs: 12000,
        headers: {
          ...headers,
          Accept: "application/vnd.github.raw",
        },
      }
    );
    if (readmeRes.ok) {
      const txt = await readmeRes.text();
      readme = truncateText(txt.replace(/\n{3,}/g, "\n\n"), 12000);
    }
  } catch {}

  // 4. Latest release note (optional)
  try {
    const relRes = await fetchWithTimeout(
      `https://api.github.com/repos/${repoId}/releases/latest`,
      { timeoutMs: 8000, headers }
    );
    if (relRes.ok) {
      const rel = (await relRes.json()) as { tag_name?: string; body?: string };
      if (rel.tag_name) {
        releaseNote = `${rel.tag_name}: ${truncateText((rel.body || "").trim(), 800)}`;
      }
    }
  } catch {}

  return { readme, treeLines, releaseNote, metaSummary };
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
      const ctx = await fetchRepoContext(repoId);
      const fallbackMeta = repo
        ? `描述: ${repo.description}\n主语言: ${repo.language || "未知"}\nStars: ${repo.totalStars} | Forks: ${repo.forks}\nTopics: ${safeJsonParse<string[]>(repo.topicsJson, []).join(", ")}`
        : "";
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
        extraNote: ctx.readme
          ? "已结合仓库 README 与真实目录结构生成解析"
          : "未拉取到 README，基于元数据生成速览",
      };
    },
  });
}
