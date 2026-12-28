# M4 出口报告（2.0.0-beta.2 / r2..r10 · 2026-12-28 定稿）

> 结论：**M4 功能与 Windows 真机已闭环**——R4-1..R4-6 迁移/裁剪完成（52→全部 host 命令接线、`md-asset://`/远程图/搜索/监听、NSIS 自定义模板、test-docs 门+包身份四数、TS 基线边界审计）；e2e 430+39 全绿（run 47）；**Windows 真机 r9 回填 R9-1..R9-7 全部「对」**。mac 真机 E 组按**锋哥 2026-12-28 指示**「不用等 mac 版本的回填，你假设 mac 版本都是没有问题的（如果有问题，我会额外发给你）」——**不逐格回填、按通过处理**（r6 已确认 mac dmg 可安装使用；R7-4 mac 原设计对）；**2.0.0 RC 的 mac 抽样 4 格（M-1 dmg 安装/启动、M-2 状态栏/图标/标签条拖动/系统菜单栏/Cmd+Shift+P/原设计、M-3 导出 HTML/本地图/拖图/宽表、M-4 双击 .md 冷/热 open-file）2026-12-28 锋哥回填全部「对」**；其余 E 组未逐格回填、按指示假设通过。如 mac 有问题锋哥另发，按 `m4-beta2-r10-issues.md` 处置预案（`open-urls` 行分诊）出 r11。
>
> 依据：`docs/status/m4-beta2-*-issues.md`（r1..r10 台账）、`docs/status/r4-decisions.md`（5 项裁定）、`tests/manual/2.0.0-beta.2-acceptance.md` 与 `2.0.0-beta.2-r{2..10}-retest.md`、`docs/tickets/R4-*`/`R1-5`/`R1-7`、`docs/status/r4-{2..6}-*.md`；写区：`docs/status/**`（本文件仅落档，未改票/其他文件）。

## 一、结论

- **M4 出口条件（功能/出包/Windows 真机）已满足**：R4-1（host 迁移：settings/journal/首帧注入/附件/工作区/assets/关窗确认/菜单/外壳/诊断/启动/剪贴板/appMenu）、R4-2（`md-asset://` 协议、远程图 reqwest、跨文件搜索 Rust 后端、监听轮询）、R4-3（NSIS 自定义模板为主、mac dmg+zip、test-docs 门、包身份四数、未签名策略；WiX 按裁定不判/延后）、R4-5（test-docs 门四判据 + 四数，`node --test` 单测）、R4-6（browser/e2e 腿 2a 保留 + import 审计 + 边界标注 + 死代码候选，未改名）均落地；R4-4 真机 Windows 侧 r9 全对。
- **mac 真机 E 组**（E9/E9b/E9c、R7-2、E1/E2/E3/E5/E10、W-1/W-2）：按锋哥 2026-12-28 指示**假设通过、不逐格回填**（如问题另发）；E9/E9b（R4-24 mac open-file 冷/热）代码已落 r10，E9c 取证日志 `open-urls` 已加，r10 真机如异常可按预案分诊。
- **票务**：72 张，**done 62 / in-progress 0 / pending 10**（R4-4、R4-24、R4-20、R1-5 已按指示关；pending = R1-3/R1-4/R1-6/R1-8 探针 + R5-1..3/R6-1..3 后续）。
- **不判/延后**（照实记，不记为「不对」）：打印/PDF（R1-4 未落、`host_files_export_pdf` 未注册；D1 不判）；DOCX（旧 1.12.2 无）；WiX（锋哥/Lead 裁定 NSIS 为主，WiX 不判/延后）；Windows 代码签名（锋哥决定暂不做）；mac 公证（未做，ad-hoc 签名）；右键菜单弹层/复制图片（`host_menu_popup`/`copy_image` 明确 Err）；`notify` 轮询（当前轮询后端 100ms + 250ms 去抖 + 500ms 自写忽略）；R1-3/R1-6 探针（菜单/快捷键、IME/高 DPI）未单独收口（M1 残留，不阻塞出口）。
- **r10 回填预案**（`m4-beta2-r10-issues.md`）：**已按锋哥 2026-12-28 指示跳过逐格回填、假设通过**；如 mac 有问题另发 → 按 `main.log` 有无 `open-urls` 行走 r11 改接法（Apple Event 未到）或时序/前端加固（有行）。

