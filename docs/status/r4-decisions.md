# M4 开工裁定（锋哥 2026-12-23「开始 M4」+ Lead 按推荐落定）

> 依据 `docs/status/r4-readiness.md`（QA-2 `f022b57`）；锋哥回复「开始 M4」；Lead 按推荐落定 5 项，开工后如有偏差再报锋哥。

| # | 决定 | 内容 |
|---|---|---|
| ① | **同步首帧：A** | Tauri `initialization_script` 在页面脚本前注入只读 `window.__FEIYE_BOOT__ = { platform: 'win32'|'darwin'|'linux', settings: string|null, mica: boolean }`；前端 `main.tsx` 首帧前消费（`settings.snapshot`/`platform`/`shell.mica`），不再落 localStorage 兜底；`host_settings_snapshot` 既有 command 保留。 |
| ② | **R4-2 搜索 targets：A** | `collectSearchTargets` 语义迁 Rust（`crates/md-core` 或 `crates/host`）+ 旧 TS 生成 targets 做 oracle 差分；修订 ADR-0003 D4/D6 口径（M4 修订）；搜索引擎补 `SEARCH_MAX_*`/取消/进度/截窗；`host_search_start/cancel` + `host://search/batch` 接线；Tauri 后台线程不阻塞 UI。 |
| ③ | **R4-6：2a 保留 browser/e2e 腿** | R3-9 469 条 e2e 在 browser 腿；R4-6 = import 实况审计 + 边界标注 + 死代码候选；**不改名 `md-edit-helpers`**（新仓无此包）；删整篇解析/导出不判/延后；全部 Pod 本地可做。 |
| ④ | **M1 残留探针按依赖并入** | R1-7（出包链）/R1-8（旧版升级）→ R4-3；R1-4（打印/PDF）/R1-5（mac open-file）→ R4-4；R1-3（菜单/快捷键）/R1-6（IME/高 DPI）→ R4-1c/R4-2 真机项；做不到登记延后/不判，不硬凑。 |
| ⑤ | **R4-3：NSIS 为主，WiX 不判/延后** | 旧 1.12.2 交付 = setup + test-docs（无 WiX）；NSIS 主交付；mac zip+dmg；test-docs 门（R4-5）；包身份四数；未签名策略（ADR-0027）；WiX 记「不判/延后（旧交付无；如锋哥要求再做）」。 |

## 批次顺序

R4-1a（设置/journal/首帧注入）→ R4-1b（附件/剪贴板图片/工作区/assets）→ R4-1c（关窗确认/菜单/窗口/外壳/诊断/启动/剪贴板/appMenu）→ R4-2（搜索/监听/md-asset/远程图）→ R4-3+R4-5（出包链/test-docs/四数）→ R4-4（真机/迁移/打印/PDF/mac）；R4-6 并行。

## 写区（本波）

- Rust Host：`crates/host/**`（settings/journal）、`apps/desktop/src-tauri/**`（commands/lib 注入）——R4-1a Rust。
- Frontend：`apps/desktop/src/**`——R4-1a TS（boot 消费/settings/journal 桥/测试）。
- QA-2：`scripts/lib/test-docs-gate.mjs`、`scripts/lib/dist-identity.mjs`、`scripts/verify-package.mjs`、`tests/**`、`docs/**`——R4-5。
- Architect：`docs/adr/0003*`、`docs/status/r4-6-import-audit.md`、`docs/status/r4-2-search-targets.md`——R4-6 + ADR 修订（只读分析/文档；不改产品码）。

## P1 搜索语义裁定（2026-12-23，Lead）

- **A-2 保旧**：Tauri 跨文件搜索保持旧 1.12.2 `scanTexts` **行级原文**语义（与 browser/e2e 腿一致，严格 parity；不改为 targets 渲染文本）；`collect_search_targets` Rust + oracle 仍落（纯能力/未来 in-doc find；R4-2 生产消费者=无，票尾记）；引擎补 `SEARCH_MAX_*`/取消/generation/进度/截窗。Architect 在 ADR-0003 / `r4-2-search-targets.md` 记 P1=A-2。
