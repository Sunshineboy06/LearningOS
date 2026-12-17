# core-import-200mb · 单个资料文件上限从 50 MB 放宽到 200 MB（交给底层）

2026-12-17 由协调者（Claude）写，用户已同意（「放宽上限吧，200MB」）。

## 为什么要做

用户的 PDF 资料（课本、讲义、扫描版）比较大，超过 50 MB 时导入和「补回原件」都会被拦下，
提示「文件超过 50 MB，请拆分后再导入」。用户要求把单个文件的上限放宽到 **200 MB**。

协调者查过代码：只改导入那一处常量不够，200 MB 的文件还会在下面四个地方被拦或出错。
这些都在底层，必须一起改，否则会出现「能导入、但拖不进来 / 换存储失败 / 备份失败」。

## 要改的地方

### 1. 统一的上限常量（新增）

- 新建 `src/lib/import/limits.ts`：

  ```ts
  /** Largest single file the app imports, attaches as an original, or converts. */
  export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;
  export const MAX_IMPORT_LABEL = '200 MB';
  ```

- `src/lib/import/index.ts:17` 的 `MAX_FILE_BYTES` 和 `src/lib/convert.ts:15` 的 `MAX_CONVERT_BYTES`
  都改为引用它。错误文案改为 `文件超过 ${MAX_IMPORT_LABEL}，请压缩或拆分后再导入`（转换为「再转换」）。
- 「补回原件」（`src/lib/import/attach.ts`）走 `parseFile`，自动跟着放宽，不用单独改；但要补测试证明。
- 协调者会在 `src/lib/index.ts` 导出这两个常量，界面上的「单文件 ≤ 50 MB」文案改为读常量。
  **不要改 `index.ts` / `types.ts`**，交付时在报告里写明常量已就绪即可。

### 2. 桌面版拖入文件（`src-tauri/src/lib.rs`）

- `MAX_DROPPED_FILE_BYTES`（第 14 行）同样是 50 MB，桌面版把文件拖进窗口时在这里就被拦了。改成 200 MB，
  错误文案与上面一致。Rust 端不能 import TS 常量，在两处常量旁边互相注释「与 limits.ts 保持一致」。
- 读文件仍是 `fs::read` 整体读入后经 IPC 返回。200 MB 下请实测拖入是否成功、耗时多少、WebView 内存峰值多少。

### 3. 本机数据服务的原件上传（`server/index.mjs`）

- 数据服务的请求体上限 `maxBody` 是 64 MB（第 14、23、26、211 行），并且 `body()` 把整个请求体
  `Buffer.concat` 进内存。`src/lib/storage/binary.ts:49` 上传原件时是 `PUT /objects/<sha256>`，
  所以用户切换到「本机数据服务」存储或迁移数据时，超过 64 MB 的原件会被 413 拒绝，迁移失败。
- 修改要求：
  - 只放宽 `PUT /objects/<sha256>`：上限改为 `MAX_IMPORT_BYTES` 再留一点余量（例如 210 MB）。
    其他 JSON 接口保持 64 MB 不变。
  - 原件上传改为**流式写入临时文件**，边写边算 SHA-256，写完校验与 URL 里的 sha 一致后再原子改名到位；
    不一致或超限时删除临时文件并返回 4xx。不要把 200 MB 整个缓冲在内存里。
  - 保持现有 Host / Origin 检查不变。

### 4. 带原件的 JSON 备份（`src/lib/backup.ts`）

- 现在导出时，如果原件 base64 后总量超过 5 亿字符（`backup.ts:259-266`，约 375 MB 原件），会整份备份失败。
  放宽到 200 MB 后，两份大 PDF 就会触发，用户一勾「同时导出原件」备份就整个失败。
- 修改要求：容量不够时**不再整份失败**，而是按体积从大到小跳过原件，直到放得下为止；
  其余数据和放得下的原件照常导出。
  - `ExportBackupResult` 新增可选字段
    `skippedOriginals?: { articleId?: string; title: string; size: number }[]`（`objects` 表里的原件没有资料 id，
    就用文件名或用途作 `title`）。
  - 被跳过的原件在恢复后表现为「缺原件」，用户可用现有的「补回原件」补回，不需要新功能。
  - 协调者会在设置页的备份结果里列出被跳过的文件，并提示用户自行保留这些原文件。
- 导入备份（`importBackup...`）的 `JSON.parse` 同样受字符串上限约束；只要导出端保证不超过上限，导入端不用改，
  但请补一个测试：导出端跳过后，生成的 JSON 能被导入端正常恢复。

### 5. 不在本次范围

- `src/lib/ooxml.ts` 的解压上限（单个条目 64 MB、总共 128 MB）是防压缩炸弹的，**保持不变**。
  因此 200 MB 的 PPTX / DOCX 可能在解压时失败，那时的错误提示要说清楚
  「文件里的单个内容过大（例如视频），请删除后再导入」，不要只显示通用失败。
- `bookmarklet.ts` 的网页 8 MB 上限不变。

## 验收

1. `npm run check`（0 错误 0 警告）、`npm test`、`npm run build` 全部通过；首屏 gzip 不超过 126.42 kB。
2. 测试：
   - `import.test.ts:347` 的超限测试改为 200 MB + 1 字节；补一个 60 MB 的文件不再被拒的测试（用 `Object.defineProperty(size)` 即可）。
   - `attach` 补回原件 60 MB 不被拒。
   - 数据服务：上传 70 MB 的对象成功、sha 不符被拒且不留临时文件、超过上限被拒；其他接口 65 MB 仍被拒。
   - 备份：模拟原件总量超过容量时，跳过最大的那个、`skippedOriginals` 列出它、其余照常导出且能导入。
3. 实测（写进报告，给出数字）：
   - 生成一份约 150～200 MB 的 PDF（例如嵌入大图的几十页），在浏览器开发模式里导入，记录耗时和标签页内存峰值；
     打开阅读器原版 PDF 视图翻页正常。
   - 若能运行桌面版：拖入同一文件成功。不能运行就写明没测。
4. 报告写到 `docs/reports/core-import-200mb.md`：做了什么、没做什么和原因、三条命令的原样结果、实测数字、已知问题。

## 规则提醒

- 只改底层文件：`src/lib/**`（`types.ts`、`index.ts`、`contract.test.ts` 除外）、`server/**`、`src-tauri/**`。
- 不装、不删、不升级依赖；不运行 `git commit` / `git add` 等改变 git 状态的命令。
- 生成的测试 PDF 放在系统临时目录，测完删掉，不要放进仓库。
