# R1-9 前端 React/TS/CM6 引入与 Tauri host 适配

**Status:** in-progress
**Blocked by:** R1-1、R0-5
**写区:** apps/desktop/src/**、apps/desktop/resources/**、packages/editor-core/**、packages/host/**、packages/markdown-core/**、packages/export/**（M1 临时 TS 基线，R2/M4 替换后删除）
**Owner:** Frontend/Editor-UI
**里程碑:** M1

## 目标

前端 React/TS/CM6 引入与 Tauri host 适配

## 验收标准

- [ ] renderer/editor-core/widgets/themes 引入
- [ ] window.host 适配层改调 Tauri invoke
- [ ] 不破坏现有行为/判据

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 口径：临时 TS 包（host/markdown-core/export）由 Frontend 维护、`apps/desktop/vite.config.ts` 由 Rust Host/Platform 维护；`__MD_STUDIO_PREVIEW__=false`（Tauri 应用构建），`true` 仅浏览器预览腿；R2/M4 替换后删除。
- 2026-12-21 续（Lead）：前端单测接线 `b9e076b`（`vitest.config.ts` 单 worker 限并发 + `tests/helpers` + electron guard + `test:web`/`check:web`）；全量单 worker 跑出 282 passed/4 failed files（3884 passed/2 failed tests，11.4 分钟，未 OOM）；4 个失败均为基线路径/版本适配（styles.css 路径、fixtures-1.5.1 夹具、2.0.0-alpha.0 release notes 键），已由 `6da895c` 修复并定向复跑 4 文件 98 passed。仍待：`window.host` 适配层接线（Tauri invoke）、浏览器预览腿（`__MD_STUDIO_PREVIEW__=true`）、e2e/真机。
