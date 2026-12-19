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
    fastOptions: ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat", "deepseek-reasoner"],
    smartOptions: ["deepseek-v4-pro", "deepseek-flash", "deepseek-reasoner", "deepseek-chat"],
    allModels: ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat", "deepseek-reasoner"],
    note: "V4 统一架构支持通过 Effort 动态开关思考模式；建议批处理用 deepseek-flash + none，精读用 deepseek-v4-pro + high（deepseek-chat/reasoner 为旧版兼容项）",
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
