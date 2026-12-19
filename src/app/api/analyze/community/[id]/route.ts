import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { fetchPostComments } from "@/lib/collectors/community";
import { COMMUNITY_ANALYSIS_SYSTEM } from "@/lib/llm/prompts";
import { createAnalysisSseResponse } from "@/lib/sse";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const postId = decodeURIComponent(id);
  const body = (await req.json().catch(() => ({}))) as { force?: boolean };

  const db = getDb();
  const post = db
    .select()
    .from(schema.communityPosts)
    .where(eq(schema.communityPosts.id, postId))
    .get();

  if (!post) {
    return new Response(JSON.stringify({ error: "未找到该讨论帖" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  return createAnalysisSseResponse({
    targetType: "community",
    targetId: postId,
    mode: "discussion",
    force: Boolean(body.force),
    buildPrompt: async () => {
      const comments = await fetchPostComments(post.source, post.externalId, 10);
      return {
        system: COMMUNITY_ANALYSIS_SYSTEM,
        user: `社区来源：${post.source.toUpperCase()}
标题：${post.titleZh || post.title}
原标题：${post.title}
原文链接：${post.url}
讨论链接：${post.discussionUrl}
热度：${post.score} | 评论数：${post.commentsCount}

高赞评论摘录（每条最多 500 字）：
${comments.length > 0 ? comments.join("\n\n") : "（未能抓取到评论正文，请基于标题与来源说明讨论背景与建议查看原帖原因）"}`,
        taskType: "analyze_community",
        extraNote:
          comments.length > 0
            ? `已提炼 ${comments.length} 条高赞评论`
            : "未能拉取评论正文，已基于标题生成背景说明",
      };
    },
  });
}
