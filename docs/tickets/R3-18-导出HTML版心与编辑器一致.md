# R3-18 导出 HTML 版心与编辑器一致（屏幕态）

**Status:** pending
**Blocked by:** 锋哥确认是否改（1.12.2 旧行为 vs 改进）
**写区:** themes/base.css、themes/src/**、packages/export/**、tests/e2e/**（QA）
**Owner:** Frontend（+ QA e2e）
**里程碑:** M3/M4

## 目标

锋哥 r2 真机格 4 备注：导出 HTML 能导出，但排版与 md 不一样——「html 文字布局很宽」（附件 `2.0.0-beta.1-r2-acceptance.html`：`<body class="md-export"><main class="md-document">`，`--editor-measure: 40em` 在 `:root` 但 `.md-document` 未消费；屏幕态无 max-width/padding）。**已核实旧 1.12.2 同款**：`themes/base.css`、`packages/export/src/compose-html.ts` 与旧仓逐字节相同 → 不是 r2 回归，是旧版已有现象。

## 方案（待锋哥拍板）

- A 保持 1.12.2 原样（只记录已知差异；不改）。
- **B 推荐**：屏幕态导出页加版心，与编辑器 `--editor-measure: 40em` 对齐：
  `@media screen { .md-document { max-width: var(--editor-measure, 40em); margin-inline: auto; padding-block: 2em; padding-inline: 1.5em; } }`（具体值可调；打印/PDF 保持 `@media print` 的 `max-width:none` + `@page`，不受影响）。
  改动点：`themes/base.css`（TS 单源；`themes/src` 生成/测试）；`packages/export` 快照/断言；`tests/e2e` 导出相关（若断言 `.md-document` 无宽度不冲突）；`--editor-measure` 已有 token 不改。
- C 只调 `body` padding（更轻，但仍全宽）——不推荐。

## 验收标准（若选 B）

- [ ] 屏幕态导出 HTML 版心 = `var(--editor-measure)`（默认 40em）居中 + 合理 padding；宽表/代码块在版心内横向滚动不撑破页面
- [ ] 打印/PDF 变体（`md-export--print`/`@media print`）仍 `max-width:none` + `@page` 不变
- [ ] `themes`/`export` 单测 + 导出快照（如有）更新；`--list`/e2e 导出相关（m1-17 等）不回归；真机导出 HTML 复验
- [ ] 旧 1.12.2 差异在票尾记（旧宽 vs 新版心）

## Notes

- 立票：2026-12-23（锋哥 r2 回填格 4 备注；附件已看；旧仓 `themes/base.css`/`compose-html.ts` 与旧仓 `cmp` 相同）；**待锋哥确认 A/B** 后 Frontend 落码。
