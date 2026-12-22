# M2 出口报告（md-core / export 迁 Rust，oracle 34/34 0 diff）

> 日期：2026-12-22；版本：`2.0.0-alpha.1`（内部基线）；范围/判据见 `docs/spec/M2-scope.md`。
> 结论：**M2 R2-1..R2-6 全 done**；出口项逐条证据如下；TS 基线裁剪按 Architect 裁定 `328f34e` 延后 M3/M4（R3-11/R4-6），不阻塞 M2。

## 1. 出口清单

| # | 出口项 | 证据 | 结论 |
|---|---|---|---|
| 1 | parse 34/34 0 diff | `91cc52e` + `030ae8b`；`crates/md-core/tests/oracle_diff.rs`（parse 34/34；`known-deviations` 0） | ✅ |
| 2 | outline/links/footnotes/toc/search 34/34 0 diff | outline 34/34、links 34/34、footnotes ast+text 34/34、toc 34/34、search 34×7=238 条 0 diff（`91cc52e`/`d8fa684`/`4f2c140`/`030ae8b`） | ✅ |
| 3 | export 34/34 0 diff（Tier 1） | `7051603` + `030ae8b`；契约输入 34/34 + 端到端 34/34；`crates/export/tests/oracle_diff.rs` | ✅ |
| 4 | 属性测试 + known-deviations 审计 | `030ae8b`：md-core property 3（120 篇随机 + 40 篇确定性 + 大文档 300 节 + 审计负例）、export property 1（80 篇）；两个 `known-deviations.json` 均 `[]`；support 校验 `ticket`+`approvedBy` | ✅ |
| 5 | 性能不退化读数 + alpha.1 出包 | `ea8583e`/`2c9afbf`/`0062897`：300 节 87,909 B parse 457.9 vs TS 558.3（0.82×）、export 621.7 vs 568.0（1.09×，慢 9.5% 已定位→R3-12）、toc 0.97、footnotes 4.99/1.94；34 例 parse/export 0.47×/0.48×；search 5.59 vs 0.69ms（已定位→R3-12）；alpha.1 run 50961203712 六 job 全 success；Windows setup 6,351,020 B sha `0118e89a…faef5`；mac dmg 7,243,968 B；Release `v2.0.0-alpha.1` | ✅（export 大文档 9.5% 慢为已定位待优化，挂 R3-12；不伪造「全部不退化」） |
| 6 | TS 基线裁剪 | Architect 裁定 `328f34e`：R2-5 不裁剪；延后 M3/M4（R3-11/R4-6） | 延后（不判） |
| 7 | M2 复盘/关票 | 本报告；票务 done 19 / in-progress 2（R1-5 mac open-file、R1-7 出包链 M4 项）/ pending 27（含新 R3-12） | ✅ |

## 2. 关键读数

- **oracle**：34 例（25 基线 + 9 edge-*）；全 kind 0 diff；`known-deviations` 0。
- **测试**：workspace **224 passed / 0 failed / 0 ignored**（feiye-app 17、export 38+9+1、host 17+23、ipc 38、md-core 88+7+3）；fmt/clippy 绿。
- **性能**：见 `docs/status/m2-perf.md`（N=50/warmup=10，Pod 共享 80 vCPU，loadavg≈5.45，未绑核；读数有波动）。
- **alpha.1**：run 50961203712（`rewrite` @ `cab0d06`）六 job 全 success；Release `v2.0.0-alpha.1`（id 492202223）；Windows 直链 `https://github.com/Felix-F-G/feiye-rs/releases/download/v2.0.0-alpha.1/Feiye-2.0.0-alpha.1-setup-x64.exe`。
- **CI 修复**：jsdom `Range.getClientRects` 未处理异常 flaky（用例全绿但进程红）→ `scripts/vitest-electron-guard.ts` 补 polyfill（`9671afb`），alpha.1 重跑 frontend job 绿。

## 3. 未验证 / 遗留（不伪造）

- 真机性能：P0 门槛 / 1MB 2 万行 p95 / RSS 未测；TS 侧是 Node/V8 临时基线（非 WebView2/旧 Electron 真机）；真实 KaTeX/Shiki/Mermaid/DOMPurify/资源内联未测（fake profile）；未做统计显著性。
- 前端生产仍走 TS 基线（Rust core 未接前端生产；R3-11/R4-6）；`tests/**`/`crates/**/tests/oracle/*.ts` 不在 `tsconfig.json` include，typecheck 未覆盖（挂 R2-6 票尾备注）。
- export 大文档慢 9.5%、search 8.09×（绝对 5.6ms/238 查询）→ R3-12。
- M1 遗留：R1-5 mac open-file、R1-7 出包链 M4 项、探针 ①–④⑥ 挂票；mac 真机留正式版。
- `docs/status/m2-progress.md` 保留过程读数；本报告为出口结论。

## 4. 下一步

- M3：按总体设计（UI/交互对齐、前端生产切 Rust core、e2e 等价覆盖）；R3-11（前端切 Rust）、R3-12（性能热点收尾）已立票。
- M4：host 迁 Rust、TS 基线裁剪/改名（R4-6）、出包链/真机。
