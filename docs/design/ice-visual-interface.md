# Ice 形象与动画扩展接口（2026-12-22）

给 Codex / 用户打磨 Ice 静态立绘、表情与操作动画时使用。这里只约定视觉接入位置和交互边界；当前占位实现保持可用，后续替换视觉不需要改 Ice 运行时、导航、文件授权或聊天业务。

## 1. 可接入位置

| 位置 | 文件 / 组件 | 视觉插槽 | 当前默认内容 |
| --- | --- | --- | --- |
| 对话面板头部头像（Ice / Coach） | `src/components/CompanionPanel.svelte` → `IceAvatar` | `avatarVisual?: Snippet<[IceAvatarVisualProps]>`，或直接给 `IceAvatar` 传 `visual` | 圆形占位脸、状态环与徽标 |
| 浮层 / 悬浮球收起态 | `src/components/ice/host/IceOrb.svelte` | `visual?: Snippet<[IceOrbVisualProps]>` | `sparkles` 图标、进度环、步数徽标 |
| 根级宿主透传 | `src/components/ice/host/IceHost.svelte` | `orbVisual` → `IceOrb`；`avatarVisual` → `CompanionPanel` | 不传时使用组件默认视觉 |
| 统一 AI 生成等待动画 | `src/components/ice/progress/IceGenerationProgress.svelte` | `indicator?: Snippet<[IceProgressIndicatorProps]>` | 脉冲点 / 完成 / 失败 / 停止图标 |
| 空对话开场白 | `src/components/ChatWelcome.svelte` | 已有 `speaker`、逐字入场与 `BlurText` | 角色名与欢迎气泡 |

公共导出入口：`src/components/ice/index.ts`。组件演示 / 集成测试可参考：
`src/components/ice/avatar/IceAvatar.test.ts`、`src/components/ice/host/IceOrb.test.ts`、
`src/components/ice/progress/IceGenerationProgress.test.ts`。

## 2. 插槽签名

```ts
// IceAvatar：状态由 Ice 运行时驱动，视觉只读使用
interface IceAvatarVisualProps {
  state: 'idle' | 'thinking' | 'tool' | 'navigating' | 'speaking' | 'done' | 'error' | 'cancelled';
  stateLabel: string;
  size: number;
  name: string;
}

// IceOrb：按钮壳保留拖拽、左右吸附、点击/键盘与 aria
interface IceOrbVisualProps {
  phase: 'idle' | 'running' | 'done' | 'error';
  open: boolean;
  dragging: boolean;
  side: 'left' | 'right';
  stepLabel: string;
  stepIndex: number;
  stepCount: number;
}

// IceGenerationProgress：只替换指示器，阶段文字 / live region / 重试逻辑不动
interface IceProgressIndicatorProps {
  phase: 'idle' | 'thinking' | 'tool' | 'organizing' | 'streaming' | 'done' | 'error' | 'cancelled';
  active: boolean;
}
```

Svelte 5 用法示例：

```svelte
{#snippet iceArt({ state, size, stateLabel }: IceAvatarVisualProps)}
  <img
    class="ice-art is-{state}"
    src={`/ice/${state}.webp`}
    width={size}
    height={size}
    alt=""
  />
{/snippet}

<IceAvatar state={avatarState} size={26} name="Ice" visual={iceArt} />
```

`IceOrb` 的 `visual` snippet 会替换按钮内部的图标 / 进度环 / 步数徽标；外层 `<button data-ice-orb>`、`data-step-phase`、拖拽与点击事件、`aria-label`、`pointer-events: auto` 均保留。
`IceGenerationProgress` 的 `indicator` 只替换 `.ice-progress-indicator` 内部，不改变 `data-phase`、`role`、阶段文案与重试按钮。

## 3. 状态与交互边界

- 头像状态由 `src/components/ice/avatar/iceAvatarMachine.ts` 的 `IceAvatarState` 与
  `nextIceAvatarState` / `applyIceStreamEventToAvatar` 驱动，不从自然语言做关键词判断。
- 运行时状态 ≠ 视觉资源名：视觉层可用 `data-state`、`class="is-{state}"`、`data-step-phase`
  映射自己的表情/动作，但不要改动状态机含义。
- `IceOrb` 的交互壳负责：`top` 位置、左右吸附、拖拽阈值、`onToggle`、`onOpenDetails`、
  `onPositionCommit`、`aria-label` / `aria-expanded`、`prefers-reduced-motion` 基础降级。
  视觉层不要用带 capture 的 pointer 事件覆盖按钮行为；需要动效时使用 `pointer-events: none`。
- 无障碍：外层 `IceAvatar` 保留 `role="img"` 与中文 `aria-label`（`Ice · {stateLabel}`），
  自定义视觉内部标记 `aria-hidden="true"` 或空 `alt`；装饰性场景可传 `decorative`。
- 动效遵循 `docs/design/motion-2.md`：纸面暖色、短促自然（约 120–240ms）、只动
  `transform / opacity / filter / mask-image`；不使用 WebGL、赛博流光、光标拖尾、故障文字、3D 画廊。
- 自定义视觉必须尊重 `@media (prefers-reduced-motion: reduce)`，停用循环/位移动画并保留静态表情。
- 视觉资源放在 `public/ice/**` 或作为小体积静态导入；不要外链 CDN/Google Fonts，不把不可信内容放进
  `{@html}` / `innerHTML`。头像保持首屏轻量，大图先压缩或按状态懒加载。

## 4. 建议分工

- **视觉打磨（Codex / 用户）**：只修改 `IceAvatar.svelte` / `IceOrb.svelte` 的默认视觉或新增独立视觉组件，
  通过上面的 `visual` / `indicator` / `avatarVisual` / `orbVisual` 挂入；表情与动作按 8 个状态组织。
- **交互 / 运行时（协调者）**：保留状态机、宿主步骤队列、导航、授权卡与无障碍语义；若新增状态或暴露新数据，
  同步更新 `IceAvatarVisualProps` / `IceOrbVisualProps`、测试与本文档。
- 验证命令：`npm run check`、定向测试（`vitest run src/components/ice`）、需要时全量 `npm test` 与 `npm run beta:build`。