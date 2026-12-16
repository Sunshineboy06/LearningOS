# ui-bookmarklet-entry

## 做了什么
- 首页（书架）导入区新增醒目的「网页一键导入」卡片：直接提供可拖拽的黑色「导入 Learning OS · 拖到书签栏」胶囊按钮、复制脚本按钮和安装说明入口，不再需要先去设置页找。
- 设置页「网页一键导入小书签」卡片加青色描边高亮；拖拽按钮改为黑底大按钮并带「拖到书签栏」标签；点击按钮现在会直接复制书签脚本并给出新建书签的步骤说明。
- 复制脚本后的提示文案改为明确的「书签栏右键 → 添加网页/新建书签 → 名称填『导入 Learning OS』→ 粘贴网址」。

## 修改文件
- `src/views/LibraryView.svelte`
- `src/views/SettingsView.svelte`

## 未做
- 未改 `src/lib/**` 契约与书签脚本生成逻辑；仅复用 `bookmarkletSource`。

## 验证结果
- `npm run check`：0 errors, 0 warnings
- `npm test`：38 files / 418 tests passed
- `npm run build`：成功（有既有动态导入与 chunk 体积提示）
