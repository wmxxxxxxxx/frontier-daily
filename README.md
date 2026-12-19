# Frontier Daily · 前沿日报

高信噪比的中文计算机 / AI 技术情报聚合 Web 应用，采用 **Docker 本地私有化部署**（SQLite 单文件持久化），每天自动抓取全球前沿动态，结合双层大模型编排实现低成本中文汇总与按需深度精读。

## 核心维度

1. **模型表现排名（按能力赛道严格分离）**
   - 通用对话 / 办公（LMArena Text Arena）
   - 编程与 Agent（SWE-bench Verified、LMArena WebDev、Agent Arena）
   - 视觉理解（LMArena Vision Arena）
   - 图像生成（LMArena Text-to-Image）
   - 视频生成（LMArena Text-to-Video，如 Seedance / Veo / Sora 等）
   - 自动检测排名跃迁与领跑突破预警（Breakout Alert）
2. **计算机 / AI 论文雷达**
   - **关键词趋势雷达**：基于 OpenAlex CS/AI、arXiv 与 HF Daily Papers 统计核心概念（智能体/Harness、推理/测试时计算、RL/后训练、多模态、长上下文/RAG、代码生成等）在近 30 天 / 90 天 / 1 年 / 顶会顶刊中的渗透率与月度趋势曲线。
   - **近期高热度论文榜**：综合 HF Upvotes、关联 GitHub Star 与社区提及数；点击 **「AI 翻译与精读」** 流式生成中文摘要精译与「干了什么 / 解决什么问题 / 提出什么方案 / 得到什么结果」，支持切换 **「全文深度精读」**，结果自动缓存。
3. **GitHub Star 飙升项目**
   - 支持切换 **24 小时 / 近 1 周 / 近 1 月** 粒度，内置 `awesome/合集类` 仓库一键过滤与迷你 Star 趋势线。
   - 点击 **「AI 拆解项目」** 按需拉取 README、真实目录树与最新 Release，流式输出中文定位、架构速览与上手建议。
4. **技术社区讨论热点（三层省 Token 漏斗）**
   - 聚合 Hacker News、Lobste.rs、V2EX 与 Linux.do（可选）。
   - **第 0 层**：硬阈值过滤 + 去重（跨天霸榜不重复翻译）。
   - **第 1 层**：仅对当日新增英文标题做 1 次批量翻译与标签聚类（~3k tokens/天）。
   - **第 2 层**：仅对 Top 5 焦点抓取高赞评论提炼核心看点（可在设置中关闭为极简省 Token 模式）。
   - **第 3 层**：任意帖子支持一键 **「AI 总结」** 或直达 **「原文 ↗」/「原帖讨论 ↗」**。

## Docker 快速启动

```bash
# 1. 可选：复制环境变量模板（也可以启动后直接在网页右上角「设置」中配置）
cp .env.example .env

# 2. 构建并启动容器
docker compose up -d --build

# 如国内环境拉取 Docker Hub 超时，可指定镜像加速源与 npm 镜像：
# NODE_IMAGE=docker.m.daocloud.io/library/node:22-bookworm-slim NPM_REGISTRY=https://registry.npmmirror.com docker compose up -d --build
```

启动后访问 http://localhost:3000 ：
- 点击右上角 **「设置」** 选择大模型服务商预设（**DeepSeek / Google Gemini / OpenAI / 阿里百炼 Qwen / 自定义 OpenAI 兼容**），填入 API Key 并测试连通性。
- 点击右上角 **「更新数据」** 立即抓取一次全维度真实数据（后续每天默认北京时间 `07:30` 自动运行）。
- 数据持久化在 `./data/frontier.db`，升级或重启容器不会丢失历史数据与 AI 精读缓存。

> **关于国内网络环境**：LMArena 与 HF Daily Papers 默认优先走 `hf-mirror.com` 镜像，SWE-bench 走 GitHub API Raw 接口，OpenAlex、arXiv、GitHub Trending、ClickHouse GH Archive、Hacker News、Lobste.rs 均可直接拉取。若希望同时采集 V2EX、Linux.do 等受限源，可在 `docker-compose.yml` 中取消注释 `HTTP_PROXY` / `HTTPS_PROXY`。

## 本地开发

```bash
npm install
npm run dev
```

常用命令：
- `npm run typecheck` — TypeScript 类型检查
- `npm run build` — 生产构建（输出 standalone 产物）
- `npm start` — 运行生产服务

## 技术栈

- **框架**：Next.js 15 (App Router) + React 19 + TypeScript
- **UI & 图表**：Tailwind CSS + lucide-react + Recharts（现代克制的编辑简报风，支持深浅色切换）
- **数据库**：SQLite (`better-sqlite3`, WAL 模式) + Drizzle ORM（启动自动建表，零手动迁移）
- **调度与 AI**：`node-cron` 内置定时任务 + 统一 OpenAI-Compatible 双层模型客户端（`FAST_MODEL` 批处理 + `SMART_MODEL` 流式 SSE 精读）+ Token 用量账本
