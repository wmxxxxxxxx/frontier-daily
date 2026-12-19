export interface ConceptDef {
  key: string;
  label: string;
  labelZh: string;
  patterns: RegExp[];
}

// Curated CS / AI concept taxonomy (strictly excluding generic stopwords like "model", "learning", "llm")
export const CS_AI_CONCEPTS: ConceptDef[] = [
  {
    key: "agent_harness",
    label: "Agent / Harness",
    labelZh: "智能体 / Harness",
    patterns: [
      /\bagent(s|ic)?\b/i,
      /\bharness(es)?\b/i,
      /\bmulti[- ]?agent\b/i,
      /\bautonomous agent/i,
      /\bagent loop/i,
      /\bscaffold(ing)?\b/i,
    ],
  },
  {
    key: "reasoning_ttc",
    label: "Reasoning / Test-Time Compute",
    labelZh: "推理 / 测试时计算",
    patterns: [
      /\breasoning\b/i,
      /\bchain[- ]of[- ]thought\b/i,
      /\btest[- ]time (compute|scaling|training|adaptation)\b/i,
      /\binference[- ]time scaling\b/i,
      /\bthinking model/i,
      /\bself[- ]reflection\b/i,
      /\btree[- ]of[- ]thought/i,
    ],
  },
  {
    key: "rl_posttrain",
    label: "RL / Post-Training",
    labelZh: "强化学习 / 后训练",
    patterns: [
      /\breinforcement learning\b/i,
      /\brlvr\b/i,
      /\brlhf\b/i,
      /\bgrpo\b/i,
      /\bdpo\b/i,
      /\bppo\b/i,
      /\bpost[- ]training\b/i,
      /\bverifiable reward/i,
      /\bpreference optim/i,
      /\breward model/i,
    ],
  },
  {
    key: "multimodal_vlm",
    label: "Multimodal / VLM",
    labelZh: "多模态 / 视觉语言模型",
    patterns: [
      /\bmultimodal\b/i,
      /\bvision[- ]language\b/i,
      /\bvlm(s)?\b/i,
      /\bmllm(s)?\b/i,
      /\bomni[- ]?modal/i,
      /\bvisual understanding\b/i,
      /\bcross[- ]modal\b/i,
    ],
  },
  {
    key: "code_swe",
    label: "Code / SWE Agents",
    labelZh: "代码生成 / 软件工程",
    patterns: [
      /\bcode generation\b/i,
      /\bcoding agent/i,
      /\bswe[- ]bench\b/i,
      /\bsoftware engineering\b/i,
      /\brepository[- ]level\b/i,
      /\bprogram synthesis\b/i,
      /\bautomated debugging\b/i,
      /\bcode review\b/i,
    ],
  },
  {
    key: "rag_memory",
    label: "Memory / RAG / Context",
    labelZh: "长上下文 / 记忆 / RAG",
    patterns: [
      /\bretrieval[- ]augmented\b/i,
      /\brag\b/i,
      /\blong[- ]context\b/i,
      /\bcontext engineering\b/i,
      /\bcontext window\b/i,
      /\bkv[- ]?cache\b/i,
      /\bagentic memory\b/i,
      /\bepisodic memory\b/i,
      /\bmemory[- ]augmented\b/i,
    ],
  },
  {
    key: "tool_mcp",
    label: "Tool Use / MCP",
    labelZh: "工具调用 / MCP 协议",
    patterns: [
      /\btool[- ]use\b/i,
      /\btool calling\b/i,
      /\bfunction calling\b/i,
      /\bmodel context protocol\b/i,
      /\bmcp\b/i,
      /\bcomputer[- ]use\b/i,
      /\bbrowser[- ]use\b/i,
      /\bgui agent/i,
    ],
  },
  {
    key: "diffusion_video",
    label: "Diffusion / Video Gen",
    labelZh: "扩散模型 / 视频生成",
    patterns: [
      /\bdiffusion\b/i,
      /\bflow matching\b/i,
      /\bvideo generation\b/i,
      /\btext[- ]to[- ]video\b/i,
      /\btext[- ]to[- ]image\b/i,
      /\bimage generation\b/i,
      /\bautoregressive image\b/i,
    ],
  },
  {
    key: "world_models",
    label: "World Models",
    labelZh: "世界模型",
    patterns: [
      /\bworld model(s)?\b/i,
      /\bpredictive dynamics\b/i,
      /\bsimulation environment/i,
      /\binteractive video\b/i,
      /\bphysical reasoning\b/i,
    ],
  },
  {
    key: "embodied_vla",
    label: "Embodied AI / Robotics",
    labelZh: "具身智能 / 机器人 VLA",
    patterns: [
      /\bembodied\b/i,
      /\bvision[- ]language[- ]action\b/i,
      /\bvla\b/i,
      /\brobotic(s)?\b/i,
      /\bmanipulation\b/i,
      /\bhumanoid\b/i,
      /\blocomo(tion|tor)\b/i,
    ],
  },
  {
    key: "efficiency_moe",
    label: "MoE / Quantization / Speed",
    labelZh: "高效架构 / MoE / 量化",
    patterns: [
      /\bmixture[- ]of[- ]experts\b/i,
      /\bmoe\b/i,
      /\bquantiz(ation|ed)\b/i,
      /\bspeculative decoding\b/i,
      /\bpruning\b/i,
      /\bsparse attention\b/i,
      /\blinear attention\b/i,
      /\bstate space model/i,
      /\bmamba\b/i,
      /\bdistillation\b/i,
    ],
  },
  {
    key: "benchmark_eval",
    label: "Benchmark / Evaluation",
    labelZh: "基准评测 / 评估体系",
    patterns: [
      /\bbenchmark(s|ing)?\b/i,
      /\bevaluation framework\b/i,
      /\bllm[- ]as[- ]a[- ]judge\b/i,
      /\bcontamination\b/i,
      /\brubric\b/i,
      /\barena\b/i,
    ],
  },
  {
    key: "safety_alignment",
    label: "Safety / Alignment / Interp",
    labelZh: "安全对齐 / 可解释性",
    patterns: [
      /\balignment\b/i,
      /\bsafety\b/i,
      /\bjailbreak\b/i,
      /\bhallucination\b/i,
      /\binterpretability\b/i,
      /\bmechanistic\b/i,
      /\bguardrail/i,
      /\bred[- ]team/i,
      /\bprompt injection\b/i,
      /\bunlearning\b/i,
    ],
  },
  {
    key: "synthetic_data",
    label: "Synthetic Data / Scaling",
    labelZh: "合成数据 / Scaling Law",
    patterns: [
      /\bsynthetic data\b/i,
      /\bdata curation\b/i,
      /\bself[- ]play\b/i,
      /\bself[- ]evolving\b/i,
      /\bscaling law/i,
      /\bcurriculum learning\b/i,
      /\bpre[- ]training data\b/i,
    ],
  },
  {
    key: "systems_infra",
    label: "LLM Systems / Serving",
    labelZh: "推理系统 / 算力基础设施",
    patterns: [
      /\bserving\b/i,
      /\bflashattention\b/i,
      /\bgpu kernel/i,
      /\btriton\b/i,
      /\bdisaggregat(ed|ion)\b/i,
      /\bdistributed training\b/i,
      /\binference engine\b/i,
      /\btensor parallel/i,
      /\bfp8\b|\bfp4\b/i,
    ],
  },
  {
    key: "vision_3d",
    label: "3D Vision / Gaussian",
    labelZh: "3D 视觉 / 高斯泼溅",
    patterns: [
      /\bgaussian splatting\b/i,
      /\b3dgs\b/i,
      /\bnerf\b/i,
      /\b3d reconstruction\b/i,
      /\bspatial intelligence\b/i,
      /\bpoint cloud\b/i,
    ],
  },
  {
    key: "federated_privacy",
    label: "Privacy / Edge / On-Device",
    labelZh: "端侧模型 / 隐私计算",
    patterns: [
      /\bon[- ]device\b/i,
      /\bedge (ai|inference|device)\b/i,
      /\bfederated learning\b/i,
      /\bdifferential privacy\b/i,
      /\bcompact model/i,
      /\bsmall language model/i,
    ],
  },
  {
    key: "speech_audio",
    label: "Speech / Audio AI",
    labelZh: "语音 / 音频多模态",
    patterns: [
      /\bspeech recognition\b/i,
      /\btext[- ]to[- ]speech\b/i,
      /\baudio generation\b/i,
      /\bvoice agent\b/i,
      /\bspoken language\b/i,
      /\bfull[- ]duplex\b/i,
    ],
  },
];

export function matchConcepts(text: string): string[] {
  if (!text) return [];
  const matched: string[] = [];
  for (const concept of CS_AI_CONCEPTS) {
    if (concept.patterns.some((re) => re.test(text))) {
      matched.push(concept.key);
    }
  }
  return matched;
}

export function getConceptByKey(key: string): ConceptDef | undefined {
  return CS_AI_CONCEPTS.find((c) => c.key === key);
}
