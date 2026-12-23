# Learning OS 日常开发

双击桌面 Learning OS Dev，认准左下角绿色 DEV。开发窗口保持打开，最小化终端即可。退出时关 Dev 主窗口。桌面快捷方式指向 scripts\dev.cmd，移动仓库后需更新路径。首次或原生改动后需等待 Rust 编译。

## 平时怎么提需求

- 界面小改可以说「直接在 Dev 改这个按钮，保存后让我看，别打包」。CSS 通常即时生效，部分组件更新会重新加载页面。Rust 改动会触发重新编译。server/ 或 launcher/ 改动需要重新准备相应资源并重启 Dev，修改网关源码还需重建网关程序。
- 出错时告诉 AI 页面、最后一步操作和大概时间。先在仓库运行 `node scripts/dev.mjs doctor`，无需先重装。5373 为 Vite，5200 为网关，5201 为数据服务。端口占用本身不能证明服务正常，结合进程路径、时间和 ready 判断。不要直接结束同名进程。
- 事件记在 %LOCALAPPDATA%\LearningOS-Dev\events.log，UTC 时间，新启动覆盖上次记录。loaded 表示加载，ready 表示主窗口就绪，updated 表示收到热更新。多个窗口可能重复记录。仅记录错误类别、部分源码位置和可见的接口错误状态，不采集请求正文或令牌。逻辑错误仍需复现。启动失败请查看最小化的命令窗口。
- 用 `node scripts/dev.mjs test src/lib/beta-demo.test.ts` 跑指定测试，替换为本次功能对应的文件。无参数仅跑模拟数据和默认账号用例。AI 换班时交接当前任务、文件、测试结果和下一步。

## 版本边界

Dev 复用 Beta 模拟数据生成器，首次初始化后保留进度，不复制 Beta 记录。Dev 使用 Documents\LearningOS-Dev-Data 与独立 WebView，禁用全局快捷键。不要导入正式账号或真实私密材料。旧的 beta:dev 和默认 tauri dev 不作为日常入口。

准备上线时让 AI 对同一批改动运行 npm run check、npm test、npm run build，全部通过再 npm run beta:build。检查安装、重启、数据保留、关键流程和升级。遇到安装或封装问题可以提前构建。Beta 通过后经本人授权再走正式发布流程，记录对应提交与版本。
