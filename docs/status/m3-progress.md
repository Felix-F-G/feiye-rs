# M3 进度（UI/交互对齐、前端切 Rust core、e2e 等价）

> 2026-12-22 起；范围/出口见 `docs/spec/M3-scope.md`。读数只记已提交的。

## 已落

| 票 | 提交 | 读数 |
|---|---|---|
| R3-1 外壳/菜单 | `8d090a5` + `7b4345d` + `14296ed` | 菜单单表（Win/mac 逐字对齐旧 app-menu/menu-template）；窗口标题「扉页」1280×860/min 544×480/center；tauri.conf create:false + Overlay/hiddenTitle/transparent:true；tauri features devtools+macos-private-api；cargo test -p fye-app 31 passed；clippy/fmt 绿；**待第 6 次 run 真壳编译 + R3-10 真机** |
| R3-9 第一波 | `8f31d69` | `docs/parity/m3-visual-diff.md`（34 项：已对齐 2 / 待 R3-x / 未验；未关闭）、`docs/parity/m3-e2e-map.md`（122 旧 spec：已有 1+3 / 待补 115 / 不适用 6）；CI run 50988106451 browser-smoke **4 passed/8.5s**（m3-baseline 3 + smoke 1）；Pod 无 Chromium 实跑失败如实记 |
| R3-12 性能热点 | `681c9b8` + `8519ba2` | export 大文档 621.65→**537.36ms**（−13.6%；同会话 TS 605.41 → **0.89×**；对 R2-6 TS 0.95×）；search 34 例 238 查询 5.59→**0.63ms**（−88.7%；TS 0.69 → **0.91×**）；oracle 34/34 0 diff；HTML 与 TS 逐字节一致；workspace **225 passed**；fmt/clippy 绿；`docs/status/m3-perf.md` |

## 第 7 次 run（50999907661，head 71876b7）六 job 全 success

- Windows：`TAURI_CHECK_EXIT=0` 26.6s、`TAURI_BUILD_EXIT=0` 161.3s；setup `扉页_2.0.0-alpha.1_x64-setup.exe` **6,615,039 B** sha `55C58C52…A303`（R3-8 hooks/fileAssociations/语言等生效；makensis 编译 hooks 通过）。
- macOS：`TAURI_CHECK_EXIT=0` 8s、`TAURI_BUILD_EXIT=0` 93s；Feiye 15,896,512 B；Info.plist 1749 B（合并成功）；dmg 7,598,393 B sha `27aaa4ca…9870`。
- R3-1 编译红修复（`ffa04eb`）+ `macOSPrivateApi`（`2cd5568`）+ R3-2 `host_outline_build`（`0a244aa`）+ R3-8 第一波（`970e7ca`）全部真壳编译通过。
- 仍待：R3-10 真机（Mica/Overlay/hiddenTitle/show 时序/hide_menu 快捷键/安装/卸载/文件关联/打开方式/中文界面/WebView2）；R3-13 单实例；R1-5 mac open-file；R3-9 全量 e2e/视觉。

## 第 9/10 次 run（beta.1 出包 + e2e 全绿）

- run 9（51016122336，head 095f9f1）：Windows/macOS beta.1 出包 success；Windows setup `扉页_2.0.0-beta.1_x64-setup.exe` **6,628,500 B** sha `ad96d5bc…1ec5`；mac dmg 7,680,616 B；Release `v2.0.0-beta.1`（id 492522757）；browser-smoke 58/59（m1-99 ④ 装置红）。
- QA-2 诊断 `df110e4`：m1-99 ④ 是采样窗竞态（设备侧，非产品回归；新仓 loadMs 266 vs 旧 699，syntaxReady 异步帧落在立即快照后）；只加有界等待（判据未放宽）+ 拆重腿；CI 加 `browser-smoke-heavy` job（`75b04c0`）。
- run 10（51022181479，head f915069）：**browser-smoke 43 passed (1.0m) + browser-smoke-heavy 16 passed (2.4m) = 59 条全绿**；m1-99 ④：immediate 0 / duringLoad 1 / quietWindow 0，loadMs 262；其余 job 进行中/已绿。
- R3-3/R3-4/R3-5/R3-6/R3-11/R3-12/R3-2 已关票；R3-1/R3-7/R3-8/R3-13/R3-9/R3-10 待真机或待补 e2e。

## 第二波落码（待第 8 次 run）

