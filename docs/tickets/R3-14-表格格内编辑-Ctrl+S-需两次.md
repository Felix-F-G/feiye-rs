# R3-14 表格格内编辑时 Ctrl+S 需按两次

**Status:** in-progress
**Blocked by:** —
**写区:** packages/editor-core/**、apps/desktop/src/**
**Owner:** Frontend/Editor-UI
**里程碑:** M3

## 目标

修 beta.1 真机格 4①：光标在表格格内编辑态（textarea 持焦）时按一次 Ctrl+S 不能完成保存，需按两次；表格外一次正常。**预期根因**：格内 textarea 的未提交值未写回 doc 就执行保存（第一次保存旧内容；第二次才含新值）。旧 1.12.2 可能同 bug，但锋哥判「不对」→ 修。

## 验收标准

- [ ] 表格格内输入后按一次 Ctrl+S：本次改动立即落盘（不需要第二次）；表格外 Ctrl+S 不回归
- [ ] 保存前先 flush 活动格内编辑（`commitTableCellEdit`/等价），再读 doc 保存；保存后编辑态/光标行为合理（不丢字、不重复写）
- [ ] 单测/浏览器 e2e 可复现（表格格内输入 → Ctrl+S → 落盘内容含新值）；旧 1.12.2 若同 bug 也一并修（在票尾记）
- [ ] `pnpm typecheck` + 定向单测（单 worker）+ `build:web`；真机 R3-10/下一版复验

## Notes

- 立票：2026-12-22（锋哥 beta.1 真机回填格 4①；`docs/status/m3-windows-issues.md` #2）
- 关键代码：`packages/editor-core/src/table-edit.ts` `commitTableCellEdit`/`flushOnFocusOut`/`tableCellEditGuard`；`apps/desktop/src/App.tsx` Ctrl+S `saveRef` 路径；`MarkdownEditor.tsx` 的 view 访问。mac 同代码同根因（同步修）。