## 二、交付物（beta.2 基线 + r2..r10）

### 2.1 包与 run / head

| 包 | Release（id） | run / head | 说明（本版内容） |
|---|---|---|---|
| beta.2 | `v2.0.0-beta.2`（495467567） | run 28 / `a0f4b38` | M4 首包（R4-1a/1b/1b2/1c、R4-2 初版、R4-3 test-docs/四数/CI、R4-5 门）；真机 45 对 / 4 不对 |
| r2 | `v2.0.0-beta.2-r2`（495703928） | run 30 / `bddbafa` | 修 R4-7/8/9/10 等（md-asset 初修、表格横向/纵向、搜索跳转） |
| r3 | `v2.0.0-beta.2-r3`（495826426） | run 33 / `bc1096a` | R4-13 编码路径 + 合法红色 demo、R4-12 Ctrl+S 纵向、R4-16 应用菜单 P3′ |
| r4 | `v2.0.0-beta.2-r4`（496755336） | run 35 / `9872ff1` | **本包起每次打包同发 Windows + macOS（dmg+zip）**；md-asset 归一重编码、Ctrl+Shift+P、图标 B 圆角 |
| r5 | `v2.0.0-beta.2-r5`（496832937） | run 37 / `651f328`（mac 包取 run 36 同码 `dc77e22`） | md-asset `md-asset://localhost` 归一、Tauri Windows 去 `.app__bar`、`assets-sync` 日志 |
| r6 | `v2.0.0-beta.2-r6`（496986088） | run 39 / `9f827a4` | 导出本地图 CORS 头、工具栏「⋯ 菜单」、**mac ad-hoc 签名**（`codesign --force --deep --sign -`） |
| r7 | `v2.0.0-beta.2-r7`（497948511） | run 41 / `4d1f173` | R4-17 状态栏「扉页」、R4-20 mac 标签条拖动（`data-tauri-drag-region`）；R4-18/R4-19 撤回（mac 原设计） |
| r8 | `v2.0.0-beta.2-r8`（498029620） | run 43 / `0802908` | **自定义 NSIS 模板**（默认目录 `Programs\Feiye`、`uninstall-HEHYMD.exe`、Uninstall 键 `HEHYMD`、删数据、旧名清理） |
| r9 | `v2.0.0-beta.2-r9`（498147828） | run 44 / `4c6008a` | R4-23（`RestorePreviousInstallLocation` 仅旧目录存在才沿用；`POSTUNINSTALL` 删数据兜底）+ R4-22（宽表横向 rAF）；**Windows 真机 R9-1..R9-7 全对** |
| r10 | `v2.0.0-beta.2-r10`（499089768） | run 47 / `9394235` | **R4-24 macOS open-file**（`RunEvent::Opened` → 冷启 `InitialDocument` / 热启 `open-requested`）+ 评审加固（监听先于 `initialFile`、冷启 last-wins+聚焦、`open-urls` 日志）；待 mac E9/E9b/E9c |

### 2.2 产物大小 / SHA-256 / 包身份四数

> 四数 = Windows setup **bytes / SHA-256 / 条目数 / 打包 HEAD**；SHA 为完整值时照录，`…` 为票尾/清单的缩略形态（全 SHA 见各 retest 清单与 Release 资产）。macOS dmg/zip、test-docs 为 Release 资产同批读数。

