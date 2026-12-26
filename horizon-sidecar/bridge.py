from __future__ import annotations

import asyncio
import copy
import json
import logging
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable
from urllib.parse import quote_plus

logger = logging.getLogger("horizon-bridge")

APP_ROOT = Path(os.environ.get("HORIZON_APP_ROOT", "/app"))
DEFAULT_DATA_DIR = Path(os.environ.get("HORIZON_DATA_DIR", "/app/data"))
_RUN_LOCK = asyncio.Lock()

PROFILE_ZH_NAMES = {
    "tech-news": "科技新闻",
    "tech-blog": "工程深读",
    "crypto": "Crypto / Web3",
    "finance-news": "财经与投资",
}

BLOCK_ZH_TITLES = {
    "summary": "核心摘要",
    "background": "背景与前情",
    "impact": "影响与应对",
    "community_discussion": "社区讨论",
    "problem": "核心问题",
    "solution": "方案拆解",
    "takeaways": "可迁移经验",
}


def _horizon_version() -> str:
    try:
        from src import __version__  # type: ignore

        return str(__version__)
    except Exception:
        return "2.0.0"


def handle_health() -> dict[str, Any]:
    return {"ok": True, "version": _horizon_version()}


def _build_stage_config(
    base_cfg: dict[str, Any],
    model: str,
    extra_body: dict[str, Any] | None,
) -> dict[str, Any]:
    cfg = copy.deepcopy(base_cfg)
    ai = dict(cfg.get("ai") or {})
    ai["model"] = model
    ai["api_key_env"] = "HORIZON_RUNTIME_API_KEY"
    ai["languages"] = ["zh"]
    if extra_body:
        ai["extra_body"] = dict(extra_body)
    else:
        ai.pop("extra_body", None)
    cfg["ai"] = ai
    return cfg


def _serialize_fetch_report(report: Any) -> dict[str, Any]:
    sources: list[dict[str, Any]] = []
    for outcome in getattr(report, "outcomes", []):
        failures: list[str] = []
        if getattr(outcome, "error", None):
            failures.append(str(outcome.error))
        for label, reason in (getattr(outcome, "failures", None) or {}).items():
            failures.append(f"{label}: {reason}")
        sources.append(
            {
                "source": str(outcome.source_name),
                "status": str(outcome.status),
                "count": len(getattr(outcome, "items", []) or []),
                "failures": failures,
            }
        )
    return {"status": str(getattr(report, "status", "success")), "sources": sources}


def _item_source_label(item: Any) -> str:
    meta = getattr(item, "metadata", None) or {}
    if meta.get("subreddit"):
        return f"r/{meta['subreddit']}"
    if meta.get("feed_name"):
        return str(meta["feed_name"])
    if meta.get("channel"):
        return f"@{meta['channel']}"
    src = getattr(item, "source_type", None)
    val = src.value if hasattr(src, "value") else str(src or "")
    return "Hacker News" if val == "hackernews" else val


