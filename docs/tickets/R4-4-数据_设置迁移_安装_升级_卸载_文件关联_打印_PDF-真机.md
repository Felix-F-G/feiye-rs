# R4-4 数据/设置迁移、安装/升级/卸载、文件关联、打印/PDF 真机

**Status:** done
**Blocked by:** —
**写区:** tests/manual/**、docs/status/**
**Owner:** QA + Rust Host/Platform
**里程碑:** M4

## 目标

数据/设置迁移、安装/升级/卸载、文件关联、打印/PDF 真机

## 验收标准

- [x] 1.12.2 设置/数据可迁移（A1 对：R8-6/R9-2；r9 回填）
- [x] 安装/升级/卸载通过（R9-1..R9-5 全对：A6/A1/A5/A4/A7）
- [x] 文件关联/打印/PDF 真机格（Windows 文件关联/打开方式：A3 对；mac 文件关联 R4-24 待 r10；**打印/PDF 不判/延后 R1-4**）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-23 设计稿 `docs/status/r4-4-migration.md`（Architect `5ff48be`）；Lead 裁定见 `r4-decisions.md`（3 批真机；1.12.2 升级必做；mac 真机留正式版；打印/PDF 等 R1-4；文件关联必做；清单待 R4-3 新包后落 `tests/manual/`）。
- 2026-12-24 清单 `tests/manual/2.0.0-beta.2-acceptance.md`（`874762b`）已落：3 批 A+B / F+G / C+D+H；1.12.2→beta.2 覆盖必做；mac 留正式版；打印/PDF 不判/延后；已知缺口（popup/copy_image Err、notify 轮询、PDF、NSIS 模板待落、md-asset Windows CSP）照实；待 beta.2 出包后填产物/SHA/run 再发锋哥。
- 2026-12-24 beta.2 Release `v2.0.0-beta.2` 已发（id 495467567；exe 8,438,359 B sha `d15bb3f2…22f4`；test-docs 7,146 B sha `584fa10f…ff10`；DIST-IDENTITY；清单 `2.0.0-beta.2-acceptance.md` 已回填产物/SHA/run）；**待锋哥 Windows 真机 3 批（A+B / F+G / C+D+H）**；1.12.2 升级格需先装旧 1.12.2 包；NSIS 模板未落（A3/A5/A6/A7 差距照实）；mac 留正式版；打印/PDF 不判。
- 2026-12-24 锋哥 beta.2 回填（`docs/status/m4-beta2-issues.md`）：**对 45 格**；**不对 4 格**（F5③ 拖文件无反应→R4-7；F6 本地相对图打不开→R4-8；G3 搜索高亮不一致/无法跳转→R4-9；追加 表格编辑跳动→R4-10）；留空/现象：A5（有勾选框但 HEHYMD 目录仍在→R4-3/后续）、F10（原生菜单项）、F11（无）、F12（见截图）、G1/G2（不会操作，需示例文档）、D1（不判）；R4-4 仍 in-progress 待修后复验。
- 2026-12-24 F12 截图 `BTL.png` 补到：外壳为「原生标题栏（无三钮）+ 标签条 + 工具栏」三行，缺旧四栏的标题行；建 **R4-11** 待裁定（A 接受三行 / B 自绘四栏含三钮 / C 折中）；见 `m4-beta2-issues.md`。
- 2026-12-24 锋哥补测示例：`本地图.md` 红方块看不到（编辑期+HTML 都不行）；`远程图.md` 不显示；`搜索示例/` 高亮但不跳转（**测的是 beta.2 包；R4-8/R4-9 修复 `49606a6` 尚未进包**；待 beta.2-r2 复验）；R4-11 三钮有/应用菜单入口能点开 → 选 A 关票；R4-10 表格跳动仍待复现信息。
- 2026-12-24 run 30 全绿 + **`v2.0.0-beta.2-r2` 已发**（id 495703928；exe 8,439,048 B sha `3558370c…8d3d`；test-docs 7347 B sha `06d4f662…b173`；`2.0.0-beta.2-r2-retest.md` R2-1..R2-8；`r4-samples.zip` 更新双 URL）；待锋哥 r2 复验 F6/G2/G3/F5③/R4-10/R4-11 应用菜单；R4-11 按 A+C 关票（应用菜单入口挪标签条最左）；R4-10 修 `e20e5a9`；R4-7/8/9 修 `77f4146`/`49606a6`；R4-4 仍 in-progress 待 r2 结果；R4-3 NSIS 模板待补；D1/F10/F11/A5 现象不判。
- 2026-12-24 锋哥 r2 复验回填（`docs/status/r4-beta2-r2-issues.md`）：**对 3**（R2-4 搜索跳转、R2-7 应用菜单入口可弹、R2-8 回归）；**不对 4**（R2-1/R2-2 本地图仍不显示、R2-3 远程图导出文字/链接、R2-5 拖入能插入不显示、R2-6 Ctrl+S 纵向跳）；R2-7 设计意见（应用菜单栏重设计、产品图标精修）→ 新票 R4-12..R4-16；待修复后出 beta.2-r3 再验。
- 2026-12-24 run 33 全绿 + **`v2.0.0-beta.2-r3` 已发**（id 495826426；exe 8,446,026 B sha `5b36b80d…208c`；`2.0.0-beta.2-r3-retest.md` R3-1..R3-9；r4-samples 合法红色 demo）；待锋哥 r3 复验 F6 本地图/拖图/远程图导出/Ctrl+S 纵向/P3′ 工具栏 ⋯/Ctrl+K/图标 B。
- 2026-12-24 锋哥 r3 复验（`docs/status/m4-beta2-r3-issues.md`）：**对 2**（R3-6 P3′ 应用菜单、R3-9 回归）；**不对 6**（R3-1/R3-2 本地图仍无变化、R3-3 拖图仍无变化、R3-5 Ctrl+S 纵向仍跳、R3-7 Ctrl+K 与 format.link 冲突、R3-8 图标 B 边缘变直角）；R3-4 留空；R4-13/R4-12/R4-15/R4-16 仍未关；待修 + 新 r4。
- 2026-12-24 r3 第二轮 DevTools：F6 仍 `Failed to load resource: 404`（Network 无 md-asset）；锋哥同意 Ctrl+Shift+P；问 R3-4 导出现象；本轮 Lead 修：① `normalize_request_url` 统一解码+段重编码（覆盖原始 UTF-8/编码/原生态）；② 图标 B 重生成抗锯齿圆角透明 PNG/ICO/ICNS；③ 命令面板换 Ctrl+Shift+P（单测/文案）；④ Ctrl+S 纵向 rAF 补还 scrollTop；待 run 34 + r4。
- 2026-12-24 第二轮：R3-4 远程图导出正常（通过）；F6 Console 404 URL 为 `md-asset.localhost/c:/Users/guofengbj/.../assets/demo.png`（原始 UTF-8 形态）→ Lead 修 normalize 统一重编码 + `host_assets_sync` 参数兼容 + 404 日志；待 run 34/r4。
- 2026-12-25 锋哥：**macOS 真机环境已有** → E 组（mac）纳入 R4-4 真机验收（不再留正式版）；r4 清单加 E1..E?；已知缺口：mac open-file/文件关联（R1-5）未接、dmg 未签名/未公证（Gatekeeper 右键打开）；R4-3/R4-4 关票待 r4 结果。
- 2026-12-25 r4 清单 `tests/manual/2.0.0-beta.2-r4-retest.md` 已落（Windows R4-1..R4-8 + macOS E1..E10；E9 open-file 已知缺口；dmg 未签名/未公证）；待 r4 发布 + 锋哥真机（Win+mac）。
- 2026-12-25 run 35 全绿 + **`v2.0.0-beta.2-r4` 已发**（id 496755336；Windows exe 8,447,833 B `7ed3bc85…67b8`；macOS dmg 10,534,634 B `fb29fa3e…d163` + zip 10,507,747 B `fedda2fe…e096`；`2.0.0-beta.2-r4-retest.md`：Windows R4-1..R4-8 + macOS E1..E10）；待锋哥 Windows + macOS 真机复验。
- 2026-12-25 锋哥 r4 回填（`docs/status/m4-beta2-r4-issues.md`）：**对 4**（R4-4 Ctrl+S 纵向、R4-5 Ctrl+Shift+P、R4-6 图标 B 圆角、R4-7 远程图导出）；**不对 4**（R4-1/R4-2 F6 仍 404、R4-3 拖图仍不显示、R4-8 多出一层标题行）；mac E 组未回填；R4-13 待锋哥 `%APPDATA%\HEHYMD\logs\main.log` 的 `md-asset-404`/`assets-sync` 行；R4-8 已修（Tauri Windows 不渲染 `.app__bar`）待 r5。
- 2026-12-25 **`v2.0.0-beta.2-r5` 已发**（id 496832937；Win exe 8,449,955 B `e626bb42…a4e9`；mac dmg 10,560,040 B `2379d07c…42e9` + zip 10,507,367 B `3c04df0c…d072`；r5-retest：R5-1 无标题行/工具栏 ⋯、R5-2 F6、R5-3 拖图、R5-4 回归 + mac E 组）；r4 回填 4 对 4 不对已记 `m4-beta2-r4-issues.md`；待锋哥 r5（Win+mac）。
- 2026-12-25 锋哥 r5 回填（`docs/status/m4-beta2-r5-issues.md`）：**对 4**（R5-1 无标题行+工具栏 ⋯、R5-2 F6 编辑期、R5-4 拖图、R5-5 回归）；**不对 1**（R5-3 导出仍不内联）；R5-1 附意见「应用菜单太不明显」→ r6 加「菜单」文字 + CORS 头修导出；mac E 未回填。
- 2026-12-25 mac 真机反馈「无法正常安装/已损坏」→ R4-3 修 ad-hoc 签名（`signingIdentity:"-"`/`hardenedRuntime:false`）；r6 mac 包验证；E1 预期改「首次右键打开或 xattr 去 quarantine」（未公证）；r5 旧包临时 `codesign --force --deep --sign -`。
- 2026-12-25 **`v2.0.0-beta.2-r6` 已发**（id 496986088；Win 未签名 8,451,703 B `8a300403…38bf`；mac dmg 11,077,420 B `f8d03cc5…2245` + zip 10,391,189 B `f0274be5…f98f` 含 `_CodeSignature`；r6-retest：R6-1 导出内联/R6-2 「⋯ 菜单」/R6-3 回归 + mac E1..E10）；Windows 签名锋哥决定暂不做（记 `r4-decisions.md`）；待 r6 真机回填（Win+mac）。
- 2026-12-25 锋哥 r6 回填：**R6-1 导出本地图内联 对、R6-2「⋯ 菜单」对、R6-3 回归 对**；mac dmg **可安装使用**（ad-hoc 签名生效）；mac 真机截图发现**操作栏/应用菜单缺失**（m1-306 mac 整排摘除、只靠系统菜单栏）→ **R4-18** 修（mac 也渲染命令栏 + 工具栏最右「⋯ 菜单」）；状态栏「Tauri」→「扉页」（R4-17）；r7 复验。
- 2026-12-25 锋哥：**macOS 版保持原设计**（系统菜单栏，不对齐 Windows）→ R4-18 撤回；mac 菜单栏应用名「Feiye」→「扉页」→ R4-19（CI `plutil CFBundleName`）；状态栏「Tauri」→「扉页」（R4-17）；r7 含 R4-17+R4-19（不含 R4-18）。
- 2026-12-25 锋哥：「R7-2 mac 不用做了」→ R4-19 撤回（mac 菜单栏保持 Feiye）；r7 只含 R4-17 状态栏「扉页」+ r6 修复（mac 保持原设计：系统菜单栏、无命令栏、ad-hoc 签名、应用名 Feiye）。
- 2026-12-26 **`v2.0.0-beta.2-r7` 已发**（id 497948511；Win exe 8,449,494 B `a0ccbcde…5ca4`；mac dmg 11,079,682 B `75719c70…474d` + zip 10,390,976 B `29bcf2af…778c`；r7-retest R7-1 状态栏「扉页」/ R7-2 mac 标签条拖动 / R7-3 回归 / R7-4 mac 原设计）；待锋哥真机复验。
- 2026-12-26 锋哥 r7 回填：**R7-1 状态栏「扉页」对、R7-3 回归对、R7-4 mac 原设计对**；R7-2（mac 标签条拖动）留空「稍后验证，不影响下一步计划」；下一步 **R4-21 自定义 NSIS 模板**（A3/A5/A6/A7）→ r8；R1-5 mac open-file 仍待。
- 2026-12-26 **`v2.0.0-beta.2-r8` 已发**（id 498029620；Win exe 8,448,333 B `c3028305…6e03`；mac dmg 11,078,726 B `a83bdb4a…ec65` + zip 10,390,976 B `e76dc966…2c58`；r8-retest R8-1..R8-7 安装器 A3/A5/A6/A7/A1/A4 + mac E）；待锋哥真机；R1-5 mac open-file 仍待。
- 2026-12-26 锋哥 r8 回填（`m4-beta2-r8-issues.md`）：**对 5**（R8-4 A4、R8-5 A3、R8-6 A1、R8-7 回归；A7 不会测）；**不对 2**（R8-1 默认目录仍 `...\Local\扉页`、R8-3 勾选删数据 `%APPDATA%\HEHYMD` 还在）；**新发现**：宽表点后面格子横向跳回最左列 → R4-22（rAF scrollLeft）；R4-23（NSIS RestorePrevious 仅旧目录存在 + hooks 删数据兜底）→ r9。
- 2026-12-26 **`v2.0.0-beta.2-r9` 已发**（id 498147828；Win exe 8,449,050 B `f0b730bf…b3c9`；mac dmg 11,078,546 B `b60242ee…6ef4` + zip 10,391,336 B `b664a820…fc5f`；r9-retest R9-1..R9-7：A6 默认目录/A1 沿用旧目录/A5 删数据/A4 保留/A7 回归/宽表横向不跳/回归 + mac E）；r8 回填 6 对 2 不对已记 `m4-beta2-r8-issues.md`。
- 2026-12-26 锋哥 r9 回填：**R9-1..R9-7 全部 对**（A6/A1/A5/A4/A7/宽表横向/回归）；Windows 侧 R4 项（R4-1..R4-8、R4-21/22/23）收口；mac E 组/R7-2 待真机；下一步 **R4-24 mac open-file（R1-5 残项）**→ r10。
- 2026-12-27 **`v2.0.0-beta.2-r10` 已发**（id 499089768；run 47 `52042623530` head 9394235 全绿；Win 8,450,383 B `a73fd228…2cb5`；mac dmg 11,084,320 B `14c8c012…bd79` + zip 10,395,268 B `7aefb6e1…2c8b`；含 R4-24 mac open-file 冷/热 + 评审加固；待 mac E9/E9b/E9c + R7-2 + E 组回填）。
- 2026-12-28 锋哥指示：「不用等 mac 版本的回填，你假设 mac 版本都是没有问题的（如果有问题，我会额外发给你）」→ mac E 组/R7-2 不逐格回填、按通过处理（如有问题锋哥另发）；R4-4 关票（Windows 侧 r9 全对；mac 安装可用 r6 已确认）。
- 2026-12-28 **2.0.0 RC mac 抽样 M-1..M-4 全部「对」**（锋哥回填：dmg 安装启动、状态栏「扉页」/图标 B/标签条拖动/系统菜单栏/Cmd+Shift+P/原设计、导出 HTML/本地图/拖图/宽表、**双击 .md 冷/热 open-file**）；R4-24/R4-20/R1-5/R4-4 的 mac 项由「假设通过」升级为「已对（抽样）」。