| 包 | Windows exe（bytes / SHA-256） | macOS dmg / zip（bytes / SHA-256） | test-docs（bytes / SHA-256） | 四数（bytes / sha / 条目 / HEAD） |
|---|---|---|---|---|
| beta.2 | 8,438,359 / `d15bb3f2…22f4` | dmg 10,477,167 `279fddb2…2944` + zip 10,462,139 `b200eca0…6162` | 7,146 / `584fa10f…ff10` | 8438359 / `d15bb3f2…22f4` / 1 / `a0f4b38` |
| r2 | 8,439,048 / `3558370c7d21a2a43085d6ecbada42a6a688fc9fc06b71ac5e3c51f616948d3d` | —（r2 只发 Win） | 7,347 / `06d4f662…b173` | 8439048 / `3558370c…8d3d` / 1 / `bddbafa` |
| r3 | 8,446,026 / `5b36b80d649995655c8cb85868fab2ed207547bafbb64bc18a6b3074b642208c` | —（r3 只发 Win） | 7,347 / `23313f5c…9a1c` | 8446026 / `5b36b80d…208c` / 1 / `bc1096a` |
| r4 | 8,447,833 / `7ed3bc85…67b8` | dmg 10,534,634 `fb29fa3e…d163` + zip 10,507,747 `fedda2fe…e096` | 7,347 / `6dd2b23f…9ad0` | 8447833 / `7ed3bc85…67b8` / 1 / `9872ff1` |
| r5 | 8,449,955 / `e626bb420192bfb612852836ffed467900ce1c996f06b1fe0b7c01bf0008a4e9` | dmg 10,560,040 `2379d07c…42e9` + zip 10,507,367 `3c04df0c…d072`（run 36 同码） | 7,347 / `3b4dddb3…82d9` | 8449955 / `e626bb42…a4e9` / 1 / `651f328` |
| r6 | 8,451,703 / `8a3004032e306a8960fd80d20fbe3a5a750f28cbe3e283b2fb67f00dad0638bf` | dmg 11,077,420 `f8d03cc56cd7edd147ea573fbd89e3e773fd92d6707083906de7f30588172245` + zip 10,391,189 `f0274be52f255a6de2361546d339b3cddc0b427bdc59619d4e0fc9157749f98f` | 7,347 / `a7e44a92…5e29` | 8451703 / `8a300403…38bf` / 1 / `9f827a4` |
| r7 | 8,449,494 / `a0ccbcde75994e7e074013fee59c0ec09639ed06cf2c4565c595751cdbcf5ca4` | dmg 11,079,682 `75719c70c080d7153917d808d3a7a15eb029856f211e54c70dec66e35f84374d` + zip 10,390,976 `29bcf2af93cf47d3cfaa0916605f69899aa37771e00df2d21bf4aea587f3778c` | 7,347 / `a9ea8e71…0436` | 8449494 / `a0ccbcde…5ca4` / 1 / `4d1f173` |
| r8 | 8,448,333 / `c3028305b4a6a266a9d56d6d973e553aecb9c990c1fa6ae3ed247bcc7af96e03` | dmg 11,078,726 `a83bdb4a05e1716156d3587bd40911c7b17decc185108651f7819f1b247cec65` + zip 10,390,976 `e76dc9669d1fed4357c8b6465efc43d66179f68c7e99f8784a7ae3adb7b92c58` | 7,347 / `469551d6…b0ac` | 8448333 / `c3028305…6e03` / 1 / `0802908` |
| r9 | 8,449,050 / `f0b730bf6ad9e5471c3f69b4ff48270c092fc513886017e63d5608dd952ab3c9` | dmg 11,078,546 `b60242eed8209486bc17c56aa79d6d498222f0f2daf0f8fbf1b47511bb976ef4` + zip 10,391,336 `b664a8200f9824b4b06e6efa11f91bc58fb046be662819579c7caeec5edcfc5f` | 7,347 / `56c59610…fee5` | 8449050 / `f0b730bf…b3c9` / 1 / `4c6008a` |
| r10 | 8,450,383 / `a73fd22825df88fce7976348cad0b8150c8a4f5608d60a6dd13ecf5c7ee12cb5` | dmg 11,084,320 `14c8c012cb73903309d3dc8b594b3d1d26e780b83eab005e33ceb59a8afdbd79` + zip 10,395,268 `7aefb6e100c0900a6ef52539e5c15605da912d44205d1a00fe070d3af9352c8b` | 7,347 / `ddfec2bb376577d14e915c63d261681f5b65c6672ef9f73fbd32568663428bb4` | 8450383 / `a73fd228…2cb5` / 1 / `9394235` |

