# Stage 4 原生壳验收

| 场景 | 验收条件 |
| --- | --- |
| 新窗口与切换 | 默认隐藏顶部状态栏，顶边轻扫临时显示，显式关闭恢复显示，底部导航栏不变 |
| 失焦与恢复 | 失焦不改系统栏，重新聚焦按当前选择重设，Activity 重建保留选择 |
| 英语资源 | 只裁剪非英语 *_dict，保留 en_dict、基础音素表、语调、en 和 en-US 语言配置 |
| 构建对照 | 比较同一网页包和同一 Debug 构建配置下 APK 字节数，验证保留资源与基线一致 |

## 结果

- MainActivity 启动默认沉浸。NativeBridge.setImmersiveMode(boolean) 在主线程切换，聚焦时重新应用当前选择，系统重建通过 Bundle 恢复。仅隐藏 statusBars，临时滑出时保留刘海、导航栏、窗口标题及键盘安全区。
- 只移除 espeak-ng-data 根目录 112 个非英语 *_dict。保留 243 个文件，英语语言配置位于 lang/gmw/en 和 lang/gmw/en-US。既有安装中已解压的旧词典不做清理，本次测量仅针对 APK。
- 同一网页资源、同一 Debug 配置，APK 从 100,863,828 字节降到 91,623,659 字节，减少 9,240,169 字节（8.81 MiB，9.16%）。增量打包可能保留空隙，实测先移出旧 APK 再执行 :app:assembleDebug 可重新打包。最终 APK SHA-256 为 1f989bc822d666b72977822a75b391d0b66ec547dbe85280f8aea005c91a62a9。v2 签名及 ZIP CRC 验证成功，保留的 assets 文件逐字节一致。
- Gradle 离线 :app:testDebugUnitTest 34 项全部通过，:app:assembleDebug 成功，:app:lintDebug 无问题。未安装到手机，尚未实测系统手势、焦点切换及 Android JNI。
- 使用同版本 Windows x64 sherpa-onnx 1.12.23 命令行程序对比两份 APK 解出的词典。固定单线程，noise-scale 和 noise-scale-w 都设为 0 以排除随机性。样句为 “Hello, world! The quick brown fox jumps over thirteen lazy dogs. It's 9:30 in New York.”。女声 142848 帧、外置 Joe 122064 帧，均为 22050 Hz，两种声音各自前后 WAV 完全相同。
