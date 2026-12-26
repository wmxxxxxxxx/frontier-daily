import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  status TEXT NOT NULL,
  items_fetched INTEGER NOT NULL DEFAULT 0,
  items_inserted INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS llm_usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_type TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_llm_usage_created ON llm_usage_logs(created_at);

CREATE TABLE IF NOT EXISTS model_rankings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track TEXT NOT NULL,
  source TEXT NOT NULL,
  sub_category TEXT NOT NULL DEFAULT 'overall',
  model_name TEXT NOT NULL,
  organization TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL DEFAULT 'Proprietary',
  is_open_source INTEGER NOT NULL DEFAULT 0,
  score REAL NOT NULL,
  score_lower REAL,
  score_upper REAL,
  votes INTEGER,
  rank INTEGER NOT NULL,
  rank_delta INTEGER,
  is_breakout INTEGER NOT NULL DEFAULT 0,
  publish_date TEXT,
  snapshot_date TEXT NOT NULL,
  extra_json TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_model_ranking
  ON model_rankings(track, source, sub_category, model_name, snapshot_date);
CREATE INDEX IF NOT EXISTS idx_model_track_date ON model_rankings(track, snapshot_date);

CREATE TABLE IF NOT EXISTS model_value_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  slug TEXT NOT NULL,
  model_name TEXT NOT NULL,
  organization TEXT NOT NULL DEFAULT '',
  is_open_source INTEGER NOT NULL DEFAULT 0,
  quality_score REAL NOT NULL,
  quality_metric TEXT NOT NULL,
  coding_score REAL,
  math_score REAL,
  price_input_1m REAL NOT NULL DEFAULT 0,
  price_output_1m REAL NOT NULL DEFAULT 0,
  price_blended_1m REAL NOT NULL DEFAULT 0,
  tokens_per_second REAL,
  ttft_seconds REAL,
  context_length INTEGER,
  is_pareto_optimal INTEGER NOT NULL DEFAULT 0,
  snapshot_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_model_value
  ON model_value_metrics(source, slug, snapshot_date);
CREATE INDEX IF NOT EXISTS idx_model_value_source_date
  ON model_value_metrics(source, snapshot_date);

