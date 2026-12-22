# R3-2 U5 混合预览（CM6 保留）+ Rust 解析接线

**Status:** in-progress
**Blocked by:** —
**写区:** packages/editor-core/**、apps/desktop/src/**、apps/desktop/src-tauri/src/**
**Owner:** Frontend/Editor-UI
**里程碑:** M3

## 目标

U5 混合预览（CM6 保留）+ Rust 解析接线

## 验收标准

- [ ] 混合预览装饰行为不变
- [ ] 当前行源码/其余行渲染
- [ ] IME/撤销/选区回归

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-22：R2-1 已落；R3-1 后接（Frontend/Editor-UI）。
- 2026-12-22：调研完成（混合预览与 1.12.2 等价：editor-core diff 仅 2 测试路径；App/MarkdownEditor 功能 diff 0；U5 单测 67 文件/1078 + renderer 13 文件/60 passed）；**Lead 裁定 scope 只接 `host_outline_build`（既有契约 #21，7→8 条，不新增 command、52 条不变）**；search 归 R4-2；写区扩 `src-tauri/src/**`；落码中（task-22）。
