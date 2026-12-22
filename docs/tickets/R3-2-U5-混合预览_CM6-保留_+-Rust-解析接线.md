# R3-2 U5 混合预览（CM6 保留）+ Rust 解析接线

**Status:** done
**Blocked by:** —
**写区:** packages/editor-core/**、apps/desktop/src/**、apps/desktop/src-tauri/src/**（Lead 2026-12-22 授权扩写区，task-22；R3-8 只做配置/脚本不碰 src-tauri/src）
**Owner:** Frontend/Editor-UI
**里程碑:** M3

## 目标

U5 混合预览（CM6 保留）+ Rust 解析接线

## 验收标准

- [x] 混合预览装饰行为不变：与 1.12.2 等价（editor-core diff 仅 2 测试路径；App/MarkdownEditor 功能 diff 0；U5 单测 67 文件/1078 + renderer 13 文件/60 通过；R3-2 后重跑 80 文件/1138 通过）
- [x] 当前行源码/其余行渲染：既有实现（App sourceMode / MarkdownEditor mode / decorations / lezer 增量）无改动；单测基线通过
- [x] IME/撤销/选区回归：U5 单测（composing/redo/multiselect/plain-paste 等）通过；**e2e U5 16 spec 待补（R3-9）**；真机 IME/选区待 R3-10（不伪造）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-22：R2-1 已落；R3-1 后接（Frontend/Editor-UI）。
- 2026-12-22：调研完成（混合预览与 1.12.2 等价：editor-core diff 仅 2 测试路径；App/MarkdownEditor 功能 diff 0；U5 单测 67 文件/1078 + renderer 13 文件/60 passed）；**Lead 裁定 scope 只接 `host_outline_build`（既有契约 #21，7→8 条，不新增 command、52 条不变）**；search 归 R4-2；写区扩 `src-tauri/src/**`；落码中（task-22）。
- 2026-12-22 完成：`0a244aa`（Rust `outline_data` + `host_outline_build` 注册 7→8；TS bridge `outline.build`；未新增 command、52 条不变；未改 editor-core）；`ffa04eb`（R3-1 run-6 编译红修复：`use tauri::Manager;` + devtools cfg）；`a20d813`（ipc-contract #21 记已接）；cargo test -p fye-app **37 passed**；workspace **244 passed**；fmt/clippy 绿；`pnpm typecheck` EXIT 0；定向 TS 5 文件 54 passed；混合预览基线 80 文件/1138 tests 通过。待第 7 次 run 真壳编译 + R3-5/R3-10 真机 outline 高亮/跳转。Architect 复核 `0a244aa` 通过（无必改项）。
- 2026-12-22 第 7 次 run（50999907661，head 71876b7）Windows/macOS 真壳编译/出包 success → R3-2 `host_outline_build` 在真壳编译通过；真机 outline 高亮/跳转待 R3-5/R3-10。
- 2026-12-22 第 8 次 run（51006618662，head 2bbf481）真壳编译/出包 success（Windows/macOS）→ `host_outline_build` 在真壳通过；Lead 状态修正为 done。
