export type ProviderId = "deepseek" | "gemini" | "openai" | "qwen" | "custom";

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  baseUrl: string;
  fastModel: string;
  smartModel: string;
  fastOptions: string[];
  smartOptions: string[];
  note: string;
}

export const PROVIDER_PRESETS: Record<ProviderId, ProviderPreset> = {
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    fastModel: "deepseek-chat",
    smartModel: "deepseek-reasoner",
    fastOptions: ["deepseek-chat"],
    smartOptions: ["deepseek-reasoner", "deepseek-chat"],
    note: "性价比极高，批处理翻译与中文总结效果出色",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    fastModel: "gemini-2.5-flash",
    smartModel: "gemini-2.5-pro",
    fastOptions: ["gemini-2.5-flash", "gemini-2.5-flash-lite"],
    smartOptions: ["gemini-2.5-pro", "gemini-2.5-flash"],
    note: "支持 OpenAI 兼容协议，长上下文论文精读表现优异",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    fastModel: "gpt-4.1-mini",
    smartModel: "gpt-4.1",
    fastOptions: ["gpt-4.1-mini", "gpt-4o-mini", "gpt-4.1-nano"],
    smartOptions: ["gpt-4.1", "o4-mini", "gpt-4o"],
    note: "官方兼容接口，也可将 Base URL 改为中转或 OpenRouter 地址",
  },
  qwen: {
    id: "qwen",
    label: "阿里百炼 Qwen",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    fastModel: "qwen-turbo-latest",
    smartModel: "qwen-plus-latest",
    fastOptions: ["qwen-turbo-latest", "qwen-flash"],
    smartOptions: ["qwen-plus-latest", "qwen-max-latest", "qwen3-235b-a22b"],
    note: "国内直连稳定低延迟，中文科技名词翻译准确",
  },
  custom: {
    id: "custom",
    label: "自定义 OpenAI 兼容",
    baseUrl: "",
    fastModel: "",
    smartModel: "",
    fastOptions: [],
    smartOptions: [],
    note: "支持 OpenRouter、硅基流动、vLLM、Ollama 等任意 OpenAI 兼容接口",
  },
};

export const PROVIDER_LIST: ProviderPreset[] = [
  PROVIDER_PRESETS.deepseek,
  PROVIDER_PRESETS.gemini,
  PROVIDER_PRESETS.openai,
  PROVIDER_PRESETS.qwen,
  PROVIDER_PRESETS.custom,
];
