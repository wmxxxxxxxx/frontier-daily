# Frontier Daily · 前沿日报

高信噪比的中文计算机 / AI 技术情报聚合 Web 应用。采用 **Docker 纯本地私有化部署**（SQLite 单文件持久化），每天自动抓取全球前沿技术动态，结合双层大模型编排实现低成本中文汇总与按需深度精读，让你每天花 **5 分钟** 掌握前沿变化。

![纯本地 Docker](https://img.shields.io/badge/Deploy-Docker%20Local-2563EB?style=flat-square)
![SQLite](https://img.shields.io/badge/Storage-SQLite%20WAL-10B981?style=flat-square)
![Next.js 15](https://img.shields.io/badge/Stack-Next.js%2015%20%2B%20React%2019-111827?style=flat-square)
![OpenAI Compatible](https://img.shields.io/badge/LLM-DeepSeek%20%7C%20Gemini%20%7C%20OpenAI%20%7C%20Qwen-6366F1?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=flat-square)

![今日 5 分钟晨报](docs/screenshots/briefing.png)

## 部署后你能得到什么

### 1. 今日 5 分钟晨报
- 每天自动汇总四大维度的核心信号，由轻量大模型充当主编提炼**一句话头条**与 **3–5 条高信噪比要闻**。
- 支持按日期回溯历史晨报，点击任意维度即可跳转深入查看；内置深色 / 浅色主题切换。

### 2. 模型表现排名 & 性价比前沿（严格分赛道）
- **能力赛道严格分离**：通用对话 / 办公（LMArena Text Arena）、编程与 Agent（SWE-bench Verified / WebDev / Agent Arena）、视觉理解、图像生成、视频生成（如 Seedance / Veo / Sora）独立对比，避免跨赛道混淆。
- **能力 vs 价格帕累托前沿图表**：支持接入 **Artificial Analysis API v2** 解锁 Intelligence Index、输出速度（`tok/s`）与首字延迟（`TTFT`）；**未配置 Key 时**自动使用 **LMArena ELO × OpenRouter 公开定价** 免费绘制，并自动给出「高性价比 / 均衡主力 / 旗舰性能」三档推荐。
- 自动检测排名跃迁与领跑突破预警（Breakout Alert），支持仅看开源与模型/厂商筛选。

![模型表现排名与性价比前沿](docs/screenshots/models.png)

### 3. 计算机 / AI 论文关键词雷达 & 全文精读
- **关键词渗透率 & 月度曲线**：聚合 OpenAlex CS/AI、OpenReview 顶会（`ICLR 2026`、`ICML 2026`、`NeurIPS 2026`、`NeurIPS 2025`）、arXiv 与 HF Daily Papers，直观展示哪些概念正在爆发。
- **Emerging Terms · 细粒度英文新词发现**：基于顶会作者关键词与标题 n-gram 纯本地统计（**0 Token 消耗**），保留纯英文原词（如 `code generation`、`mathematical reasoning`、`LLM agents`、`Group Relative Policy Optimization`、`agent memory`、`LLM-as-a-judge`、`Long-Horizon`），点击词条即可直达代表原论文。
- **双模式 AI 精读**：支持「摘要精读」与 **`arxiv.org/html` 分章节结构化全文精读**（自动抽取引言 / 方法 / 实验 / 结论、保留 LaTeX 公式并提取最多 3 张实验结果表），分别缓存。

![CS/AI 论文关键词雷达与英文新词发现](docs/screenshots/papers.png)

### 4. GitHub Star 飙升榜 & 30 天真实历史走势
- 支持切换 **近 24 小时 / 近 1 周 / 近 1 月** 时间粒度，内置语言筛选、`awesome`/合集类仓库一键隐藏及 NSFW 自动过滤。
- 通过 ClickHouse `github_events`（GH Archive）获取近 **30 天趋势形态**，并按 GitHub Trending 真实区间增量校准，以交互式渐变 **Sparkline** 展示加速走势（悬停查看每日估算增量与累计 Star）。

![GitHub Star 飙升榜与多日走势](docs/screenshots/github.png)

### 5. 一键 AI 深度精读 & 项目架构拆解（永久缓存）
- 对任意论文、GitHub 仓库（自动抓取 README + 目录树 + 最新 Release）或社区热帖，点击按钮即可通过 SSE 流式生成结构化中文报告，实时显示推理思考进度。
- **后端解耦 + 永久缓存**：即使中途关闭抽屉或刷新页面，后台仍会完成生成并永久写入本地 SQLite；再次打开**秒开且 0 Token 消耗**，同一任务并发打开不会重复计费。

![AI 深度拆解抽屉（已缓存秒开）](docs/screenshots/ai-drawer.png)

### 6. 技术社区跨平台热议（三层省 Token 漏斗）
- 聚合 **Hacker News**、**Lobste.rs**、**V2EX** 与 **Linux.do**（支持授权 RSS / 自定义镜像 / API Key）。
- **跨平台话题聚类**：自动把多个平台围绕同一事件或技术的讨论聚为焦点卡片，标注 `跨平台热议` 与核心争议，点击卡片精准筛选对应讨论串。
- **HN 高赞评论交锋提炼**：递归按子回复树活跃度排序，并附带 Top 讨论串的高热回复，用少量 Token 还原评论区的正反观点与避坑结论；每条帖子均提供 **原文 ↗ / 原帖讨论 ↗** 直达链接。

![技术社区跨平台热议与 HN 评论要点](docs/screenshots/community.png)

---

## 省 Token 设计与大模型支持

为了避免每天自动抓取“烧 Token”，项目从架构层做了严格预算控制：

| 层次 | 策略 | 说明 |
| :--- | :--- | :--- |
| **第 0 层** | 阈值过滤 + SQLite 去重 | 跨天霸榜的论文、仓库、帖子绝不重复翻译 |
| **第 1 层** | `FAST_MODEL` 单次批量处理 | 仅对当日新增英文标题做批量翻译、打标签与跨平台聚类 |
| **第 2 层** | Top 焦点限额摘要 | 仅对头部高热社区帖抓取高赞评论提炼看点（可在设置中关闭为极简模式） |
| **第 3 层** | `SMART_MODEL` 按需触发 + 永久缓存 | 深度精读与项目拆解仅在你点击按钮时触发，生成后永久本地缓存 |

- 支持 **DeepSeek**、**Google Gemini**、**OpenAI**、**阿里百炼 Qwen** 以及任意 **自定义 OpenAI 兼容接口**。
- 支持为批处理与深度精读**分别配置模型与思考深度（Effort）**，并支持一键拉取远程 `/models` 列表。
- 设置弹窗内置 **Token 用量账本**，按日 / 按月 / 按任务类型透明统计消耗。

---

## Docker 快速启动（5 分钟本地部署）

```bash
# 1. 克隆仓库
git clone https://github.com/wmxxxxxxxx/frontier-daily.git
cd frontier-daily

# 2. （可选）复制环境变量模板；也可以启动后直接在网页右上角「设置」中可视化配置
cp .env.example .env

# 3. 构建并启动容器
docker compose up -d --build
```

> **国内网络环境加速构建**：如果拉取 Docker Hub 或 npm 包较慢，可指定镜像源：
> ```bash
> NODE_IMAGE=docker.m.daocloud.io/library/node:22-bookworm-slim \
> NPM_REGISTRY=https://registry.npmmirror.com \
> docker compose up -d --build
> ```

启动后访问 **http://localhost:3000**：
1. 点击右上角 **「设置」**，选择大模型服务商并填入 API Key（可点击「测试连通性」验证）。
2. 点击右上角 **「更新数据」**，立即抓取一次全维度真实数据（此后默认每天北京时间 **`07:30`** 自动运行，Cron 表达式可在设置中调整）。
3. 所有数据与 AI 缓存持久化在 **`./data/frontier.db`**，升级或重建容器不会丢失历史记录。

---

## 可选数据源与代理配置

所有以下配置均为**可选**，既可以在网页右上角「设置」中填入，也可以写入 `.env`：

| 变量 / 配置项 | 作用 | 是否必填 |
| :--- | :--- | :--- |
| `ARTIFICIAL_ANALYSIS_API_KEY` | 解锁模型 Intelligence Index、输出速度 `tok/s` 与首字延迟 `TTFT`（未填自动使用 LMArena ELO × OpenRouter 公开定价） | 可选 |
| `GITHUB_TOKEN` | 将 GitHub REST API 限额从 60 次/时提升至 5000 次/时，加速仓库元数据与 AI 拆解 | 可选 |
| `OPENALEX_API_KEY` | 提升学术论文检索配额 | 可选 |
| `LINUXDO_API_KEY` / `LINUXDO_API_USERNAME` | 使用授权账号访问 Linux.do Discourse JSON / RSS API | 可选 |
| `LINUXDO_FEED_URL` / `LINUXDO_BASE_URL` | 若匿名直连遇到 Cloudflare 人机校验，可填写授权 RSS（含 `api_key`）或自建 RSSHub / 镜像地址 | 可选 |
| `HTTP_PROXY` / `HTTPS_PROXY` | 镜像已内置 `NODE_USE_ENV_PROXY=1`，如需在容器内走本地代理访问受限源，取消 `docker-compose.yml` 中的注释即可 | 可选 |

---

## 数据隐私与安全

- 所有 API Key、Token 与抓取到的情报数据**仅保存在你本地的 `./data/frontier.db`**，不会上传至任何第三方服务（仅在你发起 AI 请求时发往你自行配置的大模型接口）。
- 设置接口 `/api/settings` 仅向前端返回脱敏掩码。
- [.gitignore](.gitignore) 与 [.dockerignore](.dockerignore) 已默认排除 `data/`、`*.db*`、`.env`、`.env.*`（保留 `.env.example`），避免误提交或打入镜像。

---

## 本地开发

```bash
npm install
npm run dev
```

常用脚本：
- `npm run typecheck` — TypeScript 类型检查
- `npm run build` — 生产构建（standalone 输出）
- `npm start` — 运行生产服务

## 技术栈

- **前端框架**：Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS + lucide-react + Recharts
- **数据存储**：SQLite (`better-sqlite3`, WAL 模式) + Drizzle ORM（启动自动建表与幂等列迁移）
- **数据采集**：`cheerio` + `hyparquet` / `hyparquet-compressors`（Node 原生解析 LMArena Parquet）+ `node-cron`
- **AI 编排**：统一 OpenAI-Compatible 双层客户端（支持独立 `reasoning_effort`、流式 SSE 后台解耦与并发去重）

## License

本项目采用 [MIT License](LICENSE) 开源。