def _serialize_enriched_item(item: Any) -> dict[str, Any]:
    proc = getattr(item, "processing", None)
    cls = getattr(proc, "classification", None) if proc else None
    analysis = getattr(proc, "analysis", None) if proc else None
    artifacts = getattr(proc, "artifacts", None) or {}
    artifact = artifacts.get("zh") or next(iter(artifacts.values()), None)

    profile_id = getattr(cls, "profile", None) or (
        item.profile if isinstance(getattr(item, "profile", None), str) else "tech-news"
    )
    meta = getattr(item, "metadata", None) or {}
    url_str = str(getattr(item, "url", ""))
    discussion_url = str(meta.get("discussion_url") or meta.get("msg_url") or url_str)

    blocks = []
    summary_zh = ""
    if artifact and getattr(artifact, "blocks", None):
        for blk in artifact.blocks:
            content = str(getattr(blk, "content", "")).strip()
            if not content:
                continue
            is_primary = bool(getattr(blk, "primary", False))
            if is_primary and not summary_zh:
                summary_zh = content
            blk_id = str(getattr(blk, "id", "section"))
            blk_title = str(getattr(blk, "title", "")).strip() or BLOCK_ZH_TITLES.get(
                blk_id, blk_id
            )
            blocks.append(
                {
                    "id": blk_id,
                    "title": blk_title,
                    "content": content,
                    "primary": is_primary,
                }
            )
    if not summary_zh and analysis and getattr(analysis, "summary", None):
        summary_zh = str(analysis.summary).strip()

    references = []
    if artifact and getattr(artifact, "sources", None):
        for ref in artifact.sources:
            ref_url = str(getattr(ref, "url", "")).strip()
            if ref_url:
                references.append(
                    {
                        "title": str(getattr(ref, "title", ref_url)).strip() or ref_url,
                        "url": ref_url,
                    }
                )

    published_at = getattr(item, "published_at", None)
    published_iso = (
        published_at.astimezone(timezone.utc).isoformat()
        if isinstance(published_at, datetime)
        else datetime.now(timezone.utc).isoformat()
    )
    src = getattr(item, "source_type", None)
    src_val = src.value if hasattr(src, "value") else str(src or "rss")

    return {
        "itemId": str(getattr(item, "id", "")),
        "profileId": profile_id,
        "profileNameZh": PROFILE_ZH_NAMES.get(profile_id, profile_id),
        "category": str(meta.get("category") or profile_id),
        "sourceType": src_val,
        "sourceLabel": _item_source_label(item),
        "titleZh": str(getattr(artifact, "title", None) or getattr(item, "title", "")).strip(),
        "titleOrig": str(getattr(item, "title", "")).strip(),
        "url": url_str,
        "discussionUrl": discussion_url,
        "author": str(getattr(item, "author", "") or ""),
        "publishedAt": published_iso,
        "score": float(getattr(analysis, "score", 0.0) or 0.0),
        "scoreReason": str(getattr(analysis, "reason", "") or ""),
        "summaryZh": summary_zh,
        "blocks": blocks,
        "references": references,
        "tags": list(getattr(analysis, "tags", None) or []),
    }


def _serialize_raw_item(item: Any) -> dict[str, Any]:
    meta = getattr(item, "metadata", None) or {}
    src = getattr(item, "source_type", None)
    src_val = src.value if hasattr(src, "value") else str(src or "rss")
    url_str = str(getattr(item, "url", ""))
    discussion_url = str(meta.get("discussion_url") or meta.get("msg_url") or url_str)
    published_at = getattr(item, "published_at", None)
    published_iso = (
        published_at.astimezone(timezone.utc).isoformat()
        if isinstance(published_at, datetime)
        else datetime.now(timezone.utc).isoformat()
    )
    score = meta.get("score") or meta.get("favorite_count") or 0
    comments_count = meta.get("descendants") or meta.get("num_comments") or len(getattr(item, "comments", []) or [])
    return {
        "id": str(getattr(item, "id", "")),
        "sourceType": src_val,
        "title": str(getattr(item, "title", "")).strip(),
        "url": url_str,
        "discussionUrl": discussion_url,
        "author": str(getattr(item, "author", "") or ""),
        "sourceLabel": _item_source_label(item),
        "score": int(score) if isinstance(score, (int, float)) else 0,
        "commentsCount": int(comments_count) if isinstance(comments_count, (int, float)) else 0,
        "publishedAt": published_iso,
    }


class _DisabledWebSearchTool:
    name = "web_search"

    @staticmethod
    def validate_arguments(arguments: dict[str, Any]) -> None:
        query = arguments.get("query")
        if not isinstance(query, str) or not query.strip():
            raise ValueError("web_search requires a non-empty query")

    async def execute(self, _arguments: dict[str, Any]) -> list[dict[str, str]]:
        return []


