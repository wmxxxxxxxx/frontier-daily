import { z } from "zod";
import {
  getAllSettingRows,
  upsertSetting,
  type EffectiveSettings,
} from "@/lib/llm/config";
import type { ProviderId, ReasoningEffort } from "@/lib/llm/presets";

export type HorizonModelMode = "fast" | "smart" | "hybrid";
export type HorizonEffortMode = "off" | "inherit";
export type HorizonProfileId = "tech-news" | "tech-blog" | "finance-news" | "crypto";
export type HorizonSourceType =
  | "hackernews"
  | "reddit"
  | "rss"
  | "telegram"
  | "google_news";

export const HorizonSourceItemSchema = z.object({
  id: z.string().min(1).max(120),
  type: z.enum(["hackernews", "reddit", "rss", "telegram", "google_news"]),
  label: z.string().min(1).max(120),
  enabled: z.boolean(),
  profile: z.enum(["tech-news", "tech-blog", "finance-news", "crypto"]),
  category: z.string().min(1).max(60),
  domainId: z.string().max(40).optional(),
  config: z.record(z.string(), z.unknown()),
});

export type HorizonSourceItem = z.infer<typeof HorizonSourceItemSchema>;

export const HorizonUserConfigSchema = z.object({
  enabledDomains: z.array(z.string().min(1).max(40)),
  modelMode: z.enum(["fast", "smart", "hybrid"]).default("hybrid"),
  effortMode: z.enum(["off", "inherit"]).default("off"),
  timeWindowHours: z.number().int().min(6).max(72).default(24),
  threshold: z.number().min(0).max(10).default(6.8),
  maxItems: z.number().int().min(3).max(30).default(12),
  perDomainLimit: z.number().int().min(1).max(15).default(6),
  enableWebSearch: z.boolean().default(true),
  sources: z.array(HorizonSourceItemSchema).min(1),
});

export type HorizonUserConfig = z.infer<typeof HorizonUserConfigSchema>;

export interface HorizonDomainPreset {
  id: string;
  nameZh: string;
  descriptionZh: string;
  defaultEnabled: boolean;
  defaultProfile: HorizonProfileId;
  sources: HorizonSourceItem[];
}

export const HORIZON_PROFILE_META: Record<
  HorizonProfileId,
  { nameZh: string; badgeCls: string }
