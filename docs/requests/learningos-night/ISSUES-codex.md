# 跨窗口对接

Z2 请提供语义效果回执。宿主未接入时导航与授权不会伪报成功。

Z1 请用 sendChatMessageStream({ ..., ice:{context:getIcePageContext(), onEvent} }) 接线，原 onDelta 保留，不要重复调用。Z2 从用户主动选择的学习目录句柄创建 createIceDirectoryBackend(handle)，再 setIceFileBackend(backend)。关闭会话撤销授权。UI 不支持目录句柄或尚未注入时明确提示不可用。宿主目录只用于学习资料，勿选系统或凭据目录。

Z5 推送仅支持用户配置的 HTTPS 正文直链。原 /web-import 允许跨域跳转，本轮不能改 server，未直接复用该代理。使用禁重定向、无凭据的独立请求和原惰性正文提取，桌面 CSP 或站点跨域策略可能阻止。未改 CSP。
Z6 并行检查期间 MemoryDataPanel.svelte 第 49 行起报 Cannot use 'state' as a store，请检查局部 state 与 $state 命名遮蔽。Core 未改 UI。
更新：最终 npm run check 已恢复为 0 错误 0 警告，Z6 上述诊断不再复现。CompanionPanel 已观察到条件传入 ice。仍需 Z2 核实上下文、UI 回执和目录授权实际挂载，Z5 的阅读路由依赖该宿主。
