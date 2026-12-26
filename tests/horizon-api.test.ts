import { describe, it, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-horizon-api-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

import { upsertSetting } from "../src/lib/llm/config";
import { getDefaultHorizonConfig } from "../src/lib/horizon/config";
import { collectHorizon, type HorizonSidecarClient } from "../src/lib/horizon/collector";
import {
  handleHorizonGet,
  handleHorizonConfigPut as putHorizonConfig,
  handleHorizonRecommendPost as handleRecommendPost,
  handleHorizonCheckSourcesPost as handleCheckSourcesPost,
} from "../src/lib/horizon/handlers";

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
  upsertSetting("llm_api_key", "sk-api-test-key");
  upsertSetting("llm_fast_model", "deepseek-flash");
  upsertSetting("llm_smart_model", "deepseek-v4-pro");
}

function makeClient(overrides: Partial<HorizonSidecarClient> = {}): HorizonSidecarClient {
  return {
    health: async () => ({ ok: true, version: "2.0.0" }),
    run: async () => ({
      runId: "run-api-1",
      digestDate: "2026-12-26",
      modelMode: "fast",
      modelLabel: "deepseek-flash",
      totalFetched: 18,
      selectedCount: 1,
      tokenUsage: { inputTokens: 4000, outputTokens: 1200, totalTokens: 5200 },
      fetchReport: { status: "success", sources: [{ source: "hackernews", status: "success", count: 18, failures: [] }] },
      enrichedItems: [
        {
          itemId: "hn:991",
          profileId: "tech-news",
          profileNameZh: "科技新闻",
          category: "ai-cs",
          sourceType: "hackernews",
          sourceLabel: "Hacker News",
          titleZh: "新型编译器加速 GPU Kernel 生成",
          titleOrig: "New compiler accelerates GPU kernel generation",
          url: "https://example.com/kernel",
          discussionUrl: "https://news.ycombinator.com/item?id=991",
          author: "bob",
          publishedAt: "2026-12-26T02:00:00.000Z",
          score: 8.2,
          scoreReason: "Novel compiler optimization",
          summaryZh: "自动融合算子带来 1.8 倍吞吐提升。",
          blocks: [{ id: "summary", title: "摘要", content: "自动融合算子带来 1.8 倍吞吐提升。", primary: true }],
          references: [],
          tags: ["GPU", "compiler"],
        },
      ],
      rawItems: [],
    }),
    recommend: async () => ({
      sources: [
        {
          id: "ai:rss:theblock",
          type: "rss",
          label: "The Block",
          description: "Crypto institutional news",
          origin: "ai",
          profile: "crypto",
          category: "crypto",
          config: { name: "The Block", url: "https://www.theblock.co/rss.xml" },
          reachable: true,
          checkNote: "HTTP 200 · 12 条目",
        },
      ],
    }),
    checkSources: async (sources) =>
      sources.map((s) => ({
        id: s.id,
        label: s.label,
        type: s.type,
        ok: s.type !== "telegram",
        statusCode: s.type !== "telegram" ? 200 : 504,
        latencyMs: 120,
        error: s.type !== "telegram" ? undefined : "timeout",
      })),
    ...overrides,
  };
}

describe("Seam 3: Horizon HTTP API routes", () => {
  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    resetDb();
  });

  it("GET /api/horizon returns digest items, configured model choices, presets, and sidecar health", async () => {
    const client = makeClient();
    await collectHorizon({ client, digestDate: "2026-12-26" });

    const res = await handleHorizonGet(
      new Request("http://localhost:3000/api/horizon?date=2026-12-26&profile=all"),
      client
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.selectedDate, "2026-12-26");
    assert.equal(json.items.length, 1);
    assert.equal(json.modelChoices.fastModel, "deepseek-flash");
    assert.equal(json.modelChoices.smartModel, "deepseek-v4-pro");
    assert.equal(json.sidecarHealth.ok, true);
    assert.deepEqual(json.config.enabledDomains, ["ai-cs", "crypto"]);
  });

  it("PUT /api/horizon/config saves valid changes and returns 400 on invalid payloads", async () => {
    const cfg = getDefaultHorizonConfig();
    const okRes = await putHorizonConfig(
      new Request("http://localhost:3000/api/horizon/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...cfg, modelMode: "smart", maxItems: 10 }),
      })
    );
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.config.modelMode, "smart");
    assert.equal(okJson.config.maxItems, 10);

    const badRes = await putHorizonConfig(
      new Request("http://localhost:3000/api/horizon/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...cfg, sources: [] }),
      })
    );
    assert.equal(badRes.status, 400);
  });

  it("POST /api/horizon/recommend returns verified candidates and rejects blank interests", async () => {
    const client = makeClient();
    const badRes = await handleRecommendPost(
      new Request("http://localhost:3000/api/horizon/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interests: "   " }),
      }),
      client
    );
    assert.equal(badRes.status, 400);

    const okRes = await handleRecommendPost(
      new Request("http://localhost:3000/api/horizon/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interests: "Crypto DeFi" }),
      }),
      client
    );
    assert.equal(okRes.status, 200);
    const json = await okRes.json();
    assert.equal(json.sources.length, 1);
    assert.equal(json.sources[0].reachable, true);
  });

  it("POST /api/horizon/check-sources surfaces per-source reachability diagnostics", async () => {
    const client = makeClient();
    const res = await handleCheckSourcesPost(
      new Request("http://localhost:3000/api/horizon/check-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      client
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.ok(json.results.some((r: { ok: boolean }) => r.ok));
    assert.ok(json.results.some((r: { ok: boolean; error?: string }) => !r.ok && r.error === "timeout"));
  });
});
