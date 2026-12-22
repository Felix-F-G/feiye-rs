# R3-5 U9 大纲/TOC/锚点 + U18 全局搜索/快速打开

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src/**、packages/editor-core/**
**Owner:** Frontend/Editor-UI
**里程碑:** M3

## 目标

U9 大纲/TOC/锚点 + U18 全局搜索/快速打开

## 验收标准

- [~] 大纲/TOC/锚点回归（回归读数见 Notes；e2e/真机缺口归 R3-9/R3-10）
- [~] 全局搜索/快速打开回归（回归读数见 Notes；e2e/真机缺口归 R3-9/R3-10）
- [~] 性能不退化（回归读数见 Notes；e2e/真机缺口归 R3-9/R3-10）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-22：R2-3 已落；R3-2 后接。
- 2026-12-22：U18 先回归浏览器/worker 腿（`search-service.ts` scanTexts）；**Tauri 搜索延后 R4-2**（`fye_host::search` 缺全部上限/取消/generation/进度/截断语义）；beta.1 不要求 Tauri 搜索。
- 2026-12-22 回归验证：`4dac00a`；读数全 0 failed：**19 文件/275 tests**（app 10/122：OutlinePanel/outline-async/outline-model/anchor-link/App.quick-open/QuickOpenPanel/filter/search-service/services-tauri/tauri-host-bridge；host 3/49：outline/search-engine/search-node；editor-core 3/45：anchor/toc/footnotes；markdown-core 2/45：outline/search；export 1/14：toc）；Tauri 腿 outline=Rust `host_outline_build`（R3-2）；anchor 快路径 Rust + `#section` TS 兜底（R3-11）；**Tauri 跨文件搜索未接（R4-2，beta.1 记延后/未验）**；旧 U9/U18 e2e 仍待补（R3-9）；真机 outline 高亮/跳转与 anchor 两格 R3-10。Lead 关票（e2e/真机/搜索延后逐项记）。
