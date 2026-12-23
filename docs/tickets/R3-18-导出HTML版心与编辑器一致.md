# R3-18 导出 HTML 版心与编辑器一致（屏幕态）

**Status:** done
**Blocked by:** —
**写区:** themes/base.css、themes/src/**、packages/export/**、tests/e2e/**（QA）
**Owner:** Frontend（+ QA e2e）
**里程碑:** M3/M4

## 目标

锋哥 r2 真机格 4 备注：导出 HTML 能导出，但排版与 md 不一样——「html 文字布局很宽」（附件 `2.0.0-beta.1-r2-acceptance.html`：`<body class="md-export"><main class="md-document">`，`--editor-measure: 40em` 在 `:root` 但 `.md-document` 未消费；屏幕态无 max-width/padding）。**已核实旧 1.12.2 同款**：`themes/base.css`、`packages/export/src/compose-html.ts` 与旧仓逐字节相同 → 不是 r2 回归，是旧版已有现象。

## 方案（待锋哥拍板）

- A 保持 1.12.2 原样（只记录已知差异；不改）。— **锋哥 2026-12-23 选 B**
- **B 推荐**：屏幕态导出页加版心，与编辑器 `--editor-measure: 40em` 对齐：
  `@media screen { .md-document { max-width: var(--editor-measure, 40em); margin-inline: auto; padding-block: 2em; padding-inline: 1.5em; } }`（具体值可调；打印/PDF 保持 `@media print` 的 `max-width:none` + `@page`，不受影响）。
  改动点：`themes/base.css`（TS 单源；`themes/src` 生成/测试）；`packages/export` 快照/断言；`tests/e2e` 导出相关（若断言 `.md-document` 无宽度不冲突）；`--editor-measure` 已有 token 不改。
- C 只调 `body` padding（更轻，但仍全宽）——不推荐。

## 验收标准（若选 B）

- [x] 屏幕态导出 HTML 版心 = `var(--editor-measure)`（默认 40em）居中 + padding 2em/1.5em；宽表/代码块在版心内横向滚动（`4cf28a1`；QA e2e 3 条待 run 19）
- [x] 打印/PDF 变体仍 `max-width:none` + `@page` 不变（Frontend 单测 + QA e2e 腿①/② 静态+emulateMedia print 断言）
- [x] `themes`/`export` 单测更新：`tokens.test.ts` +3、`export.test.ts` +1（155 passed）；定向 18 文件 290 passed；e2e run 20 **430+39=469 全绿**；r3 真机 4 格 **全对**
- [x] 旧 1.12.2 差异记：旧屏幕态全宽（`themes/base.css`/`compose-html.ts` 与旧仓 cmp 0）→ B 版心（40em + padding）；打印/PDF 不变

## Notes

- 立票：2026-12-23（锋哥 r2 回填格 4 备注；附件已看；旧仓 `themes/base.css`/`compose-html.ts` 与旧仓 `cmp` 相同）；**待锋哥确认 A/B** 后 Frontend 落码。
- 2026-12-23 锋哥拍板：**选 B（屏幕态加版心）**；Frontend 落码 + QA e2e；打印/PDF 不变。
- 2026-12-23 Frontend `4cf28a1`：`themes/base.css` 增 `@media screen { .md-document { max-width: var(--editor-measure, 40em); margin-inline: auto; padding-block: 2em; padding-inline: 1.5em } }`；打印段原样；`tokens.test.ts` +3、`export.test.ts` +1；定向 18 文件 290 passed；typecheck/build 绿。QA `6d13fd4`：新写 `r3-18-export-measure.spec.ts` 3 条（style 规则/真实渲染 640+688+居中/print 回整幅/不回归）；`--list` 430+39=469；待 run 19；真机复验留 r3/下一版。
- 2026-12-23 run 19（51228085526，head 433e5d3）：**browser-smoke 429 passed / 1 failed（7.2m）+ heavy 39 passed**；macOS 真壳编译+出包 success（dmg 7,680,731 B sha `e13bb324…ba08`）、Windows success（setup 6,629,795 B sha `CFCACA1E…0BBC`）、rust/frontend/tickets success；唯一红为 `r3-18` ③ 新写断言 `<pre class="md-code">`（实际 ts 走 Shiki `<pre class="shiki">`；`walk.ts:229`/`print.ts:34` 已说明；非产品回归）；QA 订正 `901ff64`（接受 md-code 或 shiki；断言未放宽）；**待 run 20 复跑 430+39=469**。
- 2026-12-23 第 20 次 run（51232168421，head 0ab04f0，含 QA 订正 `901ff64`）：**browser-smoke 430 passed（7.1m）+ heavy 39 passed（3.4m）= 469 条全绿**；Windows/macOS/rust/frontend/tickets success；R3-18 e2e 3 条绿；**已发 `v2.0.0-beta.1-r3`**（Release；Windows setup 6,632,236 B sha `634736A5…021E`；清单 `tests/manual/2.0.0-beta.1-r3-acceptance.md` 4 格）；**待锋哥 r3 真机复验**（导出 HTML 版心 + 打印不变 + 回归）；真机对后关票。
- 2026-12-23 **`v2.0.0-beta.1-r3` 已发布**（Release id 493938231；tag on 0ab04f0；exe `Feiye-2.0.0-beta.1-r3-setup-x64.exe` 6,632,236 B sha `634736a5…021e`；清单 `2.0.0-beta.1-r3-acceptance.md` 4 格）；run 20 469 条全绿（430+39）；**待锋哥 r3 真机复验格 2（版心）/格 3（打印不变）/格 4（回归）**；真机对后关票。
- 2026-12-23 锋哥 r3 真机复验：**格 1/2/3/4 全对**（导出 HTML 屏幕态版心对；打印预览仍满幅对；回归对）；Lead 关票。
