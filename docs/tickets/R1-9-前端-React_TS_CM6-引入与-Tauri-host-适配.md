# R1-9 前端 React/TS/CM6 引入与 Tauri host 适配

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src/**、apps/desktop/resources/**、packages/editor-core/**、packages/host/**、packages/markdown-core/**、packages/export/**（M1 临时 TS 基线，R2/M4 替换后删除）
**Owner:** Frontend/Editor-UI
**里程碑:** M1

## 目标

前端 React/TS/CM6 引入与 Tauri host 适配

## 验收标准

- [x] renderer/editor-core/widgets/themes 引入（`8ebafc7` + `4e9e7c4`）
- [x] window.host 适配层改调 Tauri invoke（Tauri 分支 + 最小 `HostApi` 桥；文件面走 invoke；其余分组 undefined 走降级）
- [x] 不破坏现有行为/判据：tsc/build:web/单 worker vitest（新增 33 + 回归 89）；e2e 全量未跑（R3-9）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 口径：临时 TS 包（host/markdown-core/export）由 Frontend 维护、`apps/desktop/vite.config.ts` 由 Rust Host/Platform 维护；`__MD_STUDIO_PREVIEW__=false`（Tauri 应用构建），`true` 仅浏览器预览腿；R2/M4 替换后删除。
- 2026-12-21 续（Lead）：前端单测接线 `b9e076b`（`vitest.config.ts` 单 worker 限并发 + `tests/helpers` + electron guard + `test:web`/`check:web`）；全量单 worker 跑出 282 passed/4 failed files（3884 passed/2 failed tests，11.4 分钟，未 OOM）；4 个失败均为基线路径/版本适配（styles.css 路径、fixtures-1.5.1 夹具、2.0.0-alpha.0 release notes 键），已由 `6da895c` 修复并定向复跑 4 文件 98 passed。仍待：`window.host` 适配层接线（Tauri invoke）、浏览器预览腿（`__MD_STUDIO_PREVIEW__=true`）、e2e/真机。
- 2026-12-21：Tauri 宿主腿接线提交 `aa43fd4`+`70dc44f`+`ac2a353`（`createServices` Tauri 分支、`tauri-host-bridge.ts`、`RendererHost.runtime` 增 `tauri`、`readHostBridge` Tauri 优先、状态栏标签 Tauri）；新增 3 测试 33 passed；`pnpm typecheck`/`build:web` EXIT=0。未验证：真 Tauri 壳加载 dist / 真实 invoke / 真机；`host_files_open` 仅探针语义（defaultDir 指已存在文件）；另存为未接 dialog；platform 未注入（mac 按 win 默认）；settings 落 localStorage；无 journal/close 握手/原生菜单/md-asset/搜索/附件落盘。
- 关票：`aa43fd4`+`70dc44f`+`ac2a353`；`createServices` Tauri 分支、`tauri-host-bridge.ts`、`RendererHost.runtime` 增 `tauri`、`readHostBridge` Tauri 优先、状态栏 Tauri；真壳 7 条 command（`287b044`）+ dialog 插件（`ab2f4f1`）；真壳在 Windows/macOS runner 编译/出包成功（run 50793609398）；真机打开/保存待 R1-2。Lead 2026-12-21 关票。
