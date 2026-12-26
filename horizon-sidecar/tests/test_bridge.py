import asyncio
import json
import os
import tempfile
import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import bridge


class TestHorizonBridge(unittest.TestCase):
    def test_hybrid_mode_switches_models_and_never_leaks_api_key_to_disk_or_env(self):
        captured = {}

        async def fake_runner(work_dir, analysis_cfg, enrichment_cfg, enable_web_search):
            captured["analysis_model"] = analysis_cfg["ai"]["model"]
            captured["enrichment_model"] = enrichment_cfg["ai"]["model"]
            captured["env_key_during_run"] = os.environ.get("HORIZON_RUNTIME_API_KEY")
            captured["enable_web_search"] = enable_web_search
            # Verify no raw secret was written into any file under work_dir
            for p in Path(work_dir).rglob("*"):
                if p.is_file():
                    self.assertNotIn("sk-ephemeral-secret", p.read_text(encoding="utf-8", errors="ignore"))
            return {
                "runId": "run-hybrid-1",
                "digestDate": "2026-12-26",
                "totalFetched": 15,
                "selectedCount": 1,
                "tokenUsage": {"inputTokens": 3000, "outputTokens": 900, "totalTokens": 3900},
                "fetchReport": {
                    "status": "partial_failure",
                    "sources": [
                        {"source": "hackernews", "status": "success", "count": 15, "failures": []},
                        {"source": "telegram", "status": "failure", "count": 0, "failures": ["wublockchainenglish: timeout"]},
                    ],
                },
                "enrichedItems": [],
                "rawItems": [],
            }

        payload = {
            "modelMode": "hybrid",
            "modelLabel": "deepseek-flash → deepseek-v4-pro",
            "analysisModel": "deepseek-flash",
            "enrichmentModel": "deepseek-v4-pro",
            "analysisExtraBody": {"reasoning_effort": "none"},
            "enrichmentExtraBody": {"reasoning_effort": "none"},
            "enableWebSearch": False,
            "runtimeCredentials": {
                "provider": "deepseek",
                "baseUrl": "https://api.deepseek.com/v1",
                "apiKey": "sk-ephemeral-secret",
            },
            "horizonConfig": {
                "ai": {
                    "provider": "openai",
                    "model": "deepseek-flash",
                    "base_url": "https://api.deepseek.com/v1",
                    "api_key_env": "HORIZON_RUNTIME_API_KEY",
                    "languages": ["zh"],
                },
                "sources": {"hackernews": {"enabled": True}},
            },
        }

        with tempfile.TemporaryDirectory() as tmp:
            os.environ.pop("HORIZON_RUNTIME_API_KEY", None)
            res = asyncio.run(bridge.handle_run(payload, data_dir=tmp, runner=fake_runner))

        self.assertEqual(captured["analysis_model"], "deepseek-flash")
        self.assertEqual(captured["enrichment_model"], "deepseek-v4-pro")
        self.assertEqual(captured["env_key_during_run"], "sk-ephemeral-secret")
        self.assertEqual(captured["enable_web_search"], False)
        # Key must be scrubbed after run finishes
        self.assertIsNone(os.environ.get("HORIZON_RUNTIME_API_KEY"))
        self.assertEqual(res["modelLabel"], "deepseek-flash → deepseek-v4-pro")
        self.assertEqual(res["fetchReport"]["status"], "partial_failure")

    def test_api_key_is_cleaned_up_even_when_runner_raises(self):
        async def boom_runner(*_args, **_kwargs):
            self.assertEqual(os.environ.get("HORIZON_RUNTIME_API_KEY"), "sk-crash-key")
            raise RuntimeError("upstream failed")

        payload = {
            "modelMode": "fast",
            "modelLabel": "deepseek-flash",
            "analysisModel": "deepseek-flash",
            "enrichmentModel": "deepseek-flash",
            "runtimeCredentials": {"apiKey": "sk-crash-key", "baseUrl": "https://api.deepseek.com/v1"},
            "horizonConfig": {"ai": {"provider": "openai", "model": "deepseek-flash", "api_key_env": "HORIZON_RUNTIME_API_KEY"}, "sources": {}},
        }
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(RuntimeError):
                asyncio.run(bridge.handle_run(payload, data_dir=tmp, runner=boom_runner))
        self.assertIsNone(os.environ.get("HORIZON_RUNTIME_API_KEY"))

    def test_check_sources_isolates_single_source_timeout_and_preserves_healthy_results(self):
        async def fake_probe(source):
            if source["id"] == "bad-rss":
                raise TimeoutError("read timed out")
            return {"ok": True, "statusCode": 200, "itemCount": 14}

        sources = [
            {"id": "ok-rss", "type": "rss", "label": "CoinDesk", "config": {"url": "https://coindesk.com/rss"}},
            {"id": "bad-rss", "type": "rss", "label": "Dead Feed", "config": {"url": "https://dead.example/rss"}},
        ]
        results = asyncio.run(bridge.handle_check_sources(sources, probe_fn=fake_probe))
        by_id = {r["id"]: r for r in results}
        self.assertTrue(by_id["ok-rss"]["ok"])
        self.assertEqual(by_id["ok-rss"]["itemCount"], 14)
        self.assertFalse(by_id["bad-rss"]["ok"])
        self.assertIn("timed out", by_id["bad-rss"]["error"])

    def test_recommend_merges_presets_ai_and_live_reachability_checks(self):
        async def fake_ai(interests, existing, creds):
            self.assertEqual(creds["apiKey"], "sk-rec-key")
            return [
                {
                    "type": "rss",
                    "description": "The Block crypto research",
                    "config": {"name": "The Block", "url": "https://www.theblock.co/rss.xml"},
                },
                {
                    "type": "rss",
                    "description": "Hallucinated dead feed",
                    "config": {"name": "Dead", "url": "https://404.example.invalid/feed"},
                },
            ]

        async def fake_probe(source):
            url = source.get("config", {}).get("url", "")
            if "404.example.invalid" in url:
                return {"ok": False, "statusCode": 404, "error": "HTTP 404"}
            return {"ok": True, "statusCode": 200, "itemCount": 8}

        res = asyncio.run(
            bridge.handle_recommend(
                {
                    "interests": "Crypto DeFi",
                    "existingSources": [],
                    "runtimeCredentials": {
                        "provider": "deepseek",
                        "baseUrl": "https://api.deepseek.com/v1",
                        "apiKey": "sk-rec-key",
                        "model": "deepseek-flash",
                    },
                },
                preset_fn=lambda _interests: [],
                ai_fn=fake_ai,
                probe_fn=fake_probe,
            )
        )
        # Reachable sources should be sorted first, unreachable still returned with reachable=False
        self.assertEqual(len(res["sources"]), 3)  # 2 AI + 1 auto Google News keyword option
        self.assertTrue(res["sources"][0]["reachable"])
        dead = [s for s in res["sources"] if "404.example.invalid" in str(s["config"])]
        self.assertEqual(len(dead), 1)
        self.assertFalse(dead[0]["reachable"])
        self.assertIsNone(os.environ.get("HORIZON_RUNTIME_API_KEY"))


if __name__ == "__main__":
    unittest.main()
