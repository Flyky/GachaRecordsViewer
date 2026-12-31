# GachaRecordsViewer

抽卡记录管理与分析 Web App，[GenshinGachaRecords](https://github.com/Flyky/GenshinGachaRecords) 的重写版本。

[R31 游戏切换](docs/r31-games.md) 已接入原神与 FGO 国服导航。FGO 已支持[登录 JSON 导入、档案合并和导出](docs/r34-fgo-login.md)以及[御主档案概览](docs/r35-fgo-overview.md)。管理员可在「资源数据 → FGO 国服」[刷新物品字典和历史卡池](docs/r33-fgo-resources.md)。

第一版功能与部署资料已整理。Debian 下的 Docker Compose 和原生 Node.js／systemd 操作见 [Debian 部署指南](docs/debian-deployment.md)；按最新安排，目标环境验证由用户稍后自行进行。

[R38 FGO 召唤记录](docs/r38-fgo-records.md) 支持按卡池、日期、物品和星级查询明细，在历史卡池中查看记录完整度和跳转补查。

[R39 FGO 统计分析](docs/r39-fgo-analysis.md) 支持按卡池查看物品分组、年月折线图和每日召唤热力图。

[R40 FGO 欧非分析](docs/r40-fgo-luck.md) 支持查看五星从者出率、UP 占比、获得间隔和逐池保底推算。升级后建议刷新 FGO 历史卡池和物品字典。

[R41 FGO 从者图鉴](docs/r41-fgo-servants.md) 支持查看持有状态和历史收藏，按职阶、星级及养成条件筛选，逐张查看技能、宝具、羁绊和冠位等信息。

[R42 FGO 备份与履历](docs/r42-fgo-archive.md) 支持按御主备份和合并恢复、导入国服召唤履历 JSON、导出逐抽 CSV。

## Debian 部署入口

[R37 FGO 手动刷新](docs/r37-fgo-sync.md) 在「FGO → 数据管理」中提供登录快照、召唤履历增量合并及任务历史。确认刷新可能使正在游戏的账号掉线。无需新增配置或数据库迁移。

[R36 FGO 账号授权](docs/r36-fgo-accounts.md) 新增迁移 0006。升级前备份数据库和包含主密钥的配置文件，重新构建并启动后自动迁移。

[R32 FGO 档案](docs/r32-fgo-archives.md) 新增数据库迁移 0005，升级前请备份数据库及配置，重新构建并启动后会自动执行迁移。

[R30 管理设置](docs/r30-admin.md) 增加字典来源切换、账号详情和活动时间。对应数据库迁移 0004。

- [Debian：Docker 与原生 Node.js 完整步骤](docs/debian-deployment.md)
- [容器备份、恢复与升级](docs/operations.md)
- [配置字段与初始化规则](docs/deployment.md)

本轮提交默认只保留本地，未自动 push。服务器从 GitHub 克隆前，请确认所选提交已包含 Dockerfile、Compose 和 deploy 目录，或直接上传对应源码。

## 本地运行

需要 Node.js 24 LTS 和 pnpm 11.25.0。先确认 `node --version` 为 `v24.x`；项目不会修改系统全局 Node 安装。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

开发页面：[http://127.0.0.1:5173](http://127.0.0.1:5173)。API 默认监听 `127.0.0.1:3000`，Vite 将 `/api` 转发给 API；共享包在开发时自动编译。

生产构建与启动：

```sh
pnpm build
pnpm start
```

此时单个服务在 [http://127.0.0.1:3000](http://127.0.0.1:3000) 提供前端和 API。`GET /api/health` 是进程存活检查，`GET /api/ready` 检查数据库是否可查询；两者都不检查米游社。

首次启动默认使用 SQLite，在 `data/` 下生成 `config.toml` 和数据库。管理员随机密码与凭证加密密钥都在配置中；缺少字段时自动补齐。停止后直接修改配置再 `pnpm start`，无需环境变量；切换空 PostgreSQL 库不再校验旧部署标记。接口用法见[认证与管理员 API](docs/auth-api.md)，配置与兼容规则见[启动配置](docs/deployment.md)。开发代理固定使用 API 的 3000 端口。

支持 Nginx 子路径：将配置的 `[server].public_url` 设为 `https://xxx.com/gacha/`，Nginx 保留前缀转发，重启即可，不需要按路径重编前端。管理员地址为 `/gacha/admin`。参见 [Nginx 示例](deploy/nginx-subpath.conf.example)。Docker 环境变量仅用于初始化配置，之后以 config.toml 为准。

普通用户从 `/login` 登录，在 `/settings` 修改密码。管理员直接输入 `/admin` 访问；普通页面不提供管理入口。管理员创建账号后，普通用户使用 `12345678` 首次登录，密码提醒可以暂时忽略。页面使用说明见 [R05 账号页面](docs/account-pages.md)。

登录后从「数据管理」或 `/data` 导入 UIGF 文件，预览后勾选 UID 再确认；通过档案选择器切换概览与导出目标。支持 UIGF v4.0/v4.1/v4.2，重复记录自动去重。具体步骤与提示见 [R08 数据管理](docs/data-management.md)。

从「查询记录」或 `/records` 筛选当前 UID 的时间、卡池、物品类型、星级和名称，查看完整历史计算的累计与五星间隔。接口与计数含义见 [R09 记录查询](docs/record-query.md)。

从「统计分析」或 `/analysis` 查看物品分栏、月度折线和全年 Daily 热力图，支持图例切换、缩放、年份／卡池筛选及 0 抽日期提示。页面说明见 [R11 统计分析](docs/analysis-pages.md)，数量与时区规则见 [R10 分析 API](docs/analysis-api.md)。

从“米游社账号”或 `/accounts` 使用 App 扫码、手动导入、重新授权、本人 Token 查看／复制和解绑。选择绑定 UID 后可创建刷新、查看逐池进度、重试失败池和取消；授权获取手册在 `/help/miyoushe`。页面与隐私行为见 [R15 使用说明](docs/community-pages.md)。后续验证优先复用加密授权，需要扫码时仍会最后询问用户后再开始。

[R14 在线刷新 API](docs/sync-api.md) 支持按卡池后台拉取、增量去重、完整重扫、任务进度、失败池重试和取消；重启保留已写记录，中断任务可重试。已有长期历史不会因上游窗口变化被删除。凭证和扫码接口见 [R12](docs/community-api.md)／[R13](docs/miyoushe-qr-api.md)。

## 工程命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 共享包 watch、API watch、Vite 同时运行，退出时一并停止 |
| `pnpm build` | 按依赖顺序构建共享包、服务端与前端 |
| `pnpm start` | 启动已经构建的服务端并提供 SPA |
| `pnpm typecheck` | 检查服务端、共享类型和 Vue 代码 |
| `pnpm lint` | ESLint 检查，警告也视为失败 |
| `pnpm test` | 服务、provider、SQLite 与配置测试；设置 `TEST_DATABASE_URL` 后包含真实 PostgreSQL 集成测试 |
| `pnpm probe:miyoushe --region cn_gf01` | 本人扫码后，只读验证官服授权与少量祈愿分页；不保存凭证 |

目录：`apps/server` 为 Fastify，`apps/web` 为 Vue，`packages/contracts` 为共享 API 类型与应用标识，`packages/providers` 为上游适配与 R02 探针，`packages/db` 为仓储、双数据库 Schema 和迁移。其余业务模块在对应轮次建立。

`packages/gacha-core` 提供无损记录排序、游戏时区、组内计数与本地物品补全；规则、来源和更新步骤见 [R06 领域逻辑](docs/gacha-core.md)。

`packages/uigf` 固化 v4.0/v4.1/v4.2 标准并负责解析与导出；API、冲突规则和限制见 [R07 UIGF 导入导出](docs/uigf-import-export.md)。

探针参数、扫码步骤、脱敏输出和已实测边界见 [R02 使用说明](docs/miyoushe-probe.md)。

## 第一版计划

支持本地多账号、管理员创建 / 重置账号、UIGF v4.x 原神导入导出、完整记录查询和既有统计分析，以及米游社授权与手动刷新。数据库默认 SQLite，可配置 PostgreSQL。官服授权、五池当前窗口刷新及本机容器结果见[验收参考](docs/v1-acceptance.md)；Debian 目标环境由用户自行验证。

技术方案为 Node.js 24 LTS + TypeScript + Fastify 5，前端采用 Vue 3 + Vite + Naive UI + ECharts，Drizzle 分别适配两种数据库。

- [逐轮实施计划与进度](docs/implementation-plan.md)：R00 规划，R01–R16 逐步实现、验证、每轮 commit。
- [前期文档入口](docs/README.md)
- [需求规格与验收标准](docs/requirements.md)
- [UIGF 与米游社调研](docs/research-uigf-miyoushe.md)
- [技术架构](docs/architecture.md)
- [米游社授权获取手册](docs/miyoushe-authorization-guide.md)

真实抽卡记录、部署配置、数据库和账号凭证不提交到仓库。旧格式 JSON 的导入与历史迁移均不实现，直接参考用户提供的 UIGF v4.1 文件。

R18 已在 `/data` 加入原神祈愿链接导入，提供 Windows 本地提取脚本和说明；`/miyoushe` 提供当前用户所有已添加米游社账号下原神、星穹铁道、绝区零国服角色的一键签到。真实账号与部署环境仍需用户自验。千星奇域、星铁／绝区零抽卡及角色战绩页面未开放。