| 票 | 提交 | 说明 |
|---|---|---|
| R3-13 单实例 | `4ebc461` | `tauri-plugin-single-instance ~2.4.5`；lock 481 包；二次实例 unminimize/show/set_focus + argv 文档经既有 `host://files/open-requested`；冷启动 `host_files_initial` 不回归；REGISTERED_COMMANDS 仍 8；feiye-app 38 / workspace 246 passed；**待第 8 次 run 真壳编译 + R3-10 真机** |
| R3-11 anchor 快路径 | `ab89baa` | anchor 快路径数据源 R3-2 已切 Rust outline；3 条对拍单测；Tauri 生产分支 import 清单逐项结论落 `apps/desktop/README.md` §10；不新增 command、52 条不变；export/search-engine/frontmatter 不判/延后；browser/e2e 腿保留；typecheck/build/定向 132 passed；**已关票** |

## 进行中 / 待接

| 票 | 状态 | 说明 |
|---|---|---|
| R3-1 | in-progress | 第 7 次 run 真壳编译/出包 success；真机 R3-10；WCO 缺口登记 R3-9/待裁定；appMenu/settings 桥归 R3-11 |
| R3-2 | **done** | `0a244aa`：`host_outline_build` 接真壳（8 条 command）；混合预览等价；feiye-app 37 / workspace 244 passed；run 7 编译通过；Architect 复核通过；真机 outline 高亮/跳转 R3-5/R3-10 |
| R3-3/R3-4/R3-5/R3-6/R3-7 | pending | R3-2 后接 |
| R3-8 | in-progress | 第一波 `970e7ca`：差距表/tauri.conf fileAssociations+nsis hooks+SimpChinese/Info.plist/静态门禁；run 7 makensis+Info.plist 通过；真机 R3-10；单实例→R3-13；mac open-file→R1-5；旧版升级→R4-4 |
| R3-11 | **done** | `ab89baa`：anchor 快路径=Rust outline（R3-2 链路）；兜底留 TS；export/search-engine/frontmatter 不判/延后；browser 腿保留；不新增 command；审计 README §10 |
| R3-9 | in-progress | 全量等价/视觉关闭等 R3-2..R3-8 |
| R3-10 | pending | beta.1 出包 + 真机 3–5 格（锋哥 Windows） |

## 待办

- 第 6 次 run：R3-1（`8d090a5`+`7b4345d`+`14296ed`）Windows/macOS 真壳编译/出包；读数回填 R3-1/README。
- R3-2 开工（Frontend）：混合预览 + Rust 解析接线（先读旧 `editor-core`/`App` 行为）。
- R3-8（Rust Host）：文件关联/安装/macOS 外壳；R3-11 前端桥（appMenu/settings）。
- R3-9 第二波：R3-2..R3-8 落地后按域补 e2e/视觉；R3-10 beta.1。
- run 11（51030188802，head 6c0f038）：**browser-smoke 147 passed (2.9m) + heavy 16 passed (2.4m) = 163 条全绿**（第四/五/六批 104 条首跑全绿、0 skipped）；R3-9 已有 34 旧 spec 等价；剩余 82 文件待补 + 视觉清单关闭。

## run 17/18（public 后 Actions 恢复，2026-12-23）

- 仓库改 public（`private:false`）；Actions 恢复；run 17（head 977ea4a）：smoke 424/427（3 红为装置时序）+ heavy 39；Windows success；macOS 排队后 cancelled。
- QA 订正 `db92c4c`（m1-152 L2-7 等 effect、m1-83 等活动标签、m1-84 等 3 附件完成信号；断言未放宽）。
- run 18（51220404274，head b3b3dc7）：**smoke 427 passed（7.0m）+ heavy 39 passed（3.4m）= 466 条全绿**；Windows/rust/frontend/tickets success；macOS 排队中。
- R3-9 e2e 侧清零；剩视觉差异清单；R3-10 等 r2 4 格复验；R3-16 待格 1 信息。

## M3 出口（2026-12-23）

- M3 达成并关账；详见 `docs/status/m3-exit.md`。R3-1..R3-16 全部 done（R3-16/R3-8 按锋哥确认关闭）；R3-18（导出 HTML 版心，r3 已发）ready-for-human；R1-5/R1-7 为 M1 残留；R4 票 16 张待 M4。
- run 20：469 条 e2e 全绿；r3 Release `v2.0.0-beta.1-r3`。
