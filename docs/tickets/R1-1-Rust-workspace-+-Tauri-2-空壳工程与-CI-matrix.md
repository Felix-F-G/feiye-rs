# R1-1 Rust workspace + Tauri 2 空壳工程与 CI matrix

**Status:** pending
**Blocked by:** R0-3、R0-4、R0-7
**写区:** 根配置、apps/desktop/src-tauri/**、.github/**
**Owner:** Rust Host/Platform
**里程碑:** M1

## 目标

Rust workspace + Tauri 2 空壳工程与 CI matrix

## 验收标准

- [ ] workspace 可构建
- [ ] Tauri 2 空壳（Win11 可启动，待 runner 验证）
- [ ] CI matrix 首跑读数落档

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 补充（Lead 2026-12-21）：R1-1b 根配置接临时 TS 基线（task-8）由 Rust Host/Platform 承接；`__MD_STUDIO_PREVIEW__=false`（Tauri 应用构建），`true` 仅浏览器预览腿。
