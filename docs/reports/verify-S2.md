# verify-S2 账号与同步联合验收

**暂不进入部署阶段。** 账号流程 U01–U09 及同步 V01–V06 已通过。退出弹窗的键盘焦点可移出弹窗，桌面阅读词卡的收藏按钮也会被视口裁切，两项均在 Chrome 和 Edge 复现。服务端字段和首屏体积单独见 [server-S1b.md](server-S1b.md)。

## 按严重程度排序的问题

| 严重程度 | 归属 | 问题、复现与影响 |
| --- | --- | --- |
| 高 | 界面 | **阅读词卡的收藏按钮被裁切 · G02、H01、L01。** 在 1280 × 900 的普通生产构建中打开示例文章，点击正文中的 `memory`，待词卡稳定后尝试点击收藏。两个浏览器的探针均记录词卡底部为 952 px，按钮位于 893–935 px，按钮中心已在 900 px 视口外，无法点击。减少动态效果时也可复现。等待入场动画后定向复测，两个浏览器的 G02、H01、L01 都停在同一步，后续查看语境、复习和重启持久化没有进入断言。请界面侧复核词卡高度测量和视口边界。[浏览器几何记录](../../scripts/.cache/verify-S2/wordcard-4Dm4Fp/results.json) · [Chrome 截图](../../scripts/.cache/verify-S2/wordcard-4Dm4Fp/chrome-no-preference-320.png) |
| 中 | 界面 | **退出确认弹窗未限制键盘焦点 · U10。** 用 Tab 到「退出登录」后按 Enter，初始焦点正确落在「保留本机数据并退出」。继续按 Tab，弹窗还开着，焦点却移到背景的「晨雾」主题按钮。两款浏览器均可复现。请在弹窗打开时限制 Tab 范围并使背景不可交互，关闭后复测触发按钮及焦点归还。[Chrome](../../scripts/.cache/verify-S2/run-r1f5aC/chrome-logout-focus-escaped.png) · [Edge](../../scripts/.cache/verify-S2/run-r1f5aC/edge-logout-focus-escaped.png) |

全量的 Edge C01 初次在等待书架重载时读取了未挂载的封面。回归脚本改为确认新文档已加载、封面实际出现后再断言，Chrome 和 Edge 定向均通过。该失败归因于测试等待条件。联合验收阶段的改动限于测试脚本和报告。

## 浏览器与账号界面

使用安装在本机的 Chrome 157.0.8103.40 和 Edge 158.0.4370.26，以无头模式运行。测试新建独立浏览器配置及隔离上下文，使用本机 SQLite 服务、`REGISTRATION_OPEN=1`、临时端口和 Vite 生产预览的 `LO_API` 反代。U01 使用另一套未设置 `LO_API` 的预览。两轮联合验收交换了同步设备角色。

| 用例 | Chrome | Edge | 实测结果 |
| --- | --- | --- | --- |
| U01 本机模式 | 通过 | 通过 | 设置显示「本机使用」说明，顶栏无同步点，首页无注册引导。 |
| U02 注册 | 通过 | 通过 | 非法用户名、短密码、确认密码不一致、未勾选隐私及真实 409 均有中文提示。请求等待时提交按钮禁用。 |
| U03 登录与限流 | 通过 | 通过 | 真实 401 错误提示和十次失败后的 429 提示通过。键盘登录后顶栏从「同步中」变为「已同步」。 |
| U04 临时密码 | 通过 | 通过 | 实际执行 `reset-password`，登录及重载后均只显示强制改密表单。设置新密码后自动同步。 |
| U05 跨设备改密 | 通过 | 通过 | B 在下次同步收到 401 后回到未登录，B 的文章、词本和阅读数据保留。 |
| U06 两种退出选项 | 通过 | 通过 | 键盘完成保留数据退出。清除式退出移除本机学习记录，保留文章。 |
| U07 注销 | 通过 | 通过 | 二次确认要求输入密码，错密码有中文提示。注销后回到未登录并保留本机数据，SQLite 中账号、会话、同步记录及回执均已删除。 |
| U08 离线和停服 | 通过 | 通过 | 浏览器断网时显示离线，恢复联网自动同步。实际停止本机服务后显示中文错误，重启后可手动同步。 |
| U09 隐私说明 | 通过 | 通过 | 可见文本逐段核对设计文档，从设置进入并可返回设置。 |
| U10 配色与无障碍 | 失败 | 失败 | 键盘能完成登录和退出，操作焦点可见，表单及注销错误带 `role="alert"`。同步失败在 `aria-live="polite"` 状态区显示。退出弹窗焦点离开对话框。 |

