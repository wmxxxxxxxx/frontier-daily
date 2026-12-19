export type ProviderId = "deepseek" | "gemini" | "openai" | "qwen" | "custom";

export type ReasoningEffort =
  | "default"
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export interface EffortOption {
  value: ReasoningEffort;
  label: string;
  hint: string;
}

export const EFFORT_VALUES: ReasoningEffort[] = [
  "default",
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

export const EFFORT_OPTIONS: EffortOption[] = [
  { value: "default", label: "模型默认 (default)", hint: "不传参数，使用服务端默认值" },
  { value: "none", label: "关闭思考 (none)", hint: "最快最省，适合纯标题翻译/分类" },
  { value: "minimal", label: "极简 (minimal)", hint: "极低思考预算（部分模型支持）" },
  { value: "low", label: "低 (low)", hint: "轻度规划，低延迟低成本" },
  { value: "medium", label: "中 (medium)", hint: "质量与速度均衡" },
  { value: "high", label: "高 (high)", hint: "深度推理，适合论文/代码架构拆解" },
  { value: "xhigh", label: "极高 (xhigh)", hint: "更长推理链（旗舰模型支持）" },
  { value: "max", label: "最大 (max)", hint: "最高推理深度（部分旗舰模型支持）" },
];

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  baseUrl: string;
  fastModel: string;
  smartModel: string;
  fastEffort: ReasoningEffort;
  smartEffort: ReasoningEffort;
  fastOptions: string[];
  smartOptions: string[];
  allModels: string[];
  modelHints: Record<string, string>;
  note: string;
}

