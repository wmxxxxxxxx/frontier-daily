import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { chatCompletionJSON } from "@/lib/llm/client";
import { isLlmConfigured } from "@/lib/llm/config";
import { BRIEFING_SYSTEM } from "@/lib/llm/prompts";
import { todayDateStr } from "@/lib/utils";

export interface BriefingHighlight {
  category: "model" | "paper" | "github" | "community";
  title: string;
  detail: string;
}

export async function generateDailyBriefing(): Promise<{
  fetched: number;
  inserted: number;
  errors: string[];
}> {
  const db = getDb();
  const today = todayDateStr();
  const now = new Date().toISOString();
  const errors: string[] = [];

  const breakouts = db
    .select()
    .from(schema.modelBreakouts)
    .orderBy(desc(schema.modelBreakouts.detectedDate), desc(schema.modelBreakouts.score))
    .limit(5)
    .all();

  const latestAaSnap = db
    .select({ d: schema.modelRankings.snapshotDate })
    .from(schema.modelRankings)
    .where(eq(schema.modelRankings.track, "aa_intelligence"))
    .orderBy(desc(schema.modelRankings.snapshotDate))
    .get();

  const aaTopModels = latestAaSnap
    ? db
        .select()
        .from(schema.modelRankings)
        .where(
          and(
            eq(schema.modelRankings.track, "aa_intelligence"),
            eq(schema.modelRankings.snapshotDate, latestAaSnap.d)
          )
        )
        .orderBy(schema.modelRankings.rank)
        .limit(5)
        .all()
    : [];

  const isAaPrimary = aaTopModels.length > 0;
  const topModels = isAaPrimary
    ? aaTopModels
    : db
        .select()
        .from(schema.modelRankings)
        .where(eq(schema.modelRankings.track, "text"))
        .orderBy(desc(schema.modelRankings.snapshotDate), schema.modelRankings.rank)
        .limit(5)
        .all();

  const topPapers = db
    .select()
    .from(schema.papers)
    .orderBy(desc(schema.papers.heatScore))
    .limit(5)
    .all();

  const latestGhDateRow = db
    .select({ d: schema.githubTrendingEntries.snapshotDate })
    .from(schema.githubTrendingEntries)
    .orderBy(desc(schema.githubTrendingEntries.snapshotDate))
    .get();

  const topRepos = latestGhDateRow
    ? db
        .select({
          repoId: schema.githubTrendingEntries.repoId,
          starsDelta: schema.githubTrendingEntries.starsDelta,
          description: schema.githubRepos.description,
          descriptionZh: schema.githubRepos.descriptionZh,
        })
        .from(schema.githubTrendingEntries)
        .innerJoin(
          schema.githubRepos,
          eq(schema.githubTrendingEntries.repoId, schema.githubRepos.id)
        )
        .where(eq(schema.githubTrendingEntries.window, "7d"))
        .orderBy(
          desc(schema.githubTrendingEntries.snapshotDate),
          schema.githubTrendingEntries.rank
        )
        .limit(5)
        .all()
    : [];

  const topPosts = db
    .select()
    .from(schema.communityPosts)
    .orderBy(desc(schema.communityPosts.score))
    .limit(6)
    .all();

  const stats = {
    breakoutsCount: breakouts.length,
    papersCount: db.select({ id: schema.papers.id }).from(schema.papers).all().length,
    reposCount: db
      .select({ id: schema.githubRepos.id })
      .from(schema.githubRepos)
      .all().length,
    communityCount: db
      .select({ id: schema.communityPosts.id })
      .from(schema.communityPosts)
      .all().length,
  };

  let headlineZh = "";
  let highlights: BriefingHighlight[] = [];
  let generatedByLlm = 0;

  if (isLlmConfigured()) {
    try {
      const promptInput = {
        date: today,
        modelsTop: topModels.map((m) => ({
          model: m.modelName,
          org: m.organization,
          score: m.score,
          rank: m.rank,
        })),
        breakouts: breakouts.map((b) => b.headlineZh),
        hotPapers: topPapers.map((p) => ({
          title: p.titleZh || p.title,
          upvotes: p.upvotes,
          githubStars: p.githubStars,
        })),
        risingRepos7d: topRepos.map((r) => ({
          repo: r.repoId,
          starsDelta: r.starsDelta,
          desc: r.descriptionZh || r.description,
        })),
        communityHot: topPosts.map((p) => ({
          source: p.source,
          title: p.titleZh || p.title,
          score: p.score,
          takeaway: p.takeawayZh || "",
        })),
      };

      const res = await chatCompletionJSON<{
        headlineZh?: string;
        highlights?: BriefingHighlight[];
      }>({
        tier: "fast",
        taskType: "daily_briefing",
        system: BRIEFING_SYSTEM,
        user: JSON.stringify(promptInput),
        maxTokens: 1200,
      });

      if (res.data?.headlineZh && Array.isArray(res.data?.highlights)) {
        headlineZh = res.data.headlineZh.trim();
        highlights = res.data.highlights.slice(0, 5);
        generatedByLlm = 1;
      }
    } catch (err) {
      errors.push(`晨报生成: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Rule-based crisp fallback when LLM key isn't configured yet
  if (!headlineZh) {
    const leader = topModels[0];
    const unitLabel = isAaPrimary ? "Index" : "ELO";
    const boardLabel = isAaPrimary ? "Artificial Analysis 综合榜" : "通用对话榜";
    headlineZh = leader
      ? `${leader.modelName} 领跑${boardLabel}（${leader.score.toFixed(1)} ${unitLabel}），同步聚合 ${stats.papersCount} 篇热论文与 ${stats.reposCount} 个飙升项目`
      : `已同步 ${stats.papersCount} 篇前沿论文、${stats.reposCount} 个 GitHub 飙升项目与 ${stats.communityCount} 条社区热议`;

    highlights = [];
    if (topModels[0]) {
      highlights.push({
        category: "model",
        title: `${topModels[0].modelName} 位居${isAaPrimary ? "AA 综合榜" : "通用榜"} #1`,
        detail: `${isAaPrimary ? "Artificial Analysis Intelligence Index" : "LMArena 最新 Text Arena"} 评分 ${topModels[0].score.toFixed(1)} ${unitLabel}，领先第 2 名 ${topModels[1] ? `${topModels[1].modelName} (${topModels[1].score.toFixed(1)})` : "—"}。`,
      });
    }
    if (topPapers[0]) {
      highlights.push({
        category: "paper",
        title: (topPapers[0].titleZh || topPapers[0].title).slice(0, 48),
        detail: `HF Daily Papers 获得 ${topPapers[0].upvotes} 赞，${topPapers[0].githubStars ? `关联代码库 ${topPapers[0].githubStars} stars。` : "支持点击一键 AI 翻译与四段式精读。"}`,
      });
    }
    if (topRepos[0]) {
      highlights.push({
        category: "github",
        title: `${topRepos[0].repoId} 近期飙升 +${topRepos[0].starsDelta}`,
        detail: (topRepos[0].descriptionZh || topRepos[0].description || "近 1 周 GitHub 热度上升最快的开源项目之一。").slice(0, 80),
      });
    }
    if (topPosts[0]) {
      highlights.push({
        category: "community",
        title: (topPosts[0].titleZh || topPosts[0].title).slice(0, 48),
        detail: `来自 ${topPosts[0].source.toUpperCase()}，当前热度 ${topPosts[0].score} / ${topPosts[0].commentsCount} 条评论。`,
      });
    }
  }

  db.insert(schema.dailyBriefings)
    .values({
      briefingDate: today,
      headlineZh,
      highlightsJson: JSON.stringify(highlights),
      statsJson: JSON.stringify(stats),
      generatedByLlm,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: schema.dailyBriefings.briefingDate,
      set: {
        headlineZh,
        highlightsJson: JSON.stringify(highlights),
        statsJson: JSON.stringify(stats),
        generatedByLlm,
        updatedAt: now,
      },
    })
    .run();

  return { fetched: 1, inserted: 1, errors };
}
