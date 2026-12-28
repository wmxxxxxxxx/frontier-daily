# Frontier Daily · 前沿日报

高信噪比的中文技术与多领域前沿情报聚合 Web 应用。采用 **Docker Compose 纯本地私有化部署**（SQLite 单文件持久化 + Horizon Python Sidecar），每天自动抓取全球前沿动态，结合双层大模型编排实现低成本中文汇总、多领域 AI 精编日报与按需深度精读，让你每天花 **5 分钟** 掌握前沿变化。

![Docker Compose](https://img.shields.io/badge/Deploy-Docker%20Compose-2563EB?style=flat-square)
![SQLite](https://img.shields.io/badge/Storage-SQLite%20Local-10B981?style=flat-square)
![Next.js 15](https://img.shields.io/badge/Stack-Next.js%2015%20%2B%20React%2019-111827?style=flat-square)
![Horizon Sidecar](https://img.shields.io/badge/Sidecar-Horizon%20v2.0-0EA5E9?style=flat-square)
![OpenAI Compatible](https://img.shields.io/badge/LLM-DeepSeek%20%7C%20Gemini%20%7C%20OpenAI%20%7C%20Qwen-6366F1?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=flat-square)

![今日 5 分钟晨报](docs/screenshots/briefing.png)

## 部署后你能得到什么

顶部导航栏涵盖六大核心视图：**今日晨报** · **模型榜单** · **论文雷达** · **GitHub 飙升** · **社区热议** · **Horizon 精选**。

### 1. 今日 5 分钟晨报
- 每天自动汇总全维度核心信号，由轻量大模型充当主编提炼**一句话头条**与 **3–5 条高信噪比要闻**。
- 2×2 核心速览卡片：首卡默认展示 **Artificial Analysis Top 5**（可一键切换 `WebDev` / `SWE-bench` / `Agent`），右下卡片默认展示 **Horizon 今日精选 Top 5**（可随时切回 `社区原帖`），配合论文雷达与 GitHub 周飙升直达入口。
- 支持按日期回溯历史晨报，内置深色 / 浅色主题切换。

### 2. 模型表现排名 & 性价比前沿（严格分赛道）
- **能力赛道严格分离**：默认首屏展示 **Artificial Analysis**（综合 Intelligence Index、价格、输出速度 `tok/s` 与首字延迟 `TTFT`），其次依次为 **编程与 Agent**（`LMArena WebDev` 优先，其次 `SWE-bench Verified` 真实代码库修复率与 `LMArena Agent`）、**通用对话 / 办公**（LMArena Text Arena）、**视觉理解**、**图像生成**、**视频生成**（如 Seedance / Veo / Sora），避免跨赛道混淆。
- **能力 vs 价格帕累托前沿图表**：配置 **Artificial Analysis API v2** 即可解锁完整智商分、速度与延迟对比；**未配置 Key 时**自动使用 **LMArena ELO × OpenRouter 公开定价** 免费绘制，并给出「高性价比 / 均衡主力 / 旗舰性能」三档推荐。
- 自动检测排名跃迁与领跑突破预警（Breakout Alert），支持仅看开源与模型/厂商筛选。

![模型表现排名与性价比前沿](docs/screenshots/models.png)

### 3. 计算机 / AI 论文关键词雷达 & 全文精读
- **关键词渗透率 & 月度曲线**：聚合 OpenAlex CS/AI、OpenReview 顶会（`ICLR 2026`、`ICML 2026`、`NeurIPS 2026`、`NeurIPS 2025`）、arXiv 与 HF Daily Papers（按 `submittedOnDailyAt` 归档并内置周末 1d 自动回退，避免空榜）。
- **Emerging Terms · 细粒度英文新词发现**：基于顶会作者关键词与标题 n-gram 纯本地统计（**0 Token 消耗**），严格保留纯英文原词（如 `code generation`、`mathematical reasoning`、`LLM agents`、`Group Relative Policy Optimization`、`agent memory`、`LLM-as-a-judge`、`Long-Horizon`），点击词条即可直达代表原论文。
- **多维度排序与双模式精读**：支持切换 **今日 / 近 7 天 / 近 30 天**，手动切换 **综合热度（默认）/ 最新发表 / HF 点赞 / 代码 Star** 排序；支持「摘要精读」与 **`arxiv.org/html` 分章节结构化全文精读**（自动抽取引言 / 方法 / 实验 / 结论、保留 LaTeX 公式与最多 3 张实验结果表），分别缓存。

![CS/AI 论文关键词雷达与英文新词发现](docs/screenshots/papers.png)

### 4. GitHub Star 飙升榜 & 30 天真实历史走势
- **三通道融合发现**：融合 **GitHub Trending HTML**、**GitHub Search API**（捕捉新建黑马爆款）与 **社区热议提及反查**，内置反刷榜过滤、`awesome`/合集类仓库一键隐藏与 NSFW 过滤。
- **多粒度 & 手动排序**：支持切换 **近 24 小时 / 近 1 周 / 近 1 月**，并可手动切换 **综合飙升（默认）/ 新增 Star / 总 Star** 排序；英文简介自动批量翻译并优先复用已缓存译文（单次未译上限 150 条）。
- **30 天校准走势 Sparkline**：通过 ClickHouse `github_events`（GH Archive）获取近 30 天趋势形态，并按真实区间增量校准，悬停查看每日估算增量与累计 Star。

![GitHub Star 飙升榜与多日走势](docs/screenshots/github.png)

### 5. 一键 AI 深度精读 & 项目架构拆解（永久缓存）
- 对任意论文、GitHub 仓库（4 通道 README 容错抓取：GitHub API → raw 主分支回退 → JSDelivr CDN，并结合目录树与最新 Release）或社区热帖，点击按钮即可通过 SSE 流式生成带边框 GFM 表格的结构化中文报告，实时显示推理思考进度。
- **后端解耦 + 永久缓存**：即使中途关闭抽屉或刷新页面，后台仍会完成生成并永久写入本地 SQLite；再次打开**秒开且 0 Token 消耗**，同一任务并发打开不会重复计费。

![AI 深度拆解抽屉（已缓存秒开）](docs/screenshots/ai-drawer.png)

### 6. 技术社区跨平台热议（三层省 Token 漏斗）
- 聚合 **Hacker News**、**Lobste.rs**、**V2EX**、**Linux.do**（支持授权 RSS / 自定义镜像 / API Key）以及 **Horizon 抓取回填的跨平台信号**，支持精确 **24h / 7 天** 时间窗筛选。
- **跨平台话题聚类**：自动把多个平台围绕同一事件或技术的讨论聚为 3/5 列自适应焦点卡片，标注 `跨平台热议` 与核心争议，点击卡片精准筛选对应讨论串。
- **HN 高赞评论交锋提炼**：递归按子回复树活跃度排序并提炼正反观点与避坑结论；每条帖子均提供 **原文 ↗ / 原帖讨论 ↗** 直达链接。

![技术社区跨平台热议与 HN 评论要点](docs/screenshots/community.png)

### 7. Horizon 精选（多领域 AI 精编中文日报）
- 基于开源项目 [Thysrael/Horizon](https://github.com/Thysrael/Horizon)（v2.0.0, MIT）以独立 Python Sidecar 容器（`frontier-horizon`）深度集成，直接嵌入顶部导航栏与今日晨报卡片。
- **全自动中文情报精编流水线**：多源抓取 → AI 0–10 分质量打分与跨源去重 → 可选联网查背景（`web_search`）与跨日历史前情串联（`history_search`）→ 输出带评分徽章、结构化「背景 / 影响 / 社区讨论」区块与可折叠参考链接的中文日报；同时将原始信号去重回填至 `社区热议`，联动反哺论文与 GitHub 热点发现。
- **自由指定系统内已配置模型**：复用系统设置中的 API Key（仅运行时注入内存，绝不明文落盘），支持在三种模式间一键切换：
  - **轻量模型全流程**（如 `deepseek-flash`）：速度最快、消耗最少；
  - **混搭模式（推荐）**（如 `deepseek-flash → deepseek-v4-pro`）：轻量模型初筛打分 + 精读模型深度撰写；
  - **精读模型全流程**（如 `deepseek-v4-pro`）：全程旗舰模型推理；
  - 支持独立切换 Horizon 思考深度（默认关闭高思考以防批量打分超时，也可选择跟随系统 Effort）。
- **开箱即用多领域预设 + 自由扩展与连通性体检**：
  - 默认开启 **AI / 计算机 + Crypto / Web3**（14 个实测直通渠道：Hacker News、OpenAI News、Hugging Face Blog、Simon Willison、vLLM Blog、SemiAnalysis、量子位、AIHOT 日报、CoinDesk、The Block、Decrypt、DL News、Vitalik Buterin、Wu Blockchain TG，内置专属 Crypto 评分规则自动过滤喊单噪音）；
  - 内置可一键开关的 **投资 / 财经** 与 **系统 / 安全 / 工程** 预设包；
  - **自由主题 AI 推荐 + 实时探活**：输入任意关注领域（如「美股 AI 算力投资」「具身智能」），AI 自动推荐 RSS / Reddit / Telegram / Google News 渠道并并发探活标注可达性；支持手工增删源及一键「检测全部源连通性」，单源失败自动跳过并在页面顶部展示各渠道健康诊断。

![Horizon 多领域中文精选日报](docs/screenshots/horizon.png)

---

## 省 Token 设计与大模型支持

为了避免每天自动抓取“烧 Token”，项目从架构层做了严格预算控制：

| 层次 | 策略 | 说明 |
| :--- | :--- | :--- |
| **第 0 层** | 阈值过滤 + SQLite 去重 | 跨天霸榜的论文、仓库、帖子绝不重复翻译 |
| **第 1 层** | `FAST_MODEL` 单次批量处理 | 仅对当日新增英文标题/仓库简介做批量翻译、打标签与跨平台聚类 |
| **第 2 层** | Top 焦点限额摘要 + Horizon 混搭编排 | 社区仅对头部热帖抓评提炼（可设为极简模式）；Horizon 默认用 `FAST` 初筛 + `SMART` 精编且关闭高思考 |
| **第 3 层** | `SMART_MODEL` 按需触发 + 永久缓存 | 论文/仓库深度精读仅点击时触发，生成后永久本地缓存，Horizon 日报按天入库复用 |

- 支持 **DeepSeek**、**Google Gemini**、**OpenAI**、**阿里百炼 Qwen** 以及任意 **自定义 OpenAI 兼容接口**。
- 支持为批处理与深度精读**分别配置模型与思考深度（Effort）**，并支持一键拉取远程 `/models` 列表；Horizon 精选可直接选用已配置的轻量 / 混搭 / 精读模型。
- 设置弹窗内置 **Token 用量账本**，按日 / 按月 / 按任务类型（含 `horizon_pipeline`）透明统计消耗。

---

## Docker 快速启动（5 分钟本地部署）

`docker-compose.yml` 采用**双容器编排**：
- `frontier-daily`：Next.js Web 主服务与采集调度器（宿主机 `http://localhost:3000`）；
- `frontier-horizon`：Horizon 2.0 Python 精编引擎 Sidecar（仅容器内网 `http://horizon:8100` 通信，不向宿主机暴露端口）。

```bash
# 1. 克隆仓库
git clone https://github.com/wmxxxxxxxx/frontier-daily.git
cd frontier-daily

# 2. （可选）复制环境变量模板；也可以启动后直接在网页右上角「设置」中可视化配置
cp .env.example .env

# 3. 构建并启动双容器
docker compose up -d --build
```

> **国内网络环境加速构建**：如果拉取 Docker Hub、npm 或 PyPI 较慢，可同时指定镜像源：
> ```bash
> NODE_IMAGE=docker.m.daocloud.io/library/node:22-bookworm-slim \
> NPM_REGISTRY=https://registry.npmmirror.com \
> PYTHON_IMAGE=docker.m.daocloud.io/library/python:3.11-slim \
> UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple \
> docker compose up -d --build
> ```

启动后访问 **http://localhost:3000**：
1. 点击右上角 **「设置」**，选择大模型服务商并填入 API Key（可点击「测试连通性」验证）。
2. 点击右上角 **「更新数据」**，立即抓取一次全维度真实数据（Horizon 容器就绪时会自动纳入同步；此后默认每天北京时间 **`07:30`** 自动运行，Cron 表达式可在设置中调整）。
3. 进入顶部 **「Horizon 精选」**，可点击「配置与模型」切换生成模型、开关领域预设、用 AI 扩展自定义关注源或一键检测全部源连通性。
4. 所有数据与缓存持久化在本地目录，升级或重建容器不会丢失历史记录：
   - **`./data/frontier.db`**：主 SQLite 数据库（含全部榜单、AI 永久缓存与 Horizon 入库日报）
   - **`./data/horizon`**：Horizon 每日归档（用于跨日历史前情串联）

---

## 可选数据源与代理配置

所有以下配置均为**可选**，既可以在网页右上角「设置」中填入，也可以写入 `.env`：

| 变量 / 配置项 | 作用 | 是否必填 |
| :--- | :--- | :--- |
| `ARTIFICIAL_ANALYSIS_API_KEY` | 解锁首屏 Artificial Analysis 智商榜、输出速度 `tok/s` 与首字延迟 `TTFT`（未填自动回退 LMArena ELO × OpenRouter 公开定价） | 可选 |
| `GITHUB_TOKEN` | 将 GitHub REST API 限额从 60 次/时提升至 5000 次/时，加速仓库发现、元数据与 AI 拆解 | 可选 |
| `OPENALEX_API_KEY` | 提升学术论文检索配额 | 可选 |
| `LINUXDO_API_KEY` / `LINUXDO_API_USERNAME` | 使用授权账号访问 Linux.do Discourse JSON / RSS API | 可选 |
| `LINUXDO_FEED_URL` / `LINUXDO_BASE_URL` | 若匿名直连遇到 Cloudflare 人机校验，可填写授权 RSS（含 `api_key`）或自建 RSSHub / 镜像地址 | 可选 |
| `HORIZON_SIDECAR_URL` | Horizon Sidecar 地址（Docker Compose 默认为 `http://horizon:8100`；本地未启动 Sidecar 时其他五大模块仍可独立运行） | 可选 |
| `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` | 镜像已内置 `NODE_USE_ENV_PROXY=1`，如需在容器内走代理，取消 `docker-compose.yml` 中的注释并保留 `NO_PROXY=localhost,127.0.0.1,horizon` | 可选 |

---

## 数据隐私与安全

- 所有 API Key、Token 与抓取到的情报数据**仅保存在你本地的 `./data/frontier.db`**，不会上传至任何第三方服务（仅在你发起 AI 请求时发往你自行配置的大模型接口）。
- **Horizon 密钥内存级隔离**：Horizon Sidecar 不持久化 API Key，仅在单次精编任务执行期间通过内存环境变量（`HORIZON_RUNTIME_API_KEY`）传递，任务结束后立即清除；配置 JSON 中仅保留占位变量名。
- 设置接口 `/api/settings` 仅向前端返回脱敏掩码。
- [.gitignore](.gitignore) 与 [.dockerignore](.dockerignore) 已默认排除 `data/`、`*.db*`、`.env`、`.env.*`（保留 `.env.example`），避免误提交或打入镜像。

---

## 本地开发与测试

```bash
npm install
npm run dev
```

常用脚本：
- `npm run typecheck` — TypeScript 类型检查
- `npm test` — 运行核心模块与 Horizon 接口单测（`tsx --test tests/*.test.ts`）
- `python3 -m unittest discover -s horizon-sidecar/tests -v` — 运行 Horizon Python Sidecar 桥接层单测
- `npm run build` — 生产构建（standalone 输出）
- `npm start` — 运行生产服务

## 技术栈

- **前端框架**：Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS + lucide-react + Recharts + react-markdown (`remark-gfm`)
- **数据存储**：SQLite (`better-sqlite3`, `DELETE` 回滚日志 + `FULL` 同步，兼容 macOS Docker VirtioFS 挂载) + Drizzle ORM（启动自动建表与幂等列迁移）
- **数据采集**：`cheerio` + `hyparquet` / `hyparquet-compressors`（Node 原生解析 LMArena Parquet）+ `node-cron`
- **AI 编排**：统一 OpenAI-Compatible 双层客户端（支持独立 `reasoning_effort`、流式 SSE 后台解耦与并发去重）
- **Horizon Sidecar**：Python 3.11 + `uv` + Starlette / Uvicorn + [Thysrael/Horizon](https://github.com/Thysrael/Horizon) v2.0.0

## 致谢与 License

- Horizon 精选引擎基于开源项目 [Thysrael/Horizon](https://github.com/Thysrael/Horizon)（MIT License）构建。
- 本项目采用 [MIT License](LICENSE) 开源。
