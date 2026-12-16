# UI-V1 复查修复与 core-V1 验收结论（协调 + 前端，Claude）

日期：2026-12-16。接续 [core-V1 复查意见](core-V1-review.md) 与 [核心修复](core-V1-fixes.md) 的「仍需前端处理」。

## 协调请求（docs/requests/core.md）

| 请求 | 处理 |
|---|---|
| 回收站类型 | `types.ts` 的 `TrashEntityType` 加入 `'lesson' \| 'note' \| 'exam_plan'`；设置页回收站加「课堂 / 知识笔记 / 备考计划」标签。类型合并后 `trash-store.ts` 有 3 处按类型取表编译失败，我只在这 3 处加了 `as keyof typeof tableMap`，未改逻辑（三类学习记录在这之前已分流到 `study-trash.ts`）。 |
| 课堂搜索跳转 | `App.svelte` 把 `/spaces/<id>?lesson=<lessonId>` 直接映射到课堂详情；`SearchView` 筛选加「课堂 / 我问过的问题 / 知识笔记」。 |

## 复查项处理

| 编号 | 处理 | 位置 |
|---|---|---|
| U1 | 只把紧跟提问、且 `role === 'assistant'` 的消息当作回答；否则显示「当时没有收到 AI 的回复」 | `components/footprints/InquiryPane.svelte` |
| U2 | 改范围表单的课堂选项跟随表单当前勾选的课程（读全部课堂后过滤），取消课程时同步剔除其课堂，保存时只提交交集 | `views/ExamPrepView.svelte` |
| U9 | 备考详情订阅提问、课堂、笔记变化，120 ms 合并刷新 | 同上 |
| U8 | 导出面板列出四类附件（资料原件、板书与照片、录音、课件与字幕）的数量和大小，资料原件大小按需计算；写明不勾选时恢复后看不到原件，本地快照永远不含原件 | `components/settings/BackupAttachments.svelte`、`views/SettingsView.svelte` |
| U10 | 普通保存不再传 `lowConfidence: []`，由核心重定位；只有「核对无误」才清空区间；保存后提示剩余待核对数 | `views/LessonView.svelte` |
| U3 | 已核对的板书禁用识别（素材列表显示「已核对」，对照页隐藏识别按钮并说明原因），新增「撤销核对」 | 同上 |
| T3 | 时间线 6 种新事件按类型直达课堂、问题、笔记、考试、写作/汉译英页；笔记和问题目标已删除时显示提示 | `views/TimelineView.svelte`、`NotesPane.svelte`、`InquiryPane.svelte` |
| U5 | 表达库按 60 条分页，每页加载四维证据；未加载的显示为虚线占位，区别于「没有记录」 | `components/english/ExpressionsPane.svelte` |
| U7 | 模型分工卡订阅服务商变更并在卸载时退订 | `components/settings/ModelTiersCard.svelte` |
| R2 | 精听中真正播放过的段落下列出其中的收藏词（按词典词形匹配到词头），由学生点「听出了 / 没听出」才写入 `listen` 证据，每段每词每次只记一次；换阶段、播放、标难句都不计 | `components/english/ListeningPane.svelte` |

## 验证

- `npm run check`：`COMPLETED 1049 FILES 0 ERRORS 0 WARNINGS`
- `npm test`：`Test Files 51 passed (51)`，`Tests 547 passed (547)`
- `npm run build`：成功，入口 `index-*.js` 354.66 kB（gzip 117.48 kB），低于 126.42 kB 上限。
- 内置浏览器实测（数据用后已删除并从回收站彻底清除）：
  - U1：第一问请求失败、第二问有回答 → 第一问显示「没有收到回复」，第二问显示自己的回答。
  - U2：考试原选甲课第一讲，改为乙课 → 表单只列「乙第一讲」，保存后 `spaceIds=[乙]`、`lessonIds=[乙第一讲]`。
  - U9：在乙课新提一个问题，不保存计划，范围里的未验证问题数 0 → 1。
  - U10/U3：两处待核对区间，末尾加句号点「保存修改」→ 区间仍为 2、未核对；点「核对无误」→ 区间 0、已核对，识别按钮消失，出现「撤销核对」。
  - U8：清单显示四类数量和大小，勾选/不勾选文案正确，快照区有说明。
  - T3：点时间线上的「新建课堂」直达 `#/lessons/<id>`。
  - 搜索跳转：课堂搜索结果进入课堂详情；回收站显示三种新标签。