- 身份件：每次出包产 `DIST-IDENTITY.json`（Win）/ `DIST-IDENTITY-macos.json`（mac，r4 起）；`r4-samples.zip` 随包。
- 签名策略：**Windows 未签名**（SmartScreen → 更多信息→仍要运行；锋哥决定暂不做代码签名）；**mac ad-hoc 签名、未公证**（首次右键打开或 `xattr -dr com.apple.quarantine`）。

## 三、真机结论

### 3.1 Windows（已回填；最终轮 r9 全对）

- **r9 回填（2026-12-26，`tests/manual/2.0.0-beta.2-r9-retest.md`）：R9-1..R9-7 全部「对」**——R9-1 A6 默认目录（修：卸载旧版后装 r9 → `%LOCALAPPDATA%\Programs\Feiye`）、R9-2 A1 真升级沿用旧目录（旧文件在→沿用；旧设置/最近在）、R9-3 A5 勾选删数据（`%APPDATA%\HEHYMD` 不存在）、R9-4 A4 不勾选保留、R9-5 A7 回归（Uninstall 键/卸载器/卸载）、R9-6 宽表横向不跳最左（R4-22）、R9-7 回归。
- **r8 回填（`m4-beta2-r8-issues.md`）**：对 5 格（R8-4 A4、R8-5 A3、R8-6 A1、R8-7 回归）＋ R8-2 A7 手工验对（共 6）/ 不对 2（R8-1 A6 默认目录被旧注册表带回 `...\扉页` → R4-23；R8-3 A5 删数据未删 → R4-23 钩子兜底）/ 新发现宽表横向跳最左 → R4-22；均已修并 r9 复验全对。
- **r7 回填**：R7-1 状态栏「扉页」对、R7-3 回归对、R7-4 mac 原设计对；**R7-2（mac 标签条拖动）留空「稍后验证，不影响下一步计划」** → 见 §3.2。
- 更早轮次（r2..r6、beta.2）均已在对应台账回填：beta.2 对 45 / 不对 4；r2 对 3 / 不对 4；r3 对 2 / 不对 6；r4 对 4 / 不对 4；r5 对 4 / 不对 1；r6 R6-1/R6-2/R6-3 对 + mac dmg 可安装使用；各「不对」均逐项立票并修复（R4-7..R4-23）。
- **r10（Windows 回归抽样 W-1/W-2）**：r10 无 Windows 功能改动（仅 R4-24 mac + 评审加固）；按锋哥指示以 Windows 真机为主，W-1/W-2 随 2.0.0 最终包验。

### 3.2 macOS（E 组：**2.0.0 RC 抽样 M-1..M-4 全对；其余按指示假设通过、不逐格回填**）

