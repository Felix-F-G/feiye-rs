# R7-2 标签重命名（A+B）+ 打印/PDF（R1-4，A 路线）——2.0.8 最终版

**Status:** done
**Blocked by:** —（2.0.8 真机）
**写区:** apps/desktop/src/App.tsx、apps/desktop/src/styles.css、apps/desktop/src/App.tab-rename.test.tsx、apps/desktop/src/services/export-pdf.ts、apps/desktop/src/services/index.ts、apps/desktop/src/services/export-pdf.test.ts、apps/desktop/src/services/services-tauri.test.ts
**Owner:** Lead
**里程碑:** 2.0.8

## 需求

1. **标签重命名**（锋哥 2026-12-30 新增，定 **A+B**）：双击标签名 → 就地输入；标签聚焦 `F2`；右键标签 → 小菜单「重命名 / 关闭」。行为约定 1–6（2026-12-30 锋哥确认）：
   - 仅已落盘（有 pathHint）的文件标签；未保存新文档双击/F2 提示「未保存的文档请先保存再重命名」，右键菜单「重命名」置灰；虚拟工作区（测试注入/浏览器预览）与文件树共用 `workspace.rename`，同口径可用；浏览器无 workspace 不提供。
   - 输入完整新文件名（含扩展名）；初值=当前名，文件选中主干（扩展名保留，同 `initialSelection`）。
   - 提交走 `workspace.rename`（与文件树同一通道、七态文案一致）；成功：标签 name/pathHint 更新、**tab id 不动**（撤销栈/滚动位保留）、树重扫、状态栏「已重命名为「x.md」」；同一路径的其它标签一起跟。
   - 失败（重名/非法名/磁盘）：留在输入框 + `aria-invalid` + 状态栏「重命名失败：…」；`Esc` 取消恢复原名；进行中 readOnly/不重复提交。
   - `Enter`/失焦提交、`Esc` 取消；不改标签栏键盘导航/关标签/拖动。
2. **打印/PDF（R1-4，A 路线，锋哥 2026-12-30 确认接受推荐）**：Tauri 2.11 无 Electron `printToPDF` 等价 API（wry `print()` 仅 macOS 弹对话框；`window.print()` 全平台可用）。Tauri 版「导出 PDF…」→ 隐藏 iframe 加载打印版 HTML（复用 `createHtmlExporter` print 管线）→ `window.print()` 系统打印对话框：可直接打印，Windows 选「Microsoft Print to PDF」、macOS 选「存储为 PDF」另存；Electron 仍走原 `files.exportPdf` 直存 `.pdf`（零改动）。纯渲染层、零新依赖/零新命令（`host_files_export_pdf` 仍不注册，52 命令/18 事件不变）。

## 实现

- `App.tsx`：`TabInlineEdit` 状态 + `beginTabRename/updateTabEditValue/cancelTabRename/commitTabRename/openTabMenu/canRenameTab`；标签 JSX 条件渲染 `input.tab__rename`（`data-testid="tab-rename-input"`）或原 button（加 `onDoubleClick`/`onKeyDown` F2）；`.tab` 加 `onContextMenu` 复用自绘 `ContextMenu`（`tab.rename`/`tab.close`，不新增命令/事件）；右键菜单走同一 `contextMenu` 状态。
- `styles.css`：`.tab__rename`（accent 边框/错误红框/readOnly 半透明）。
- `export-pdf.ts`：`printHtmlDocument`（隐藏 iframe + rAF + `contentWindow.print()` + 清理）+ `createPrintPdfSink`；`PdfExporterDeps` 加可选 `sink`（`files` 可缺）；`createPdfExporter` 用 `sink ?? createHostPdfSink(files)`。
- `services/index.ts`：Tauri 分支 `exportPdf: createPdfExporter({ sink: createPrintPdfSink(), createAssetLoader, createDiagram })`（原 null）。
- `App.tsx`：Tauri 导出 PDF 状态/标题文案：`正在准备打印…` / `已打开打印对话框（x.pdf）：可直接打印，或选 PDF 打印机另存` / title `打印 / 导出 PDF（Ctrl+Shift+P；系统打印对话框，可选 PDF 打印机另存）`；Electron 不变。
- 测试：`App.tab-rename.test.tsx` 4 条（双击提交、右键菜单/Esc、F2/重名失败留框报错、未保存置灰）；`export-pdf.test.ts` 加 `createPrintPdfSink` 3 条；`services-tauri.test.ts` 更新 `exportPdf` 非 null。62 passed（5 files）；typecheck 0；build:web 绿。

## 验收

- [x] **T-1** 双击标签名 → 输入框（选中主干、扩展名保留）；改名 Enter → 标签/文件树跟、状态栏「已重命名为…」；tab 不换、撤销栈/滚动位保留
- [x] **T-2** 标签聚焦 F2 → 同 T-1；右键标签 → 菜单「重命名/关闭」；Esc 取消不改名
- [x] **T-3** 重名/非法名 → 留输入框红框 + 状态栏报错；未保存新文档 → 提示先保存、右键「重命名」置灰
- [x] **T-4** 打印/PDF：Tauri 版菜单/工具栏「导出 PDF…」（Ctrl+Shift+P）→ 系统打印对话框；可直接打印；选 Microsoft Print to PDF 另存 PDF；取消不报错；打印版式（无应用外壳、分页）正常；Electron 仍直存 .pdf 不回归
- [x] **T-5** 回归：标签切换/关标签/拖动、导出 HTML、保存、表格、右键菜单、录入跳动
- 2026-12-30 **2.0.8 已发**（Release id 503360287；run 66 `52665173481` 全绿；Win 8,441,064 B `cd79c80e…25bd`；mac dmg 11,115,434 B `93ba03db…4b20` + zip 10,402,943 B `d2839c4d…8f9b`；test-docs 2,485 B `d53252dc…1165`）；含标签重命名 A+B、打印/PDF A 路线；待锋哥 2.0.8 真机验（T-1..T-5）。
- 2026-12-30 **2.0.9 已发**（Release id 503414280；run 67 `52673845357` 全绿；Win 8,441,350 B `d3f6963e…f22c`；mac dmg 11,114,779 B `5df63e09…d49e` + zip 10,403,304 B `d090baf4…3a6`；test-docs 2,124 B `1ae63b4c…8405`）；含 T-4b 修（打印 iframe 视口内透明层 + 图片 eager + 等图片/字体就绪）；2.0.8 T-1..T-3/T-4a/T-4c/T-5 已对；待锋哥 2.0.9 真机验 U-1..U-4。
- 2026-12-30 **2.0.9 U-1..U-4 全对**（锋哥回填）：PDF 本地图/远程图都显示、图文混排多页正常、2.0.8 回归一致 → 2.0.9 真机验收闭环；R7-2 转 done（标签重命名 A+B + 打印/PDF A 路线）。2.0.8 T-1..T-3/T-4a/T-4c/T-5 对；2.0.9 U-1..U-4 对。