CREATE TABLE IF NOT EXISTS emerging_keywords (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  window_key TEXT NOT NULL,
  term_key TEXT NOT NULL,
  term TEXT NOT NULL,
  paper_count INTEGER NOT NULL,
  total_papers INTEGER NOT NULL,
  penetration_pct REAL NOT NULL,
  prev_penetration_pct REAL NOT NULL DEFAULT 0,
  delta_pct REAL NOT NULL DEFAULT 0,
  growth_ratio REAL NOT NULL DEFAULT 1,
  is_new INTEGER NOT NULL DEFAULT 0,
  venues_json TEXT NOT NULL DEFAULT '[]',
  sample_papers_json TEXT NOT NULL DEFAULT '[]',
  computed_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_emerging_keyword
  ON emerging_keywords(window_key, term_key);

CREATE TABLE IF NOT EXISTS model_breakouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  model_name TEXT NOT NULL,
  organization TEXT NOT NULL DEFAULT '',
  track TEXT NOT NULL,
  rank INTEGER NOT NULL,
  score REAL NOT NULL,
  headline_zh TEXT NOT NULL,
  summary_zh TEXT NOT NULL,
  detected_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS papers (
  id TEXT PRIMARY KEY,
  arxiv_id TEXT,
  title TEXT NOT NULL,
  title_zh TEXT,
  abstract TEXT NOT NULL DEFAULT '',
  authors_json TEXT NOT NULL DEFAULT '[]',
  venue TEXT,
  source TEXT NOT NULL DEFAULT 'hf_daily',
  published_at TEXT NOT NULL,
  upvotes INTEGER NOT NULL DEFAULT 0,
  github_repo TEXT,
  github_stars INTEGER NOT NULL DEFAULT 0,
  community_mentions INTEGER NOT NULL DEFAULT 0,
  citations INTEGER NOT NULL DEFAULT 0,
  heat_score REAL NOT NULL DEFAULT 0,
  tags_json TEXT NOT NULL DEFAULT '[]',
  hf_ai_summary TEXT,
  url TEXT NOT NULL,
  pdf_url TEXT,
  fetched_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_papers_heat ON papers(published_at, heat_score);

CREATE TABLE IF NOT EXISTS venue_papers (
  id TEXT PRIMARY KEY,
  venue TEXT NOT NULL,
  venue_type TEXT NOT NULL,
  title TEXT NOT NULL,
  abstract TEXT NOT NULL DEFAULT '',
  author_keywords_json TEXT NOT NULL DEFAULT '[]',
  matched_concepts_json TEXT NOT NULL DEFAULT '[]',
  published_at TEXT NOT NULL,
  year_month TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  fetched_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_venue_papers_pub ON venue_papers(published_at, venue_type);

CREATE TABLE IF NOT EXISTS keyword_trend_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  window_key TEXT NOT NULL,
  concept_key TEXT NOT NULL,
  label TEXT NOT NULL,
  label_zh TEXT NOT NULL,
  paper_count INTEGER NOT NULL,
  total_papers INTEGER NOT NULL,
  penetration_pct REAL NOT NULL,
  prev_penetration_pct REAL NOT NULL DEFAULT 0,
  delta_pct REAL NOT NULL DEFAULT 0,
  monthly_series_json TEXT NOT NULL DEFAULT '[]',
  sample_papers_json TEXT NOT NULL DEFAULT '[]',
  computed_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_keyword_trend
  ON keyword_trend_snapshots(window_key, concept_key);

CREATE TABLE IF NOT EXISTS github_repos (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  description_zh TEXT,
  language TEXT,
  topics_json TEXT NOT NULL DEFAULT '[]',
  license TEXT,
  total_stars INTEGER NOT NULL DEFAULT 0,
  forks INTEGER NOT NULL DEFAULT 0,
  open_issues INTEGER NOT NULL DEFAULT 0,
  default_branch TEXT NOT NULL DEFAULT 'main',
  created_at_repo TEXT,
  pushed_at TEXT,
  is_curated_list INTEGER NOT NULL DEFAULT 0,
  tags_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS github_trending_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo_id TEXT NOT NULL REFERENCES github_repos(id) ON DELETE CASCADE,
  window TEXT NOT NULL,
  rank INTEGER NOT NULL,
  stars_delta INTEGER NOT NULL DEFAULT 0,
  total_stars INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL,
  snapshot_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_gh_trending
  ON github_trending_entries(repo_id, window, snapshot_date);
CREATE INDEX IF NOT EXISTS idx_gh_trending_window
  ON github_trending_entries(window, snapshot_date, rank);

CREATE TABLE IF NOT EXISTS repo_star_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo_id TEXT NOT NULL REFERENCES github_repos(id) ON DELETE CASCADE,
  total_stars INTEGER NOT NULL,
  daily_delta INTEGER NOT NULL DEFAULT 0,
  snapshot_date TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repo_star_snapshot
  ON repo_star_snapshots(repo_id, snapshot_date);

CREATE TABLE IF NOT EXISTS community_posts (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  title_zh TEXT,
  url TEXT NOT NULL,
  discussion_url TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  node_or_tag TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,
  comments_count INTEGER NOT NULL DEFAULT 0,
  published_at TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  cluster_topic TEXT,
  takeaway_zh TEXT,
  debate_points_json TEXT NOT NULL DEFAULT '[]',
  is_chinese_source INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_community_pub ON community_posts(published_at, score);
CREATE INDEX IF NOT EXISTS idx_community_source ON community_posts(source, published_at);

CREATE TABLE IF NOT EXISTS community_clusters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cluster_date TEXT NOT NULL,
  topic_zh TEXT NOT NULL,
  summary_zh TEXT NOT NULL,
  sources_json TEXT NOT NULL DEFAULT '[]',
  debate_points_json TEXT NOT NULL DEFAULT '[]',
  post_ids_json TEXT NOT NULL DEFAULT '[]',
  total_heat INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cluster_date ON community_clusters(cluster_date, total_heat);

CREATE TABLE IF NOT EXISTS ai_analyses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  prompt_version TEXT NOT NULL DEFAULT 'v1',
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  structured_json TEXT,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_analysis
  ON ai_analyses(target_type, target_id, mode, prompt_version);

CREATE TABLE IF NOT EXISTS daily_briefings (
  briefing_date TEXT PRIMARY KEY,
  headline_zh TEXT NOT NULL,
  highlights_json TEXT NOT NULL DEFAULT '[]',
  stats_json TEXT NOT NULL DEFAULT '{}',
  generated_by_llm INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS horizon_digests (
  digest_date TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  model_mode TEXT NOT NULL DEFAULT 'hybrid',
  model_label TEXT NOT NULL DEFAULT '',
  total_fetched INTEGER NOT NULL DEFAULT 0,
  selected_count INTEGER NOT NULL DEFAULT 0,
  source_report_json TEXT NOT NULL DEFAULT '{}',
  token_usage_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'success',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS horizon_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  digest_date TEXT NOT NULL,
  item_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'tech-news',
  profile_name_zh TEXT NOT NULL DEFAULT '科技新闻',
  category TEXT NOT NULL DEFAULT 'ai-cs',
  source_type TEXT NOT NULL,
  source_label TEXT NOT NULL DEFAULT '',
  title_zh TEXT NOT NULL,
  title_orig TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  discussion_url TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  score_reason TEXT NOT NULL DEFAULT '',
  summary_zh TEXT NOT NULL DEFAULT '',
  blocks_json TEXT NOT NULL DEFAULT '[]',
  references_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_horizon_item
  ON horizon_items(digest_date, item_id);
CREATE INDEX IF NOT EXISTS idx_horizon_date_score
  ON horizon_items(digest_date, score);
`;

type DbGlobal = typeof globalThis & {
  __frontierSqlite?: Database.Database;
  __frontierDb?: BetterSQLite3Database<typeof schema>;
};

const globalForDb = globalThis as DbGlobal;

export function getDbPath(): string {
  const configured = process.env.DATABASE_PATH?.trim();
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), "data", "frontier.db");
}

function ensureColumn(
  sqlite: Database.Database,
  table: string,
  column: string,
  ddl: string
) {
  const cols = sqlite.pragma(`table_info(${table})`) as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}

export function getSqlite(): Database.Database {
  if (!globalForDb.__frontierSqlite) {
    const dbPath = getDbPath();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const sqlite = new Database(dbPath);
    // Use rollback journal (DELETE) instead of WAL so Docker macOS VirtioFS bind-mounts never corrupt -shm shared memory
    sqlite.pragma("journal_mode = DELETE");
    sqlite.pragma("synchronous = FULL");
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma("busy_timeout = 5000");
    sqlite.exec(SCHEMA_SQL);
    ensureColumn(sqlite, "repo_star_snapshots", "daily_delta", "INTEGER NOT NULL DEFAULT 0");
    ensureColumn(sqlite, "community_posts", "debate_points_json", "TEXT NOT NULL DEFAULT '[]'");
    ensureColumn(sqlite, "community_clusters", "sources_json", "TEXT NOT NULL DEFAULT '[]'");
    globalForDb.__frontierSqlite = sqlite;
  }
  return globalForDb.__frontierSqlite;
}

export function getDb(): BetterSQLite3Database<typeof schema> {
  if (!globalForDb.__frontierDb) {
    globalForDb.__frontierDb = drizzle(getSqlite(), { schema });
  }
  return globalForDb.__frontierDb;
}

export { schema };
