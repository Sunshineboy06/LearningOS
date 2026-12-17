# 交接轮 2026-12-18：协调者接手 Codex 剩余项

Codex 额度用完，用户让协调者接着做。按 Codex 报告和文件时间核对后，接手 **B5（收尾）、B6、C1、C2、C3**，并把字体方案 C（交接单 §7）、材料层（§8）落到这些文件上。DeepSeek 的 B2 文件（`SpaceDetailView`、`spaces/*` 课程分页）未改动。

## 做了什么

### B5 设置（收尾）
- `SettingsView.svelte`：AI 组改用 `active` 控制显隐；「高级」受 `advancedOpen` 控制，「模型分工」移到高级最上面；原来跳 `#/analytics` 的链接换成懒加载的 `AnalyticsView part="ai"`（只在展开高级时加载）。修掉 `.privacy-note` 未使用样式的警告。
- `settings/AiSetup.svelte`：「用账号登录」改成一行标题 + 「选择账号」按钮，点了才展开四个账号服务（对照 B5/C2 示意图）。

### B6 统计页拆掉
- `AnalyticsView.svelte`：新增 `part: 'all' | 'growth' | 'ai'`，props 改为可选。`growth` 只显示趋势、各课程掌握度、周报；`ai` 只显示 AI 用量。嵌入时不显示大标题和「学习足迹」按钮。
- `FootprintsView.svelte`：「成长」里新增「学习数据」（`?tab=stats`）。
- `App.svelte`：`#/analytics` 改到 `足迹 › 成长 › 学习数据`，独立 analytics 路由删除。`CommandPalette`、`TimelineView` 的入口跟着改。

### C1 / C2 / C3 首次引导
- 新增 `components/onboarding/onboarding.ts`：状态存 `localStorage['lo.onboarding'] = {done, path?, at}`；`shouldOfferOnboarding()` 规定只给全新用户弹（有课程、有自己的资料或已配 AI 的老用户会被静默标为完成）；读不到数据时不弹，也不标完成。
- 新增 `components/onboarding/existing.ts`：读课程、资料、AI 状态，由 App **懒加载**。直接在 App 里调 `aiConfigured()` 会把 AI 模块拉进首屏，首屏 JS 从 121.0 kB 涨到 127.4 kB，超了预算。
- 新增 `components/onboarding/Onboarding.svelte`：
  - 三选一，落点如下：
    - 读英文材料 → 打开示例文章；
    - 跟一门课 → 填课程名，建课后到「资料」页；
    - 快考试了 → 课程名 + 类型 + 日期，建课程和考试后到备考页。
  - 第二步配 AI：账号登录优先，可以「以后再说」；已配 AI 时这一步跳过。
  - Esc 永远是「先不」：第一步按 Esc 跳到配 AI；表单页按 Esc 返回第一步；配 AI 页按 Esc 等于「以后再说」。
  - 打开时页面其余部分设为 `inert`，焦点留在卡片里。
  - 建完课程或考试就记下所选路线，所以在配 AI 这步关掉窗口，路线也不会丢。
- C3：`generateGreeting` 的 Summary 加了可选 `direction`（读英文材料 / 跟一门课 / 准备考试），首页问候带上它。提示词注明「只作语气参考，有考试、复习或在读资料时以它们为准」。没加接口，不涉及 `src/lib`。
- C2 的后半句「没配时在 AI 功能处说明」：问答栏、伴读、双栏翻译、练习、词卡、周报都已有「未配置 AI」的说明和「去设置」入口，这一轮没再改。

### 字体 §7 与材料层 §8
- `font-talk` 已加到：首页问候、`CompanionPanel` 的 AI 回答（含流式输出）、`InquiryPane` 的回答。
- `material.css`：首页的旧类名（`.line-card / .review-band / .week / .thread`）在 B1 重写后已经不存在，相关覆盖规则已删除。首页头图的圆角改用 `var(--radius-card)`；支持 squircle 时 `.today-head` 走统一规则。

## 没做的及原因
- D1、D2 仍是「待写任务单」，这轮没动。L4 没做。L1–L3 在等用户。
- 第 0 批、A 批、B1、B3、B4（Codex）和 A1、A3、B2（DeepSeek）的「待核验」还没逐页对照示意图核验，下一步做。
- 其他 AI 功能的提示文字仍写「API Key」，和现在「账号登录优先」的说法不一致，没统一，见下方已知问题。

## 命令结果（最后一次，原样）
- `npm run check`：`COMPLETED 1302 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`
- `npm test`：`Test Files  90 passed (90)`，`Tests  794 passed (794)`（新增 `onboarding.test.ts`，8 条）
- `npm run build`：通过；首屏 `index-*.js` 361.97 kB，gzip 121.04 kB（预算 126.42）；入口 CSS gzip 11.77 kB

## 实测（隔离开发服务，网关和数据服务都指向关闭的 9 端口；测试源 `onboard-test.localhost:5174`）

**首次引导**
- 1440 宽：「快考试了」全流程通过。
  - 不填日期会提示「先选考试日期」。
  - 课程和「概率论 期中」考试都建好了，落在备考页。
  - 状态记为 `path: exam`；退出后 `inert` 全部解除。
- 375 宽：「读英文材料」→ 以后再说 → 打开示例文章，状态记为 `path: read`。
- 「跟一门课」时，Esc 链依次是：返回第一步 → 配 AI → 关闭，落在首页。
- 刚建课的用户刷新后不会再弹（被视为老用户）。

**其他页面**
- `#/analytics` 显示足迹「成长」，里面是「学习数据」：趋势、掌握度、周报。
- 设置：四组 AI / 阅读与语音 / 数据 / 外观。高级里依次是模型分工、多服务商优先级、预算、统计范围、AI 用量与性能统计。原来重复的标题已去掉。

**收尾**
- 清空了测试源的 localStorage、sessionStorage、IndexedDB、Service Worker 和缓存，复原了视口，并关掉了自己起的服务。

## 已知问题
- `#/analytics` 显示正确，但地址栏不会改写成 `#/footprints?tab=stats`。
- 各 AI 功能的「未配置」文字仍以「API Key」为主，没提账号登录。
- 首次引导只在首页触发；从深链接首次进入的用户，下次回到首页才会看到。这是有意的。

## 请求
无。
