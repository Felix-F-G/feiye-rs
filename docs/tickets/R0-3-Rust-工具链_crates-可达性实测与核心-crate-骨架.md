# R0-3 Rust 工具链/crates 可达性实测与核心 crate 骨架

**Status:** done
**Blocked by:** —
**写区:** crates/md-core/**、crates/export/**
**Owner:** Rust Core
**里程碑:** M0

## 目标

Rust 工具链/crates 可达性实测与核心 crate 骨架

## 验收标准

- [x] rustc/cargo/fmt/clippy 版本实测
- [x] 候选依赖 crates 拉取实测（pulldown-cmark/regex/notify/ureq 或 reqwest/tauri 2）
- [x] md-core 模块骨架与真实测试
- [x] export 入口占位与测试

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 提交：`aec90c6`（主笔）、`002291d`（tauri 实测交叉引用）；证据：crates/md-core/README.md、crates/export/README.md；门禁：fmt/clippy/test workspace EXIT=0（155 passed：md-core 87、export 5、host 23、ipc 38、feiye-app 2；镜像 --config + 独立 target）。crates 实测：pulldown-cmark 0.13.6、regex 1.13.2、notify 9.0.1、ureq 3.6.0（default-features=false）直连/镜像成功；tauri 2 metadata 成功（lock 2.11.6/425 包）、全量 fetch 未完成（未验——Pod 慢网，待 runner）。
