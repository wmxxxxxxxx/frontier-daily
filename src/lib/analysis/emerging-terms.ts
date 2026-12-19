export interface VenuePaperInput {
  id: string;
  venue: string;
  venueType: string;
  title: string;
  abstract: string;
  authorKeywords: string[];
  publishedAt: string;
  url: string;
}

export interface EmergingTermItem {
  termKey: string;
  term: string; // Strictly original English term
  paperCount: number;
  totalPapers: number;
  penetrationPct: number;
  prevPenetrationPct: number;
  deltaPct: number;
  growthRatio: number;
  isNew: boolean;
  venues: string[];
  samplePapers: Array<{
    title: string;
    venue: string;
    publishedAt: string;
    url: string;
  }>;
}

const GENERIC_TERM_STOPWORDS = new Set([
  "large language models",
  "large language model",
  "language models",
  "language model",
  "llm",
  "llms",
  "deep learning",
  "machine learning",
  "neural networks",
  "neural network",
  "artificial intelligence",
  "computer vision",
  "natural language processing",
  "nlp",
  "generative ai",
  "representation learning",
  "deep neural networks",
  "deep neural network",
  "transformer",
  "transformers",
  "foundation models",
  "foundation model",
  "dataset",
  "datasets",
  "training",
  "method",
  "methods",
  "approach",
  "approaches",
  "framework",
  "frameworks",
  "model",
  "models",
  "learning",
  "analysis",
  "study",
  "benchmark",
  "benchmarks",
  "evaluation",
  "optimization",
  "generalization",
  "robustness",
  "efficiency",
  "performance",
  "accuracy",
  "classification",
  "prediction",
  "generation",
  "understanding",
  "reasoning",
  "agent",
  "agents",
  "multimodal",
  "diffusion",
  "reinforcement learning",
  "alignment",
  "safety",
  "fine-tuning",
  "finetuning",
  "pre-training",
  "pretraining",
  "zero-shot",
  "few-shot",
  "self-supervised learning",
  "supervised learning",
  "unsupervised learning",
  "computer science",
  "machine translation",
  "image classification",
  "object detection",
  "semantic segmentation",
  "question answering",
  "text generation",
  "knowledge distillation",
  "transfer learning",
  "representation",
  "attention",
  "attention mechanism",
  "neural",
  "network",
  "networks",
  "algorithm",
  "algorithms",
  "system",
  "systems",
  "task",
  "tasks",
  "data",
  "graph",
  "graphs",
  "video",
  "image",
  "images",
  "text",
  "time series",
  "federated learning",
  "contrastive learning",
  "graph neural networks",
  "graph neural network",
  "gnn",
  "convolutional neural networks",
  "cnn",
  "variational autoencoder",
  "generative adversarial networks",
  "gan",
  "reinforcement",
  "policy optimization",
  "survey",
  "overview",
  "towards",
  "case study",
  "empirical study",
  "experimental study",
  "open source",
  "real world",
  "end to end",
  "state of the art",
  "high resolution",
  "large scale",
  "multi task",
  "cross domain",
  "in the wild",
  "comprehensive survey",
  "literature survey",
  "systematic review",
  "benchmarking",
  "computational efficiency",
  "state-of-the-art",
]);

const TITLE_WORD_STOPWORDS = new Set([
  "a", "an", "the", "of", "for", "in", "on", "to", "with", "via", "and", "or",
  "by", "from", "at", "as", "is", "are", "be", "into", "over", "under", "using",
  "based", "toward", "towards", "beyond", "without", "within", "through", "between",
  "how", "why", "what", "when", "can", "do", "does", "not", "no", "all", "more",
  "new", "novel", "simple", "fast", "better", "improved", "efficient", "effective",
  "scalable", "unified", "general", "robust", "adaptive", "dynamic", "joint",
  "large", "small", "deep", "multi", "single", "end", "real", "open", "high",
  "low", "free", "learning", "model", "models", "method", "methods", "framework",
  "approach", "system", "systems", "network", "networks", "neural", "task", "tasks",
  "data", "paper", "study", "analysis", "evaluation", "understanding", "improving",
  "enabling", "enhancing", "exploring", "rethinking", "unveiling", "towards",
  "bridging", "scaling", "training", "language", "llm", "llms", "vision", "image",
  "images", "video", "videos", "text", "ai", "ml", "pre", "post", "self", "zero",
  "few", "one", "two", "three", "first", "second", "case", "wild", "world",
]);