正式视觉轮对 **14 个状态 × 4 套配色 × 深浅 × 2 个宽度** 各扫描并截图，每浏览器 224 张，共 **448 张**，PNG 尺寸均经核验，页面横向溢出为 0。矩阵直接设置页面主题属性并模拟系统深浅色，配色选择器保留操作前的选中项。原有 M02 通过点击实际配色按钮覆盖八种组合和五个页面。部分截图与本机状态通过测试入口播种，以便单独验证账号界面和真实 API 交互。[联合验收原始记录](../../scripts/.cache/verify-S2/run-r1f5aC/results.json) · [状态截图概览](../../scripts/.cache/verify-S2/run-r1f5aC/chrome-state-overview.png) · [Edge 深色停服截图](../../scripts/.cache/verify-S2/run-r1f5aC/edge-sync-error-study-dark-1280.png)

axe-core 4.14.1 在颜色过渡结束后扫描。每个浏览器有 28 条原始 `serious` 告警，均为薄荷浅色顶栏品牌字样 `.os` 的同一对比度，4.47∶1，沿用 M02 的品牌标识复核口径。每个浏览器另有 24 个弹窗样本被 axe 标为对比度需人工判断，分别是退出、注销确认与注销错误，未作全量人工像素核验。U10 因已确认的键盘焦点问题失败。[WCAG 2.2 文字对比度与标识例外](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

## 数据同步

第一轮设备 A 为 Chrome、B 为 Edge，第二轮反向。两轮均为 **6 项通过、0 失败**。真实浏览器内通过验收入口调用产品核心 API，SQLite 接收实际写入。

| 用例 | 两轮结果 |
| --- | --- |
| V01 双设备 | A 收藏 5 词并复习 2 词，B 拉到一致的词条、语境、绝对到期时间及 `learningSteps`。A、B 当日新增 12 和 7 词，两边首页都显示 19，文章正文留在 A。 |
| V02 冲突 | 两设备离线编辑同词。B 写入的时间较新，即使 A 的旧版稍后上传，两边仍保留 B 的版本并收敛。 |
| V03 删除 | B 删除后 A 拉到墓碑，随后提交旧版记录被服务器忽略一次。两端再同步后该词仍不可见。 |
| V04 v3 升级 | 在原生 IndexedDB 建立 M5 数据模式，打开新版后七个原数据表样本得到保留。首次登录上传词本和复习、按设备阅读汇总、每日目标三类记录。 |
| V05 批次和断网 | 523 条生词分成 500 + 23。首批在 SQLite 已提交但客户端尚未收到回执时断网，恢复后以同一 UUID 和请求体重试，得到同一份回执。最终有 523 个唯一词键、2 条批次回执。 |
| V06 白名单转发 | 两款浏览器用本机 `learningos-s2.localhost` 触发托管页面分支。阻断直接访问真实提供方。未登录显示登录后可使用，登录后走同源 `./api/ai-proxy/...` 并收到本机假上游响应。验证了假密钥及敏感头过滤。 |

[Chrome 为 A 的证据](../../scripts/.cache/verify-S2/run-LgtWqc/results.json) · [Edge 为 A 的证据](../../scripts/.cache/verify-S2/run-r1f5aC/results.json)

## 命令与全量回归

| 命令 | 结果 |
| --- | --- |
| `node scripts/e2e/verify-S2.mjs`、`node scripts/e2e/verify-S2.mjs --swap-devices` | 两轮均因 U10 退出 1。两款浏览器 U01–U09 通过，V01–V06 通过，应用未捕获异常 0。交换角色的一轮也使用颜色稳定后的扫描。 |
| `node scripts/e2e/full.mjs` | 退出 1。Chrome 69 过、1 败（H01），Edge 68 过、2 败（C01、L01）。两款均 0 未测、0 未捕获异常，M02 均通过。[全量原始结果](../../scripts/.cache/verify-full/run-tTVCW8/results.json) |
| `node scripts/e2e/full.mjs --only=C01,G02,H01,L01 --skip-build` | 退出 1。C01 两款均通过，其余三项在等待词卡动画结束后仍因收藏按钮不可点击而失败。[定向复测](../../scripts/.cache/verify-full/run-7TFz2W/results.json) |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.verify-S2-runner.mjs` | 退出 0，0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出 0，15 个文件、208 项通过。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/verify-S2-production-final` | 退出 0，主入口 JS gzip 84,961 B。Vite 提示已有延迟加载的 PDF.js 块超过 400 kB。 |
| `python -B -m pytest -q -p no:cacheprovider --basetemp ./scripts/.cache/verify-S2-pytest-resumed server/tests` | 隔离 Python 3.11，SQLite 上 46 项通过，8.62 秒。 |

复测入口为 [verify-S2.mjs](../../scripts/e2e/verify-S2.mjs)。设置 `VERIFY_PYTHON` 指向带 Flask 的本机 Python，可用 `--only=ui` 或 `--only=data` 单独运行。Windows 沙箱通过 Vite runner 加载配置。本轮只使用本机测试账号及假密钥，未连接 ECS，未读取 wb2api-panel 的配置或 auths。生产 MySQL 和 nginx 不在本次 SQLite 验收范围内。未修改界面、公共契约或依赖清单，未暂存或提交。
