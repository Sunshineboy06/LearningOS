# ui-light-cover-colors

## 改动
- `src/views/LibraryView.svelte`、`src/views/SettingsView.svelte`：网页导入小书签按钮由黑底改为浅色底（`--paper-2`）+ 青色虚线描边 + 墨色文字，悬停为浅青底色，在浅色首页中不再突兀（暗色主题下自动使用深色面板色）。
- `src/styles/tokens.css`：恢复 `--cv1`–`--cv4` 封面配色为改版前的暖色系（墨绿 / 赭红 / 藏蓝 / 琥珀棕），浅色、系统暗色、手动暗色三处同步；书架封面不再出现灰阶。

## 验证
- `npm run check`：0 errors, 0 warnings
- `npm test`：38 files / 419 tests passed
- `npm run build`：成功
- 浏览器实测浅色 `#/reading`：小书签按钮背景为白色、青色虚线框、深色字；封面计算样式恢复彩色渐变。
