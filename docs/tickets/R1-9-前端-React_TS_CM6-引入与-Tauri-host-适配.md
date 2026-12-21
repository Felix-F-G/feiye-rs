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
