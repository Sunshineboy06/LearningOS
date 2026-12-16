# ui-piper-windows 报告 — 内置离线 Piper 英语语音与 Windows 一键启动包

## 1. 本次做了什么

### 1.1 内置离线英文 TTS（Piper）
- 新增 `public/tts/` 本地运行时与英文音色（总计约 93.4MB）：
  - `ort.wasm.min.mjs` / `ort-wasm-simd-threaded.mjs` / `ort-wasm-simd-threaded.wasm`（ONNX Runtime Web 1.20.1，MIT）
  - `piper_phonemize.js` / `piper_phonemize.wasm` / `piper_phonemize.data`（espeak-ng 音素化，MIT）
  - `en_US-lessac-medium.onnx`（63.2MB）/ `.onnx.json` / `MODEL_CARD.txt`
  - `piper-worker.js`（自写离线合成 Worker：音素化 + ONNX 推理 + WAV 编码，串行队列，自动定位 `./` 相对资源路径）
- 新增 `src/lib/piper.ts`：单例 Worker 桥接、预热、失败降级标记；资源只在用户交互/本地安装态空闲时加载，不进入首屏 JS 包。
- 重写 `src/lib/tts.ts` 朗读调度：
  - 默认优先使用内置离线 Piper 英语语音；支持 MP3/WAV 生成后 Audio 播放、暂停/继续/停止、语速 `length_scale / rate`、按块朗读与近似单词高亮进度。
  - Piper 加载/合成失败自动降级到原浏览器 `speechSynthesis`（含此前本机语音回退逻辑），不会让用户卡死。
  - 用户仍可在设置中选择系统语音覆盖内置语音；默认不选时使用内置语音。
  - 本地安装态（`display-mode: standalone` 或 `localhost` / `127.0.0.1`）首次绘制后空闲预热；其他站点首次指针/键盘交互时预热，避免访客意外下载 93MB 模型。
- `src/views/SettingsView.svelte`：
  - 语音设置说明改为“已内置离线英语语音（Piper），下载即可使用、无需配置”。
  - 下拉默认项改为「内置离线英语语音（推荐）」，系统语音放入「系统语音（备选）」分组；移除之前要求用户安装系统英语语音包的提示。
- `public/sw.js` + `vite.config.ts`：
  - `tts/` 不进入 PWA 外壳预缓存（`precache.json` 中 0 个 tts 文件），首屏安装壳保持小体积。
  - 新增 `lo-tts-v1` 运行时缓存，首次使用后离线也可朗读。
- 浏览器复测（预览 `http://127.0.0.1:5180`）：
  - 设置页「试听」走内置语音（`speechSynthesis.speak` 调用 0 次，Audio 播放 WAV blob 成功）；
  - 首次合成包含 Worker/模型加载约 9 秒，第二次同一页面约 0.3 秒开始播放；
  - 文章页「朗读文章」使用内置语音，朗读块与单词高亮（`lo-reading` / `lo-reading-word`）正常工作，无错误提示。

### 1.2 Windows 一键启动安装包
- 新增 `launcher/LearningOS.cs`：C# 编写的无需 Node.js 的本地启动器：
  - 默认模式：检测 `localhost:5180`，未运行时以隐藏子进程启动内置静态 HTTP 服务器（仅监听本机 127.0.0.1 / ::1，支持标准 MIME、WASM、大文件流式传输、路径穿越防护），随后用本机 Edge/Chrome 的 `--app=http://localhost:5180/` 打开独立应用窗口，共享原站点数据。
  - `--serve` / `--port` / `--no-browser` 测试参数。
- 新增 `launcher/build.ps1`：从 `public/icons/icon-512.png` 生成 `LearningOS.ico`，用 Windows 自带 `csc.exe` 编译 `LearningOS.exe`（约 20KB，内嵌图标）。
- 新增 `launcher/install.ps1` / `Install.cmd`：复制 `app/` 与 `LearningOS.exe` 到 `%LOCALAPPDATA%\LearningOS`，在桌面和开始菜单创建 `Learning OS.lnk`。
- 新增 `scripts/package-windows.ps1`：构建生产包、编译启动器、生成 `release/LearningOS-Windows/` 与 `release/LearningOS-Windows.zip`（75.4MB）。
- 已执行安装：当前机器 `%LOCALAPPDATA%\LearningOS` 已就绪，桌面 `Learning OS.lnk` 已指向 `LearningOS.exe`；已实测安装目录启动器在独立端口可正常提供 `index.html` 与 `/tts/piper-worker.js`。
- 打包目录：`release/LearningOS-Windows/`（包含 `app/`、`LearningOS.exe`、`Install.cmd`、`install.ps1`、`README.txt`）；压缩包：`release/LearningOS-Windows.zip`（75.4MB）。

## 2. 没有做什么及原因
- 未更换为 Kokoro 等更大模型（体积与低配设备性能代价高）；当前选择 Piper `en_US-lessac-medium`（63MB 模型 + 30MB 运行时，压缩包 75.4MB）。
- 首次朗读需要加载模型与 WASM（本机预览约 3–9 秒，二次约 0.3 秒）；当前界面沿用原有朗读状态，没有新增“正在加载语音”文案，后续可再补加载提示。
- 未提交任何 git 状态，未改动 `src/lib/index.ts` / `src/lib/types.ts` 契约。
- 在线/云端神经语音仍不调用，保持“无运行时外网请求”的产品约束。

## 3. 验证命令与结果（如实记录）
```
npm run check
→ svelte-check found 0 errors and 0 warnings（exit 0）

npm test
→ Test Files 38 passed (38)；Tests 418 passed (418)（exit 0）

npm run build
→ vite build 成功（exit 0）；仅既有 >400kB chunk 提示
  （index 384.90 kB、pdf 414.89 kB）
```

## 4. 已知问题与注意事项
- Piper 模型 `en_US-lessac-medium` 的 MODEL_CARD 标注数据集为 Blizzard 2013 lessac，若对外商业分发安装包，需要先核对并附上对应语音模型许可；运行时 ONNX Runtime Web / piper-wasm / Piper 均为 MIT。
- 安装器会覆盖桌面原有的 `Learning OS.lnk`（原 PWA 快捷方式），新快捷方式指向 `%LOCALAPPDATA%\LearningOS\LearningOS.exe`。
- 若已有旧版预览服务占用 `localhost:5180`，新图标仍会打开该端口；关掉旧服务后再点图标，内置启动器会在后台自动启动自己的本机服务并正常打开。
- 其余系统语音回退逻辑仍保留；如用户手动选择系统语音，将改用系统语音而不用内置 Piper。
