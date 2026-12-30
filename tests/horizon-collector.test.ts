import { describe, it, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-horizon-col-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

import { upsertSetting } from "../src/lib/llm/config";
import { getDb, schema } from "../src/db";
import { GET as getCommunityRoute } from "../src/app/api/community/route";
import {
  collectHorizon,
  getHorizonDigestView,
  type HorizonSidecarClient,
  type SidecarRunResult,
} from "../src/lib/horizon/collector";

function resetDb() {
  const dbGlobal = globalThis as { __frontierSqlite?: { close: () => void }; __frontierDb?: unknown };
  if (dbGlobal.__frontierSqlite) {
    dbGlobal.__frontierSqlite.close();
    delete dbGlobal.__frontierSqlite;
    delete dbGlobal.__frontierDb;
  }
  const dbFile = process.env.DATABASE_PATH!;
  if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
  upsertSetting("llm_provider", "deepseek");
  upsertSetting("llm_base_url", "https://api.deepseek.com/v1");
  upsertSetting("llm_api_key", "sk-test-collector-key");
  upsertSetting("llm_fast_model", "deepseek-flash");
  upsertSetting("llm_smart_model", "deepseek-v4-pro");
}

function makeFakeRunResult(overrides: Partial<SidecarRunResult> = {}): SidecarRunResult {
  return {
    runId: "run-20261226-abc123",
    digestDate: "2026-12-26",
    modelMode: "hybrid",
    modelLabel: "deepseek-flash → deepseek-v4-pro",
    totalFetched: 42,
    selectedCount: 2,
    tokenUsage: { inputTokens: 18000, outputTokens: 4500, totalTokens: 22500 },
    fetchReport: {
      status: "partial_failure",
      sources: [
        { source: "hackernews", status: "success", count: 20, failures: [] },
        { source: "reddit", status: "partial_failure", count: 12, failures: ["r/LocalLLaMA: HTTP 429 rate limited"] },
        { source: "rss", status: "success", count: 10, failures: [] },
      ],
    },
    enrichedItems: [
      {
        itemId: "hn:510999",
        profileId: "tech-news",
        profileNameZh: "科技新闻",
        category: "ai-cs",
        sourceType: "hackernews",
        sourceLabel: "Hacker News",
        titleZh: "开源推理引擎 vLLM 发布新调度架构",
        titleOrig: "vLLM announces new scheduler",
        url: "https://vllm.ai/blog/scheduler",
        discussionUrl: "https://news.ycombinator.com/item?id=510999",
        author: "alice",
        publishedAt: "2026-12-26T06:00:00.000Z",
        score: 8.6,
        scoreReason: "High impact inference systems improvement",
        summaryZh: "新调度器显著降低长上下文首字延迟。",
        blocks: [
          { id: "summary", title: "摘要", content: "新调度器显著降低长上下文首字延迟。", primary: true },
          { id: "background", title: "背景", content: "此前 KV cache 碎片导致吞吐受限。", primary: false },
          { id: "community_discussion", title: "社区讨论", content: "评论普遍关注与 SGLang 的实测对比。", primary: false },
        ],
        references: [{ title: "vLLM Docs", url: "https://docs.vllm.ai" }],
        tags: ["vLLM", "inference", "LLM"],
      },
      {
        itemId: "rss:coindesk:88",
        profileId: "crypto",
        profileNameZh: "Crypto / Web3",
        category: "crypto",
        sourceType: "rss",
        sourceLabel: "CoinDesk",
        titleZh: "以太坊 Pectra 升级完成测试网演练",
        titleOrig: "Ethereum Pectra testnet complete",
        url: "https://www.coindesk.com/pectra",
        discussionUrl: "https://www.coindesk.com/pectra",
        author: "CoinDesk",
        publishedAt: "2026-12-26T05:00:00.000Z",
        score: 7.8,
        scoreReason: "Core protocol upgrade milestone",
        summaryZh: "验证者质押上限与账户抽象提案按计划推进。",
        blocks: [
          { id: "summary", title: "摘要", content: "验证者质押上限与账户抽象提案按计划推进。", primary: true },
          { id: "impact", title: "影响", content: "钱包体验与节点运维成本将改善。", primary: false },
        ],
        references: [],
        tags: ["Ethereum", "Pectra"],
      },
    ],
    rawItems: [
      {
        id: "reddit:MachineLearning:xyz123",
        sourceType: "reddit",
        title: "New Agent Harness paper https://arxiv.org/abs/2612.12345",
        url: "https://arxiv.org/abs/2612.12345",
        discussionUrl: "https://old.reddit.com/r/MachineLearning/comments/xyz123",
        author: "researcher1",
        sourceLabel: "r/MachineLearning",
        score: 180,
        commentsCount: 45,
        publishedAt: "2026-12-26T04:00:00.000Z",
      },
      {
        id: "rss:github-buzz:1",
        sourceType: "rss",
        title: "Check out new agent framework",
        url: "https://github.com/acme/agent-harness",
        discussionUrl: "https://simonwillison.net/2026/Dec/26/agent/",
        author: "simonw",
        sourceLabel: "Simon Willison",
        score: 50,
        commentsCount: 0,
        publishedAt: "2026-12-26T03:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

function makeFakeClient(runImpl: HorizonSidecarClient["run"]): HorizonSidecarClient {
  return {
    health: async () => ({ ok: true, version: "2.0.0" }),
    run: runImpl,
    recommend: async () => ({ sources: [] }),
    checkSources: async () => [],
  };
}

describe("Seam 2 & Seam 5 (fault tolerance): Horizon collector, backfill & idempotency", () => {
  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    resetDb();
  });

  it("persists structured digest items, logs token usage, preserves partial-failure warnings, and is idempotent on same-day rerun", async () => {
    const client = makeFakeClient(async () => makeFakeRunResult());

    const first = await collectHorizon({ client, digestDate: "2026-12-26" });
    assert.equal(first.fetched, 42);
    assert.equal(first.inserted, 2);
    // Seam 5: partial failure from one source must be surfaced without failing the digest
    assert.ok(first.errors.some((e) => e.includes("r/LocalLLaMA")));

    const view = getHorizonDigestView({ date: "2026-12-26" });
    assert.equal(view.digest?.modelLabel, "deepseek-flash → deepseek-v4-pro");
    assert.equal(view.items.length, 2);
    assert.equal(view.items[0].score, 8.6);
    assert.equal(view.items[0].blocks.length, 3);
    assert.equal(view.items[0].references[0].url, "https://docs.vllm.ai");

    // Profile filtering works through public view API
    const cryptoOnly = getHorizonDigestView({ date: "2026-12-26", profile: "crypto" });
    assert.equal(cryptoOnly.items.length, 1);
    assert.equal(cryptoOnly.items[0].profileId, "crypto");

    // Token usage logged for Settings ledger
    const logs = getDb().select().from(schema.llmUsageLogs).all();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].taskType, "horizon_pipeline");
    assert.equal(logs[0].totalTokens, 22500);

    // Same-day rerun replaces items cleanly without duplication
    const second = await collectHorizon({
      client: makeFakeClient(async () =>
        makeFakeRunResult({
          enrichedItems: [makeFakeRunResult().enrichedItems[0]],
          selectedCount: 1,
        })
      ),
      digestDate: "2026-12-26",
    });
    assert.equal(second.inserted, 1);
    const afterRerun = getHorizonDigestView({ date: "2026-12-26" });
    assert.equal(afterRerun.items.length, 1);
  });

  it("backfills raw Horizon items into community_posts without duplicating existing rows", async () => {
    const client = makeFakeClient(async () => makeFakeRunResult());
    await collectHorizon({ client, digestDate: "2026-12-26" });
    await collectHorizon({ client, digestDate: "2026-12-26" });

    const posts = getDb().select().from(schema.communityPosts).all();
    assert.equal(posts.length, 2);
    assert.ok(posts.some((p) => p.url.includes("arxiv.org/abs/2612.12345")));
    assert.ok(posts.some((p) => p.url.includes("github.com/acme/agent-harness")));
  });

  it("normalizes backfilled HN IDs, reuses enriched titleZh, triggers community translation, and hides RSS/Reddit backfill from /api/community", async () => {
    const nowIso = new Date().toISOString();
    const runResult = makeFakeRunResult({
      rawItems: [
        ...makeFakeRunResult().rawItems,
        {
          id: "hackernews:story:510999",
          sourceType: "hackernews",
          title: "vLLM announces new scheduler",
          url: "https://vllm.ai/blog/scheduler",
          discussionUrl: "https://news.ycombinator.com/item?id=510999",
          author: "alice",
          sourceLabel: "Hacker News",
          score: 320,
          commentsCount: 40,
          publishedAt: nowIso,
        },
        {
          id: "hackernews:story:51106023",
          sourceType: "hackernews",
          title: "Small, quirky, needy: building language models from scratch [video]",
          url: "https://example.com/llm-video",
          discussionUrl: "https://news.ycombinator.com/item?id=51106023",
          author: "bob",
          sourceLabel: "Hacker News",
          score: 226,
          commentsCount: 24,
          publishedAt: nowIso,
        },
      ],
    });

    let translateCalls = 0;
    await collectHorizon({
      client: makeFakeClient(async () => runResult),
      digestDate: "2026-12-26",
      translateCommunity: async () => {
        translateCalls++;
        return [];
      },
    });

    assert.equal(translateCalls, 1);

    const posts = getDb().select().from(schema.communityPosts).all();
    const enrichedHn = posts.find((p) => p.id === "hn:510999");
    const rawHn = posts.find((p) => p.id === "hn:51106023");
    assert.equal(enrichedHn?.externalId, "510999");
    assert.equal(enrichedHn?.titleZh, "开源推理引擎 vLLM 发布新调度架构");
    assert.equal(rawHn?.externalId, "51106023");
    assert.equal(rawHn?.titleZh, null);

    // /api/community only returns community platforms (not raw RSS/Reddit backfill)
    const res = await getCommunityRoute(new Request("http://localhost/api/community?window=24h"));
    const body = (await res.json()) as {
      sourceCounts: Record<string, number>;
      items: Array<{ id: string; source: string }>;
    };
    assert.equal(body.sourceCounts.all, 2);
    assert.equal(body.sourceCounts.hn, 2);
    assert.deepEqual(
      body.items.map((i) => i.id).sort(),
      ["hn:510999", "hn:51106023"]
    );
  });

  it("degrades gracefully when sidecar is unreachable without throwing", async () => {
    const client = makeFakeClient(async () => {
      throw new Error("connect ECONNREFUSED 127.0.0.1:8100");
    });

    const res = await collectHorizon({ client, digestDate: "2026-12-26" });
    assert.equal(res.fetched, 0);
    assert.equal(res.inserted, 0);
    assert.ok(res.errors[0].includes("ECONNREFUSED"));
  });
});