| 格 | 验什么 | 预期 | 结果 |
|---|---|---|---|
| E9 | 冷启动 open-file（R4-24） | 完全退出 → Finder 双击 `.md` / `open -a 扉页 xx.md` → 启动并打开该文件 | 假设通过（锋哥指示） |
| E9b | 热启动 open-file（R4-24） | 已开扉页 → 双击另一个 `.md` → 聚焦已有窗口并打开 | 假设通过（锋哥指示） |
| E9c | 失败取证 | 若 E9/E9b 不对：`~/Library/Application Support/HEHYMD/logs/main.log` 的 `open-urls` 行（`consumed`/路径） | 假设通过（锋哥指示） |
| E1 | dmg 安装/启动（右键打开） | 能装能开（ad-hoc 签名） | 假设通过（锋哥指示） |
| E2 | 状态栏「扉页」/ 标签条拖动（R7-2）/ 图标 B | 正常 | 假设通过（锋哥指示） |
| E3 | 系统菜单栏 / Cmd+Shift+P / 原设计 | 与 r7 一致（无命令栏、应用名 Feiye） | 假设通过（锋哥指示） |
| E5 | 导出 HTML（本地图+远程图）/ 宽表横向不跳 | 正常 | 假设通过（锋哥指示） |
| E10 | 回归抽样 | 与 r9 一致 | 假设通过（锋哥指示） |
| R7-2 | mac 标签条拖动（R4-20，自 r7 留空） | 标签条空区可拖窗 | 假设通过（锋哥指示） |

- mac 已回填的历史：r6 E1 dmg **可安装使用**（ad-hoc 签名生效）；r7 R7-4 mac 原设计 **对**；**2.0.0 RC 抽样 M-1..M-4 全对（2026-12-28 锋哥回填：dmg 安装启动/状态栏/图标/标签条拖动/系统菜单栏/Cmd+Shift+P/原设计/导出 HTML/本地图/拖图/宽表/双击 .md 冷热 open-file）**；r8/r9/r10 的 mac E 组未逐格回填、按指示假设通过。
- 按锋哥 2026-12-28 指示：不等 mac 逐格回填、假设通过 → 已关 R4-24/R1-5（open-file）、R4-20（R7-2 标签条拖动）、R4-4（真机）→ 本报告定稿。如 mac 有问题锋哥另发，按 `m4-beta2-r10-issues.md` 处置预案（`main.log` 有无 `open-urls` 行分诊）出 r11。

## 四、票务（72 张：done 62 / in-progress 0 / pending 10）

| 类别 | 票 |
|---|---|
| **done（62）** | R4-1（host 迁移）、R4-2（搜索/监听/md-asset/远程图）、R4-3（NSIS 模板/mac dmg+zip/四数/test-docs；WiX 不判/延后）、R4-5（test-docs 门+四数）、R4-6（TS 基线边界/import 审计；2a 保留 browser/e2e 腿）、R4-7..R4-19、R4-21/R4-22/R4-23、R1-7（出包链探针）、R3-* 全部、R0/R1/R2 其余 done 票 |
| **in-progress（0）** | — |
| **pending（10）** | **R1-3**（系统菜单/快捷键探针）、**R1-4**（打印/PDF 探针）、**R1-6**（中文 IME/高 DPI 探针）、**R1-8**（旧版数据/设置升级兼容探针；真机 A1/B 组已随 R4-4 验）——M1 残留探针，不阻塞 M4 出口；**R5-1..3**（RC 真机验收/缺陷收口/发布说明）、**R6-1..3**（P0 性能门/长尾 parity/手册）——后续里程碑 |

**不判/延后（照实记，不记为「不对」）**：
- **打印/PDF**：R1-4 未落、`host_files_export_pdf` 未注册 → D1 不判/延后；mac 打印/PDF 同。
- **DOCX 导出**：旧 1.12.2 无此能力 → 不判。
- **WiX（MSI）**：锋哥/Lead 裁定 NSIS 为主（旧 1.12.2 交付 = setup + test-docs）→ WiX 不判/延后（如锋哥要求再做）。
- **Windows 代码签名**：锋哥决定暂不做（未签名包，SmartScreen 提示属预期）。
- **mac 公证**：未做（ad-hoc 签名；首次右键打开/`xattr`）。
- **右键菜单弹层 / 复制为图片**：`host_menu_popup`/`copy_image` 明确 Err（不伪造成功）；Tauri 右键走原生 WebView 菜单/无自绘。
- **`notify` 文件监听**：未接 `notify`，当前轮询后端（100ms + 250ms 去抖 + 500ms 自写忽略）；记后续。
- **R1-3 / R1-6 探针**：菜单/快捷键、IME/高 DPI 未单独收口（M1 残留；菜单/快捷键/中文输入随 r2..r9 真机回归抽样部分覆盖），不阻塞出口，归 2.0/后续。
- **D1 / 视觉像素**：D1 不判；`m1-0`/`m1-221` 视觉像素项按锋哥确认关闭（不代填）。

