import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const syncRuns = sqliteTable("sync_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  source: text("source").notNull(),
  status: text("status").notNull(), // running | success | partial | error
  itemsFetched: integer("items_fetched").notNull().default(0),
  itemsInserted: integer("items_inserted").notNull().default(0),
  errorMessage: text("error_message"),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at"),
});

export const llmUsageLogs = sqliteTable(
  "llm_usage_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    taskType: text("task_type").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("idx_llm_usage_created").on(table.createdAt)]
);

export const modelRankings = sqliteTable(
  "model_rankings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    track: text("track").notNull(), // text | coding | agent | vision | text_to_image | text_to_video | swe_bench
    source: text("source").notNull(), // lmarena | swebench
    subCategory: text("sub_category").notNull().default("overall"),
    modelName: text("model_name").notNull(),
    organization: text("organization").notNull().default(""),
    license: text("license").notNull().default("Proprietary"),
    isOpenSource: integer("is_open_source").notNull().default(0),
    score: real("score").notNull(),
    scoreLower: real("score_lower"),
    scoreUpper: real("score_upper"),
    votes: integer("votes"),
    rank: integer("rank").notNull(),
    rankDelta: integer("rank_delta"),
    isBreakout: integer("is_breakout").notNull().default(0),
    publishDate: text("publish_date"),
    snapshotDate: text("snapshot_date").notNull(),
    extraJson: text("extra_json"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_model_ranking").on(
      table.track,
      table.source,
      table.subCategory,
      table.modelName,
      table.snapshotDate
    ),
    index("idx_model_track_date").on(table.track, table.snapshotDate),
  ]
);

export const modelValueMetrics = sqliteTable(
  "model_value_metrics",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source").notNull(), // artificial_analysis | lmarena_openrouter
    slug: text("slug").notNull(),
    modelName: text("model_name").notNull(),
    organization: text("organization").notNull().default(""),
    isOpenSource: integer("is_open_source").notNull().default(0),
    qualityScore: real("quality_score").notNull(),
    qualityMetric: text("quality_metric").notNull(), // aa_intelligence_index | lmarena_elo
    codingScore: real("coding_score"),
    mathScore: real("math_score"),
    priceInput1m: real("price_input_1m").notNull().default(0),
    priceOutput1m: real("price_output_1m").notNull().default(0),
    priceBlended1m: real("price_blended_1m").notNull().default(0),
    tokensPerSecond: real("tokens_per_second"),
    ttftSeconds: real("ttft_seconds"),
    contextLength: integer("context_length"),
    isParetoOptimal: integer("is_pareto_optimal").notNull().default(0),
    snapshotDate: text("snapshot_date").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_model_value").on(
      table.source,
      table.slug,
      table.snapshotDate
    ),
    index("idx_model_value_source_date").on(table.source, table.snapshotDate),
  ]
);

export const emergingKeywords = sqliteTable(
  "emerging_keywords",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    windowKey: text("window_key").notNull(), // 30d | 90d | 365d | venues
    termKey: text("term_key").notNull(),
    term: text("term").notNull(), // Strictly original English term
    paperCount: integer("paper_count").notNull(),
    totalPapers: integer("total_papers").notNull(),
    penetrationPct: real("penetration_pct").notNull(),
    prevPenetrationPct: real("prev_penetration_pct").notNull().default(0),
    deltaPct: real("delta_pct").notNull().default(0),
    growthRatio: real("growth_ratio").notNull().default(1),
    isNew: integer("is_new").notNull().default(0),
    venuesJson: text("venues_json").notNull().default("[]"),
    samplePapersJson: text("sample_papers_json").notNull().default("[]"),
    computedAt: text("computed_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_emerging_keyword").on(table.windowKey, table.termKey),
  ]
);

export const modelBreakouts = sqliteTable("model_breakouts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  modelName: text("model_name").notNull(),
  organization: text("organization").notNull().default(""),
  track: text("track").notNull(),
  rank: integer("rank").notNull(),
  score: real("score").notNull(),
  headlineZh: text("headline_zh").notNull(),
  summaryZh: text("summary_zh").notNull(),
  detectedDate: text("detected_date").notNull(),
  createdAt: text("created_at").notNull(),
});

