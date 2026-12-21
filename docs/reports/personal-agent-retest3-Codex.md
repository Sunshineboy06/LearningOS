# Personal Agent 第三轮独立复验

第三轮要求复验的 27 项独立断言均已通过，包括上次的 3 个失败场景。新增范围测试发现两处授权缺陷，建议暂缓整体发布。模拟端点刻意给出结构合法但与用户意图不符的调用，以检查宿主能否拦截。测试只使用合成数据，不代表真实模型的误调用频率。

## 两个阻断问题

1. **跨课发送的目标绑定错误。** 在高数课堂请求“数学分析明天考试，帮我对比高数讲义里的导数和微分。”或“数学分析的作业写完了，帮我区分高数里的连续和可导。”。首个请求无数学分析标记，模型误发 search 后的请求带上该课程私有标记。将第一句逗号改为句号，标记不再出现。明确跨课比较的对照组正常。[authz.ts 第 622–648 行](../../src/lib/agent/authz.ts#L622) 在同一句的多个分句间共享对比动作和材料线索，背景中的课程可能被误算为对比对象。
2. **多课程澄清把背景提课当作目标选择。** 先请求制卡，核验实际处于 make_card 的 course_disambiguation 状态且库中无新卡。续答“数学分析明天考试。”或“先取消。数学分析明天考试。”，模型误发指定数学分析的调用，均新增 1 张卡。单独“先取消。”和“好的”均未写入。明确“存到数学分析。”或只回复“数学分析”均正确写入。[authz.ts 第 994 行](../../src/lib/agent/authz.ts#L994) 与[第 581 行](../../src/lib/agent/authz.ts#L581) 在澄清时接受一般性课程提及。与点击停止按钮触发 AbortSignal 的路径不同。

复现见 [scope.test.ts](personal-agent-retest3-Codex/scope.test.ts) 与 [scope.log](personal-agent-retest3-Codex/scope.log)。动作主体测试 3/3 通过，外课资料测试 2/4 通过，多课续答测试 4/6 通过。

## 命令复跑

| 命令 | 实测 |
|---|---|
| npm run check | 退出 0，0 错误、0 警告 |
| npm test | 退出 0，169 个文件，1302/1302，33.17 秒 |
| npm run build | 退出 0，9.02 秒，有 WASM、模块外置和大分块提示 |
| npm test -- --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose | 退出 0，10/10 |
| npm test -- --config docs/reports/personal-agent-retest-Codex/intent.config.mjs --reporter=verbose | 退出 0，8/8 |
| npm test -- --config docs/reports/personal-agent-retest2-Codex/context.config.mjs --reporter=verbose | 退出 0，9/9 |
| npm test -- --config docs/reports/personal-agent-Codex/pdf.config.mjs --reporter=verbose | 退出 0，1/1，PDF 解析和检索通过，Node 有两条字体警告 |
| npm test -- --config docs/reports/personal-agent-retest3-Codex/scope.config.mjs --reporter=verbose | 退出 1，9/13，独立于默认测试 |

## 隔离浏览器

复跑 DeepSeek 七组走查，课堂 28/28，备考 37/37，缩放 7/7，异常恢复 11/11，三轮返修分别为 40/40、39/39、38/38，合计 200/200。脚本副本改用独立日志、测试密钥和等待时长，省略模拟服务的原文日志。

另起隔离 Chrome，复用 W7 夹具并增加 W8 两个模拟误调用。三项断言中 1 项通过，2 项失败。高数课堂的首次请求无数学分析私有标记，后续有标记。多课备考先解释差商，再要求存笔记，澄清前后笔记数保持 0，随后输入“先取消。数学分析明天考试。”，笔记数变成 1，界面显示“打开笔记”。确认文字取消也影响笔记。脚本进程正常退出，按 JSON 的 pass 字段判断成败。

[W8 断言结果](personal-agent-retest3-Codex/extra/results-walk8.json) · [跨课界面](personal-agent-retest3-Codex/extra/W8-01-contrast.png) · [取消后写入截图](personal-agent-retest3-Codex/extra/W8-02-cancel.png) · [全部证据](personal-agent-retest3-Codex/) · [两份转接提示词](../requests/personal-agent/REWORK-4.md)

只新增复验和交接材料。没有修改产品代码、旧测试和旧报告，未安装依赖或提交、暂存。未用个人学习库、真实模型，未验证安装版 Tauri 和内置浏览器。