async def _run_horizon_pipeline(
    work_dir: Path,
    analysis_cfg_dict: dict[str, Any],
    enrichment_cfg_dict: dict[str, Any],
    enable_web_search: bool,
) -> dict[str, Any]:
    from src.ai.client import create_ai_client  # type: ignore
    from src.ai.enricher import ContentEnricher  # type: ignore
    from src.ai.summarizer import DailySummarizer  # type: ignore
    from src.ai.tokens import get_usage_snapshot, reset_usage  # type: ignore
    from src.models import Config  # type: ignore
    from src.orchestrator import HorizonOrchestrator  # type: ignore
    from src.processing.tools import ToolRegistry  # type: ignore
    from src.services.publisher import localized_items  # type: ignore
    from src.storage.manager import StorageManager  # type: ignore

    reset_usage()
    analysis_config = Config.model_validate(analysis_cfg_dict)
    enrichment_config = Config.model_validate(enrichment_cfg_dict)

    storage = StorageManager(data_dir=str(work_dir))
    orchestrator = HorizonOrchestrator(analysis_config, storage, base_dir=APP_ROOT)

    hours = analysis_config.collection.time_window_hours
    since = orchestrator._determine_time_window(hours)
    report, merged_items = await orchestrator.collect_for_digest(since)

    digest_date = datetime.now().strftime("%Y-%m-%d")
    run_id = f"hz-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}"

    if report.status == "failure" and not merged_items:
        raise RuntimeError(report.failure_message())

    enriched_list: list[Any] = []
    if merged_items:
        analyzed = await orchestrator.analyze_items(merged_items)
        selected = await orchestrator.select_digest_items(analyzed)

        if selected.items:
            enrich_client = create_ai_client(enrichment_config.ai)
            tools = ToolRegistry(storage.summaries_dir)
            if not enable_web_search:
                tools._tools["web_search"] = _DisabledWebSearchTool()  # type: ignore[assignment]
            enricher = ContentEnricher(
                enrich_client,
                orchestrator.profiles,
                ["zh"],
                console=orchestrator.console,
                tools=tools,
                concurrency=enrichment_config.ai.enrichment_concurrency,
            )
            await enricher.enrich_batch(selected.items)
            enriched_list = localized_items(selected.items, "zh")

            # Save markdown digest into summaries/ so Horizon's history_search can reference prior days
            summarizer = DailySummarizer(
                profile_names=orchestrator.profiles.names,
                profile_order=orchestrator.profiles.digest_order(enrichment_config.digest),
            )
            md = await summarizer.generate_summary(
                enriched_list, digest_date, report.total_fetched, language="zh"
            )
            storage.save_daily_summary(digest_date, md, language="zh")

    snap = get_usage_snapshot()
    return {
        "runId": run_id,
        "digestDate": digest_date,
        "totalFetched": report.total_fetched,
        "selectedCount": len(enriched_list),
        "tokenUsage": {
            "inputTokens": snap.total_input_tokens,
            "outputTokens": snap.total_output_tokens,
            "totalTokens": snap.total_tokens,
        },
        "fetchReport": _serialize_fetch_report(report),
        "enrichedItems": [_serialize_enriched_item(i) for i in enriched_list],
        "rawItems": [_serialize_raw_item(i) for i in merged_items[:80]],
    }


