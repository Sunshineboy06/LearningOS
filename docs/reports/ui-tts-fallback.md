# ui-tts-fallback 报告 — 修复英文朗读在无英语语音包环境下不可用

## 1. 问题定位
- 复测环境（Windows + 预览页 Chromium）中 `speechSynthesis.getVoices()` 只返回 3 个本机中文语音：
  `Microsoft Huihui / Kangkang / Yaoyao (zh-CN)`，没有 `en-*` 语音。
- 旧实现 `src/lib/tts.ts` 的 `localEnglishVoices()` 只保留 `localService && lang 以 en 开头` 的语音：
  在只有中文系统语音的环境下列表为空，设置页显示“暂未检测到可用的英语语音”，文章朗读直接报错“没有可用的本机英文语音”。
- 浏览器的在线英语语音（`localService: false`）继续被排除，遵守产品“运行时不向外部服务发起网络请求”的隐私约束。

## 2. 本次改动
### 2.1 `src/lib/tts.ts`
- 新增 `localVoices()` 与 `availableLocalVoices()`：有本机英语语音时仍只使用英语语音；没有时回退到任意本机语音（例如系统自带中文语音）。
- `waitForVoices` / `listVoices` / `whenVoicesReady` 均改用 `availableLocalVoices`，并把 `voiceschanged` 监听保留在等待期。
- `chooseVoice` 优先顺序：用户保存的本机语音 → 本机自然英语语音 → 任意本机英语语音 → 任意自然语音 → 首个本机语音。
- `utterance()`：当回退语音不是英语语音时，将 `utterance.lang` 设为 `en-US`（仍指定该本地 voice），让引擎按英文规则朗读；无任何本机语音时错误提示改为“没有可用的本机语音，请在系统设置中添加语音包后重试”。
- 仍然只使用 `localService === true` 的语音，不调用在线 TTS，不上传阅读文本。

### 2.2 `src/lib/tts.test.ts`
- 更新错误提示断言。
- 新增 1 个用例：系统只有中文本机语音时，`listVoices()` 返回该语音，`readAloud()` 使用它并将 `lang` 设为 `en-US`、不报错。

### 2.3 `src/views/SettingsView.svelte`
- 监听 `speechSynthesis` 的 `voiceschanged` 并自动刷新语音列表。
- 没有任何英语语音但存在本机语音时，自动使用系统本地语音朗读英文，不再要求用户做任何配置；页面提示改为中性说明：
  “已自动使用系统本地语音朗读英文，无需任何额外配置。如果希望发音更自然，可以选装英语语音包，系统会自动优先使用它。”
- 完全没有本机语音时提示检查系统语音设置；下拉框与「试听」按钮在无语音时禁用；已保存的语音失效时显示“自动选择”。
- 说明文字改为“无需配置，默认自动选用系统内可用的语音离线朗读……不会上传阅读内容”。

## 3. 验证结果
- 浏览器复测（预览 `http://127.0.0.1:5180`）：
  - 设置页“朗读语音”列出 3 个本机语音（Huihui / Kangkang / Yaoyao）并显示缺少英语语音包的提示；
  - 点击「试听」后 `speechSynthesis.speaking === true`，朗读正常启动；
  - 文章页朗读按钮可启动朗读且无错误提示。
- 命令结果：
```
npm run check → svelte-check found 0 errors and 0 warnings（exit 0）
npm test → Test Files 38 passed (38)；Tests 418 passed (418)（exit 0）
npm run build → vite build 成功（exit 0）；仅既有 >400kB chunk 提示
```

## 4. 已知问题 / 说明
- 当前这台 Windows 设备只安装了中文 OneCore 本机语音，因此回退朗读会带中文口音；安装英文语音包后会自动优先使用英语语音，无需改代码。
- 本次按用户直接要求修改了 `src/lib/tts.ts` 与 `src/lib/tts.test.ts`（原属 Core 所有权范围），特此在报告中说明。
