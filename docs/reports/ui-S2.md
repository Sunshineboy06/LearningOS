# 前端任务报告：ui-S2（账号与同步界面 + 隐私说明页）

## 一、完成内容

1. **设置页新增「账号与同步」卡片**（[AccountSettingsCard.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/components/AccountSettingsCard.svelte)、[SettingsView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/SettingsView.svelte)）
   - 置于设置页所有卡片的最上方，沿用 `tile-card`、`preset-chip`、`btn`、`alert` 与四套配色的 CSS 变量（适配浅色与深色模式及 375px 移动端宽度）。
   - **服务不可用**（`accountAvailable()` 为 `false`）：仅显示「当前为本机使用，数据只保存在这台设备上。」，不显示任何登录/注册表单。
   - **未登录**：支持「登录 / 注册」切换；注册表单包含用户名、密码、确认密码、「我已阅读并同意《隐私说明》」勾选框（链接至 `#/privacy`）；输入时实时提示用户名规则（3–20 位字母、数字或下划线）及密码规则（8–64 位、不能与用户名相同、两次密码一致）；提交中禁用输入和按钮并显示进行中状态；`AccountError` 与校验错误以 `role="alert"` 显示在表单下方；附上「忘记密码无法自助找回，请牢记。」提示。
   - **临时密码强制改密**（`user.mustChangePassword` 为真）：登录后直接显示修改密码表单与「你在使用临时密码，请先设置新密码」提示，改完前不显示同步、退出或注销等其他操作。
   - **已登录正常状态**：显示当前用户名与同步状态（同步中 / 已同步·相对时间 / 当前离线 / 同步出错及原因 / 待上传条数）及「立即同步」按钮；提供「修改密码」展开表单、「退出登录」弹出选择对话框（可选「保留本机数据并退出」或「清除本机学习数据并退出」，并明确说明已导入的文章和 PDF 不会被删除）、「注销账号」二次确认对话框（需输入当前密码确认，说明会永久删除服务器账号及同步数据、保留本机数据与文章）。

2. **隐私说明页 `#/privacy`**（[PrivacyView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/PrivacyView.svelte)、[App.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/App.svelte)）
   - 在 `App.svelte` 中新增 `#/privacy` 懒加载路由，并记录来路路由以支持返回（直接打开 `#/privacy` 时默认返回 `#/settings`）。
   - 按 `docs/design/privacy.md` 原文渲染全部条款，采用与阅读页一致的纸面卡片排版（`--page-frame` 边框、舒适字号与行高、66ch 行宽及 375px 适配），顶部配有「返回」按钮。

3. **顶栏同步状态点**（[App.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/App.svelte)）
   - 仅在已登录（`getCurrentUser()` / `onAccountChanged` 非空）时在 `Learning OS` 标志旁显示同步状态点，未登录时不显示任何元素。
   - 支持状态区分：同步中旋转动画、出错为警示色（`--danger`）、临时密码待修改为提示色（`--brass`）、离线为灰调、已同步为成功色（`--success`）；悬停 `title` 与 `aria-label` 显示具体状态文本；点击跳转至设置页并平滑滚动定位到「账号与同步」卡片。

4. **不显眼的首次引导与图标补充**（[LibraryView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/LibraryView.svelte)、[Icon.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/components/Icon.svelte)）
   - 不使用任何弹窗推销注册。在设置页「账号与同步」说明及首页底部（仅当 `accountAvailable()` 为 `true` 且未登录时）以柔和文字说明「注册后可在多台设备同步生词与复习进度」，并附前往账号设置的链接。
   - 在 `Icon.svelte` 中补充 `user` 与 `sync` 两个 SVG 图标供账号与同步界面使用。

5. **契约与权限遵守**
   - 所有核心能力均仅从 `../lib`（或 `./lib`）导入，未修改 `src/lib/**`、`package.json`、`vite.config.ts`、`public/sw.js`、`scripts/` 或 `server/`。

---

## 二、未做事项与原因

1. **未运行终端命令校验**：本次为无人值守运行，按指令禁止调用终端命令，因此未在本地运行 `npm run check`、`npm test`、`npm run build`。需由总指挥代为执行上述命令并反馈结果。
2. **未生成 `scripts/.cache/ui-S2/` 状态截图**：因无法运行终端/浏览器自动化脚本，本次免除截图交付，请总指挥打开 `localStorage.setItem('lo.dev.fakeAccount', '1')` 后代为目视与交互验收。

---

## 三、改动文件清单

- 新增：[src/components/AccountSettingsCard.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/components/AccountSettingsCard.svelte)
- 新增：[src/views/PrivacyView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/PrivacyView.svelte)
- 修改：[src/App.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/App.svelte)
- 修改：[src/views/SettingsView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/SettingsView.svelte)
- 修改：[src/views/LibraryView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/LibraryView.svelte)
- 修改：[src/components/Icon.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/components/Icon.svelte)
- 报告：[docs/reports/ui-S2.md](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/ui-S2.md)

---

## 四、需要总指挥代跑的验证

请总指挥在项目根目录运行：

```bash
npm run check
npm test
npm run build
```

并在浏览器开启 `localStorage.setItem('lo.dev.fakeAccount', '1')` 后验收以下状态：
- `accountAvailable() === false` 时设置页仅显示本机使用说明、首页无注册引导；
- 登录 / 注册切换、输入规则即时提示、`taken` / `wrongpass` / `slow` / `ratelimit` 错误与加载态；
- `temp` 账号登录后强制改密界面（改完前隐藏其他操作）；
- 已登录状态下的同步状态显示、立即同步、修改密码、退出登录弹窗选择、注销账号二次确认弹窗；
- 顶栏同步状态点各态展示与点击跳转、首页底部引导、`#/privacy` 原文渲染与返回、4 套配色 × 深浅色及 375px 宽度布局。