async def handle_run(
    payload: dict[str, Any],
    *,
    data_dir: str | Path = DEFAULT_DATA_DIR,
    runner: Callable[..., Awaitable[dict[str, Any]]] | None = None,
) -> dict[str, Any]:
    creds = payload.get("runtimeCredentials") or {}
    api_key = str(creds.get("apiKey") or "").strip()
    if not api_key:
        raise ValueError("Missing runtimeCredentials.apiKey")

    base_cfg = payload.get("horizonConfig") or {}
    analysis_model = str(
        payload.get("analysisModel") or (base_cfg.get("ai") or {}).get("model") or ""
    ).strip()
    enrichment_model = str(payload.get("enrichmentModel") or analysis_model).strip()
    analysis_cfg = _build_stage_config(
        base_cfg, analysis_model, payload.get("analysisExtraBody")
    )
    enrichment_cfg = _build_stage_config(
        base_cfg, enrichment_model, payload.get("enrichmentExtraBody")
    )
    enable_web_search = bool(payload.get("enableWebSearch", True))
    exec_fn = runner or _run_horizon_pipeline

    work_dir = Path(data_dir)
    work_dir.mkdir(parents=True, exist_ok=True)

    async with _RUN_LOCK:
        prev_key = os.environ.get("HORIZON_RUNTIME_API_KEY")
        os.environ["HORIZON_RUNTIME_API_KEY"] = api_key
        try:
            result = await exec_fn(work_dir, analysis_cfg, enrichment_cfg, enable_web_search)
        finally:
            if prev_key is None:
                os.environ.pop("HORIZON_RUNTIME_API_KEY", None)
            else:
                os.environ["HORIZON_RUNTIME_API_KEY"] = prev_key

    result["modelMode"] = str(payload.get("modelMode") or "hybrid")
    result["modelLabel"] = str(payload.get("modelLabel") or analysis_model)
    return result


async def _probe_source_live(source: dict[str, Any]) -> dict[str, Any]:
    import feedparser  # type: ignore
    import httpx  # type: ignore

    src_type = str(source.get("type") or "")
    cfg = source.get("config") or {}
    headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    }

    async with httpx.AsyncClient(timeout=12.0, follow_redirects=True, headers=headers) as client:
        if src_type == "hackernews":
            r = await client.get("https://hacker-news.firebaseio.com/v0/topstories.json")
            r.raise_for_status()
            ids = r.json()
            return {"ok": isinstance(ids, list) and len(ids) > 0, "statusCode": r.status_code, "itemCount": len(ids)}

        if src_type == "reddit":
            sub = str(cfg.get("subreddit") or "").replace("r/", "").strip()
            if not sub:
                return {"ok": False, "error": "缺少 subreddit 名称"}
            # Follow Horizon's preference: old.reddit.com HTML first, JSON fallback
            for url, mode in (
                (f"https://old.reddit.com/r/{sub}/hot/", "html"),
                (f"https://www.reddit.com/r/{sub}/hot.json?limit=5", "json"),
            ):
                try:
                    r = await client.get(url)
                    if r.status_code != 200:
                        last_err = f"HTTP {r.status_code}"
                        continue
                    if mode == "html":
                        count = len(re.findall(r'data-fullname="t3_', r.text))
                        if count > 0:
                            return {"ok": True, "statusCode": 200, "itemCount": count}
                        last_err = "页面结构未解析出帖子"
                    else:
                        children = (r.json().get("data") or {}).get("children") or []
                        if len(children) > 0:
                            return {"ok": True, "statusCode": 200, "itemCount": len(children)}
                        last_err = "JSON 无帖子"
                except Exception as exc:
                    last_err = str(exc)
            return {"ok": False, "error": last_err}

        if src_type == "rss":
            url = str(cfg.get("url") or "").strip()
            if not url:
                return {"ok": False, "error": "缺少 RSS URL"}
            r = await client.get(url, headers={"User-Agent": "Horizon/2.0 (+https://github.com/Thysrael/Horizon)"})
            if r.status_code >= 400:
                return {"ok": False, "statusCode": r.status_code, "error": f"HTTP {r.status_code}"}
            parsed = feedparser.parse(r.text)
            count = len(parsed.entries or [])
            if count == 0:
                return {"ok": False, "statusCode": r.status_code, "error": "未解析出 RSS 条目"}
            return {"ok": True, "statusCode": r.status_code, "itemCount": count}

        if src_type == "telegram":
            ch = str(cfg.get("channel") or "").lstrip("@").strip()
            if not ch:
                return {"ok": False, "error": "缺少 Telegram 频道名"}
            last_err = "Telegram 访问失败"
            for base in ("https://telegram.me/s", "https://t.me/s"):
                try:
                    r = await client.get(f"{base}/{ch}")
                    if r.status_code >= 400:
                        last_err = f"HTTP {r.status_code}"
                        continue
                    count = len(re.findall(r"tgme_widget_message_text", r.text))
                    if count > 0:
                        return {"ok": True, "statusCode": 200, "itemCount": count}
                    last_err = "频道不可公开预览或无消息"
                except Exception as exc:
                    last_err = str(exc)
            return {"ok": False, "error": last_err}

        if src_type == "google_news":
            q = str(cfg.get("query") or "").strip()
            if not q:
                return {"ok": False, "error": "缺少搜索关键词"}
            r = await client.get(f"https://news.google.com/rss/search?q={quote_plus(q)}&hl=en-US&gl=US&ceid=US:en")
            if r.status_code >= 400:
                return {"ok": False, "statusCode": r.status_code, "error": f"HTTP {r.status_code}"}
            parsed = feedparser.parse(r.text)
            return {"ok": len(parsed.entries or []) > 0, "statusCode": r.status_code, "itemCount": len(parsed.entries or [])}

    return {"ok": False, "error": f"不支持的源类型: {src_type}"}


