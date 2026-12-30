# Android v2 原生壳 · Stage 1 验收设计

只维护本工程，沿用 src/mobile/bridge/types.ts 和 index.ts。按 ABI 分别构建 arm64-v8a 与 armeabi-v7a 两个独立 APK，SDK 26–36。Stage 2 原生能力与最新验收见 [STAGE2.md](STAGE2.md)，下文保留 Stage 1 基线。

|场景|预期|
|---|---|
|T19 签名和差分|验原始字节，内置或稳定槽位同哈希文件复用，拒绝越界、损坏、版本不兼容|
|冷启动|写入试运行标记，5 秒内就绪才转正，超时、进程死亡或渲染崩溃回退|
|T20|13 种触觉，后台静默，转子无流式震动|
|真机|验证安全区、返回、隧道后台 60 秒休眠与恢复|

## 构建与联调

工程使用 Gradle 9.9.2、AGP 9.5.2 内置 Kotlin、JDK 17、Android SDK 36。当前包名 com.learningos.android.v2，壳版本 319.1.6（versionCode 2）。从本目录执行

```powershell
.\gradlew.bat :app:assembleDebug :app:testDebugUnitTest :app:lintDebug
```

- 产物位于 app/build/outputs/apk/debug/app-arm64-v8a-debug.apk 与 app-armeabi-v7a-debug.apk（Gradle ABI splits 分别打包，不产 universal APK）。未同步网页时仅 Debug 引入 src/debugFallback 的触感自检页。完整页面由仓库根目录的 node scripts/build-android-bundle.mjs --sync-shell 生成至 app/src/main/assets/www，重新构建后自检页自动退出。
- 正式发布签名：仓库根目录 `android-shell/keystore.properties` 或环境变量 `LO_ANDROID_KEYSTORE_PROPERTIES` 指向仓库外的签名属性文件（`storeFile`/`storePassword`/`keyAlias`/`keyPassword`），该文件与 `*.jks`/`*.p12` 已 gitignore 且不得提交；Release 构建缺少签名配置会直接失败。构建正式安装包执行 `.\gradlew.bat --offline :app:assembleRelease`，产物位于 `app/build/outputs/apk/release/app-arm64-v8a-release.apk` 与 `app-armeabi-v7a-release.apk`。
- 热更新签名采用原始 manifest.json 字节和 Base64 格式 manifest.sig。`gradle.properties` 的 `otaPublicKey` 提供 32 字节裸 Ed25519 公钥的 Base64 文本（公钥可入库，不传私钥）；构建签名热更包时用环境变量 `LO_ANDROID_OTA_KEY_FILE` 指向仓库外私钥文件。Debug 默认拒绝无公钥更新。仅本地受控调试且公钥为空时可显式传 -PallowUnsignedDebug=true，仍校验文件大小及 SHA-256。Release 构建要求存在网页入口、公钥与正式签名配置，忽略 Debug 开关。
- HotUpdater 写入非活动目录，状态文件原子发布。启动时消费 pendingSlot，试运行期间 activeSlot 仍指向最后稳定版本。前端应在首屏挂载后调用 androidBridge.markAppReady()。超时或试运行渲染崩溃会重建 WebView，试运行进程被杀则下次冷启动回退。外置包在 filesDir/packs 下独立存放，当前仅按非空文件量列出状态，安装与校验见 Stage 2。
- 虚拟域名为 https://appassets.learningos.local/ 。WebView 禁用混合内容，XML 默认拒绝明文并单列回环。Android XML 无法按 CIDR 匹配，companion.js 将 HTTP 的 /api/v1/ fetch 转到一次性同源请求，Transport 仅向 RFC1918 和 127/8 字面 IPv4 直连，使用系统 org.apache.http.legacy 解析分块响应，不接受重定向。公网更新仅走 HTTPS，文件与清单须同源。
- EasyTier 仅从 nativeLibraryDir 启动，日志保留脱敏事件。进程进入后台 60 秒后终止子进程，回到前台只按仍有效的配置恢复。旧 src/lib/storage/companion.ts 的 ensureAndroidP2pTunnel 仍有 Tauri 判断，协调方需核对移动页面是否直接使用 androidBridge 的 P2P 接口。

