import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { generateDailyBriefing } from "./briefing";
import { collectCommunity } from "./community";
import { collectGithubTrending } from "./github";
import { collectHorizon, createHttpHorizonClient } from "@/lib/horizon/collector";
import { collectModels } from "./models";
import { collectPaperTrends } from "./paper-trends";
import { collectPapers } from "./papers";

export type SyncScope =
  | "all"
  | "models"
  | "papers"
  | "paper_trends"
  | "github"
  | "community"
  | "horizon"
  | "briefing";

interface SyncState {
  running: boolean;
  currentStep: string | null;
  startedAt: string | null;
  lastError: string | null;
}

type SyncGlobal = typeof globalThis & { __frontierSyncState?: SyncState };
const globalForSync = globalThis as SyncGlobal;

function getState(): SyncState {
  if (!globalForSync.__frontierSyncState) {
    globalForSync.__frontierSyncState = {
      running: false,
      currentStep: null,
      startedAt: null,
      lastError: null,
    };
  }
  return globalForSync.__frontierSyncState;
}

export function getSyncState(): SyncState {
  return { ...getState() };
}

async function runSingleCollector(
  source: string,
  fn: () => Promise<{ fetched: number; inserted: number; errors: string[] }>
) {
  const db = getDb();
  const startedAt = new Date().toISOString();
  const runRow = db
    .insert(schema.syncRuns)
    .values({
      source,
      status: "running",
      itemsFetched: 0,
      itemsInserted: 0,
      startedAt,
    })
    .returning()
    .get();

  try {
    const res = await fn();
    const status =
      res.errors.length === 0
        ? "success"
        : res.fetched > 0 || res.inserted > 0
          ? "partial"
          : "error";
    db.update(schema.syncRuns)
      .set({
        status,
        itemsFetched: res.fetched,
        itemsInserted: res.inserted,
        errorMessage: res.errors.length > 0 ? res.errors.join(" | ").slice(0, 600) : null,
        finishedAt: new Date().toISOString(),
      })
      .where(eq(schema.syncRuns.id, runRow.id))
      .run();
    return { source, status, ...res };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    db.update(schema.syncRuns)
      .set({
        status: "error",
        errorMessage: msg.slice(0, 600),
        finishedAt: new Date().toISOString(),
      })
      .where(eq(schema.syncRuns.id, runRow.id))
      .run();
    return { source, status: "error", fetched: 0, inserted: 0, errors: [msg] };
  }
}

export async function runSync(scope: SyncScope = "all") {
  const state = getState();
  if (state.running) {
    return {
      skipped: true,
      message: `正在同步 ${state.currentStep || "..."}，请稍候`,
      results: [],
    };
  }

  state.running = true;
  state.startedAt = new Date().toISOString();
  state.lastError = null;
  const results = [];

  try {
    const tasks: Array<{
      key: SyncScope;
      label: string;
      fn: () => Promise<{ fetched: number; inserted: number; errors: string[] }>;
    }> = [];

    if (scope === "all" || scope === "models") {
      tasks.push({ key: "models", label: "模型榜单", fn: collectModels });
    }
    if (scope === "horizon") {
      tasks.push({ key: "horizon", label: "Horizon 精选", fn: () => collectHorizon() });
    } else if (scope === "all") {
      const sidecarHealth = await createHttpHorizonClient().health();
      if (sidecarHealth.ok) {
        // Run before community so backfilled HN items are translated & clustered together in one pass
        tasks.push({
          key: "horizon",
          label: "Horizon 精选",
          fn: () => collectHorizon({ translateCommunity: async () => [] }),
        });
      }
    }
    if (scope === "all" || scope === "community") {
      // Collect community before papers so paper communityMentions can cross-reference arXiv IDs
      tasks.push({ key: "community", label: "社区热议", fn: collectCommunity });
    }
    if (scope === "all" || scope === "papers") {
      tasks.push({ key: "papers", label: "热门论文", fn: collectPapers });
    }
    if (scope === "all" || scope === "paper_trends") {
      tasks.push({
        key: "paper_trends",
        label: "顶会关键词趋势",
        fn: collectPaperTrends,
      });
    }
    if (scope === "all" || scope === "github") {
      tasks.push({
        key: "github",
        label: "GitHub 飙升项目",
        fn: collectGithubTrending,
      });
    }
    if (scope === "all" || scope === "briefing") {
      tasks.push({
        key: "briefing",
        label: "今日晨报汇总",
        fn: generateDailyBriefing,
      });
    }

    for (const task of tasks) {
      state.currentStep = task.label;
      const result = await runSingleCollector(task.key, task.fn);
      results.push(result);
    }

    return { skipped: false, results };
  } catch (err) {
    state.lastError = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    state.running = false;
    state.currentStep = null;
  }
}

export function getLatestSyncStatus() {
  const db = getDb();
  const recent = db
    .select()
    .from(schema.syncRuns)
    .orderBy(desc(schema.syncRuns.id))
    .limit(24)
    .all();

  const latestBySource: Record<string, (typeof recent)[number]> = {};
  for (const r of recent) {
    if (!latestBySource[r.source]) {
      latestBySource[r.source] = r;
    }
  }

  return {
    state: getSyncState(),
    latestBySource,
    recentRuns: recent.slice(0, 12),
  };
}
