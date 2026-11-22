# R28：米游社 V2 凭证适配

更新：2026-11-22。

## 背景与调查结果

11 月 20 日起，上游开始逐步切换凭证及相关接口。参考项目在 11 月 21 日更新了 V2 适配：

- [MiyoQian 的 V2 更新](https://github.com/Marchen-orz/MiyoQian/commit/6366dec8720ca63ff324125400e70110886a24bf)。
- [TeyvatGuide 的 V2 凭证请求实现](https://github.com/BTMuli/TeyvatGuide/blob/cce4ad5836c94f472b560b394bb3a875a1d8261e/src/request/passportReq.ts)及 [Cookie 字段处理](https://github.com/BTMuli/TeyvatGuide/blob/cce4ad5836c94f472b560b394bb3a875a1d8261e/src/utils/account/accountCookie.ts)。

编码前经用户明确授权进行一次官方接口只读排查：二维码可以生成；用户原 Cookie Token 查询角色返回 -100；其 SToken 可通过新接口兑换两种 V2 凭证，成功查询四个绑定档案及原神签到状态，并生成祈愿 AuthKey。旧接口当时仍能换出可用 V1 Token，因此不能认为所有旧接口已同时下线，也不能单凭页面通用提示确认某次扫码的具体失败环节。

## 实现

### 统一换票及 Cookie

SToken 补充 LToken、Cookie Token 改为 POST `https://passport-api.mihoyo.com/account/ma-cn-session/app/exchange`，目标类型分别为 2、4，源类型为 1。请求使用独立通行证 SDK 2.44.0 参数及包含完整实际请求体的 DS 签名。SToken 只出现在该请求体，不放在 URL 参数或 Cookie 中。

校验响应凭证类型、非空值以及返回的账号 ID / MID（如提供），拒绝身份不一致。遇官方人机验证、过期、取消或网络错误时保留原有失败处理，不向旧接口回退。

- 角色查询：`account_id_v2`、`account_mid_v2`、`cookie_token_v2`。
- LToken 身份校验：`ltuid_v2`、`ltmid_v2`、`ltoken_v2`，仍核对返回身份。
- 签到：使用同一 V2 Cookie 构造规则。原有三个游戏的 `/event/luna/<游戏>/info|sign` 及 `x-rpc-signgame` 已符合新路径，本轮保留。
- 祈愿刷新：换取 V2 Cookie Token 查询绑定角色，继续通过 SToken 生成角色对应的 AuthKey。
- 充值：有 SToken 时每次准备请求均换取新 Cookie Token；支付 SDK 同时携带旧字段别名，但其值与本次 V2 凭证完全一致，不混用旧缓存 Token。已有订单不自动重建，保留原有防重复下单和未知结果保护。

签到与充值内部换票使用同一个设备上下文。二维码生成、确认、保存的设备和原登录会话约束保留。

### 已保存账号

加密凭证包增加内部 `webTokenVersion: 2` 标记，不修改加密格式、密钥、数据库结构或配置。

- 「重新校验」或手动重新导入含有效 SToken、MID 的凭证时，重新兑换、校验并保存整组凭证。
- 签到、充值首次读取没有上述标记的旧凭证时，若存在 SToken 和 MID，先完成同样的校验，再一次性替换加密凭证。任务在替换之后才捕获新凭证版本。
- 更新失败时不覆盖旧凭证。成功后保留原米游社账号、游戏档案和抽卡记录；凭证版本变更仍受现有事务、并发及任务保护约束。
- 只有旧网页 Token、没有有效 SToken 的账号无法自动兑换，需导入有效 V2 凭证或重新扫码。
- 祈愿同步每次直接用保存的 SToken 换取新 Cookie Token，不依赖旧网页凭证；不会在正在运行的同步任务中改写凭证版本。

手动导入仍接受既有 JSON 字段名，额外识别 `account_mid_v2`、`ltmid_v2` 作为 MID。V2 网页凭证须同时提供匹配 MID；相互冲突的账号、MID、Token 别名仍拒绝。不会仅更换字段名就把 V1 Token 当作有效 V2 Token。

### 扫码失败提示

扫码状态增加可选 `failure: { stage, upstreamCode? }`，仅返回失败阶段和数值错误码。页面区分生成二维码、读取扫码结果、兑换 V2 凭证、校验身份、读取角色、保存授权，并补充原先缺少的失败提示。

不返回原始上游错误、响应、Cookie、Token、AuthKey 或额外个人信息。原有会话隔离、取消、超时和防止取消后保存授权的保护继续生效。

## 部署及验证

正常拉取、安装依赖、构建并重启即可；没有新增依赖、配置项、数据库迁移或启动验证。无需清空数据库、删除米游社账号或更换凭证密钥。升级后可先在米游社账号页执行「重新校验」。

本轮使用合成响应验证换票签名、V2 Cookie、身份匹配、旧凭证首次更新及失败保留、扫码错误脱敏、祈愿同步、三游戏签到与充值防重复下单。实际扫码、签到和支付留给用户回归；前述真实接口结果属于编码前的只读调查，不等同于完整产品链路验收。

验证结果：12 个相关测试文件通过，133 项通过、25 项外部数据库条件用例跳过；涉及的前后端类型检查、生产构建及改动范围 lint 通过。既有分析图表大于 500 KB 的构建提示保留。本轮没有新增真实账号调用、扫码、签到、下单、浏览器或 Docker / PostgreSQL 实机测试。