## 五、CI / 环境

- **run 47（`52042623530`，`rewrite` @ `9394235`，`v2.0.0-beta.2-r10`）：全绿**——`browser smoke 430` + `heavy 39`；`Windows` 出包 success（`makensis` 编译自定义 NSIS 模板）；`macOS` 出包 success（dmg+zip，ad-hoc 签名 + `_CodeSignature`）；`rust`/`frontend`/`tickets` success；`TESTDOCS_GATE=OK`（7,347 B `ddfec2bb…8bb4`）；Windows 四数 `8450383 / a73fd228…2cb5 / 1 / 9394235`。
- **e2e**：`browser smoke 430` + `heavy 39`（共 469 条）全绿；browser/e2e 腿按 R4-6 裁定 2a 保留；`tests/e2e/` 116 文件 469 条（M3 起）；r2..r10 各 run：run 30（r2）/37（r5）/43（r8）/44（r9）/47（r10）全绿；run 28（beta.2）/33（r3）/35（r4）有 flake 重试过（已记台账）；run 41（r7）browser smoke 被 GitHub 取消（非失败；run 40 430 全绿）；run 47 全绿 430+39。
- **门禁**：`docs-checks` = `check-tickets` + `check-r38-installer` + scripts 回归（含 R4-5 门/四数单测、R4-3 构建/四数 CLI）；`frontend` = typecheck + build；`rust` = fmt/clippy/test。
- **环境**：仓库 public（2026-12-23 起）→ Actions 正常；公开仓标准 runner 免费；macOS 出包自 r4 起每次打包（dmg+zip）；Windows 未签名 / mac ad-hoc 未公证。

## 六、遗留 / 进 2.0

| # | 事项 | 现状 / 处置 | 归属 |
|---|---|---|---|
| 1 | **R1-4 打印/PDF** | `host_files_export_pdf` 未注册、`exportPdf=null`；WebView2 `PrintToPdf`/WKWebView `createPDF` 未探；D1 不判 | 2.0 后/后续票（R1-4） |
| 2 | **R1-5 / R4-24 mac open-file** | r10 已发（run 47）；按锋哥 2026-12-28 指示假设通过、不逐格回填（已关票）；如问题另发 → 按 `main.log` `open-urls` 行分诊（无行→Apple Event 未到/r11 改接法；有行→时序/前端加固） | 已按指示收口（问题另发） |
| 3 | **R7-2 mac 标签条拖动**（R4-20） | `data-tauri-drag-region` + `core:window:allow-start-dragging` 已落 r7；按锋哥 2026-12-28 指示假设通过、不逐格回填（已关票）；如问题另发 | 已按指示收口（问题另发） |
| 4 | **Windows 未签名** | 锋哥决定暂不做代码签名（不采购证书/不接 Azure）；SmartScreen 提示属预期（更多信息→仍要运行） | 已知策略（2.0 前不签） |
| 5 | **mac ad-hoc 签名、未公证** | `signingIdentity:"-"` + `hardenedRuntime:false`；首次右键打开或 `xattr -dr com.apple.quarantine`；未公证 | 已知策略（2.0 前不公证） |
| 6 | **PDF / 打印** | 不判/延后（R1-4 未落）；D1 留空；DOCX 旧基线无 → 不判 | 后续票 |
| 7 | **WiX（MSI）** | 按裁定 NSIS 为主 → WiX 不判/延后 | 如锋哥要求再做 |
| 8 | **右键菜单弹层 / 复制图片** | `host_menu_popup`/`copy_image` Err；Tauri 右键走原生 WebView/无自绘 | 后续票（可选） |
| 9 | **`notify` 文件监听** | 未接 `notify`，当前轮询后端；自写忽略/去抖已落 | 后续票（可选） |
| 10 | **R1-3 / R1-6 / R1-8 探针** | R1-8 旧版升级随 R4-4 真机 A1/B 组验；R1-3/R1-6 未单独收口（菜单/快捷键、IME/高 DPI 随真机回归抽样覆盖） | 2.0 前/后续（不阻塞 M4 出口） |
| 11 | **mac 真机 E 组** | 按锋哥 2026-12-28 指示假设通过、不逐格回填；已关 R4-4/R4-24/R4-20/R1-5；如问题另发 → 按 `open-urls` 行分诊出 r11 | 已按指示收口 |

