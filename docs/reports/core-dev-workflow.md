# Dev 工作流验证记录

新增独立 Tauri Dev 配置、启动和诊断脚本、桌面入口、分级验证与交接说明。Dev 使用独立模拟数据、端口、WebView 和账号目录，不抢正式版全局快捷键。未更改 package.json 和 Beta 构建命令。

- npm run check 通过，0 错误、0 警告。
- node scripts/dev.mjs test 通过，2 文件 7 项。npm test 全量和 npm run build 未运行，本次验证开发入口，未创建发布候选。
- 实机运行 node scripts/dev.mjs desktop，Rust 开发构建 37.49 秒，Dev 与正式版进程并存，5373、5200、5201 均监听，主窗口报告 ready。Dev IndexedDB 存在 beta-demo-seeded-v1。触发 app.css 文件变更后 Vite 与客户端均报告热更新。桌面快捷方式目标已核对。
- 未逐页人工验收、未做安装升级测试。事件日志不覆盖所有业务异常。Dev 不支持验证全局快捷键，需用 Beta。跨 AI 交接需执行者阅读 AGENTS.md。