async def handle_check_sources(
    sources: list[dict[str, Any]],
    *,
    probe_fn: Callable[[dict[str, Any]], Awaitable[dict[str, Any]]] | None = None,
) -> list[dict[str, Any]]:
    probe = probe_fn or _probe_source_live
    sem = asyncio.Semaphore(6)

    async def _check_one(src: dict[str, Any]) -> dict[str, Any]:
        started = time.monotonic()
        async with sem:
            try:
                res = await asyncio.wait_for(probe(src), timeout=15.0)
                return {
                    "id": str(src.get("id") or ""),
                    "label": str(src.get("label") or ""),
                    "type": str(src.get("type") or ""),
                    "ok": bool(res.get("ok")),
                    "statusCode": res.get("statusCode"),
                    "itemCount": res.get("itemCount"),
                    "latencyMs": int((time.monotonic() - started) * 1000),
                    "error": res.get("error"),
                }
            except Exception as exc:
                return {
                    "id": str(src.get("id") or ""),
                    "label": str(src.get("label") or ""),
                    "type": str(src.get("type") or ""),
                    "ok": False,
                    "latencyMs": int((time.monotonic() - started) * 1000),
                    "error": str(exc),
                }

    return list(await asyncio.gather(*(_check_one(s) for s in sources)))


def _infer_profile_and_category(interests: str, raw_type: str, desc: str) -> tuple[str, str]:
    text = f"{interests} {desc}".lower()
    if any(k in text for k in ("crypto", "web3", "defi", "bitcoin", "btc", "eth", "solana", "币", "链上", "加密")):
        return "crypto", "crypto"
    if any(k in text for k in ("finance", "stock", "invest", "macro", "投资", "美股", "财经", "量化", "股票")):
        return "finance-news", "finance"
    if any(k in text for k in ("blog", "deep dive", "engineering", "compiler", "kernel")):
        return "tech-blog", "ai-cs"
    return "tech-news", "ai-cs"


def _default_preset_match(interests: str) -> list[dict[str, Any]]:
    try:
        from src.setup.presets import load_presets, match_sources  # type: ignore

        presets = load_presets(str(APP_ROOT / "data" / "presets.json"), prefer_api=True)
        matched = match_sources(interests, presets, threshold=0.12)
        return [src for src, _score in matched[:6]]
    except Exception as exc:
        logger.warning("Preset matching failed: %s", exc)
        return []