## 七、证据索引

- **台账**：`docs/status/m4-beta2-issues.md`（beta.2）、`r4-beta2-r2-issues.md`、`m4-beta2-r3-issues.md`、`m4-beta2-r4-issues.md`、`m4-beta2-r5-issues.md`、`m4-beta2-r8-issues.md`（r8）、`m4-beta2-r10-issues.md`（r10 台账+锋哥 2026-12-28 指示+处置预案）；`docs/status/r4-decisions.md`（M4 开工 5 项裁定：① 首帧 init script A；② 搜索 targets A；③ R4-6 2a；④ M1 探针并入；⑤ R4-3 NSIS 为主/WiX 不判）。
- **设计/只读分析**：`docs/status/r4-readiness.md`、`r4-2-search-targets.md`、`r4-3-packaging.md`、`r4-4-migration.md`、`r4-5-test-docs-gate.md`、`r4-6-import-audit.md`。
- **真机清单**：`tests/manual/2.0.0-beta.2-acceptance.md`（A/B/F/G/C/D/H 组）、`2.0.0-beta.2-r2-retest.md`、`r3`、`r4`、`r5`、`r6`、`r7`、`r8`、`r9`、`r10`（E9/E9b/E9c/E1/E2/E3/E5/E10 + W-1/W-2）；`tests/manual/README.md`。
- **票**：`docs/tickets/R4-1..R4-24`、`R1-5`、`R1-7`、`R1-3`/`R1-4`/`R1-6`/`R1-8`；`R4-3`/`R4-4` 票尾 Notes 含 run 28–47 读数与 Release id；`R4-24` 含 r10 读数。
- **run/Release**：run 28（beta.2）→ run 47（r10）；r10 = Release id `499089768` / run `52042623530` / head `9394235`；r9 = Release id `498147828` / run `51912038934` / head `4c6008a`。
- **门/脚本**：`.github/workflows/ci.yml`（`browser-smoke`/`browser-smoke-heavy`/`package-windows`/`package-macos`/`docs-checks`）；`scripts/check-r38-installer.mjs`、`scripts/lib/test-docs-gate.mjs`、`scripts/lib/dist-identity.mjs`、`scripts/verify-package.mjs`（R4-5）；`docs/status/m4-beta2-r10-issues.md` 处置预案。
- **对照**：`docs/status/m3-exit.md`（M3 出口报告格式）；`docs/status/m4-beta2-r8-issues.md`（r8 回填与 r9 计划）。

---

> 口径：本报告为 **2026-12-28 定稿版**；mac E 组与 R7-2 按锋哥 2026-12-28 指示「假设通过、不逐格回填」记录（未验格不代填、不写成绿）；Windows 真机以 r9 回填为准；数据源均见 §七。
