# Learning OS Beta 打包与并行开发交接

本机从 git archive 导出 8fe2fd8081bf82f61f46c6bfea8be2220d933397，在独立目录复用已安装依赖，执行 launcher/build.ps1 生成网关、npm run beta:build 生成 Windows x64 NSIS 安装包。沿用提交内 319.0.3 版本和 com.learningos.desktop.beta 标识，VITE_LO_BETA=1。未复制本机环境文件或注入个人模型密钥，不含未提交的英语、词典和后续计划改动。未使用签名私钥、发布更新、安装或替换现有系统。

- 交付路径为 release/desktop/beta/LearningOS-Beta-319.0.3-8fe2fd8-x64-setup.exe，共 51,819,538 字节。安装包文件属性和 NSIS 脚本中的产品名、版本及独立标识已核对，核对了服务资源和两个伴随程序的打包条目。未运行安装向导及安装后启动。
- SHA-256 为 B777D9DE1C7B0902F5BF625E7D88956D83994EF569B0E72B7C2E7DC362F42CE8，原件与交付副本一致。安装包和同名 .sha256 校验文件仅保存在本地。
- npm run check 退出 0，0 错误、0 警告。首次 npm test 在桌面编译并行期间有 1 项失败，首页等待首个操作按钮未出现。单独复跑 src/lib/today-first-run.test.ts 6/6，通过后不改代码再次运行 npm test 退出 0，159 文件 1236/1236，33.40 秒。未确认首次失败根因。
- npm run beta:build 内部的 npm run build -- --mode beta 成功，593 个模块、7.39 秒。保留发音 WASM、模块外置及大分块提示。Rust release 编译通过，生成一个 NSIS 安装包。[本地日志](beta-8fe2fd8/)。
- 后续按[窗口提示词](../requests/personal-agent-234/START.md)由用户转交。五个开发职责和独立验收分离。当前未启动开发窗口，不把本次打包结果当作后续功能验收。
