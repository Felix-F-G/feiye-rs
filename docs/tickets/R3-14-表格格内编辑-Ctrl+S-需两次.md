# R3-14 表格格内编辑时 Ctrl+S 需按两次

**Status:** done
**Blocked by:** —
**写区:** packages/editor-core/**、apps/desktop/src/**
**Owner:** Frontend/Editor-UI
**里程碑:** M3

## 目标

修 beta.1 真机格 4①：光标在表格格内编辑态（textarea 持焦）时按一次 Ctrl+S 不能完成保存，需按两次；表格外一次正常。**预期根因**：格内 textarea 的未提交值未写回 doc 就执行保存（第一次保存旧内容；第二次才含新值）。旧 1.12.2 可能同 bug，但锋哥判「不对」→ 修。

## 验收标准

- [x] 表格格内输入后按一次 Ctrl+S：本次改动立即落盘（不需要第二次）；表格外 Ctrl+S 不回归（`c360bda`；`App.table-edit-save.test.tsx` 4 passed）
- [x] 保存前先 flush 活动格内编辑（`flushActiveTableCellEdit`：写回/保持编辑态/焦点交回/值未变不派发）；保存后编辑态/光标行为合理；`saveById` 覆盖 Ctrl+S/自动保存/另存为/菜单保存；导出 HTML/PDF 读取前也 flush（`eb9000f`）
- [x] 单测复现：`table-edit.test.ts` 49 + `App.table-edit-save.test.tsx` 4（Ctrl+S 一次落盘新值/只写一次/仍编辑态/焦点/选区；导出含新值）；回归 13 文件 148 + 8 文件 148 passed；旧 1.12.2 同代码同根因（TS/CM6；旧仓未改）
- [x] `pnpm typecheck` EXIT 0、`build:web` EXIT 0；**真机下一版复验待 R3-10/beta.1-r2**；e2e 浏览器腿待 QA（R3-9）

## Notes

- 立票：2026-12-22（锋哥 beta.1 真机回填格 4①；`docs/status/m3-windows-issues.md` #2）
- 关键代码：`packages/editor-core/src/table-edit.ts` `commitTableCellEdit`/`flushOnFocusOut`/`tableCellEditGuard`；`apps/desktop/src/App.tsx` Ctrl+S `saveRef` 路径；`MarkdownEditor.tsx` 的 view 访问。mac 同代码同根因（同步修）。
- 2026-12-22 修复：`c360bda`（`flushActiveTableCellEdit` + `saveById` 前 flush + `MarkdownEditor` mode reconfigure 前 flush）+ `eb9000f`（`exportActive`/`pdfExportActive` 读取前 flush；「复制为 HTML」不适用——格内右键无该入口、通用档无未提交格内值）；根因：格内 textarea 未提交值不在 doc 里，保存/切模式直接读旧 doc；旧 1.12.2 同 bug。**待 run 12 真壳编译 + beta.1-r2 真机复验格 4①/4②**。
- 2026-12-22 run 12：`r3-14-15-table-cell-flush` R3-14 两条（Ctrl+S 一次落盘 1.2s、导出含新值 1.7s）绿；另「表格外 Ctrl+S 不回归」红为装置期望（M1-10 自动补空行），QA 订正 `e7fbd13`；产品码 `0d13352` 已出 beta.1-r2（run 12）；真机待锋哥复验。
- 2026-12-23 锋哥 r2 真机复验：**格 2 对**（表格格内 Ctrl+S 一次落盘）；run 18 e2e 466 条全绿；Lead 关票。
