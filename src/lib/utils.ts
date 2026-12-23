import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function todayDateStr(tz = process.env.TZ || "Asia/Shanghai"): string {
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return fmt.format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function daysAgoDateStr(days: number, from = new Date()): string {
  const d = new Date(from.getTime() - days * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

export function formatCompactNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso.slice(0, 10);
  const diffMs = Date.now() - time;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "刚刚";
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return iso.slice(0, 10);
}

export function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}\n...(已截断)`;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 15000, headers, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...rest,
      headers: {
        "User-Agent": "frontier-daily/0.1 (+local-self-hosted)",
        ...headers,
      },
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

export function maskSecret(secret: string): string {
  if (!secret) return "";
  if (secret.length <= 8) return "****";
  return `${secret.slice(0, 4)}****${secret.slice(-4)}`;
}

export function isOpenSourceLicense(license: string | null | undefined): boolean {
  if (!license) return false;
  const low = license.toLowerCase().trim();
  if (
    !low ||
    low.includes("proprietary") ||
    low.includes("commercial") ||
    low.includes("closed") ||
    low.includes("api") ||
    low === "unknown"
  ) {
    return false;
  }
  return true;
}

export function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

export const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#eab308",
  Python: "#3572A5",
  Rust: "#dea584",
  Go: "#00ADD8",
  "C++": "#f34b7d",
  C: "#6b7280",
  Java: "#b07219",
  Kotlin: "#A97BFF",
  Swift: "#F05138",
  Shell: "#89e051",
  Vue: "#41b883",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Jupyter: "#DA5B0B",
  "Jupyter Notebook": "#DA5B0B",
  CUDA: "#76b900",
  Zig: "#ec915c",
};

export const TRACK_META: Record<
  string,
  { label: string; shortLabel: string; description: string; unit: string }
> = {
  aa_intelligence: {
    label: "Artificial Analysis 综合榜",
    shortLabel: "AA 综合",
    description:
      "第三方独立自动化客观题库评测（知识办公 / 编程 / 科学 / 推理 4 维加权，Intelligence Index），新模型发布当日同步",
    unit: "Index",
  },
  text: {
    label: "通用对话 / 办公",
    shortLabel: "通用办公",
    description: "日常写作、分析、总结、问答等综合对话能力（LMArena Text Arena）",
    unit: "ELO",
  },
  coding: {
    label: "编程开发 (WebDev)",
    shortLabel: "WebDev",
    description: "前端、应用构建与交互式代码生成盲测榜单（LMArena WebDev Arena）",
    unit: "ELO",
  },
  agent: {
    label: "自主 Agent",
    shortLabel: "Agent",
    description: "多步工具调用、规划与任务执行能力（LMArena Agent Arena）",
    unit: "ELO",
  },
  swe_bench: {
    label: "SWE-bench Verified",
    shortLabel: "SWE-bench",
    description: "真实 GitHub 代码库 Issue 修复通过率（官方 Verified 榜单）",
    unit: "%",
  },
  vision: {
    label: "视觉理解",
    shortLabel: "视觉理解",
    description: "看图问答、图表识别、文档与多模态理解（LMArena Vision Arena）",
    unit: "ELO",
  },
  text_to_image: {
    label: "图像生成",
    shortLabel: "图像生成",
    description: "文生图画质、语义遵循与审美偏好（LMArena Text-to-Image）",
    unit: "ELO",
  },
  text_to_video: {
    label: "视频生成",
    shortLabel: "视频生成",
    description: "文生视频专项赛道（如 Seedance / Veo / Sora / Kling 等）",
    unit: "ELO",
  },
};
