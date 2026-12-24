# 导入资料支持老版 PowerPoint（.ppt）— 实现记录

日期：2026-12-25
角色：Claude（UI + 协调），涉及 `src/lib/` 导入解析跨模块改动

## 目标

用户反馈导入资料时老版 `.ppt`（PowerPoint 97-2003 二进制格式）不被支持，希望可以直接导入。此前仅支持 `.pptx`（OOXML ZIP）。

## 实现内容

### 1. 老版 PPT 文本解析（`src/lib/legacy-ppt.ts`）

- 新增纯 TypeScript 的 OLE 复合文档（CFB）读取器：解析 FAT、MiniFAT、DIFAT、目录项，读取 `PowerPoint Document` 流；支持 v3/v4 与 mini stream，并限制循环/超大流，避免损坏或恶意文件拖垮内存。
- 解析 PowerPoint 二进制记录：
  - 在 `DocumentContainer` 中定位 `SlideListWithText`（幻灯片实例 0），按 `SlidePersistAtom` 分页，读取 `TextCharsAtom`（UTF-16LE）、`TextBytesAtom` 和 `CString`；`TextHeaderAtom` 标记标题。
  - 找不到 `SlideListWithText` 时回退扫描 `Slide` 容器内的文本记录。
  - 输出与 `.pptx` 一致的 `{ title, markdown, blocks, pageCount, pages }`：每个幻灯片生成 `## 标题` / `## Slide N` 加正文段落，页间用 `---` 分隔。
- 加密文件（`EncryptedPackage`）或缺少 `PowerPoint Document` 流时抛出错误，由导入层转换为用户可读提示。

### 2. 接入导入流程（`src/lib/import/index.ts`）

- `parseFile` 识别 `.ppt`（大小写不敏感），懒加载 `legacy-ppt.ts`，不进入首屏包。
- 导入结果 `kind` 记为 `pptx`（复用现有 PPT 卡片、阅读器 Markdown 视图、逐页页码与边读边问），`sourceType` 默认为 `slides`，`source` 保留原 `.ppt` 文件名。
- 空内容抛出“文档中没有可提取的文字”；损坏/加密文件提示“无法解析 PPT 文件，请检查文件是否损坏”。
- 不支持格式提示补充 PPT。

### 3. 文件选择与拖拽入口

- 在导入资料文件选择器中加入 `.ppt`：`ReadingImport.svelte`、`LibraryView.svelte`、`SpaceMaterialsTab.svelte`、`ExamMaterials.svelte`、`ExamStartEmpty.svelte`、`CompanionPanel.svelte`、`IcePanelWindow.svelte`。
- `src/lib/desktop.ts`：`DOC_IMPORT_EXTS` 加入 `.ppt`，MIME 映射加入 `application/vnd.ms-powerpoint`，桌面拖拽导入可识别。
- `SpaceMaterialsTab.svelte` 上传区文案改为“支持 PDF、PPT/PPTX、DOCX、XLSX、CSV、Markdown、TXT、HTML”。

## 测试与验证

- 新增 `src/lib/legacy-ppt.test.ts`：使用合成 CFB + 二进制 PPT 记录验证标题/中文/英文文本、两页 Markdown 分页，以及非 OLE 文件拒绝（2 项）。
- 新增 `src/lib/import/fixtures/legacyPpt.ts` 测试夹具，供解析与导入集成测试复用。
- `src/lib/import/import.test.ts`：新增 `.ppt` 导入集成测试，验证 `kind: 'pptx'`、`sourceType: 'slides'`、`pageCount: 2`、分页文本与 Markdown（23 项通过）。
- 相关测试：6 个文件 / 561 项通过（`legacy-ppt.test.ts`、`import.test.ts`、`contract.test.ts`、`desktop.test.ts`、`ooxml.test.ts`、`readerViewHtml.test.ts`）。
- `npm run check`：0 errors，0 warnings（1747 文件）。
- `npm run build`：通过（仅既有 chunk 体积提示与外部化提示）。

## 已知限制与未验证项

- 仅提取文字（标题/正文段落），不解析老版 PPT 内嵌图片、图表、SmartArt、备注、动画或原始版式；纯图片型 `.ppt` 仍只有 `Slide N` 页面，不能看图/OCR。
- 尚未用真实 Office/WPS 导出的 `.ppt` 文件实测，目前仅验证了合成二进制夹具；如果用户手头有真实 `.ppt`，建议导入验证文本是否完整。
- 文件链接导入（本地服务 `/web-import`）未加入 `.ppt` MIME/扩展名识别，本次只覆盖本地文件选择与拖拽导入。
- 未重新打包正式版；Dev 热更新后即可在导入资料时选择 `.ppt` 测试。
