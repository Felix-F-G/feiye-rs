# R0-5 前端/编辑器基线迁入与 Tauri 适配接口

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src/**、packages/editor-core/**、packages/widgets/**、themes/**
**Owner:** Frontend/Editor-UI
**里程碑:** M0

## 目标

前端/编辑器基线迁入与 Tauri 适配接口

## 验收标准

- [x] renderer/editor-core/widgets/themes 基线复制（来源 ff6d0453）
- [x] Electron 依赖点清单
- [x] Tauri host 适配接口计划/占位
- [x] 文件级核对与阻塞记录

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 提交：`8ebafc7`；证据：apps/desktop/src/（renderer 210+shared 17+tauri-file-service 占位 1+index.html/csp-meta 测试+icon-32）、packages/editor-core（150）、packages/widgets（31）、themes（26）、apps/desktop/README.md。文件级核对与旧仓 sha256 一致；import 路径机械修正 72 文件/88 行；Electron 依赖点 0 处；tsc 未验——@md-studio/host|markdown-core|export 未迁、无 node_modules；e2e/真机未跑（Pod 无 GUI）。
