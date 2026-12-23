# R3-15 Ctrl+/ 切源码模式丢最后一行表格数据

**Status:** done
**Blocked by:** —
**写区:** packages/editor-core/**、apps/desktop/src/**
**Owner:** Frontend/Editor-UI
**里程碑:** M3

## 目标

修 beta.1 真机格 4②：表格格内编辑（或最后一行有未提交编辑）时按 Ctrl+/ 切源码模式，最后一行表格数据丢失。**预期根因**：`MarkdownEditor` mode reconfigure 的 `view.dispatch({ effects: [setTableEdit.of(null), compartment.reconfigure(previewExtension())] })` 直接清格内编辑态，textarea 未提交值被丢；旧 `#W346` 只钉「不卡死」未钉「不丢字」。旧 1.12.2 可能同 bug，锋哥判「不对」→ 修。

## 验收标准

- [x] 表格最后一行/任意格内输入后按 Ctrl+/ 切源码：新输入不丢（`c360bda`；`App.table-edit-save.test.tsx` R3-15 断言源码含新值/编辑态收尾/切回 hybrid 一致且不复活）
- [x] 切模式前先 `flushActiveTableCellEdit` 再 `setTableEdit.of(null)`+reconfigure；#W346 不卡死契约 / #W382 回归绿（13 文件 148 passed）
- [x] 单测复现（`App.table-edit-save.test.tsx`）；`pnpm typecheck` EXIT 0、`build:web` EXIT 0；**真机下一版（beta.1-r2）复验格 4②**；e2e 待 QA

## Notes

- 立票：2026-12-22（锋哥 beta.1 真机回填格 4②；`docs/status/m3-windows-issues.md` #3）
- 关键代码：`MarkdownEditor.tsx` mode reconfigure effect（`setTableEdit.of(null)` + `compartment.reconfigure`）；`table-edit.ts` `commitTableCellEdit`；`preview.source-mode-cell-edit.test.ts`（#W346 不卡死契约，需扩「不丢字」断言）。
- 2026-12-22 修复 `c360bda`；旧 1.12.2 同代码同根因（TS/CM6；旧仓未改）；mac 同步生效。
- 2026-12-22 run 12：`r3-14-15` R3-15 红为装置问题（切回前点 `.cm-content` 中心落入表格→活动块源码旧行为；应点表格外首行）；QA 订正 `e7fbd13`（断言未放宽）；待 run 13 复跑；产品码 `0d13352` 已出 beta.1-r2；真机待锋哥复验。
- 2026-12-23 锋哥 r2 真机复验：**格 3 对**（表格最后一行 Ctrl+/ 切源码不丢、切回 hybrid 表格正常）；run 18 e2e 466 条全绿；Lead 关票。
