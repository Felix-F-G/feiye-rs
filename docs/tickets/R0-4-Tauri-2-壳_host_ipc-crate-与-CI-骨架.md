# R0-4 Tauri 2 壳、host/ipc crate 与 CI 骨架

**Status:** done
**Blocked by:** —
**写区:** crates/host/**、crates/ipc/**、apps/desktop/src-tauri/**、根配置、scripts/**、.github/**
**Owner:** Rust Host/Platform
**里程碑:** M0

## 目标

Tauri 2 壳、host/ipc crate 与 CI 骨架

## 验收标准

- [x] Tauri 2 骨架（tauri.conf.json/build.rs/capabilities/main）
- [x] ipc 分组 command/event 常量与类型骨架
- [x] host 模块骨架与测试
- [x] CI 骨架（Linux 快检 + Win/mac 出包占位）
- [x] check-tickets.mjs

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 提交：`bf46aec`；证据：apps/desktop/src-tauri/（tauri.conf.json/build.rs/capabilities/占位图标/README）、crates/ipc/（52 command + 18 event）、crates/host/（4 模块+23 测试）、.github/workflows/ci.yml、scripts/check-tickets.mjs+测试、根配置。门禁：fmt/clippy/test EXIT=0；check-tickets EXIT=0（46 张）；pnpm check EXIT=0（仅 tickets/scripts）。Tauri 真壳编译/运行/出包未验——Pod 无 webkit2gtk/pkg-config，待 Windows/macOS runner。