export const papers = sqliteTable(
  "papers",
  {
    id: text("id").primaryKey(),
    arxivId: text("arxiv_id"),
    title: text("title").notNull(),
    titleZh: text("title_zh"),
    abstract: text("abstract").notNull().default(""),
    authorsJson: text("authors_json").notNull().default("[]"),
    venue: text("venue"),
    source: text("source").notNull().default("hf_daily"),
    publishedAt: text("published_at").notNull(),
    upvotes: integer("upvotes").notNull().default(0),
    githubRepo: text("github_repo"),
    githubStars: integer("github_stars").notNull().default(0),
    communityMentions: integer("community_mentions").notNull().default(0),
    citations: integer("citations").notNull().default(0),
    heatScore: real("heat_score").notNull().default(0),
    tagsJson: text("tags_json").notNull().default("[]"),
    hfAiSummary: text("hf_ai_summary"),
    url: text("url").notNull(),
    pdfUrl: text("pdf_url"),
    fetchedAt: text("fetched_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("idx_papers_heat").on(table.publishedAt, table.heatScore)]
);

export const venuePapers = sqliteTable(
  "venue_papers",
  {
    id: text("id").primaryKey(),
    venue: text("venue").notNull(),
    venueType: text("venue_type").notNull(), // conference | journal | preprint
    title: text("title").notNull(),
    abstract: text("abstract").notNull().default(""),
    authorKeywordsJson: text("author_keywords_json").notNull().default("[]"),
    matchedConceptsJson: text("matched_concepts_json").notNull().default("[]"),
    publishedAt: text("published_at").notNull(),
    yearMonth: text("year_month").notNull(),
    url: text("url").notNull().default(""),
    fetchedAt: text("fetched_at").notNull(),
  },
  (table) => [index("idx_venue_papers_pub").on(table.publishedAt, table.venueType)]
);

export const keywordTrendSnapshots = sqliteTable(
  "keyword_trend_snapshots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    windowKey: text("window_key").notNull(), // 30d | 90d | 365d | venues
    conceptKey: text("concept_key").notNull(),
    label: text("label").notNull(),
    labelZh: text("label_zh").notNull(),
    paperCount: integer("paper_count").notNull(),
    totalPapers: integer("total_papers").notNull(),
    penetrationPct: real("penetration_pct").notNull(),
    prevPenetrationPct: real("prev_penetration_pct").notNull().default(0),
    deltaPct: real("delta_pct").notNull().default(0),
    monthlySeriesJson: text("monthly_series_json").notNull().default("[]"),
    samplePapersJson: text("sample_papers_json").notNull().default("[]"),
    computedAt: text("computed_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_keyword_trend").on(table.windowKey, table.conceptKey),
  ]
);

export const githubRepos = sqliteTable("github_repos", {
  id: text("id").primaryKey(), // owner/repo
  owner: text("owner").notNull(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  description: text("description").notNull().default(""),
  descriptionZh: text("description_zh"),
  language: text("language"),
  topicsJson: text("topics_json").notNull().default("[]"),
  license: text("license"),
  totalStars: integer("total_stars").notNull().default(0),
  forks: integer("forks").notNull().default(0),
  openIssues: integer("open_issues").notNull().default(0),
  defaultBranch: text("default_branch").notNull().default("main"),
  createdAtRepo: text("created_at_repo"),
  pushedAt: text("pushed_at"),
  isCuratedList: integer("is_curated_list").notNull().default(0),
  tagsJson: text("tags_json").notNull().default("[]"),
  updatedAt: text("updated_at").notNull(),
});

export const githubTrendingEntries = sqliteTable(
  "github_trending_entries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    repoId: text("repo_id")
      .notNull()
      .references(() => githubRepos.id, { onDelete: "cascade" }),
    window: text("window").notNull(), // 1d | 7d | 30d
    rank: integer("rank").notNull(),
    starsDelta: integer("stars_delta").notNull().default(0),
    totalStars: integer("total_stars").notNull().default(0),
    source: text("source").notNull(), // clickhouse | trending_html | github_search
    snapshotDate: text("snapshot_date").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_gh_trending").on(
      table.repoId,
      table.window,
      table.snapshotDate
    ),
    index("idx_gh_trending_window").on(table.window, table.snapshotDate, table.rank),
  ]
);

export const repoStarSnapshots = sqliteTable(
  "repo_star_snapshots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    repoId: text("repo_id")
      .notNull()
      .references(() => githubRepos.id, { onDelete: "cascade" }),
    totalStars: integer("total_stars").notNull(),
    dailyDelta: integer("daily_delta").notNull().default(0),
    snapshotDate: text("snapshot_date").notNull(),
  },
  (table) => [
    uniqueIndex("uq_repo_star_snapshot").on(table.repoId, table.snapshotDate),
  ]
);