async def _default_ai_recommend(
    interests: str,
    existing_sources: list[dict[str, Any]],
    creds: dict[str, Any],
) -> list[dict[str, Any]]:
    from src.models import AIConfig  # type: ignore
    from src.setup.ai_recommend import get_ai_recommendations  # type: ignore

    ai_cfg = AIConfig(
        provider="openai",
        model=str(creds.get("model") or "deepseek-flash"),
        base_url=str(creds.get("baseUrl") or "").rstrip("/") or None,
        api_key_env="HORIZON_RUNTIME_API_KEY",
        temperature=0.3,
        max_tokens=2048,
    )
    return await get_ai_recommendations(ai_cfg, interests, existing_sources)


def _normalize_recommended_source(
    raw: dict[str, Any],
    interests: str,
    origin: str,
) -> dict[str, Any] | None:
    raw_type = str(raw.get("type") or "")
    cfg = dict(raw.get("config") or {})
    desc = str(raw.get("description_zh") or raw.get("description") or "").strip()
    profile, category = _infer_profile_and_category(interests, raw_type, desc)

    if raw_type == "reddit_subreddit" or raw_type == "reddit":
        sub = str(cfg.get("subreddit") or "").replace("r/", "").strip()
        if not sub:
            return None
        return {
            "id": f"rec:reddit:{sub.lower()}",
            "type": "reddit",
            "label": f"r/{sub}",
            "description": desc or f"Reddit r/{sub}",
            "origin": origin,
            "profile": profile,
            "category": category,
            "config": {
                "subreddit": sub,
                "sort": str(cfg.get("sort") or "hot"),
                "time_filter": "day",
                "fetch_limit": 12,
                "min_score": int(cfg.get("min_score") or 20),
            },
        }
    if raw_type == "rss":
        url = str(cfg.get("url") or "").strip()
        if not url.startswith(("http://", "https://")):
            return None
        name = str(cfg.get("name") or url.split("/")[2])
        return {
            "id": f"rec:rss:{re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')[:40]}",
            "type": "rss",
            "label": name,
            "description": desc or name,
            "origin": origin,
            "profile": profile,
            "category": category,
            "config": {"name": name, "url": url},
        }
    if raw_type == "telegram":
        ch = str(cfg.get("channel") or "").lstrip("@").strip()
        if not ch:
            return None
        return {
            "id": f"rec:tg:{ch.lower()}",
            "type": "telegram",
            "label": f"@{ch} (TG)",
            "description": desc or f"Telegram 公开频道 @{ch}",
            "origin": origin,
            "profile": profile,
            "category": category,
            "config": {"channel": ch, "fetch_limit": 15},
        }
    return None


