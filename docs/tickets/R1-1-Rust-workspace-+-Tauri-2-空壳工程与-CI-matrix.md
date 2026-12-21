# R1-1 Rust workspace + Tauri 2 空壳工程与 CI matrix

**Status:** in-progress
**Blocked by:** R0-3、R0-4、R0-7
**写区:** 根配置、apps/desktop/src-tauri/**、.github/**
**Owner:** Rust Host/Platform
**里程碑:** M1

## 目标

Rust workspace + Tauri 2 空壳工程与 CI matrix

## 验收标准

- [x] workspace 可构建（Rust 5 crate；fmt/clippy/test EXIT=0，155 passed）
- [ ] Tauri 2 空壳（Win11 可启动，待 runner 验证）：未验——Pod 无 webkit2gtk，待 Windows/macOS runner
- [ ] CI matrix 首跑读数落档：未验——新仓待建（R0-7），推上去后记 run id

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 补充（Lead 2026-12-21）：R1-1b 根配置接临时 TS 基线（task-8）由 Rust Host/Platform 承接；`__MD_STUDIO_PREVIEW__=false`（Tauri 应用构建），`true` 仅浏览器预览腿。
- 补充（Lead 2026-12-21）：R1-1b 根配置接临时 TS 基线已由 Rust Host/Platform 完成（`69b5ed4`）：`pnpm install` EXIT=0、`pnpm exec tsc --noEmit` EXIT=0、`pnpm build:web` EXIT=0（dist 18MB/470 assets）、`pnpm check` EXIT=0；R1-9 临时 TS 基线 `4e9e7c4`。