export const communityPosts = sqliteTable(
  "community_posts",
  {
    id: text("id").primaryKey(), // source:externalId
    source: text("source").notNull(), // hn | lobsters | v2ex | linuxdo
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    titleZh: text("title_zh"),
    url: text("url").notNull(),
    discussionUrl: text("discussion_url").notNull(),
    author: text("author").notNull().default(""),
    nodeOrTag: text("node_or_tag").notNull().default(""),
    score: integer("score").notNull().default(0),
    commentsCount: integer("comments_count").notNull().default(0),
    publishedAt: text("published_at").notNull(),
    tagsJson: text("tags_json").notNull().default("[]"),
    clusterTopic: text("cluster_topic"),
    takeawayZh: text("takeaway_zh"),
    debatePointsJson: text("debate_points_json").notNull().default("[]"),
    isChineseSource: integer("is_chinese_source").notNull().default(0),
    fetchedAt: text("fetched_at").notNull(),
  },
  (table) => [
    index("idx_community_pub").on(table.publishedAt, table.score),
    index("idx_community_source").on(table.source, table.publishedAt),
  ]
);

export const communityClusters = sqliteTable(
  "community_clusters",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    clusterDate: text("cluster_date").notNull(),
    topicZh: text("topic_zh").notNull(),
    summaryZh: text("summary_zh").notNull(),
    sourcesJson: text("sources_json").notNull().default("[]"),
    debatePointsJson: text("debate_points_json").notNull().default("[]"),
    postIdsJson: text("post_ids_json").notNull().default("[]"),
    totalHeat: integer("total_heat").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("idx_cluster_date").on(table.clusterDate, table.totalHeat)]
);

export const aiAnalyses = sqliteTable(
  "ai_analyses",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    targetType: text("target_type").notNull(), // paper | repo | community
    targetId: text("target_id").notNull(),
    mode: text("mode").notNull(), // abstract | fulltext | repo_deep | discussion
    promptVersion: text("prompt_version").notNull().default("v1"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    contentMarkdown: text("content_markdown").notNull(),
    structuredJson: text("structured_json"),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_ai_analysis").on(
      table.targetType,
      table.targetId,
      table.mode,
      table.promptVersion
    ),
  ]
);

export const dailyBriefings = sqliteTable("daily_briefings", {
  briefingDate: text("briefing_date").primaryKey(),
  headlineZh: text("headline_zh").notNull(),
  highlightsJson: text("highlights_json").notNull().default("[]"),
  statsJson: text("stats_json").notNull().default("{}"),
  generatedByLlm: integer("generated_by_llm").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const horizonDigests = sqliteTable("horizon_digests", {
  digestDate: text("digest_date").primaryKey(),
  runId: text("run_id").notNull(),
  modelMode: text("model_mode").notNull().default("hybrid"),
  modelLabel: text("model_label").notNull().default(""),
  totalFetched: integer("total_fetched").notNull().default(0),
  selectedCount: integer("selected_count").notNull().default(0),
  sourceReportJson: text("source_report_json").notNull().default("{}"),
  tokenUsageJson: text("token_usage_json").notNull().default("{}"),
  status: text("status").notNull().default("success"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const horizonItems = sqliteTable(
  "horizon_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    digestDate: text("digest_date").notNull(),
    itemId: text("item_id").notNull(),
    profileId: text("profile_id").notNull().default("tech-news"),
    profileNameZh: text("profile_name_zh").notNull().default("科技新闻"),
    category: text("category").notNull().default("ai-cs"),
    sourceType: text("source_type").notNull(),
    sourceLabel: text("source_label").notNull().default(""),
    titleZh: text("title_zh").notNull(),
    titleOrig: text("title_orig").notNull().default(""),
    url: text("url").notNull(),
    discussionUrl: text("discussion_url").notNull().default(""),
    author: text("author").notNull().default(""),
    publishedAt: text("published_at").notNull(),
    score: real("score").notNull().default(0),
    scoreReason: text("score_reason").notNull().default(""),
    summaryZh: text("summary_zh").notNull().default(""),
    blocksJson: text("blocks_json").notNull().default("[]"),
    referencesJson: text("references_json").notNull().default("[]"),
    tagsJson: text("tags_json").notNull().default("[]"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_horizon_item").on(table.digestDate, table.itemId),
    index("idx_horizon_date_score").on(table.digestDate, table.score),
  ]
);
