# R3-15 Ctrl+/ 切源码模式丢最后一行表格数据

**Status:** in-progress
**Blocked by:** —
**写区:** packages/editor-core/**、apps/desktop/src/**
**Owner:** Frontend/Editor-UI
**里程碑:** M3

## 目标

修 beta.1 真机格 4②：表格格内编辑（或最后一行有未提交编辑）时按 Ctrl+/ 切源码模式，最后一行表格数据丢失。**预期根因**：`MarkdownEditor` mode reconfigure 的 `view.dispatch({ effects: [setTableEdit.of(null), compartment.reconfigure(previewExtension())] })` 直接清格内编辑态，textarea 未提交值被丢；旧 `#W346` 只钉「不卡死」未钉「不丢字」。旧 1.12.2 可能同 bug，锋哥判「不对」→ 修。

## 验收标准

- [ ] 表格最后一行/任意格内输入后按 Ctrl+/ 切源码：新输入不丢（源码文本含新值）；再切回 hybrid 内容一致
- [ ] 切模式前先 flush 活动格内编辑（`commitTableCellEdit`）再 `setTableEdit.of(null)`+reconfigure；不卡死（#W346 契约不回归）
- [ ] 单测/浏览器 e2e 复现；`pnpm typecheck` + 定向单测（单 worker）+ `build:web`；真机 R3-10/下一版复验

## Notes

- 立票：2026-12-22（锋哥 beta.1 真机回填格 4②；`docs/status/m3-windows-issues.md` #3）
- 关键代码：`MarkdownEditor.tsx` mode reconfigure effect（`setTableEdit.of(null)` + `compartment.reconfigure`）；`table-edit.ts` `commitTableCellEdit`；`preview.source-mode-cell-edit.test.ts`（#W346 不卡死契约，需扩「不丢字」断言）。