## 本次验收记录

- 使用 JDK 17、SDK 36，带 --offline --rerun-tasks 的上述三个任务共执行 54 项，全部成功。HotUpdater 12 项、地址校验 1 项通过，离线 Android Lint 无问题。初次联网扫描也提示 SDK、依赖存在更新以及 ChromeOS 缺少 x86_64，本轮按指定 arm64 和 SDK 范围保留。Gradle 另提示插件弃用 API。
- 测试夹具复用稳定槽 700000 字节资源，仅下载 48000 字节变更。4999 ms 就绪转正，5000 ms 就绪拒收。另用 Node 模拟 fetch 适配器检查 70013 字节 PUT 分块与鉴权头传递。以上均非真机吞吐或手感测试。
- 本次自检 APK 为 12097276 字节，apksigner v2 校验通过，唯一原生库为 arm64-v8a/libeasytier_core.so。APK SHA-256 为 EF943066EC514D741911E87F81DC25E006E62F77B781CA1F11A8CABDFC155AC8。
- 构建时未找到 src/mobile/main.ts 或已同步的网页包，未配置正式 OTA 公钥。ADB 无设备。完整页面、真机 5 秒超时与渲染崩溃、内网配对/上传/Range、P2P 休眠恢复、方向与系统返回、安全区和马达分级待实测。


## Stage 3 离线语音与伴侣

[验收、接口和集成交接](STAGE3.md) 记录当前状态，优先于早期章节。实际使用 Groovy app/build.gradle，本地 AAR 为 [sherpa-onnx 1.12.23](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.12.23) 的 sherpa-onnx-1.12.23.aar，放在 app/libs，SHA-256 为 67aa920e08c6fb6d784009ae8c58f8a151c59041bdf77fd90bbbe56eb9522975。AAR 自带 arm64-v8a 与 armeabi-v7a 库，按 APK 架构分别打入；EasyTier `libeasytier_core.so` 也按架构分别放在 `jniLibs/arm64-v8a` 与 `jniLibs/armeabi-v7a`。JVM 测试用 HttpCore 4.4.16 实现 Android legacy HTTP 接口，APK 仍使用平台实现。

语音资源来自 [sherpa-onnx TTS 模型发布页](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models)。运行时不下载资源。许可证文本在 app/src/main/assets/licenses，模型卡随对应语音分发。对外分发前需协调方复核 eSpeak NG 的 GPLv3 分发条件并同步主工程许可清单。

- vits-piper-en_US-ljspeech-medium.tar.bz2 校验值为 3dfb4b759d8be032a4903a9538d128b0fda2a06ab1de6cbc2d93a97e2dd83dba。去掉顶层文件夹后放在 app/src/main/assets/packs/tts-ljspeech。按 [Stage 4](STAGE4.md) 仅保留 espeak-ng-data 根目录下的 en_dict，移除其他 *_dict，保留所有非词典文件及子目录。首次朗读将 eSpeak 词典复制到 noBackupFilesDir，模型直接读 APK。
- 外置包可在本目录运行 python prepare-joe.py 路径/vits-piper-en_US-joe-medium.tar.bz2 生成 build/tts-joe.zip。脚本固定校验上游 SHA-256。安装后 filesDir/packs/tts-joe/ 直接包含单个模型、tokens.txt 和配套配置，复用内置词典。桌面原版 Joe 的 .onnx 和 .json 两个文件缺少 sherpa 词表和模型元数据，不能直接代替此包。
- voiceId 默认 ljspeech，选 joe 时加载外置包。同一声音复用实例，切换时释放旧实例，合成结束 30 秒无新任务即释放。失败时回退设备离线英语 TTS。成功回执 source 为 piper 或 system，Piper 另带 voiceId。
