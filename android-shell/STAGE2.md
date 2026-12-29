# Stage 2 原生验收规范
限 android-shell，沿用七个桥方法，私有文件仅同源读取。录音采用系统编码器，设备能力决定是否硬编。无新增依赖。
|场景|预期|
|---|---|
|课堂|默认 24、可选 16 kbps，16 kHz 单声道。暂停扣时，重复操作幂等，拒绝越界会话名。真机验证拒权、熄屏、通知控制、相机并行和停录回放|
|拍照|取消清空临时文件，成功返回独立 JPEG URL，授权仅限目标文件|
|听力|Piper 运行库或模型缺失时走系统英语，焦点丢失停止，锁屏控制。扩展包拒绝越界、摘要错误和超限解压|
|导入|冷、热启动处理 content URI，拒绝伪装脚本，复制成功后通知，可重读待处理列表|

## 原生实现与协作接缝

- AudioRecordService 在麦克风前台服务里使用 MediaRecorder，API 29+ 优先 Ogg Opus，初始化失败和低版本采用 AAC M4A。通知使用系统计时器和暂停、继续、停止按钮。音频和 JPEG 以随机文件名存放在 recordings/<sessionId>、captures/<sessionId> 下。会话编号允许 1 至 160 个 ASCII 字母、数字、点、下划线、连字符，拒绝单点和双点。BoardCameraHelper 使用 TakePicture 和 FileProvider。BundleAssetLoader 提供对应同源 URL。
- NativeTtsEngine 使用媒体前台服务、音频焦点和 MediaSession。Piper.kt 按 [sherpa-onnx Kotlin API](https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/kotlin-api/Tts.kt) 反射适配，未添加依赖。需在获批后将兼容 AAR 链接进 APK。模型目录为 assets/packs/tts-ljspeech、assets/packs/tts-joe 或 filesDir/packs/tts-<voice>，单个 .onnx、tokens.txt 放在根级，附与运行库匹配的 lexicon.txt 或 espeak-ng-data。当前无 AAR 和模型，实际使用设备离线英语 TTS。缺语音时回报安装提示。系统引擎不提供词位置时，继续播放会从当前文本块开头重读。
- NativeBridge 的七个方法沿用 src/mobile/bridge/index.ts 现有参数。下列接口尚需协调方在统一前端桥中封装，业务组件勿直接访问原生对象。
  - 系统 SEND、SEND_MULTIPLE、VIEW 接收 content URI，SharedImports 复制到 filesDir/imports 后在页面就绪时派发 window 事件 lo:shared-files。detail 为待导入数组，元素含 id、name、bytes、mimeType、localUrl。getPendingSharedFilesJson() 可补读相同列表。按 id 去重，完成入库后调用 acknowledgeSharedFile(id) 从队列移除，文件保留。文件名按不可信文本展示。接受 PDF、JPEG、PNG、GIF、WebP、HEIC、AVIF、BMP 的已识别文件头，单文件最多 1 GiB。
  - downloadExternalPackAsync(requestId, packId, sourceUrl, sha256) 走原生确认、直连 HTTPS ZIP、不跟随重定向、比对调用方传入的小写 SHA-256、暂存解压再替换，返回 {ok,error?}。调用方应使用受信清单的预期摘要，设置适合大包的超时。支持 tts-joe、pronunciation-en、sensevoice-small-int8。下载最多 512 MiB，展开最多 1 GiB。包内文件直接放在 ZIP 根级。
  - 通知操作直接控制原生录音，前端目前独立计时，尚无状态订阅契约。通知停止后重复 stop 可取本进程最近一次停录结果。

## 2026-12-29 验证

JDK 17、SDK 36，网页包 319.1.5-m.20261229.1。默认输出 APK 被已有 adb install 占用，本轮在 android-shell 下用本机构建目录内的临时 init 脚本将 :app 输出重定向至 app/build/stage2，未更改默认构建路径。

```powershell
.\gradlew.bat --offline --rerun-tasks -I build/stage2.init.gradle :app:assembleDebug :app:testDebugUnitTest :app:lintDebug
```

54 个任务执行成功。HotUpdater 12、Transport 1、Stage2 10，共 23 项通过。Lint 无问题，Gradle 提示弃用 API。arm64-v8a Debug APK 17,251,612 字节，apksigner v2 通过，SHA-256 为 E3A5CB6498D3A0C46ADC7CD2A6080B343154DEDB91678CBE12216F3C7FEB8F9F。未做真机录音连续性、拍照、锁屏朗读、分享入库和真实模型安装验收。未构建发布包。未改动其他泳道、公共契约或项目级记忆库。
