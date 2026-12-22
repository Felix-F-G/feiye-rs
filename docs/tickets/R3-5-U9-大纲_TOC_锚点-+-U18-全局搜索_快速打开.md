# R3-5 U9 大纲/TOC/锚点 + U18 全局搜索/快速打开

**Status:** pending
**Blocked by:** R3-2
**写区:** apps/desktop/src/**、packages/editor-core/**
**Owner:** Frontend/Editor-UI
**里程碑:** M3

## 目标

U9 大纲/TOC/锚点 + U18 全局搜索/快速打开

## 验收标准

- [ ] 大纲/TOC/锚点回归
- [ ] 全局搜索/快速打开回归
- [ ] 性能不退化

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-22：R2-3 已落；R3-2 后接。
- 2026-12-22：U18 先回归浏览器/worker 腿（`search-service.ts` scanTexts）；**Tauri 搜索延后 R4-2**（`fye_host::search` 缺全部上限/取消/generation/进度/截断语义）；beta.1 不要求 Tauri 搜索。