function normalizeRawTerm(raw: string): { key: string; display: string } | null {
  const cleaned = raw
    .replace(/[()[\]{}"'`.,;:!?/\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 3 || cleaned.length > 42) return null;
  // Strictly English / ASCII technical terms only
  if (!/^[A-Za-z0-9][A-Za-z0-9\s+-]*$/.test(cleaned)) return null;
  if (/^\d+$/.test(cleaned)) return null;

  const lower = cleaned.toLowerCase();
  if (GENERIC_TERM_STOPWORDS.has(lower)) return null;

  // Canonical plural folding for grouping (e.g., "world models" -> "world model")
  const tokens = lower.split(/\s+/);
  if (tokens.length > 4) return null;

  const singularTokens = tokens.map((t) => {
    if (t.length > 4 && t.endsWith("ies")) return `${t.slice(0, -3)}y`;
    if (t.length > 4 && t.endsWith("s") && !t.endsWith("ss") && !t.endsWith("us") && !t.endsWith("is")) {
      return t.slice(0, -1);
    }
    return t;
  });
  const key = singularTokens.join(" ").replace(/-/g, " ").replace(/\s+/g, " ").trim();
  if (key.length < 3 || GENERIC_TERM_STOPWORDS.has(key)) return null;

  // Reject terms made solely of generic title stopwords
  const contentTokens = key.split(" ").filter((t) => t.length > 1 && !TITLE_WORD_STOPWORDS.has(t));
  if (contentTokens.length === 0) return null;

  return { key, display: cleaned };
}

function extractTitleNgrams(title: string): Array<{ key: string; display: string }> {
  const out: Array<{ key: string; display: string }> = [];
  const rawTokens = title
    .replace(/[:;(),."'`!?[\]{}]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  // 1. Hyphenated technical terms (e.g., test-time, flow-matching, world-model, reward-hacking)
  for (const tok of rawTokens) {
    if (tok.includes("-") && /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+){1,3}$/.test(tok)) {
      const norm = normalizeRawTerm(tok);
      if (norm) out.push(norm);
    }
  }

  // 2. High-signal bigrams where both edge words are informative
  for (let i = 0; i < rawTokens.length - 1; i++) {
    const a = rawTokens[i];
    const b = rawTokens[i + 1];
    if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(a) || !/^[A-Za-z][A-Za-z0-9-]*$/.test(b)) {
      continue;
    }
    const al = a.toLowerCase();
    const bl = b.toLowerCase();
    if (TITLE_WORD_STOPWORDS.has(al) || TITLE_WORD_STOPWORDS.has(bl)) continue;
    if (al.length < 3 && !/^[A-Z]{2,4}$/.test(a)) continue;
    if (bl.length < 3 && !/^[A-Z]{2,4}$/.test(b)) continue;
    const norm = normalizeRawTerm(`${a} ${b}`);
    if (norm) out.push(norm);
  }

  // 3. Distinctive capitalized acronyms / technical identifiers (RLVR, GRPO, VLA, MCP, KV-Cache, 3DGS)
  for (const tok of rawTokens) {
    if (/^(?:[A-Z]{3,6}|3DGS|FP8|FP4|NVFP4|GRPO|DPO|PPO|RLVR|RLHF|VLA|VLM|MLLM|MCP|MoE|SWE)$/.test(tok)) {
      if (["THE", "AND", "FOR", "LLM", "NLP", "CNN", "RNN", "GAN", "GNN", "API", "GPU", "CPU", "NEW", "NOT", "ALL", "HOW", "WHY", "CAN", "VIA"].includes(tok)) {
        continue;
      }
      const norm = normalizeRawTerm(tok);
      if (norm) out.push(norm);
    }
  }

  return out;
}

function extractPaperTerms(paper: VenuePaperInput): Map<string, string> {
  // Map of canonical key -> preferred display form (favor author keywords first!)
  const map = new Map<string, string>();
  for (const kw of paper.authorKeywords) {
    const norm = normalizeRawTerm(kw);
    if (norm && !map.has(norm.key)) {
      map.set(norm.key, norm.display);
    }
  }
  for (const ng of extractTitleNgrams(paper.title)) {
    if (!map.has(ng.key)) {
      map.set(ng.key, ng.display);
    }
  }
  return map;
}

function pickCanonicalDisplay(caseCounts: Map<string, number>): string {
  let best = "";
  let bestScore = -1;
  for (const [disp, cnt] of caseCounts.entries()) {
    // Slightly prefer mixed/acronym casing over all-lowercase when counts tie
    const hasUpper = /[A-Z]/.test(disp) ? 0.15 : 0;
    const score = cnt + hasUpper;
    if (score > bestScore) {
      bestScore = score;
      best = disp;
    }
  }
  return best;
}

export function detectEmergingTerms(params: {
  currentSet: VenuePaperInput[];
  prevSet: VenuePaperInput[];
  minSupport?: number;
  limit?: number;
}): EmergingTermItem[] {
  const { currentSet, prevSet } = params;
  const recentTotal = currentSet.length;
  if (recentTotal === 0) return [];
  const prevTotal = prevSet.length;
  const minSupport = params.minSupport ?? (recentTotal < 180 ? 2 : 3);
  const limit = params.limit ?? 16;

  interface Bucket {
    count: number;
    caseCounts: Map<string, number>;
    venueCounts: Map<string, number>;
    papers: VenuePaperInput[];
  }

  const recentBuckets = new Map<string, Bucket>();
  const prevCounts = new Map<string, number>();

  for (const p of currentSet) {
    const terms = extractPaperTerms(p);
    for (const [key, display] of terms.entries()) {
      let b = recentBuckets.get(key);
      if (!b) {
        b = {
          count: 0,
          caseCounts: new Map(),
          venueCounts: new Map(),
          papers: [],
        };
        recentBuckets.set(key, b);
      }
      b.count++;
      b.caseCounts.set(display, (b.caseCounts.get(display) || 0) + 1);
      if (p.venue) {
        b.venueCounts.set(p.venue, (b.venueCounts.get(p.venue) || 0) + 1);
      }
      if (b.papers.length < 12) {
        b.papers.push(p);
      }
    }
  }

  for (const p of prevSet) {
    const terms = extractPaperTerms(p);
    for (const key of terms.keys()) {
      prevCounts.set(key, (prevCounts.get(key) || 0) + 1);
    }
  }

  const scored: Array<EmergingTermItem & { burstScore: number }> = [];

  for (const [termKey, b] of recentBuckets.entries()) {
    if (b.count < minSupport) continue;
    // Skip super-generic terms appearing in >45% of all papers unless truly useful
    const penetrationPct = Math.round((b.count / recentTotal) * 1000) / 10;
    if (penetrationPct > 45) continue;

    const prevCount = prevCounts.get(termKey) || 0;
    const prevPenetrationPct =
      prevTotal > 0 ? Math.round((prevCount / prevTotal) * 1000) / 10 : 0;
    const deltaPct = Math.round((penetrationPct - prevPenetrationPct) * 10) / 10;
    const growthRatio =
      Math.round(((penetrationPct + 0.15) / (prevPenetrationPct + 0.15)) * 10) / 10;
    const isNew = prevTotal > 0 && prevCount === 0 && b.count >= minSupport;

    // Emphasize growing and newly emerging technical concepts
    const burstScore =
      Math.max(0, deltaPct) * Math.log1p(b.count) +
      Math.log(Math.max(1, growthRatio)) * b.count * 0.45 +
      penetrationPct * 0.15 +
      (isNew ? 2.2 : 0);

    const venues = Array.from(b.venueCounts.entries())
      .sort((a, b2) => b2[1] - a[1])
      .slice(0, 3)
      .map(([v]) => v);

    const samplePapers = [...b.papers]
      .sort((a, b2) => b2.publishedAt.localeCompare(a.publishedAt))
      .slice(0, 5)
      .map((p) => ({
        title: p.title,
        venue: p.venue,
        publishedAt: p.publishedAt,
        url: p.url,
      }));

    scored.push({
      termKey,
      term: pickCanonicalDisplay(b.caseCounts),
      paperCount: b.count,
      totalPapers: recentTotal,
      penetrationPct,
      prevPenetrationPct,
      deltaPct,
      growthRatio,
      isNew,
      venues,
      samplePapers,
      burstScore,
    });
  }

  return scored
    .sort((a, b) => b.burstScore - a.burstScore || b.paperCount - a.paperCount)
    .slice(0, limit)
    .map((item) => ({
      termKey: item.termKey,
      term: item.term,
      paperCount: item.paperCount,
      totalPapers: item.totalPapers,
      penetrationPct: item.penetrationPct,
      prevPenetrationPct: item.prevPenetrationPct,
      deltaPct: item.deltaPct,
      growthRatio: item.growthRatio,
      isNew: item.isNew,
      venues: item.venues,
      samplePapers: item.samplePapers,
    }));
}
