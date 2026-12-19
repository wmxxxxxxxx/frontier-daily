import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { fetchArxivFulltextStructured } from "@/lib/analysis/arxiv-html";
import {
  PAPER_ANALYSIS_SYSTEM,
  PAPER_FULLTEXT_ANALYSIS_SYSTEM,
} from "@/lib/llm/prompts";
import { createAnalysisSseResponse } from "@/lib/sse";
import { safeJsonParse } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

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
    promptVersion: mode === "fulltext" ? "v2" : "v1",
    maxTokens: mode === "fulltext" ? 5000 : 4096,
    force: Boolean(body.force),
    buildPrompt: async () => {
      const authors = safeJsonParse<string[]>(paper.authorsJson, []).join(", ");
      let extraNote = "基于论文标题与摘要快速精读";
      let fulltextBlock = "";
      let systemPrompt = PAPER_ANALYSIS_SYSTEM;

      if (mode === "fulltext" && paper.arxivId) {
        const structured = await fetchArxivFulltextStructured(paper.arxivId);
        if (structured) {
          systemPrompt = PAPER_FULLTEXT_ANALYSIS_SYSTEM;
          const charK = (structured.totalChars / 1000).toFixed(1);
          const tableNote =
            structured.tableCount > 0 ? ` · ${structured.tableCount} 张实验表` : "";
          extraNote = `已解析 arXiv HTML 全文（${structured.sectionTitles.length} 章节${tableNote} · ${charK}k 字）`;
          fulltextBlock = `\n\n### 论文 HTML 分章节正文与实验表（共提取章节：${structured.sectionTitles.join("、")}）：\n${structured.excerpt}`;
        } else {
          extraNote = "该论文暂无 arXiv HTML 版本，已自动回退为摘要精读";
        }
      }
      return {
        system: systemPrompt,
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
