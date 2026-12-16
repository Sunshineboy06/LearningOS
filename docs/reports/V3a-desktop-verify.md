# V3a 桌面版真窗口验证

2026-12-16，协调者（Claude）。用提交 `13176d7` 时的代码执行 `npm run tauri build`，产出 `Learning OS_0.1.0_x64-setup.exe`（99.96 MB）。
直接运行 `src-tauri/target/release/learning-os.exe`，不安装，`APPDATA` / `USERPROFILE` / `LOCALAPPDATA` 都指向临时目录。测完已删除临时目录，没有碰用户的真实数据。

## 结果

| 项目 | 结果 |
|---|---|
| 端口冲突 | 旧版启动器的后台进程占着 5180、5181，桌面版弹出中文「端口被占用」提示并停止启动（用户在屏幕上看到了）。旧版的后台服务在关掉 Chrome 窗口后仍会运行 |
| 启动 | 结束旧版进程后再启动：1.9 秒内数据服务（5181）和网关（5180）都就绪；子进程为 `msedgewebview2.exe`、`LearningOS.exe`、`node.exe`；临时数据目录 `LearningOS-Data` 已创建 |
| 标题栏 | 显示新 logo、「Learning OS」字样和最小化 / 最大化 / 关闭按钮 |
| 双击标题栏 | 窗口最大化，按钮切换为「向下还原」图标；点击还原后恢复 |
| 拖动标题栏 | **自动化没有测通**：模拟的按下—移动—松开没有让窗口移动。双击和按钮都正常，说明标题栏能收到鼠标，可能是模拟输入不会触发系统的拖窗口过程。**之后用户在已安装版里亲手拖动，确认正常** |
| 全局快捷键 `Ctrl+Shift+J` | 在阅读器里按下后打开「边读边问」；再按一次面板仍开着，符合「只开不关」 |
| 关闭 | 点关闭按钮后主程序、`node.exe`、`LearningOS.exe` 都退出，5180 / 5181 释放 |
| 启动动画 | 截图间隔太长，没有截到动画画面；但动画层按时收起，说明桌面版安全策略放行了内联脚本 |

## 数据搬家路径（还没做）

1. 在旧版（Chrome 窗口，`localhost:5180`）里进入 设置 → 导出备份 JSON。
2. 彻底退出旧版的后台进程（`%LOCALAPPDATA%\LearningOS\LearningOS.exe`）。
3. 安装并打开桌面版，进入 设置 → 导入备份。桌面版会自动连上本地数据服务，导入的数据会写进 `Documents\LearningOS-Data`。

## 补充：安装后发现的两处问题（已处理）

- **任务栏和程序图标仍是旧的**：`learning-os.exe` 里内嵌的图标资源（`target/release/build/learning-os-*/out/resource.rc`）是 17:13 第一次打包时生成的。21:16 换了 `src-tauri/icons/*` 后，cargo 没有重新运行 build script，22:06 打的包就沿用了旧图标。执行 `cargo clean -p learning-os --release` 后重新打包，从 exe 里提取出的图标已经是新 logo。**以后再换图标，必须先执行这条命令再打包。**
- **启动动画改用首页的天空开场**：`index.html` 内联启动层改为复刻 `AirSkyStage.svelte` 的开场。全屏天空照片跟随 `learningos.airSky` 切换晨曦 / 晴昼 / 日落 / 夜晚；「Learning OS」字标上浮，OS 下方画出下划线，再出现副标题。原来的 logo 方块弹出动画已删除。在真窗口里逐帧截图（脚本循环执行 `CopyFromScreen`）后，又修了几处问题：
  - **右侧细缝**：`tokens.css` 给 html 设了 `scrollbar-gutter: stable`，预留的滚动条位置在固定层之外，盖不住。启动期间用 `html:has(#lo-splash:not(.is-leaving))` 取消预留，淡出开始时恢复，此时启动层仍不透明，看不到布局变化。
  - **开头白屏 / 蓝屏**：窗口改为 `transparent: true`，`backgroundColor` 设为 `#00000000`。用户要求「从透明慢慢变不透明，不透明后显示天空」，所以先等天空照片加载完，再把整层从透明淡入（520 ms）。期间 `html.lo-booting` 让页面底色透明、`#app` 隐藏；天空完全不透明后再恢复。
  - **字标被截短**：应用启动时主线程会被占满约 1.1 s（临时计时层显示页面时间在 1266 ms 停住），按时间计算的动画因此被卡住、被截短。改为天空淡入后、`lo:app-ready` 之后再播放字标（`is-play`），停留 1.7 s 后淡出；字标开始播放后点击画面可以跳过。
  - 最终时间线（全新 WebView2 目录，冷启动）：0–1.9 s 透明；2.1–2.6 s 天空淡入；2.6–3.6 s 字标；3.8–4.0 s 淡出进入首页。
  - check 0/0，test 624 通过，首屏 gzip 仍为 123.49 kB。
- **测试隔离的教训**：设置 `APPDATA` / `LOCALAPPDATA` 不能隔离 WebView2 的存储，它固定在 `%LOCALAPPDATA%\com.learningos.desktop\EBWebView`，测试实例会和已安装版共用 IndexedDB。第一次测试时（尚未安装、没有用户数据）写进去的只有示例数据；后来一次测试实例显示了用户的真实数据，约 10 秒后关闭，期间没有任何操作。之后改为再设置 `WEBVIEW2_USER_DATA_FOLDER`，完全隔离。
- **偶发编译失败**：刚关掉测试实例就打包时，`could not compile learning-os` 出现过两次，单独重跑即可通过。推测是 WebView2 子进程还没退出，占着 `target/release` 里的文件；先结束残留进程再打包就没有再出现。

## 已知问题

- 旧版启动器默认把网关放在 5181，和桌面版的数据服务端口相同。两者不能同时运行；改用桌面版后不应再自动启动旧版。
- 新程序覆盖安装在原路径，Windows 资源管理器会一直显示旧图标。删除 `iconcache_*.db` 不管用：资源管理器被结束后马上被系统自动重启，在文件删除前就把旧图标读进了内存。最后调用 `SHChangeNotify(SHCNE_UPDATEITEM)`（快捷方式和 exe 各一次）加 `SHCNE_ASSOCCHANGED`，桌面图标才更新。以后换图标后再覆盖安装，可以直接用这个办法。

## 安装后用户确认（2026-12-16）

覆盖安装到 `E:\Learning OS` 后，用户确认以下各项正常：新图标、透明淡入的天空启动动画、拖动标题栏、「设置 → 模型账号」中原有登录账号仍在（网关读取同一个 `%LOCALAPPDATA%\LearningOS\accounts.json`）。用户在旧版导出了不含原件的备份 `learningos-backup-20261216-2241.json`，供导入桌面版用；4 份 PDF 原件由用户自行重新上传。导入结果未经协调者核对。