async def handle_recommend(
    payload: dict[str, Any],
    *,
    preset_fn: Callable[[str], list[dict[str, Any]]] | None = None,
    ai_fn: Callable[[str, list[dict[str, Any]], dict[str, Any]], Awaitable[list[dict[str, Any]]]] | None = None,
    probe_fn: Callable[[dict[str, Any]], Awaitable[dict[str, Any]]] | None = None,
) -> dict[str, Any]:
    interests = str(payload.get("interests") or "").strip()
    existing = list(payload.get("existingSources") or [])
    creds = payload.get("runtimeCredentials") or {}
    api_key = str(creds.get("apiKey") or "").strip()

    preset_raw = (preset_fn or _default_preset_match)(interests)
    ai_raw: list[dict[str, Any]] = []

    if api_key:
        async with _RUN_LOCK:
            prev_key = os.environ.get("HORIZON_RUNTIME_API_KEY")
            os.environ["HORIZON_RUNTIME_API_KEY"] = api_key
            try:
                ai_raw = await (ai_fn or _default_ai_recommend)(interests, existing, creds)
            finally:
                if prev_key is None:
                    os.environ.pop("HORIZON_RUNTIME_API_KEY", None)
                else:
                    os.environ["HORIZON_RUNTIME_API_KEY"] = prev_key

    existing_urls = {
        str((s.get("config") or {}).get("url") or "").rstrip("/").lower()
        for s in existing
        if s.get("type") == "rss"
    }
    existing_subs = {
        str((s.get("config") or {}).get("subreddit") or "").lower()
        for s in existing
        if s.get("type") == "reddit"
    }

    candidates: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for origin, batch in (("preset", preset_raw), ("ai", ai_raw)):
        for raw in batch:
            norm = _normalize_recommended_source(raw, interests, origin)
            if not norm or norm["id"] in seen_ids:
                continue
            if norm["type"] == "rss" and str(norm["config"].get("url", "")).rstrip("/").lower() in existing_urls:
                continue
            if norm["type"] == "reddit" and str(norm["config"].get("subreddit", "")).lower() in existing_subs:
                continue
            seen_ids.add(norm["id"])
            candidates.append(norm)

    # Always include a ready-to-use Google News keyword feed for any free-form interest
    profile, category = _infer_profile_and_category(interests, "google_news", interests)
    candidates.append(
        {
            "id": f"rec:gnews:{re.sub(r'[^a-z0-9]+', '-', interests.lower()).strip('-')[:30] or 'topic'}",
            "type": "google_news",
            "label": f"Google News: {interests[:36]}",
            "description": f"按关键词「{interests}」实时聚合全球新闻 RSS",
            "origin": "search",
            "profile": profile,
            "category": category,
            "config": {"query": interests, "language": "en", "country": "US"},
        }
    )

    checks = await handle_check_sources(candidates, probe_fn=probe_fn)
    check_by_id = {c["id"]: c for c in checks}

    enriched_candidates = []
    for cand in candidates:
        chk = check_by_id.get(cand["id"], {})
        ok = bool(chk.get("ok"))
        if ok:
            cnt = chk.get("itemCount")
            note = f"可用 · 探测到 {cnt} 条" if cnt else f"可用 · HTTP {chk.get('statusCode', 200)}"
        else:
            note = f"暂不可达：{chk.get('error') or '连接失败'}"
        enriched_candidates.append({**cand, "reachable": ok, "checkNote": note})

    enriched_candidates.sort(key=lambda x: (0 if x["reachable"] else 1, 0 if x["origin"] == "preset" else 1))
    return {"sources": enriched_candidates}


def create_app():
    from starlette.applications import Starlette  # type: ignore
    from starlette.requests import Request  # type: ignore
    from starlette.responses import JSONResponse  # type: ignore
    from starlette.routing import Route  # type: ignore

    async def ep_health(_req: Request):
        return JSONResponse(handle_health())

    async def ep_run(req: Request):
        try:
            body = await req.json()
            res = await handle_run(body)
            return JSONResponse(res)
        except Exception as exc:
            logger.exception("Horizon run failed")
            return JSONResponse({"error": str(exc)}, status_code=500)

    async def ep_recommend(req: Request):
        try:
            body = await req.json()
            res = await handle_recommend(body)
            return JSONResponse(res)
        except Exception as exc:
            logger.exception("Horizon recommend failed")
            return JSONResponse({"error": str(exc)}, status_code=500)

    async def ep_check_sources(req: Request):
        try:
            body = await req.json()
            results = await handle_check_sources(body.get("sources") or [])
            return JSONResponse({"results": results})
        except Exception as exc:
            logger.exception("Horizon check-sources failed")
            return JSONResponse({"error": str(exc)}, status_code=500)

    return Starlette(
        routes=[
            Route("/health", ep_health, methods=["GET"]),
            Route("/run", ep_run, methods=["POST"]),
            Route("/recommend", ep_recommend, methods=["POST"]),
            Route("/check-sources", ep_check_sources, methods=["POST"]),
        ]
    )


try:
    app = create_app()
except ImportError:
    app = None
