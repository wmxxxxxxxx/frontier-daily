import { describe, it, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-horizon-cfg-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

import {
  getDefaultHorizonConfig,
  getHorizonConfig,
  saveHorizonConfig,
  buildSidecarRunPayload,
  HORIZON_DOMAIN_PRESETS,
} from "../src/lib/horizon/config";
import type { EffectiveSettings } from "../src/lib/llm/config";

function makeLlmSettings(overrides: Partial<EffectiveSettings> = {}): EffectiveSettings {
  return {
    provider: "deepseek",
    baseUrl: "https://api.deepseek.com/v1",
    apiKey: "sk-secret-test-key-9999",
    fastModel: "deepseek-flash",
    smartModel: "deepseek-v4-pro",
    fastEffort: "none",
    smartEffort: "max",
    syncCron: "30 7 * * *",
    skipCommunityTop5Summary: false,
    hideCuratedGithubLists: true,
    githubToken: "",
    openalexApiKey: "",
    artificialAnalysisApiKey: "",
    linuxdoApiKey: "",
    linuxdoApiUsername: "",
    linuxdoFeedUrl: "",
    linuxdoBaseUrl: "https://linux.do",
    ...overrides,
  };
}

describe("Seam 1: Horizon config & model resolver", () => {
  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    const dbGlobal = globalThis as { __frontierSqlite?: { close: () => void }; __frontierDb?: unknown };
    if (dbGlobal.__frontierSqlite) {
      dbGlobal.__frontierSqlite.close();
      delete dbGlobal.__frontierSqlite;
      delete dbGlobal.__frontierDb;
    }
    const dbFile = process.env.DATABASE_PATH!;
    if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
  });

  it("enables AI/CS and Crypto domain presets by default with active sources", () => {
    const cfg = getDefaultHorizonConfig();
    assert.deepEqual(cfg.enabledDomains, ["ai-cs", "crypto"]);
    const enabledSources = cfg.sources.filter((s) => s.enabled);
    assert.ok(enabledSources.some((s) => s.domainId === "ai-cs" && s.type === "hackernews"));
    assert.ok(enabledSources.some((s) => s.domainId === "ai-cs" && s.type === "rss"));
    assert.ok(enabledSources.some((s) => s.domainId === "crypto" && s.profile === "crypto"));
    assert.ok(enabledSources.some((s) => s.domainId === "crypto" && s.type === "telegram"));
    assert.ok(HORIZON_DOMAIN_PRESETS.some((p) => p.id === "finance"));
  });

  it("persists validated config and rejects out-of-range thresholds", () => {
    const base = getDefaultHorizonConfig();
    const saved = saveHorizonConfig({
      ...base,
      modelMode: "smart",
      threshold: 7.5,
      maxItems: 15,
    });
    assert.equal(saved.modelMode, "smart");
    assert.equal(saved.threshold, 7.5);

    const reloaded = getHorizonConfig();
    assert.equal(reloaded.modelMode, "smart");
    assert.equal(reloaded.maxItems, 15);

    assert.throws(
      () => saveHorizonConfig({ ...base, threshold: 12 }),
      /threshold|小于|10|invalid/i
    );
  });

  it("resolves fast, smart, and hybrid model modes and never embeds raw API keys in Horizon config JSON", () => {
    const llm = makeLlmSettings();
    const base = getDefaultHorizonConfig();

    const fastPayload = buildSidecarRunPayload({ ...base, modelMode: "fast", effortMode: "off" }, llm);
    assert.equal(fastPayload.analysisModel, "deepseek-flash");
    assert.equal(fastPayload.enrichmentModel, "deepseek-flash");
    assert.equal(fastPayload.modelLabel, "deepseek-flash");
    assert.equal(fastPayload.analysisExtraBody.reasoning_effort, "none");

    const smartPayload = buildSidecarRunPayload({ ...base, modelMode: "smart", effortMode: "inherit" }, llm);
    assert.equal(smartPayload.analysisModel, "deepseek-v4-pro");
    assert.equal(smartPayload.enrichmentModel, "deepseek-v4-pro");
    assert.equal(smartPayload.modelLabel, "deepseek-v4-pro");
    assert.equal(smartPayload.enrichmentExtraBody.reasoning_effort, "max");

    const hybridPayload = buildSidecarRunPayload({ ...base, modelMode: "hybrid", effortMode: "off" }, llm);
    assert.equal(hybridPayload.analysisModel, "deepseek-flash");
    assert.equal(hybridPayload.enrichmentModel, "deepseek-v4-pro");
    assert.equal(hybridPayload.modelLabel, "deepseek-flash → deepseek-v4-pro");

    // Critical security contract: Horizon config JSON uses env-var reference, never raw key
    const serializedConfig = JSON.stringify(hybridPayload.horizonConfig);
    assert.ok(!serializedConfig.includes("sk-secret-test-key-9999"));
    assert.equal(hybridPayload.horizonConfig.ai.api_key_env, "HORIZON_RUNTIME_API_KEY");
    assert.deepEqual(hybridPayload.horizonConfig.ai.languages, ["zh"]);
    assert.equal(hybridPayload.runtimeCredentials.apiKey, "sk-secret-test-key-9999");
  });

  it("compiles enabled sources into Horizon native config structure with per-domain quotas", () => {
    const llm = makeLlmSettings();
    const cfg = getDefaultHorizonConfig();
    const payload = buildSidecarRunPayload(cfg, llm);
    const sources = payload.horizonConfig.sources;

    assert.equal(sources.hackernews?.enabled, true);
    assert.equal(sources.telegram?.enabled, true);
    assert.ok((sources.rss?.length ?? 0) >= 10);
    assert.equal(payload.horizonConfig.digest.max_items, cfg.maxItems);
    assert.equal(payload.horizonConfig.processing.profile_settings.crypto.threshold, cfg.threshold);
  });
});