- **未实测**：R2 的反馈按钮需要真实朗读触发（本地语音模型约 90 MB，未下载）；U5 未造 61 条以上的数据；U7 未在页面上实际新增服务商。三者均已通过类型检查，逻辑见上表。

## core-V1 验收结论

**通过。** 复查意见中的 P1 项：核心侧由 Codex 修复并有回归用例（547/547），前端侧 U1、U2、U8、U10 已修复并实测；P2 项除上面注明的未实测部分外均已处理。三项命令全部通过，入口体积在预算内，今日摘要首轮 1.22 ms。

可以开始 core-V2（本地数据服务）。给 Codex 的附带事项，不阻塞 V2：

1. `trash-store.ts` 三处 `as keyof typeof tableMap` 是我为通过类型检查加的临时收窄，请按你的方式整理；`study-trash.ts` 的 `as TrashEntityType` 现在可以去掉。
2. 课堂搜索结果建议直接返回 `/lessons/<id>`（前端仍兼容旧地址）。
3. 复查意见中列为限制的 D2、D3、C2、I1 保持原状，进入已知问题。

## 追加：V2 前端准备（同日）

- **合同**：`DataBackendStatus` 新增可选字段 `hydration?: { done, total }`（只加不改，存根不受影响）；`core-V2.md` 第 4.3 条写明
  水合期间返回该字段、每批通知一次 `onDataBackendChanged`、结束后去掉并再通知一次。
- **恢复提示条**：`components/HydrationBanner.svelte`，挂在 `App.svelte` 主区顶部（阅读页除外）。水合中显示进度和
  「列表和统计可能还不全」，结束后显示「已恢复 N 条」4 秒。未使用本地服务时不渲染。
- **组件测试**：新增 `HydrationBanner.test.ts`（无水合不渲染；进度更新；结束提示）。为此在 `vite.config.ts` 中仅在 vitest 下
  加 `resolve.conditions: ['browser']`，让 Svelte 组件能在 happy-dom 里挂载；全部测试仍通过。
- **任务单补充**：开发服务器现有 `^/api/` 代理指向账号网关，`/api/v1` 需排在它前面转到 5181，已写进 `core-V2.md`。
- **洞察页**：区块标题旁的说明小字改为紧挨标题（`.v-section-title small { margin-right: auto }`），右侧按钮位置不变。
- 结果：check `1050 FILES 0 ERRORS 0 WARNINGS`；test `52 passed / 549 passed`；build 入口 gzip 118.00 kB（+0.5 kB，预算内）。
  浏览器里确认洞察页对齐、提示条在存根下不出现、无新的控制台错误；提示条的显示状态由组件测试覆盖（存根无法在页面上触发水合）。

## 追加：AI 伴学快捷键（愿景第四节「快捷键呼出，不需时彻底收起」）

- `components/companionHotkey.ts`：页面注册自己的开关，`App.svelte` 监听 **Ctrl + J**（macOS 为 Cmd + J），调用当前页面的开关；
  打开后焦点直接进输入框（输入框禁用时不抢焦点）。没有伴学面板的页面显示 3 秒提示，说明在哪里可用。
- 接入页面：课堂（`LessonView`）、文章阅读（`ReaderView` 的「边读边问」，窄屏为抽屉）、考试详情（`ExamPrepView`，列表页不注册）。
  三处开关按钮的提示文字加上快捷键。`CompanionPanel` 输入框补了 `aria-label`。
- 测试：`companionHotkey.test.ts`（组合键匹配、按注册顺序取最近页面、注销后回退）。
- 结果：check `0 ERRORS 0 WARNINGS`；test `54 passed / 552 passed`；build 入口 gzip 118.41 kB（预算内）。
- 浏览器实测（用真实按键）：今天页、考试列表 → 出现提示；课堂页 → 收起、再按展开并聚焦输入框；文章页 → 打开、再按关闭；
  考试详情 → 打开并聚焦。测试用的课程、课堂、考试已删除并从回收站清除。
