# Ice 内置语音包

本目录内置 Ice 的离线语音（`.ogg`，libopus 32 kbps VBR），供引导动画与 Ice 的固定情景台词使用，运行时不联网。

- **声音母带**：`01_软糯云朵小奶娃_5岁感`（Ice 官方母带，`ice_master_ref.wav`）
- **生成方式**：本地 Qwen3-TTS-12Hz-1.7B-Base 锁声线克隆（Apache 2.0；母带由 Qwen3-TTS-12Hz-1.7B-VoiceDesign 生成）
- **内容**：204 条常用情景语音（初见 / 形象 / 首次任务 / 桌宠 / 对话与操作 / 确认与异常 / 后台与提醒 / 今天与计划 / 课程与课堂 / 阅读与浏览 / 英语听说与背词 / 备考与答疑 / 闪卡与复习 / 足迹与记忆 / 文档与文件）+ 11 条引导补充语音（`onboarding_*`）
- **清单**：`manifest.json` 记录每条的 id、场景、触发条件、语气、播放建议、字幕文本、文件名、时长与字节数；代码侧映射在 `src/components/ice/iceVoicePack.ts`
- **播放**：`src/components/ice/iceVoice.ts` 按字幕文本或 id 播放本地音频；缺失或播放失败时才回退到本机系统中文语音
- **重新生成**：源工程在 `C:\Users\21715\Desktop\ice形象\10_Ice语音工坊`（`05_batch_generate_204.py` 与 `09_generate_onboarding_lines.py`），生成后把 `opus/*.ogg` 复制到本目录并同步清单
