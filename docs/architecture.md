# 架构说明

## 1. 分层

| 层     | 目录                            | 职责                                          | 依赖           |
| ------ | ------------------------------- | --------------------------------------------- | -------------- |
| 展示层 | `src/components`、`src/App.tsx` | 渲染、交互、状态编排                          | 领域层、数据层 |
| 领域层 | `src/domain`                    | 草稿、天气决策、分队求解、方案 diff、意图解析 | 无（纯函数）   |
| 数据层 | `src/data`                      | Supabase、Open-Meteo、Edge Function、本地兜底 | 领域类型       |
| 服务端 | `supabase/`                     | 表结构、RLS、容量安全 RPC、LLM 代理           | —              |

领域层不 import React、不发起网络请求，所以它能被 Vitest 直接覆盖，也能被未来的 Android 壳或小程序复用。

## 2. 主链路

```mermaid
sequenceDiagram
  actor 组织者
  participant UI as 页面
  participant Intent as 意图解析
  participant Plan as 分队求解
  participant Weather as 天气决策
  participant DB as Supabase

  组织者->>UI: “周五晚 18 人，新手多，开两场”
  UI->>Intent: parseIntent(text)
  Intent-->>UI: DraftPatch + understood + uncertainty
  UI->>Plan: buildPlan(draft, players)
  Plan-->>UI: 分队 + 轮换 + 理由 + 备选
  UI->>Weather: sliceWindow(startsAt, duration)
  Weather-->>UI: 建议 + 因子 + 改期候选
  组织者->>UI: 调整人数/位置/时间
  UI->>Plan: 重新计算并 diff
  组织者->>UI: 确认发布
  UI->>DB: createGame + join_game
  DB-->>UI: Realtime 推送报名变化
  UI->>Plan: 用真实报名重算并展示 diff
```

## 3. 状态与数据流

- `Draft` 是唯一可编辑状态；`players = mergePlayers(draft, registered)`，真实报名优先，不足按草稿补齐；
- `plan` 由 `buildPlan` 派生（`useMemo`），不单独存一份，避免方案与输入不一致；
- `baseline` 是“已确认的方案”，用于计算 diff；用户点“接受调整”后才更新；
- `games` 由 Supabase Realtime 触发刷新；`activeGame` 的报名会进入 `registeredPlayers`。

这样“改人数 → 方案变 → 显示变了什么”是单向数据流的自然结果，而不是额外同步逻辑。

## 4. 关键模块

### 4.1 分队求解（`domain/plan.ts`）

1. 枚举 `队数 × 每队人数`（3—8 人一队、最多 6 队），按空位、轮休比例、与理想队型偏差打分；
2. 按实力蛇形分配，保证各队平均实力接近；
3. 位置修复 + 固定种子局部搜索，降低角色缺口与实力方差；
4. 圆桌轮转生成每局对局，奇数队时自动安排轮休；
5. 输出理由、告警、备选赛制与方案指纹（用于判断是否变化）。

复杂度：`O(候选赛制 × 迭代次数 × 队伍数 × 位置数)`，当前规模（常见 ≤96 人）在毫秒级完成。

### 4.2 天气决策（`domain/weather.ts`）

- `sliceWindow` 取球局时段样本；
- `assessWeather` 用集中阈值给出 `good / caution / reschedule` 和触发原因；
- `findAlternativeWindows` 在 48 小时内找两个更稳的时段。

### 4.3 意图解析（`data/intent.ts` + `supabase/functions/parse-intent`）

- 优先调用 Edge Function；8 秒超时；
- 返回字段过白名单校验，非法字段丢弃；
- 任意失败回退 `parseIntentLocal`，并在 UI 标注“本地解析”。

## 5. 质量属性

| 属性     | 措施                                                                         |
| -------- | ---------------------------------------------------------------------------- |
| 可维护性 | 分层 + 纯领域层 + 类型 + ADR                                                 |
| 可测试性 | 领域函数无副作用；17 个测试覆盖关键不变量                                    |
| 可用性   | LLM/网络/数据库失败均有降级路径，页面不白屏                                  |
| 安全     | anon key 公开但 RLS 收紧；LLM key 仅在服务端；报名走 `security invoker` 函数 |
| 性能     | 首屏单页；领域计算为毫秒级；Realtime 事件 250ms 防抖                         |
| 可移植性 | 领域层不依赖浏览器 API，可迁移到 Android/小程序                              |
