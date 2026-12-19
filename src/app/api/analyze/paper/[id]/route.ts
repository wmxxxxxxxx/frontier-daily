import { eq } from "drizzle-orm";
import * as cheerio from "cheerio";
import { getDb, schema } from "@/db";
import { PAPER_ANALYSIS_SYSTEM } from "@/lib/llm/prompts";
import { createAnalysisSseResponse } from "@/lib/sse";
import { fetchWithTimeout, safeJsonParse, truncateText } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function fetchArxivFulltextExcerpt(arxivId: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(`https://arxiv.org/html/${arxivId}`, {
      timeoutMs: 15000,
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);
    $("script, style, nav, header, footer, .ltx_bibliography, .ltx_role_refnum").remove();
    const text = $("article, main, body")
      .first()
      .text()
      .replace(/\s+/g, " ")
      .trim();
    if (text.length < 600) return null;
    return truncateText(text, 15000);
  } catch {
    return null;
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const paperId = decodeURIComponent(id);
  const body = (await req.json().catch(() => ({}))) as {
    mode?: "abstract" | "fulltext";
    force?: boolean;
  };
  const mode: "abstract" | "fulltext" =
    body.mode === "fulltext" ? "fulltext" : "abstract";

  const db = getDb();
  const paper = db
    .select()
    .from(schema.papers)
    .where(eq(schema.papers.id, paperId))
    .get();

  if (!paper) {
    return new Response(JSON.stringify({ error: "未找到该论文" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  return createAnalysisSseResponse({
    targetType: "paper",
    targetId: paperId,
    mode,
    force: Boolean(body.force),
    buildPrompt: async () => {
      const authors = safeJsonParse<string[]>(paper.authorsJson, []).join(", ");
      let extraNote = "基于论文标题与摘要快速精读";
      let fulltextBlock = "";
      if (mode === "fulltext" && paper.arxivId) {
        const excerpt = await fetchArxivFulltextExcerpt(paper.arxivId);
        if (excerpt) {
          fulltextBlock = `\n\n### 论文 HTML 正文摘录（供深度核验方法与实验数据）：\n${excerpt}`;
          extraNote = "已抓取 arXiv HTML 正文进行深度精读";
        } else {
          extraNote = "该论文暂无可用 arXiv HTML 正文，已自动回退为摘要精读";
        }
      }
      return {
        system: PAPER_ANALYSIS_SYSTEM,
        user: `标题：${paper.title}
作者：${authors || "未知"}
来源：${paper.venue || "arXiv"}（${paper.publishedAt.slice(0, 10)}）
关联代码：${paper.githubRepo || "无"}（Stars: ${paper.githubStars}）
HF Upvotes：${paper.upvotes}

英文摘要：
${paper.abstract || "暂无摘要"}${fulltextBlock}`,
        taskType: mode === "fulltext" ? "analyze_paper_fulltext" : "analyze_paper",
        extraNote,
      };
    },
  });
}
