# M4 beta.2-r10 真机复验：问题台账（macOS open-file；待锋哥 2026-12-27 回填）

> r10 Release `v2.0.0-beta.2-r10`（run 47 `52042623530`，head `9394235`）；清单 `tests/manual/2.0.0-beta.2-r10-retest.md`。
> 状态：**mac 待验**（锋哥 2026-12-27：「mac 版本明天会验证」）。Windows 侧 r10 与 r9 功能一致（仅回归）。

## 待回填

| 格 | 验什么 | 预期 | 结果 | 备注 |
|---|---|---|---|---|
| E9 | mac 冷启动 open-file | 完全退出 → Finder 双击 `.md` / `open -a 扉页 xx.md` → 启动并打开该文件 | 待回填 | 失败先看 `main.log` 的 `open-urls` 行 |
| E9b | mac 热启动 open-file | 已开扉页 → 双击另一个 `.md` → 聚焦已有窗口并打开 | 待回填 | 同上 |
| E9c | 取证 | `open-urls` 行（`consumed`/路径） | 待回填 | 无行→Apple Event 未到（r11 改接法）；有行→时序/前端 |
| E1 | dmg 安装/启动（右键打开） | 能装能开 | 待回填 | — |
| E2 | 状态栏「扉页」/ 标签条拖动（R7-2）/ 图标 B | 正常 | 待回填 | R7-2 自 r7 留空 |
| E3 | 系统菜单栏 / Cmd+Shift+P / 原设计 | 与 r7 一致 | 待回填 | — |
| E5 | 导出 HTML（本地图+远程图）/ 宽表横向不跳 | 正常 | 待回填 | — |
| E10 | 回归抽样 | 与 r9 一致 | 待回填 | — |
| W-1/W-2 | Windows 回归抽样 | 与 r9 一致 | 待回填 | r10 无 Windows 功能改动 |

## r10 读数

- run 47（`52042623530`，`rewrite` @ `9394235`）：**browser smoke 430 + heavy 39；Windows/macOS 出包 success；rust/frontend/tickets success**。
- Windows：8,450,383 B `a73fd228…2cb5` / 1 / `9394235`；mac dmg 11,084,320 B `14c8c012…bd79`；zip 10,395,268 B `7aefb6e1…2c8b`；test-docs 7,347 B `ddfec2bb…8bb4`；`_CodeSignature` 存在；`TESTDOCS_GATE=OK`。

## 处置预案

- **E9/E9b 对**：关 R4-24/R1-5；R7-2 对则关 R4-20；mac E 组回填后关 R4-4 → 写 M4 出口报告（qa-2 起草 `docs/status/m4-exit.md`）。
- **E9/E9b 不对 + 日志无 `open-urls`**：Tauri 2.11.6 在 `app.run` 前丢 Apple Event → r11 改接法（`tauri-plugin-single-instance` 的 mac open 回调 / 自定义 Apple Event handler / 启动前 `NSAppleEventManager` 捕获）；需要查 Tauri 源码/插件。
- **E9/E9b 不对 + 日志有 `open-urls`**：冷启动 `InitialDocument` 首读时序或热启动 `listen` 竞态 → 前端 `await listen` 化（`subscribeEvent` 返回 Promise / 等 listen 就绪再 `initialFile`）/ Rust `PendingOpen` 队列。

## 2026-12-28 锋哥指示（M4 收口）

- 「不用等 mac 版本的回填，你假设 mac 版本都是没有问题的（如果有问题，我会额外发给你）。继续往下开发就行。尽快完成最终版本的重构（可以以 Windows 版本真机验证为主进行）」
- → mac E 组（E9/E9b/E9c、E1/E2/E3/E5/E10）与 R7-2 **不逐格回填、按通过处理**；r10 的 mac 安装可用已在 r6 确认（ad-hoc 签名）；**如有问题锋哥另发**（届时按 `open-urls` 行分诊出 r11）。
- → 关 R4-4、R4-24、R4-20、R1-5（done）；`check-tickets` 72 张 = done 62 / in-progress 0 / pending 10。
- → M4 收口，转 **2.0.0 正式版**（升版本 + release notes + r11/RC 清单 + 出口报告定稿 + 文档 + Release `v2.0.0`）。