> = {
  "tech-news": {
    nameZh: "科技新闻",
    badgeCls: "bg-blue-500/10 text-blue-700 dark:text-blue-400",
  },
  "tech-blog": {
    nameZh: "工程深读",
    badgeCls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
  crypto: {
    nameZh: "Crypto / Web3",
    badgeCls: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  "finance-news": {
    nameZh: "财经与投资",
    badgeCls: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  },
};

export const HORIZON_DOMAIN_PRESETS: HorizonDomainPreset[] = [
  {
    id: "ai-cs",
    nameZh: "AI / 计算机",
    descriptionZh: "大模型、AI 工程、开源生态与前沿技术社区（全部实测直通）",
    defaultEnabled: true,
    defaultProfile: "tech-news",
    sources: [
      {
        id: "preset:hn",
        type: "hackernews",
        label: "Hacker News 热榜",
        enabled: true,
        profile: "tech-news",
        category: "ai-cs",
        domainId: "ai-cs",
        config: { fetch_top_stories: 25, min_score: 100 },
      },
      {
        id: "preset:rss:openai",
        type: "rss",
        label: "OpenAI News",
        enabled: true,
        profile: "tech-news",
        category: "ai-cs",
        domainId: "ai-cs",
        config: { name: "OpenAI News", url: "https://openai.com/news/rss.xml" },
      },
      {
        id: "preset:rss:huggingface",
        type: "rss",
        label: "Hugging Face Blog",
        enabled: true,
        profile: "tech-blog",
        category: "ai-cs",
        domainId: "ai-cs",
        config: { name: "Hugging Face Blog", url: "https://huggingface.co/blog/feed.xml" },
      },
      {
        id: "preset:rss:simonwillison",
        type: "rss",
        label: "Simon Willison",
        enabled: true,
        profile: "tech-news",
        category: "ai-cs",
        domainId: "ai-cs",
        config: { name: "Simon Willison", url: "https://simonwillison.net/atom/everything/" },
      },
      {
        id: "preset:rss:vllm",
        type: "rss",
        label: "vLLM Blog",
        enabled: true,
        profile: "tech-blog",
        category: "ai-cs",
        domainId: "ai-cs",
        config: { name: "vLLM Blog", url: "https://vllm.ai/blog/rss.xml", content_extractor: "trafilatura" },
      },
      {
        id: "preset:rss:semianalysis",
        type: "rss",
        label: "SemiAnalysis",
        enabled: true,
        profile: "tech-news",
        category: "ai-cs",
        domainId: "ai-cs",
        config: { name: "SemiAnalysis", url: "https://newsletter.semianalysis.com/feed" },
      },
      {
        id: "preset:rss:qbitai",
        type: "rss",
        label: "量子位",
        enabled: true,
        profile: "tech-news",
        category: "ai-cs",
        domainId: "ai-cs",
        config: { name: "量子位", url: "https://wechat2rss.xlab.app/feed/7131b577c61365cb47e81000738c10d872685908.xml" },
      },
      {
        id: "preset:rss:aihot",
        type: "rss",
        label: "AIHOT 日报",
        enabled: true,
        profile: "tech-news",
        category: "ai-cs",
        domainId: "ai-cs",
        config: { name: "AIHOT 日报", url: "https://aihot.news/feed/daily.xml" },
      },
    ],
  },
  {
    id: "crypto",
    nameZh: "Crypto / Web3",
    descriptionZh: "协议升级、链上安全、监管动向与主流加密媒体（过滤喊单噪音）",
    defaultEnabled: true,
    defaultProfile: "crypto",
    sources: [
      {
        id: "preset:rss:coindesk",
        type: "rss",
        label: "CoinDesk",
        enabled: true,
        profile: "crypto",
        category: "crypto",
        domainId: "crypto",
        config: { name: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
      },
      {
        id: "preset:rss:theblock",
        type: "rss",
        label: "The Block",
        enabled: true,
        profile: "crypto",
        category: "crypto",
        domainId: "crypto",
        config: { name: "The Block", url: "https://www.theblock.co/rss.xml" },
      },
      {
        id: "preset:rss:decrypt",
        type: "rss",
        label: "Decrypt",
        enabled: true,
        profile: "crypto",
        category: "crypto",
        domainId: "crypto",
        config: { name: "Decrypt", url: "https://decrypt.co/feed" },
      },
      {
        id: "preset:rss:dlnews",
        type: "rss",
        label: "DL News",
        enabled: true,
        profile: "crypto",
        category: "crypto",
        domainId: "crypto",
        config: { name: "DL News", url: "https://www.dlnews.com/arc/outboundfeeds/rss/" },
      },
      {
        id: "preset:rss:vitalik",
        type: "rss",
        label: "Vitalik Buterin",
        enabled: true,
        profile: "crypto",
        category: "crypto",
        domainId: "crypto",
        config: { name: "Vitalik Buterin", url: "https://vitalik.eth.limo/feed.xml" },
      },
      {
        id: "preset:tg:wublockchain",
        type: "telegram",
        label: "Wu Blockchain (TG)",
        enabled: true,
        profile: "crypto",
        category: "crypto",
        domainId: "crypto",
        config: { channel: "wublockchainenglish", fetch_limit: 15 },
      },
    ],
  },
  {
    id: "finance",
    nameZh: "投资 / 财经",
    descriptionZh: "美股科技、宏观经济、半导体与市场要闻",
    defaultEnabled: false,
    defaultProfile: "finance-news",
    sources: [
      {
        id: "preset:rss:cnbc",
        type: "rss",
        label: "CNBC Finance",
        enabled: false,
        profile: "finance-news",
        category: "finance",
        domainId: "finance",
        config: {
          name: "CNBC Finance",
          url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664",
        },
      },
      {
        id: "preset:rss:marketwatch",
        type: "rss",
        label: "MarketWatch",
        enabled: false,
        profile: "finance-news",
        category: "finance",
        domainId: "finance",
        config: {
          name: "MarketWatch",
          url: "https://feeds.content.dowjones.io/public/rss/mw_topstories",
        },
      },
      {
        id: "preset:gnews:finance",
        type: "google_news",
        label: "Google News: 美股与算力",
        enabled: false,
        profile: "finance-news",
        category: "finance",
        domainId: "finance",
        config: { query: "US stocks AI semiconductors macro", language: "en", country: "US" },
      },
    ],
  },
  {
    id: "systems",
    nameZh: "系统 / 安全 / 工程",
    descriptionZh: "Linux 内核、网络安全、分布式系统与一线工程博客",
    defaultEnabled: false,
    defaultProfile: "tech-blog",
    sources: [
      {
        id: "preset:rss:lwn",
        type: "rss",
        label: "LWN.net",
        enabled: false,
        profile: "tech-news",
        category: "systems",
        domainId: "systems",
        config: { name: "LWN.net", url: "https://lwn.net/headlines/rss" },
      },
      {
        id: "preset:rss:seangoedecke",
        type: "rss",
        label: "Sean Goedecke",
        enabled: false,
        profile: "tech-blog",
        category: "systems",
        domainId: "systems",
        config: { name: "Sean Goedecke", url: "https://www.seangoedecke.com/rss.xml", content_extractor: "trafilatura" },
      },
      {
        id: "preset:rss:krebs",
        type: "rss",
        label: "Krebs on Security",
        enabled: false,
        profile: "tech-news",
        category: "systems",
        domainId: "systems",
        config: { name: "Krebs on Security", url: "https://krebsonsecurity.com/feed/" },
      },
    ],
  },
];

export function getDefaultHorizonConfig(): HorizonUserConfig {
  const enabledDomains = HORIZON_DOMAIN_PRESETS.filter((d) => d.defaultEnabled).map(
    (d) => d.id
  );
  const sources = HORIZON_DOMAIN_PRESETS.flatMap((d) =>
    d.sources.map((s) => ({ ...s, enabled: d.defaultEnabled, config: { ...s.config } }))
  );
  return {
    enabledDomains,
    modelMode: "hybrid",
    effortMode: "off",
    timeWindowHours: 24,
    threshold: 6.8,
    maxItems: 12,
    perDomainLimit: 6,
    enableWebSearch: true,
    sources,
  };
}

export function validateHorizonConfig(input: unknown): HorizonUserConfig {
  return HorizonUserConfigSchema.parse(input);
}

export function getHorizonConfig(): HorizonUserConfig {
  const saved = getAllSettingRows().horizon_config_json;
  if (!saved) return getDefaultHorizonConfig();
  try {
    return HorizonUserConfigSchema.parse(JSON.parse(saved));
  } catch {
    return getDefaultHorizonConfig();
  }
}

export function saveHorizonConfig(input: unknown): HorizonUserConfig {
  const validated = validateHorizonConfig(input);
  upsertSetting("horizon_config_json", JSON.stringify(validated));
  return validated;
}

function buildEffortExtraBody(
  provider: ProviderId,
  effort: ReasoningEffort,
  effortMode: HorizonEffortMode
): Record<string, unknown> {
  if (effortMode === "off") {
    if (provider === "deepseek") return { reasoning_effort: "none" };
    if (provider === "qwen") return { enable_thinking: false };
    return {};
  }
  if (!effort || effort === "default") return {};
  if (provider === "qwen") {
    if (effort === "none") return { enable_thinking: false };
    const mapped =
      effort === "xhigh" || effort === "max"
        ? "high"
        : effort === "minimal"
          ? "low"
          : effort;
    return { enable_thinking: true, reasoning_effort: mapped };
  }
  if (provider === "deepseek") {
    const mapped =
      effort === "minimal"
        ? "low"
        : effort === "medium" || effort === "xhigh"
          ? "high"
          : effort;
    return { reasoning_effort: mapped };
  }
  return { reasoning_effort: effort };
}

export interface SidecarRunPayload {
  modelMode: HorizonModelMode;
  modelLabel: string;
  analysisModel: string;
  enrichmentModel: string;
  analysisExtraBody: Record<string, unknown>;
  enrichmentExtraBody: Record<string, unknown>;
  enableWebSearch: boolean;
  runtimeCredentials: {
    provider: ProviderId;
    baseUrl: string;
    apiKey: string;
  };
  horizonConfig: {
    ai: {
      provider: string;
      model: string;
      base_url: string;
      api_key_env: string;
      temperature: number;
      max_tokens: number;
      languages: string[];
      analysis_concurrency: number;
      enrichment_concurrency: number;
      extra_body?: Record<string, unknown>;
    };
    processing: {
      profiles_dir: string;
      default_profile: string;
      profile_settings: Record<
        string,
        { threshold: number; topic_dedup: boolean }
      >;
    };
    collection: { time_window_hours: number };
    digest: {
      max_items: number;
      group_by: "category" | "profile";
      profile_order: string[];
      category_groups: Record<string, { limit: number; categories: string[] }>;
      default_group: string;
      default_group_limit: number;
    };
    sources: {
      hackernews?: Record<string, unknown>;
      reddit?: {
        enabled: boolean;
        subreddits: Record<string, unknown>[];
        users: Record<string, unknown>[];
        fetch_comments: number;
      };
      rss?: Record<string, unknown>[];
      telegram?: {
        enabled: boolean;
        channels: Record<string, unknown>[];
      };
      google_news?: Record<string, unknown>;
    };
  };
}

export function buildSidecarRunPayload(
  cfg: HorizonUserConfig,
  llm: EffectiveSettings
): SidecarRunPayload {
  const fastModel = (llm.fastModel || llm.smartModel).trim();
  const smartModel = (llm.smartModel || llm.fastModel).trim();

  const analysisModel = cfg.modelMode === "smart" ? smartModel : fastModel;
  const enrichmentModel = cfg.modelMode === "fast" ? fastModel : smartModel;
  const modelLabel =
    analysisModel === enrichmentModel
      ? analysisModel
      : `${analysisModel} → ${enrichmentModel}`;

  const analysisEffort = cfg.modelMode === "smart" ? llm.smartEffort : llm.fastEffort;
  const enrichmentEffort = cfg.modelMode === "fast" ? llm.fastEffort : llm.smartEffort;
  const analysisExtraBody = buildEffortExtraBody(llm.provider, analysisEffort, cfg.effortMode);
  const enrichmentExtraBody = buildEffortExtraBody(llm.provider, enrichmentEffort, cfg.effortMode);

  const enabledSources = cfg.sources.filter((s) => s.enabled);

  const hnSource = enabledSources.find((s) => s.type === "hackernews");
  const redditSources = enabledSources.filter((s) => s.type === "reddit");
  const rssSources = enabledSources.filter((s) => s.type === "rss");
  const tgSources = enabledSources.filter((s) => s.type === "telegram");
  const gnewsSources = enabledSources.filter((s) => s.type === "google_news");

  const sources: SidecarRunPayload["horizonConfig"]["sources"] = {};
  if (hnSource) {
    sources.hackernews = {
      enabled: true,
      fetch_top_stories: Number(hnSource.config.fetch_top_stories ?? 25),
      min_score: Number(hnSource.config.min_score ?? 100),
      category: hnSource.category,
      profile: hnSource.profile,
    };
  }
  if (redditSources.length > 0) {
    sources.reddit = {
      enabled: true,
      fetch_comments: 5,
      users: [],
      subreddits: redditSources.map((s) => ({
        subreddit: String(s.config.subreddit || "").replace(/^r\//i, "").trim(),
        enabled: true,
        sort: String(s.config.sort || "hot"),
        time_filter: String(s.config.time_filter || "day"),
        fetch_limit: Number(s.config.fetch_limit ?? 12),
        min_score: Number(s.config.min_score ?? 30),
        category: s.category,
        profile: s.profile,
      })),
    };
  }
  if (rssSources.length > 0) {
    sources.rss = rssSources.map((s) => ({
      name: String(s.config.name || s.label),
      url: String(s.config.url || ""),
      enabled: true,
      category: s.category,
      profile: s.profile,
      ...(s.config.content_extractor
        ? { content_extractor: String(s.config.content_extractor) }
        : {}),
    }));
  }
  if (tgSources.length > 0) {
    sources.telegram = {
      enabled: true,
      channels: tgSources.map((s) => ({
        channel: String(s.config.channel || "").replace(/^@/, "").trim(),
        enabled: true,
        fetch_limit: Number(s.config.fetch_limit ?? 15),
        category: s.category,
        profile: s.profile,
      })),
    };
  }
  if (gnewsSources.length > 0) {
    const mergedQuery = gnewsSources
      .map((s) => String(s.config.query || "").trim())
      .filter(Boolean)
      .join(" OR ");
    if (mergedQuery) {
      sources.google_news = {
        enabled: true,
        query: mergedQuery,
        language: String(gnewsSources[0].config.language || "en"),
        country: String(gnewsSources[0].config.country || "US"),
        max_results: 30,
        category: gnewsSources[0].category,
        profile: gnewsSources[0].profile,
      };
    }
  }

  const categories = Array.from(new Set(enabledSources.map((s) => s.category)));
  const categoryGroups: Record<string, { limit: number; categories: string[] }> = {};
  for (const cat of categories) {
    categoryGroups[cat] = { limit: cfg.perDomainLimit, categories: [cat] };
  }

  const baseUrl = llm.baseUrl.replace(/\/+$/, "");

  return {
    modelMode: cfg.modelMode,
    modelLabel,
    analysisModel,
    enrichmentModel,
    analysisExtraBody,
    enrichmentExtraBody,
    enableWebSearch: cfg.enableWebSearch,
    runtimeCredentials: {
      provider: llm.provider,
      baseUrl,
      apiKey: llm.apiKey,
    },
    horizonConfig: {
      ai: {
        // Use OpenAI-compatible protocol uniformly across DeepSeek/Gemini/OpenAI/Qwen/Custom
        provider: "openai",
        model: analysisModel,
        base_url: baseUrl,
        api_key_env: "HORIZON_RUNTIME_API_KEY",
        temperature: 0.3,
        max_tokens: 4096,
        languages: ["zh"],
        analysis_concurrency: 5,
        enrichment_concurrency: 3,
        ...(Object.keys(analysisExtraBody).length > 0
          ? { extra_body: analysisExtraBody }
          : {}),
      },
      processing: {
        profiles_dir: "profiles",
        default_profile: "tech-news",
        profile_settings: {
          "tech-news": { threshold: cfg.threshold, topic_dedup: true },
          "tech-blog": { threshold: Math.max(4.0, cfg.threshold - 1.5), topic_dedup: false },
          crypto: { threshold: cfg.threshold, topic_dedup: true },
          "finance-news": { threshold: cfg.threshold, topic_dedup: true },
        },
      },
      collection: {
        time_window_hours: cfg.timeWindowHours,
      },
      digest: {
        max_items: cfg.maxItems,
        group_by: "category",
        profile_order: ["tech-news", "tech-blog", "crypto", "finance-news"],
        category_groups: categoryGroups,
        default_group: "other",
        default_group_limit: cfg.perDomainLimit,
      },
      sources,
    },
  };
}