export const PROVIDER_PRESETS: Record<ProviderId, ProviderPreset> = {
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    fastModel: "deepseek-flash",
    smartModel: "deepseek-v4-pro",
    fastEffort: "none",
    smartEffort: "high",
    fastOptions: [
      "deepseek-flash",
      "deepseek-v4-pro",
      "deepseek-v4.1-flash-1214",
      "deepseek-v4.1-flash-1017",
      "deepseek-v4.1-flash-0910",
      "deepseek-chat",
      "deepseek-reasoner",
    ],
    smartOptions: [
      "deepseek-v4-pro",
      "deepseek-flash",
      "deepseek-v4.1-flash-1214",
      "deepseek-v4.1-flash-1017",
      "deepseek-v4.1-flash-0910",
      "deepseek-reasoner",
      "deepseek-chat",
    ],
    allModels: [
      "deepseek-flash",
      "deepseek-v4-pro",
      "deepseek-v4.1-flash-1214",
      "deepseek-v4.1-flash-1017",
      "deepseek-v4.1-flash-0910",
      "deepseek-chat",
      "deepseek-reasoner",
    ],
    modelHints: {
      "deepseek-flash": "官方动态别名 · 当前指向 DeepSeek-V4.1-Flash-1214",
      "deepseek-v4-pro": "官方动态别名 · 当前指向 DeepSeek-V4-Pro-0813",
      "deepseek-v4.1-flash-1214": "固定快照（2026-12-14 版，中转/网关可用）",
      "deepseek-v4.1-flash-1017": "固定快照（2026-10-17 V4.1 版，中转/网关可用）",
      "deepseek-v4.1-flash-0910": "固定快照（2026-09-10 V4.1 版，中转/网关可用）",
      "deepseek-chat": "旧版兼容别名（仅部分中转可用）",
      "deepseek-reasoner": "旧版兼容别名（仅部分中转可用）",
    },
    note: "官方 API 的 deepseek-flash 当前已指向 DeepSeek-V4.1-Flash-1214（滚动别名）；如需区分 V4.1-1017 / 1214 等固定快照，请在支持快照 ID 的中转/网关中选择对应项",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    fastModel: "gemini-3.8-flash",
    smartModel: "gemini-4-neon",
    fastEffort: "low",
    smartEffort: "medium",
    fastOptions: [
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
      "gemini-4-hydrogen",
      "gemini-4-neon",
      "gemini-4-carbon",
      "gemini-2.5-flash",
      "gemini-2.5-pro",
    ],
    smartOptions: [
      "gemini-4-neon",
      "gemini-4-carbon",
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
      "gemini-2.5-pro",
      "gemini-2.5-flash",
    ],
    allModels: [
      "gemini-4-carbon",
      "gemini-4-neon",
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
      "gemini-2.5-pro",
      "gemini-2.5-flash",
    ],
    modelHints: {
      "gemini-4-carbon": "Gemini 4 旗舰深度推理",
      "gemini-4-neon": "Gemini 4 均衡编程与分析",
      "gemini-4-hydrogen": "Gemini 4 快速日常",
      "gemini-3.8-flash": "Gemini 3.8 高吞吐批处理",
      "gemini-3.5-flash-lite": "Gemini 3.5 极速低成本",
      "gemini-2.5-pro": "Gemini 2.5 上代 Pro",
      "gemini-2.5-flash": "Gemini 2.5 上代 Flash",
    },
    note: "支持 Gemini 4 / 3.8 系列与 OpenAI 兼容协议；reasoning_effort 自动映射为 thinking_level（注意 Gemini 4 通常不支持 minimal）",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    fastModel: "gpt-6-luna",
    smartModel: "gpt-6.3-astra",
    fastEffort: "low",
    smartEffort: "high",
    fastOptions: [
      "gpt-6-luna",
      "gpt-6.1-terra",
      "gpt-6.2-sol",
      "gpt-6.3-astra",
      "gpt-5.4-nano",
      "gpt-5.4-mini",
      "gpt-5.4",
      "gpt-5.5",
      "gpt-5.5-pro",
      "gpt-4.1-mini",
      "gpt-4.1",
    ],
    smartOptions: [
      "gpt-6.3-astra",
      "gpt-6.2-sol",
      "gpt-6.1-terra",
      "gpt-6-luna",
      "gpt-5.5-pro",
      "gpt-5.5",
      "gpt-5.4",
      "gpt-5.4-mini",
      "gpt-5.4-nano",
      "gpt-4.1",
      "gpt-4.1-mini",
    ],
    allModels: [
      "gpt-6.3-astra",
      "gpt-6.2-sol",
      "gpt-6.1-terra",
      "gpt-6-luna",
      "gpt-5.5-pro",
      "gpt-5.5",
      "gpt-5.4",
      "gpt-5.4-mini",
      "gpt-5.4-nano",
      "gpt-4.1",
      "gpt-4.1-mini",
    ],
    modelHints: {
      "gpt-6.3-astra": "GPT-6.3 旗舰推理与代码",
      "gpt-6.2-sol": "GPT-6.2 综合均衡",
      "gpt-6.1-terra": "GPT-6.1 视觉与操作",
      "gpt-6-luna": "GPT-6 高效批处理",
      "gpt-5.5-pro": "GPT-5.5 Pro",
      "gpt-5.5": "GPT-5.5",
      "gpt-5.4": "GPT-5.4",
      "gpt-5.4-mini": "GPT-5.4 Mini",
      "gpt-5.4-nano": "GPT-5.4 Nano",
      "gpt-4.1": "GPT-4.1",
      "gpt-4.1-mini": "GPT-4.1 Mini",
    },
    note: "支持 GPT-6 / GPT-5 系列与 reasoning_effort（GPT-6 Astra 支持 low～max，不支持 none）；也可改 Base URL 接入 OpenRouter 或中转站",
  },
  qwen: {
    id: "qwen",
    label: "阿里百炼 Qwen",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    fastModel: "qwen-flash",
    smartModel: "qwen3.7-max",
    fastEffort: "none",
    smartEffort: "medium",
    fastOptions: [
      "qwen-flash",
      "qwen-turbo-latest",
      "qwen-plus",
      "qwen3.6-plus",
      "qwen-max",
      "qwen3.7-max",
    ],
    smartOptions: [
      "qwen3.7-max",
      "qwen3.6-plus",
      "qwen-max",
      "qwen-plus",
      "qwen-flash",
      "qwen-turbo-latest",
    ],
    allModels: [
      "qwen3.7-max",
      "qwen3.6-plus",
      "qwen-max",
      "qwen-plus",
      "qwen-flash",
      "qwen-turbo-latest",
    ],
    modelHints: {
      "qwen3.7-max": "Qwen3.7 旗舰推理",
      "qwen3.6-plus": "Qwen3.6 综合均衡",
      "qwen-max": "动态别名 · 当前最新 Max",
      "qwen-plus": "动态别名 · 当前最新 Plus",
      "qwen-flash": "高速低成本批处理",
      "qwen-turbo-latest": "Turbo 轻量版",
    },
    note: "国内直连低延迟；Effort 自动映射为 enable_thinking 与 reasoning_effort（none 将关闭思考模式）",
  },
  custom: {
    id: "custom",
    label: "自定义 OpenAI 兼容",
    baseUrl: "",
    fastModel: "",
    smartModel: "",
    fastEffort: "default",
    smartEffort: "default",
    fastOptions: [],
    smartOptions: [],
    allModels: [],
    modelHints: {},
    note: "支持 OpenRouter、硅基流动、vLLM、Ollama 等任意 OpenAI 兼容接口；填写 Base URL 与 Key 后可点击「拉取远程模型列表」",
  },
};

export const PROVIDER_LIST: ProviderPreset[] = [
  PROVIDER_PRESETS.deepseek,
  PROVIDER_PRESETS.gemini,
  PROVIDER_PRESETS.openai,
  PROVIDER_PRESETS.qwen,
  PROVIDER_PRESETS.custom,
];
