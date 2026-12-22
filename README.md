# 野球局 · 校园组局助手

[![CI](https://github.com/Kyle-forever/volleyball/actions/workflows/ci.yml/badge.svg)](https://github.com/Kyle-forever/volleyball/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/Kyle-forever/volleyball/actions/workflows/deploy.yml/badge.svg)](https://github.com/Kyle-forever/volleyball/actions/workflows/deploy.yml)

线上体验：<https://kyle-forever.github.io/volleyball/>

把一句约球想法，变成一场打得成的球。

野球局支持校园排球、足球、篮球、乒乓球、网球和羽毛球：组织者说一句“周五晚想约 18 个人，新手多，最好同时开两场”，系统结合**球局时段的风况**、**场地数量**、**人数与位置偏好**，生成一份可检查、可修改、可执行的组局方案；球友报名、退出、天气变化后，方案会重新计算并告诉你“变了什么”。

> 赛题方向：第二十届全国大学生软件创新大赛 · 赛题 2「AI 融入日常」——多人协作、偏好汇总、候选方案、可调整。

> 应用源码、测试、数据库脚本和详细文档均位于 [`volleyball/`](volleyball/) 目录；根目录只保留项目说明与 GitHub Actions 工作流。

## 它解决什么问题

- 群里接龙 60 条消息，还是没定下来几点、几块场、谁跟谁一队；
- 到了场才发现风太大，高球全飘，白跑一趟；
- 18 个人站在场边，组织者凭感觉分队，打完有人一局没上。

野球局把这三件事变成一条链路：**说需求 → 看风况 → 出方案 → 发布报名 → 变化重算 → 到场执行**。

## 评审维度速览

| 维度 | 本作品的对应实现 |
| --- | --- |
| 创新性 | 自然语言需求理解 + 确定性分队/轮换求解；LLM 与规则校验分工；按球局时段取天气窗口；六种运动统一组局；本地姿态复盘、用户画像推荐与可解释智能补人 |
| 应用价值 | 面向校园野球真实痛点；组织者与球友双向闭环；天气/场地/人数/位置/可约时段综合决策；隐私保护与断网兜底 |
| 软件技术 | React + TypeScript + Vite；纯函数领域层；Supabase Auth + RLS + 安全 RPC；Open-Meteo；MediaPipe 本地推理；LLM 解析白名单校验与规则兜底 |
| 软件工程质量 | 领域层/组件单元测试；GitHub Actions CI（typecheck、lint、test、build）；Pages 自动部署；ADR、架构说明、测试计划、AI 使用说明与合规说明 |

## 核心能力

| 能力           | 说明                                                                                                                                                                                                             | 代码位置                                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 自然语言组局   | 一句话解析成结构化草稿；LLM 不可用时自动回退本地解析                                                                                                                                                             | `volleyball/src/domain/intent.ts`、`volleyball/src/data/intent.ts`                                                                                     |
| 风况时段决策   | 按球局开始时间取预报窗口，给出“适合开局 / 谨慎确认 / 建议改期”和触发原因                                                                                                                                         | `volleyball/src/domain/weather.ts`                                                                                                          |
| 发布后天气改期 | 发布后天气变化时详情页提醒所有人；发起人发起改期投票，报名球友投票或保留原时间；确认后更新球局时间并按新时间重新分队 | `volleyball/src/domain/reschedule.ts`、`volleyball/src/data/reschedule.ts`、`volleyball/src/components/ReschedulePanel.tsx` |
| 可解释分队     | 先按实力蛇形均衡，再做位置修复与局部搜索；输出每队角色分布与平均经验；可视化球场点选球员可自行修改位置、水平并换位                                                                                                   | `volleyball/src/domain/plan.ts`、`volleyball/src/components/TacticalCourt.tsx`                                                                         |
| 轮换安排       | 圆桌轮转算法生成每局对局与轮休，保证上场次数均衡                                                                                                                                                                 | `volleyball/src/domain/plan.ts`                                                                                                             |
| 方案 diff      | 人数/报名变化后展示“变了什么”，由组织者决定是否接受                                                                                                                                                              | `volleyball/src/domain/diff.ts`                                                                                                             |
| 开场执行       | 签到确认到场 → 逐局开始/结束/跳过 → 按实际到场重算方案                                                                                                                                                           | `volleyball/src/domain/session.ts`、`volleyball/src/components/SessionRunner.tsx`                                                                      |
| 本场复盘       | 到场率、完成局数、每人上场/轮休/等待、场地利用率与下次建议                                                                                                                                                       | `volleyball/src/domain/session.ts`、`volleyball/src/components/ReviewCard.tsx`                                                                         |
| 本地动作复盘   | 浏览器本地提取姿态关键点，给出垫球姿势建议；视频不上传，提肩仅作建议项                                                                                                                                           | `volleyball/src/domain/bumpReview.ts`、`volleyball/src/services/poseAnalyzer.ts`                                                                       |
| 发布与报名     | Supabase 认证 + RLS + 容量安全 RPC；断网时切换本地演示存储                                                                                                                                                       | `volleyball/src/data/games.ts`、`volleyball/supabase/schema.sql`                                                                                       |
| 场地选择与筛选 | 发布时选择到场球场，找球局时按球场筛选，可叠加“还有空位”                                                                                                                                                         | `volleyball/src/components/PlanView.tsx`、`volleyball/src/components/GameList.tsx`                                                                     |
| GPS 距离       | 浏览器定位计算到各球场距离，按距离推荐/排序；失败自动回退手动选择                                                                                                                                                | `volleyball/src/data/geolocation.ts`、`volleyball/src/domain/geo.ts`、`volleyball/src/components/GameList.tsx`                                                    |
| 自定义场地数量 | 草稿与发布支持设置最多同时开 1—6 块场地，超出命名球场的部分按虚拟槽位排轮换                                                                                                                                      | `volleyball/src/domain/draft.ts`、`volleyball/src/domain/plan.ts`、`volleyball/src/components/Planner.tsx`                                                        |
| 个人中心       | 从“我的”或右上角头像进入，查看我发起/我报名的球局统计与列表，编辑昵称、水平和位置偏好，上传头像与背景图                                                                                                          | `volleyball/src/components/ProfileCenter.tsx`、`volleyball/src/domain/profile.ts`、`volleyball/src/data/games.ts`                                                 |
| 球友社区与球友 | 顶部“社区”进入论坛发帖/评论/点赞，支持查看我的帖子和搜索帖子，点击帖子/评论作者头像可查看主页并加好友；顶部“球友”进入球友搜索、好友申请与私信，头像可查看对方公开主页；顶部“球友/社区”显示好友申请与评论消息提醒 | `volleyball/src/components/CommunityModal.tsx`、`volleyball/src/components/PublicProfileModal.tsx`、`volleyball/src/domain/community.ts`、`volleyball/src/data/community.ts` |
| AI 智能补人（排球位置缺口分析） | 仅支持排球：房主先看排球位置缺口，再结合可约时段、好友关系、水平和历史活跃获得可解释推荐；发送球局邀请卡片，接受后自动报名并可继续私信 | `volleyball/src/domain/smartFill.ts`、`volleyball/src/data/smartFill.ts`、`volleyball/src/components/SmartFillModal.tsx`                                          |
| 用户画像与推荐 | 汇总常用运动、擅长位置、空闲时间、参与频率、常一起打球的球友和个人水平；首页推荐契合的球局，可查看或标记暂不感兴趣                                                                                               | `volleyball/src/domain/userInsights.ts`、`volleyball/src/components/RecommendationCard.tsx`、`volleyball/src/components/ProfileCenter.tsx`                        |
| 正式阵容同步   | 仅支持排球：已报名球友或队长在模拟站位页发布正式阵容，所有已报名队员实时同步并高亮自己的位置；队长可以调整所有球员站位、位置和分队，普通成员只能调整自己的站位（可与同队球员或同队空位互换）和位置偏好，调整后也能点击“确认同步给所有人”更新正式阵容；站位轮转（单队轮转、双方轮转、复原站位）所有已报名球友都可操作，作为站位演示；报名名单变化后自动标记失效并提示重新发布，其他运动安全降级为“仅支持排球”提示 | `volleyball/src/domain/lineup.ts`、`volleyball/src/data/lineups.ts`、`volleyball/src/components/RegisteredCourt.tsx`                                              |
| 球局修改与位置 | 房主发布球局后可修改开始时间、地点、室内外和场地；已报名的排球球友可在球局详情中随时调整自己的位置偏好                                                                                                             | `volleyball/src/domain/gameEdit.ts`、`volleyball/src/components/GameManagement.tsx`、`volleyball/src/components/GameDetails.tsx`                                  |
| 全站刷新       | 任意页面与弹窗右下角常驻刷新按钮：重新拉取最新球局、天气、账号资料与历史，并让当前挂载的聊天、社区、个人中心、补人、球友主页等数据同步刷新                                                                       | `volleyball/src/data/refreshBus.ts`、`volleyball/src/components/RefreshButton.tsx`                                                                     |

## 多运动版上线

1. 在已有的 Supabase 项目中按顺序执行 `volleyball/supabase/migrations/` 下所有迁移（`202612150001_multi_sport.sql`、`202612150003_*.sql`、`202612150004_multi_position_signup.sql`、`202612150005_court_type.sql`、`202612150006_game_host_controls.sql`、`202612150007_username_login.sql`、`202612150008_*.sql`、`202612150009_profile_images.sql`、`202612150010_community.sql`、`202612150011_community_notifications.sql`、`202612160012_smart_fill_invites.sql`、`202612220013_game_lineups.sql`、`202612220014_game_edit_positions.sql`、`202612220015_lineup_participants.sql`）；或在全新项目中执行幂等的 `volleyball/supabase/schema.sql` 与迁移，或直接执行 `volleyball/supabase/setup.sql`。原有球局默认为排球，所有报名保留。
2. 用 `volleyball/supabase/functions/parse-intent/index.ts` 更新 Edge Function，使大模型提示覆盖六种运动、多位置报名与自定义场地数量。沿用现有 Secrets 和鉴权配置。
3. 在 GitHub Pages 部署此版本。新运动的场地名称由创建者填写，排球仍使用原来的三个场地。

### 账户名登录说明

- 注册和登录改为「账户名 + 密码」；账户名为 3—20 位字母、数字或下划线，不区分大小写且不能重复。
- Supabase Auth 内部仍使用邮箱字段：前端把账户名映射为 `<账户名>@kyle-forever.github.io` 的隐藏邮箱，因此即使尚未执行迁移 0007，`auth.users` 的邮箱唯一性也能保证账户名不重复。
- 迁移 0007 额外在 `profiles.username` 上建立唯一索引并同步注册信息，用于注册前查重；旧版本用邮箱注册的账号仍可在登录框输入原邮箱和密码登录。

### 头像与背景图说明

- 在个人中心「个人资料」中可上传头像和背景图；头像显示在顶部导航和个人中心，背景图显示在个人中心顶部。
- 上传前在浏览器本地居中裁剪（头像 1:1、背景 8:3）并压缩为 JPEG，云端存入 Supabase Storage 的 `profile-images` 公共桶，`profiles.avatar_url` / `profiles.cover_url` 保存公开地址；本地演示模式保存在浏览器 localStorage。
- 迁移 `202612150009_profile_images.sql` 会创建存储桶和“本人目录可写、所有人可读”的 Storage 策略。若上传提示存储桶不存在，请先在 Supabase SQL Editor 执行该迁移。

### 社区、好友与私信说明

- 顶部“社区”入口需要登录，只包含论坛：支持六个运动分类的发帖、评论、点赞，帖子作者可删除自己的帖子和评论；点击帖子、评论或评论通知里的作者头像可打开对方主页，按好友关系显示「加好友」「通过好友申请」「申请已发送」或「已是好友」。
- 顶部“球友”入口需要登录，打开后包含“球友”和“私信”两个栏目：可按账户名或昵称搜索用户、发送好友申请，收到申请后可同意或拒绝；互为好友后可发送私信。
- 在球友搜索结果、收到的申请、我的好友、我发出的申请和私信会话顶部，点击对方头像即可查看公开主页：头像、背景图、昵称、账户名、水平、偏好位置、是否接收球局邀请，以及发起球局、参与球局、社区发帖数量；可约时段等隐私设置不会展示给其他人。
- 云端数据存放在 `forum_posts`、`forum_comments`、`forum_post_likes`、`friendships`、`direct_messages` 表中，开启 RLS 限制写入权限，私信仅好友之间可发送；本地演示模式使用浏览器 localStorage 模拟数据。
- 迁移 `202612150010_community.sql` 需先在 Supabase SQL Editor 执行；若提示社区功能尚未启用，就是尚未执行该迁移。
- 论坛支持在「全部帖子 / 我的帖子」之间切换，并可按标题、正文或作者搜索帖子（在当前已加载的帖子中筛选）。
- 顶部“球友”显示待处理的好友申请数量，“社区”显示自己帖子收到的未读评论数量；社区弹窗里的“评论消息”区会列出最近评论，打开后自动标记为已读。
- 评论已读状态存放在 `community_comment_reads` 表，需要先执行迁移 `202612150011_community_notifications.sql`；若提示消息提醒尚未启用，就是尚未执行该迁移。

### 发布后天气改期说明

- 已发布、未开始且未结束的球局详情页会显示「开球前天气与改期」：所有访问者能看到当前天气提醒；登录并已报名的球友可以查看改期投票，发起人可发起投票并确认最终时段。
- 仅室外球局在天气不为“适合开局”时由发起人发起改期；候选时段最多 2 个，由现有天气数据自动挑选，报名球友也可以投票“保留原时间”。
- 投票事件通过局内聊天同步给报名球友；发起人确认改期后会更新球局开始时间，正式阵容随之失效并按新时间重新自动分队。
- 该功能复用现有 `game_messages`、球局更新与正式阵容表，不需要新的 SQL 迁移。

### AI 智能补人与球局邀请说明（排球位置缺口分析，仅支持排球）

- 首版仅支持排球球局，做的是**排球位置缺口分析**：房主在未满员、未开局且尚未开始的球局详情中点击「AI 智能补人 · 排球位置缺口分析」，系统先分析主攻、副攻、二传、接应、自由人等位置的缺口，再结合明确标记的可约时段、好友关系、水平和历史活跃给出可解释推荐；历史活跃时段只给弱参考，不会冒充“有空”。非排球球局不显示该入口。
- 推荐完全由确定性规则评分，不调用大模型；每条推荐展示分数档位和匹配依据，房主可自行选择是否邀请。
- 在个人中心「球友提醒」一栏可开启「接收球局邀请」并勾选每周上午/下午/晚上可约时段；未开启的球友不会被推荐或邀请。
- 发送邀请后会在私信中生成邀请卡片；对方可接受（自动报名球局，由 RPC 处理满员与并发）或填写原因拒绝，房主可撤回未回复的邀请，24 小时未处理自动过期。接受过邀请的双方即使不是好友也可继续私信。
- 需要先在 Supabase SQL Editor 执行 `volleyball/supabase/migrations/202612160012_smart_fill_invites.sql`；若提示智能补人或球局邀请尚未启用，就是尚未执行该迁移。

### 球局修改与自主位置

- 房主在球局详情页展开「管理球局」，可以修改开始时间、地点、室内外和 1-3 块场地；已关闭或已结束的球局不能修改。
- 排球球局已报名的球友，可以在详情页的「我的位置」中随时调整自己的位置偏好（至少 1 个、最多 6 个，不能重复）；这不会改变已发布的正式阵容，需要时由队长或已报名球友重新确认发布。
- 需要先在 Supabase SQL Editor 执行 `volleyball/supabase/migrations/202612220014_game_edit_positions.sql`；若提示修改尚未启用，就是尚未执行该迁移。

### 站位调整权限

- 球局详情「正式阵容与站位」中，队长（房主）可以调整所有球员的站位、位置、水平、分队按钮、智能平衡、重新分队和模拟离场；普通成员只能点击自己的站位，再与同队球员或同队空位互换，也可以调整自己的位置偏好，不能选中或修改其他球员，也不能使用智能平衡、重新分队和模拟离场。
- 单队轮转、双方轮转和复原站位是站位演示功能，所有已报名球友（包括普通成员）都可以操作；轮转不会改变已确认的正式阵容，正式阵容的站位与位置仍由成员自己的调整和“确认同步给所有人”提交。
- 队长和所有已报名球友都可以点击「发布正式阵容 / 确认同步给所有人」更新正式阵容；普通成员调整自己的站位并确认后，所有已报名球友的页面都会实时同步，未确认前只在本页生效。
- 需要先在 Supabase SQL Editor 执行 `volleyball/supabase/migrations/202612220015_lineup_participants.sql`；该迁移允许已报名球友和发起人发布或更新正式阵容；若提示没有权限，就是尚未执行该迁移。

### 本地动作复盘说明

- 首页「练完了？复盘一个动作」支持选择 5–15 秒的垫球视频，在浏览器本地用 MediaPipe Pose Landmarker 抽帧分析，视频只在本机处理，不会上传或保存。
- 结果包含准备、平台、结束三帧关键姿态示意，以及屈膝准备、肘关节伸直、双腕并拢、前臂端平、蹬地送髋和身体前倾等提示；“提肩”只作为建议项，不计入姿态参考分。
- 首次分析会加载随站点部署在本地的 WASM 和姿态模型（`volleyball/public/models/pose/`，约 21 MB，来源与许可见该目录 README），加载完成后可离线分析。
- 画面里看不到排球，因此结果只用于身体姿态参考，不能判断触球时机、精确触球点或落点；建议从侧面固定镜头拍摄并让全身入镜。

### 用户画像与首页推荐说明

- 个人中心新增「系统了解」页，汇总常用运动、擅长位置、空闲时间、历史参与频率、常一起运动的球友和个人水平；资料里明确填写的空闲时段优先，没有填写时才用历史参与时段作为推断参考，并标明“根据历史参与推断”。
- 位置偏好以个人资料为主，同时参考历史报名位置；个人水平来自资料中的水平设置。
- 首页推荐只选择 14 天内、未来、未满员且用户尚未报名的球局；排球会额外检查位置缺口。用户设置了明确空闲时段时，只推荐时段匹配的球局；没有设置时才使用历史时段做弱参考。没有位置、时间或球友等契合信号时不硬推。
- 点击「查看球局」打开球局详情，点击「暂不感兴趣」会在浏览器本地记住该球局，不再重复推荐（最多记录 50 条）。此功能复用现有球局和个人资料数据，不需要执行新的 SQL 迁移。

## 快速开始

```bash
cd volleyball
pnpm install
pnpm dev
```

打开终端提示的地址（默认 `http://localhost:5173/volleyball/`）。不配置任何环境变量也能运行：

- 球局数据优先走仓库内置的公开 Supabase；接口不可用时自动切到本地演示数据；
- 意图解析未配置 LLM 时使用本地规则解析，保证断网也能演示。

## 脚本

| 命令                                | 作用                                   |
| ----------------------------------- | -------------------------------------- |
| `pnpm dev`                          | 本地开发                               |
| `pnpm build`                        | 类型检查 + 生产构建（输出 `dist/`）    |
| `pnpm preview`                      | 预览构建产物                           |
| `pnpm typecheck`                    | `tsc --noEmit`                         |
| `pnpm lint`                         | ESLint                                 |
| `pnpm test`                         | Vitest（领域层 + 首屏渲染 smoke test） |
| `pnpm format` / `pnpm format:write` | Prettier 检查 / 格式化                 |

## 环境变量

复制 `.env.example` 为 `.env.local`：

| 变量                                           | 说明                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------- |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | 自建 Supabase 时覆盖；anon/publishable key 可以公开，安全边界在 RLS |
| `VITE_INTENT_ENDPOINT`                         | Edge Function 地址；配置后启用 LLM 解析，留空走本地解析             |
| `VITE_WEATHER_LAT` / `VITE_WEATHER_LON`        | 球场坐标，默认是校园室外球场的大致位置                              |

LLM 的 `LLM_API_KEY` **只放在 Supabase Edge Function 的 secrets 里**，不进入前端、不进仓库。

## 架构

```text
┌──────────────────────── 浏览器（React + TypeScript） ────────────────────────┐
│  组件层 components/  —— 只负责展示与交互                                     │
│  领域层 domain/      —— 纯函数：草稿、天气决策、分队求解、diff、意图解析      │
│  数据层 data/        —— Supabase / Open-Meteo / Edge Function / 本地兜底      │
└───────────────┬───────────────────────────────┬──────────────────────────────┘
                │                               │
        Supabase（Auth + Postgres + RLS    Open-Meteo（风/阵风/降雨）
        + Realtime + Edge Function）
                │
        Edge Function「parse-intent」→ LLM（JSON 输出，白名单校验后返回）
```

领域层不依赖 React、不依赖网络，因此可以被单元测试直接覆盖——这是“技术深度”和“可维护性”的基础。

## 关键设计

### 1. 单一 Draft 数据流

方案卡、发布按钮、重规划读的是同一个 `Draft` 对象，不再各自读 DOM：

```text
自然语言 → DraftPatch(LLM/本地) → Draft(用户可改) → Plan(求解器)
        → 发布(落库) → 报名(Realtime) → 重规划(diff) → 用户接受/忽略
```

### 2. LLM 与规则的分工

- **LLM**：理解自然语言、生成“我理解到的需求”、给出需要确认的点；
- **规则/求解器**：人数、场地容量、位置均衡、风况阈值——全部是确定性代码；
- **校验**：LLM 返回的字段先过白名单（`volleyball/src/data/intent.ts` 的 `sanitizePatch`），非法字段直接丢弃；
- **兜底**：超时、报错、未配置时回退本地解析，页面不白屏。

这条链路让“AI 贡献”可解释，也避免模型编造一个不可执行的方案。

### 3. 天气按球局时段取窗

不是“当前 + 2 小时”，而是取 `[开始时间所在小时, 结束时间]` 的预报样本，展示风速、阵风、降雨的最大值和时段；风况不合适时给出 48 小时内的两个改期候选。阈值集中在 `WEATHER_THRESHOLDS`，便于用真实球局数据校准。

### 4. 可解释分队与轮换

- 赛制选择：枚举队数 × 每队人数，按空位、轮休比例、与理想队型的偏差打分；
- 分队：按实力蛇形分配保证均衡，再用位置修复与局部搜索（固定随机种子，结果可复现）；
- 手动调整：组局方案的可视化球场支持点选或拖动换位、空缺与同队球员互换；点选球员后可手动修改其位置（主攻、副攻、二传等）、水平，也可模拟离场查看重排结果；
- 输出：每队角色分布、平均经验、约束满足情况、与备选赛制的对比、每局轮换表。

## 数据模型

`volleyball/supabase/schema.sql`：

- `profiles`：昵称、位置偏好、水平、头像地址、背景图地址；
- `games`：标题、开始时间、场地、人数上限、状态；
- `registrations`：报名关系，主键 `(game_id, player_id)`；
- `forum_posts` / `forum_comments` / `forum_post_likes`：社区帖子、评论与点赞；
- `friendships`：好友申请与好友关系；
- `direct_messages`：好友私信与已读时间；
- `community_comment_reads`：当前用户最后一次查看评论消息的时间；
- `game_invites`：球局邀请（房主、被邀请人、位置、匹配依据、状态与过期时间）；
- `profiles.accepts_game_invites` / `profiles.availability_slots`：接收邀请开关与可约时段；
- `join_game()`：`select ... for update` 锁行，保证并发报名不超员。

## 测试与质量

- 161 个测试：多运动分队、轮换结构、自定义场地数量、天气阈值、意图解析、方案 diff、签到执行与复盘、GPS 距离、报名安全边界、发布后改期协商、正式阵容同步与非排球降级、本地动作复盘规则、个人中心、头像裁剪校验、社区输入校验、帖子筛选、球友主页、排球位置缺口分析与智能补人规则、可约时段校验、用户画像与球局推荐、球场站位规则、手动位置调整、球局修改与自主位置、成员站位权限与全员阵容同步、演示组局入口、全站刷新与首屏渲染；
- `pnpm lint` / `pnpm typecheck` / `pnpm test` / `pnpm build` 在 CI 中全绿（`.github/workflows/ci.yml`）；
- 领域层为纯函数，新增规则先写测试再接 UI。

测试计划见 [volleyball/docs/test-plan.md](volleyball/docs/test-plan.md)。

## 部署

1. **前端（GitHub Pages）**：推送到 `main` 后由 `.github/workflows/deploy.yml` 自动构建发布。
   - 首次需要在仓库 Settings → Pages → Source 选择 **GitHub Actions**。
   - 若改用自定义域名，修改 `vite.config.ts` 的 `base`。
2. **数据库**：在 Supabase SQL Editor 执行 `volleyball/supabase/schema.sql`。
3. **LLM（可选）**：

   ```bash
   supabase functions deploy parse-intent --no-verify-jwt
   supabase secrets set LLM_BASE_URL=https://api.deepseek.com/v1 LLM_API_KEY=sk-xxx LLM_MODEL=deepseek-chat
   ```

   然后把函数地址填到 `VITE_INTENT_ENDPOINT`。

## 目录结构

```text
.github/workflows/
  ci.yml            类型检查、Lint、测试与生产构建
  deploy.yml        GitHub Pages 自动部署
volleyball/
  src/
    components/     展示组件（Header、GameList、Planner、PlanView、ProfileCenter、CommunityModal、SmartFillModal、RecommendationCard 等）
    domain/         纯函数领域层（草稿、天气、分队/轮换、diff、意图解析、社区、智能补人、用户画像、正式阵容等）+ 测试
    data/           Supabase、Open-Meteo、意图解析适配与本地兜底
    services/       浏览器本地姿态识别服务（MediaPipe 抽帧）
    App.tsx         状态编排：草稿、方案、天气、球局、登录、社交与刷新总线
  supabase/         数据库架构、RLS、迁移与 Edge Function
  docs/             架构、ADR、测试计划、AI 使用记录
  public/           运动图标、姿态模型等静态资源
README.md           项目总览、快速开始与评审维度说明
```

## 详细文档

- [架构说明](volleyball/docs/architecture.md)
- [测试计划](volleyball/docs/test-plan.md)
- [AI 使用说明](volleyball/docs/ai-usage.md)
- [ADR-0001：React + Vite + TypeScript](volleyball/docs/adr/0001-react-vite-typescript.md)
- [ADR-0002：纯函数领域层](volleyball/docs/adr/0002-pure-domain-layer.md)
- [ADR-0003：LLM 与规则校验](volleyball/docs/adr/0003-llm-with-rule-validation.md)

## 设计取舍

- **为什么是 React + TypeScript**：组件化便于讲清“方案卡”这类复合界面；类型让领域模型可被静态检查。见 [ADR-0001](volleyball/docs/adr/0001-react-vite-typescript.md)。
- **为什么领域层不依赖框架**：分队、天气、diff 是纯函数，可测试、可复用到小程序或 Android 壳。见 [ADR-0002](volleyball/docs/adr/0002-pure-domain-layer.md)。
- **为什么 LLM 只做“理解 + 措辞”**：硬约束交给规则，避免不可执行方案。见 [ADR-0003](volleyball/docs/adr/0003-llm-with-rule-validation.md)。

## Roadmap

- [ ] 报名变化后的服务端重规划与方案版本入库；
- [ ] Android 壳（Capacitor）+ 系统日历 / 本地通知；
- [ ] NFC 碰一碰签到、OPPO 健康服务（授权后可关闭）；
- [ ] 真实球局数据回流，校准风况阈值与分队权重。

## 合规说明

- 仓库与界面不包含学校名称、成员姓名；
- 演示数据与真实数据在 UI 中区分标注；
- 天气数据来自 Open-Meteo，球局数据来自 Supabase；
- AI 建议均可修改、可忽略，发布等敏感操作由用户明确确认。
