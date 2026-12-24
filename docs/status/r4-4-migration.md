# R4-4 迁移与真机验收设计：1.12.2 → 2.0（Architect，2026-12-23）

> 性质：**只读分析 + 设计文档**（未改 `tests/manual/**`/产品码/CI/票面/发布物）。写区：`docs/status/r4-4-migration.md`。
> 依据：`docs/status/r4-readiness.md` §4、`docs/status/r4-decisions.md` ④（M1 残留探针按依赖并入：R1-4→R4-4、R1-5→R4-4、R1-8→R4-4）⑤、旧仓 `HEHY/src/apps/desktop/src/main/user-data-migration.ts`、`HEHY/src/packages/host/src/settings.ts`、`HEHY/src/scripts/win-install/HEHYMD-setup.nsi`、本仓 `packages/host/src/{settings,attachment-policy,asset-url,asset-roots}.ts`、`crates/host/**`、`crates/ipc/src/**`、`apps/desktop/src-tauri/**`、`installer/hooks.nsh`、`tests/manual/2.0.0-beta.1*-acceptance.md`、`docs/status/m3-windows-issues.md`。
> 口径：**R4-4 真机 = R4-3 出的新包**（`2.0.0-rc.N`/`2.0.0` 线；版本号由 R4-3/R4-5 定），**不是** R3 的 `2.0.0-beta.1`/`r2`/`r3` 包；与 R3 真机清单**区分**（R3 已验项不重复列格，只做必要回归抽样）。结果只写「对 / 不对 / 留空」；**不伪造**；Pod 不能做的（安装器/注册表/打印/mac/真盘/首帧视觉）必须真机。

## 0. 结论（先看）

1. **R4-4 = 迁移兼容（1.12.2 → 2.0）+ R4-1/R4-2 真机项 + R1-4/R1-5/R1-8 残留探针**；真机由锋哥（Windows 主；mac 视机器/留正式版）。**Pod 只能做纯函数单测与静态门**（§3）。
2. **必验的迁移硬约束**（升级兼容）：① 数据目录 `%APPDATA%\HEHYMD` 不变；② 旧 `md-studio` 目录**只读**复制（不写/不删/不改名；两边都有保留新值）；③ 设置 v2→v3（`editor.fontSize` 15→16；`SETTINGS_VERSION=3`）；④ 安装/升级/卸载：per-user、默认 `%LOCALAPPDATA%\Programs\Feiye`、`InstallDirRegKey HKCU Software\HEHYMD InstallDir`、Uninstall 键 `...\Uninstall\HEHYMD`、卸载保留 `%APPDATA%\HEHYMD`、升级清理旧名 `HEHYMD.exe`/`uninstall-HEHYMD.exe`；⑤ 文件关联 ProgID `HEHYMD.md`、`Applications\Feiye.exe` `FriendlyAppName=扉页`、不抢默认程序、卸载还原/清理。
3. **现状（已落/未落，照实）**：
   - **R4-1a**（settings/journal/boot）已落 Rust+TS，run 21–23 真壳编译/前端绿；**真机首帧/真盘/崩溃恢复未验** → 本文件 F 组。
   - **R4-1b 第一批**（attachment/asset 白名单 4 命令 + TS 桥）已落；**贴图/拖图/剪贴板/真盘未验** → F 组；**R4-1c**（关窗/菜单/窗口/外壳/诊断/启动/剪贴板/appMenu）待做 → 其真机项记「待 R4-1c 落码后验」。
   - **R4-2b**（行级搜索 + `host_search_start/cancel` + `host://search/batch`）Rust 已落（`3eb5658`）；TS `createTauriSearchService` 待 Frontend；**`md-asset://` 注册 / 远程图 / 监听 未落** → G 组按落码状态逐格；未落的格记「不判/延后（待 R4-2 剩余）」，**不伪造**。
   - **打印/PDF（R1-4）未做**：`host_files_export_pdf` 未注册、`exportPdf=null`、WebView2 `PrintToPdf`/WKWebView `createPDF` 未验证 → D 组按探针结论落；未做则记「不判/延后（R1-4 pending）」。
   - **mac（R1-5）**：`open-file` 运行期未接（`RunEvent::Opened`/Apple Event 未接）；mac 真机留正式版 → E 组能验则验、不能验记留空/不判+理由。
   - **旧 NSIS 未覆盖项**：默认安装目录/卸载器名/Uninstall 键/开始菜单卸载快捷方式/卸载「删除应用数据」勾选框——`installer/hooks.nsh` 头注已列未覆盖；需自定义 NSIS 模板（R4-3 P1）或 R4-4 真机验差距后另票。
4. **与 R3 真机清单区分**：R3 清单是 `2.0.0-beta.1`/`r2`/`r3`（`tests/manual/2.0.0-beta.1*-acceptance.md`）；R4-4 用 R4-3 新包（版本 `2.0.0-rc.N`/`2.0.0` 待定），只列 **R4 增量 + 迁移/升级/卸载 + R4-1/R4-2 真机项**；R3 已验的安装/启动/导出/主题等只做回归抽样（见 H 组）。

## 1. 事实底账（证据）

| 项 | 事实 | 证据 |
|---|---|---|
| 数据目录 | `%APPDATA%\HEHYMD`（mac `~/Library/Application Support/HEHYMD`）；**不改**（M0-49；1.9.2 拍板「数据目录一律不改」） | 旧 `user-data-migration.ts` `USER_DATA_DIR_NAME='HEHYMD'`；`packages/host/src/settings.ts`；`apps/desktop/src-tauri/src/commands.rs` `app_data_dir()` |
| 旧名迁移 | `LEGACY_APP_NAMES=['md-studio']`；`MIGRATED_FILES=['settings.json','journal.json']`；逐文件：旧有新无才复制；两边都有保留新值（skipped）；**旧目录只读**（不写/不删/不改名）；单文件失败只 warn 不抛 | 旧 `user-data-migration.ts:10-80`；R4-1a Rust 已移植（`4f9e340`+`6665a48`） |
| 设置版本 | `SETTINGS_VERSION=3`；v1/v2 按 `migrate` 升级；**v2→v3 只迁正文默认字号 15→16**；未知版本整份退回默认；`SettingsProblem = ok/empty/corrupt/unsupported-version/migrated/partial` | `packages/host/src/settings.ts:8-9,149-171,334`；R4-1a Rust 等价实现（`fye-host` settings） |
| 安装器（旧 1.12.2） | per-user、不提权；默认 `%LOCALAPPDATA%\Programs\Feiye`；允许改目录；`InstallDirRegKey HKCU Software\HEHYMD InstallDir`；Uninstall 键 `Software\Microsoft\Windows\CurrentVersion\Uninstall\HEHYMD`；卸载器 `uninstall-Feiye.exe`（旧名 `uninstall-HEHYMD.exe`）；卸载保留 `%APPDATA%\HEHYMD`；升级清理 `HEHYMD.exe`/`uninstall-HEHYMD.exe` 与旧快捷方式；开始菜单 `扉页` | 旧 `scripts/win-install/HEHYMD-setup.nsi:16-17,44,53,58,98-99,194-204,215,230-231,304-337` |
| 本仓安装器 | `tauri.conf.json`：`installMode=currentUser`、`installerHooks=installer/hooks.nsh`、`languages=[SimpChinese]`、`startMenuFolder=扉页`、`fileAssociations`（`HEHYMD.md`）、`macOS.minimumSystemVersion=13.0`、`targets="all"`；`hooks.nsh` 已覆盖：还原被抢默认值、`OpenWithProgids`、`Applications\Feiye.exe` `FriendlyAppName=扉页`、MuiCache、Content Type、`Software\HEHYMD`、QuietUninstallString、旧名清理、SHChangeNotify；**未覆盖**：默认安装目录/卸载器文件名/Uninstall 键名/开始菜单卸载快捷方式/卸载「删除应用数据」勾选框 | `apps/desktop/src-tauri/tauri.conf.json`；`installer/hooks.nsh` 头注；`check-r38-installer.mjs` 静态门 |
| 文件关联 | R3-8 已落：ProgID `HEHYMD.md`、hooks.nsh、Info.plist（`CFBundleDocumentTypes`）；**未逐项真机验**（R3-8 关票口径：未报问题、复现再开票）；**R1-5 残留**：mac `open-file` 运行期未接、Win ProgID/FriendlyAppName/MuiCache 迁移路径 = 未做/M4 | `R3-8` 票 Notes；`R1-5` 票 Notes |
| 打印/PDF | R1-4 未做（探针②）；`host_files_export_pdf` 未注册；`exportPdf=null`；WebView2 `PrintToPdf`/WKWebView `createPDF` 选项面/分页/页眉页脚/宽表/字体**全部待验证**；旧 `main/print.ts`/`print-pipeline.ts` | `r4-readiness.md` §4；`R1-4` 票 |
| mac | R3-8 落 Info.plist/外壳；R3-1 落窗口/菜单；`platform` 注入（R4-1a boot）已接？→ 见 R4-1a `window.__FEIYE_BOOT__ = {platform, settings, mica}`；mac 真机留正式版（R1-5/R3-8 口径）；`open-file` 未接 | `R1-5` 票；`R3-8` 票；`commands.rs` boot 注释 |
| 已知问题 | beta.1 格 1「先卸载再装 Error launching installer」→ 锋哥 2026-12-23 确认最新包不复现、复现再跟进（R3-16 关）；R4-4 复验再观察，不预设已修 | `m3-windows-issues.md`；R3-16 关票 |
| R4-1a/1b | R4-1a（settings/journal/boot 注入；7 条 9→16→20）与 R4-1b 第一批（attachment/asset 4 命令 + TS 桥）run 22 真壳编译通过；**真机首帧/真盘/贴图拖图未验**（本文件 F 组）；R4-1c 待做 | `R4-1` 票 Notes（`4f9e340`/`6665a48`/`28f858a`/`af49cf6`/`2c88324`；run 21–23） |
| R4-2b | Rust 行级搜索引擎补全 + `host_search_start/cancel` + `host://search/batch` 已落（`3eb5658`，命令 20→22）；TS `createTauriSearchService` 待 Frontend；`md-asset://`/远程图/监听 未落 | `R4-2` 票 Notes（`3eb5658`）；`r4-2-search-targets.md` §5（P1=A-2） |

## 2. R4-4 真机格（新包；结果只写「对 / 不对 / 留空」）

> 每格格式：**怎么验**（前置/步骤）→ **预期/判据** → **证据**（截图/原话/日志行）。「前置」列写要先把什么准备好（R4-3 新包、旧 1.12.2 安装包、测试夹具等）。**未落码的组（D/G/E 部分）先记「不判/延后（待 R4-1c/R4-2/R1-4/R1-5）」，不硬凑。**

### A. 安装 / 升级 / 卸载（Windows；依赖 R4-3 新包 + 旧 1.12.2 安装包）

| 格 | 怎么验 | 预期/判据 | 证据 |
|---|---|---|---|
| A1 | **1.12.2 → 2.0 覆盖安装**：Windows 先装旧仓 1.12.2（默认目录），再直接运行 2.0 新包 setup.exe（不改目录）→ 启动 | 安装成功、无报错；启动出现「扉页」窗口；版本显示 2.0；旧设置/最近/标签仍在（见 B 组） | 安装截图/版本号/原话 |
| A2 | **全新安装**：卸载旧版/清空测试机 → 运行 2.0 setup.exe → 启动 | 安装成功；`%LOCALAPPDATA%\Programs\Feiye\Feiye.exe`（或用户自选目录）；开始菜单 `扉页` 文件夹有快捷方式 | 路径/快捷方式截图 |
| A3 | **升级清理旧名**：旧 1.12.2 安装目录内应有 `HEHYMD.exe`/`uninstall-HEHYMD.exe`（若旧包）→ 覆盖装 2.0 → 看目录/快捷方式/开始菜单 | 旧 exe/旧卸载器/旧快捷方式被清理；新 `Feiye.exe`/`uninstall-Feiye.exe` 在；无旧名残留（或旧名按旧 nsi 口径清） | 目录列表/开始菜单截图 |
| A4 | **卸载保留数据**：装 2.0 → 打开并改设置/开文档（生成 `%APPDATA%\HEHYMD` 数据）→ 卸载 → 看 `%APPDATA%\HEHYMD` | 卸载后 `%APPDATA%\HEHYMD` 仍在（设置/journal 不被删）；重装 2.0 后设置/最近/标签还在 | 资源管理器截图/重装后设置页 |
| A5 | **卸载「删除应用数据」勾选框**（若 R4-3 自定义模板落了）：卸载时勾/不勾 → 看 `%APPDATA%\HEHYMD` | 勾=删数据、不勾=保留；**未落模板则记「不判/延后（R4-3 P1）」** | 卸载向导截图 |
| A6 | **默认目录/改目录**：装 2.0 不点改目录 → 看安装路径；卸载后重装并改目录 → 看 `InstallDirRegKey` 生效 | 默认 `%LOCALAPPDATA%\Programs\Feiye`；改目录后重装沿用用户目录（`Software\HEHYMD InstallDir`） | 安装路径截图/注册表 |
| A7 | **Uninstall 键/卸载器名**：装 2.0 → 设置「应用和功能」看条目名/卸载器；看 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\HEHYMD` | 条目在；UninstallString 指 `uninstall-Feiye.exe`（若自定义模板未落则按 Tauri 默认名，记差距）；`QuietUninstallString` 在 | 注册表/设置截图 |
| A8 | **中文界面/开始菜单**：装 2.0 走安装向导（SimpChinese） | 向导中文；开始菜单文件夹 `扉页`；桌面快捷方式 `扉页` | 截图 |
| A9 | **先卸后装**（R3-16 复验）：卸 2.0 → 立即重装 2.0 | 不再出现 `Error launching installer`（锋哥 2026-12-23 确认最新包不复现；**复现再开票**） | 原话/截图 |
| A10 | **beta.1/r3 → 2.0 覆盖**：机器上有 beta.1/r3 → 覆盖装 2.0 → 启动 | 安装/启动成功；版本/设置迁移正常（B 组） | 原话/截图 |

### B. 数据 / 设置迁移

| 格 | 怎么验 | 预期/判据 | 证据 |
|---|---|---|---|
| B1 | **`%APPDATA%\HEHYMD` 不变**：旧 1.12.2 用过后装 2.0 → 打开设置/最近/标签 | 目录仍是 `HEHYMD`（不是 `Feiye`）；设置/最近/标签在 | 资源管理器/设置页截图 |
| B2 | **旧 `md-studio` 只读复制**：在 `%APPDATA%\md-studio` 放 settings.json/journal.json（旧值）→ 删 `%APPDATA%\HEHYMD`（模拟首次）→ 启动 2.0 | 旧文件被复制到 `%APPDATA%\HEHYMD`；**旧目录内容不变**（不写/不删/不改名）；两边都有时保留新值 | 文件对比/日志 |
| B3 | **设置 v2→v3**：把 `%APPDATA%\HEHYMD\settings.json` 改成 `version:2` + `editor.fontSize:15` → 启动 2.0 | 迁移为 v3 且正文默认字号变 16（不是 15）；设置页显示正常；`migrated` 状态 | settings.json 内容/设置页 |
| B4 | **损坏/未知版本**：settings.json 写坏 JSON / `version:99` → 启动 | 不崩；退回默认/`corrupt`/`unsupported-version` 提示；可恢复写回 | 启动后设置页/日志 |
| B5 | **journal 崩溃恢复**：旧 1.12.2 有未保存标签（journal）→ 装 2.0 启动；2.0 下强杀进程再启 | 恢复提示/内容正确（journal 迁移+恢复）；不丢内容 | 截图/原话 |
| B6 | **设置项逐项**：主题/亮暗/字号/自动保存/侧栏宽/风格/最近文件/焦点/打字机等（旧 v3 值） | 与旧版一致；不丢项、不重置为默认 | 设置页截图/对比 |
| B7 | **回滚旧版**：迁移后仍能用旧 1.12.2 打开（旧目录只读/旧版本可用） | 旧版正常打开，数据未被 2.0 改坏 | 旧版启动截图 |

### C. 文件关联 / 右键 / 打开方式（Windows；依赖 R4-3 模板与 hooks）

| 格 | 怎么验 | 预期/判据 | 证据 |
|---|---|---|---|
| C1 | 资源管理器双击 `.md`（冷启动：2.0 未运行） | 启动「扉页」并打开该文档；单实例（不双开） | 截图/原话 |
| C2 | 2.0 已运行再双击另一 `.md`（热启动） | 已有窗口聚焦/新标签打开（不双开）；见 R3-13 单实例语义 | 截图 |
| C3 | 右键 `.md` →「打开方式」 | 列表显示「扉页」（`Applications\Feiye.exe` `FriendlyAppName`）；不是 `Feiye` | 截图 |
| C4 | 默认程序：把 `.md` 默认设为别的程序 → 装 2.0 → 看默认值 | **不抢默认**（旧值保留）；仅 OpenWithProgids 登记 | 默认程序截图/注册表 |
| C5 | 卸载 2.0 → 看默认值/ProgID/Applications/MuiCache | 默认值还原旧值；ProgID/Applications 清理；MuiCache 清理；SHChangeNotify 生效（图标/关联刷新） | 注册表/截图 |
| C6 | 右键菜单/文件树 CRUD（R4-1c 依赖） | 若 R4-1c 已落：右键菜单项/新建/重命名/删除/回收站；**未落则记不判/延后** | 截图/原话 |
| C7 | mac 文件关联（R1-5）：Finder 双击 `.md` 冷/热启动 | **`open-file` 运行期未接 → 预期不对/未验**；记 R1-5 残留 | 原话/截图 |

### D. 打印 / PDF（R1-4；依赖探针结论）

| 格 | 怎么验 | 预期/判据 | 证据 |
|---|---|---|---|
| D1 | 菜单「导出 PDF…」/ `host_files_export_pdf` 入口（若 R1-4 已落码） | 弹保存框/生成 PDF/取消不写盘；**未落则记不判/延后（R1-4 pending）** | 截图/文件 |
| D2 | 样张：标题/正文/表格（宽表）/代码块/公式（KaTeX）/Mermaid/图片/脚注/页眉页脚 | 分页、字体、中文、宽表右缘不裁切；与旧 1.12.2 PDF 观感对比（旧 `main/print.ts` 口径） | 样张文件/对比图 |
| D3 | 失败/取消/异常路径 | 取消不写盘；失败有中文提示；不产出半成品 | 原话/日志 |
| D4 | 导出 HTML 回归（R3-18 版心） | 屏幕态版心 40em、打印满幅（R3-18 已验；新包抽样） | 截图 |

### E. mac 真机（R1-5 / R4-4；视锋哥机器/留正式版）

| 格 | 怎么验 | 预期/判据 | 证据 |
|---|---|---|---|
| E1 | 安装 dmg/zip（`Feiye-<ver>-mac-arm64.dmg`/zip）→ 启动 | 能装、能开；`.app` 名 `Feiye.app`、显示名「扉页」；最低 macOS 13.0 | 截图/原话 |
| E2 | 窗口/标题栏/菜单（R3-1/R3-8） | 原生标题栏 + 菜单（扉页/文件/编辑/格式/段落/插入/视图/窗口/帮助）；键位 mac 列（两列单表） | 截图 |
| E3 | Finder 双击 `.md` 冷/热启动（R1-5） | **open-file 运行期未接 → 预期不对/未验**；记 R1-5 | 原话/截图 |
| E4 | 打印/PDF（WKWebView `createPDF`；R1-4） | 同 D 组；**未做则记不判/延后** | 样张 |
| E5 | 数据目录 `~/Library/Application Support/HEHYMD`；设置迁移 | 目录不变；设置生效 | 截图/文件 |
| E6 | 文件关联 Info.plist（`CFBundleDocumentTypes`） | Finder「打开方式」出现「扉页」 | 截图 |

> **mac 真机口径**：R3-8/R1-5 已记「mac 真机留正式版」；R4-4 能验则验，不能验（无机器/未排）→ 留空/不判 + 理由，**不代填**。

### F. R4-1a / R4-1b 真机项（首帧 / 真盘 / 附件 / 剪贴板）

| 格 | 怎么验 | 预期/判据 | 证据 |
|---|---|---|---|
| F1 | **首帧 boot**：`window.__FEIYE_BOOT__ = {platform, settings, mica}` 注入；冷启动看首帧主题/风格/字号/平台（`data-theme`/`data-style`/`data-platform`） | 首帧即用户设置（不闪默认主题/风格）；Windows `platform=win32`、mac `darwin`；`mica` 仅 win 有效 | 首帧截图/启动日志 |
| F2 | **真盘 settings**：设置页改主题/字号/自动保存 → 关应用 → 重启；看 `%APPDATA%\HEHYMD\settings.json` | 落盘；重启后保持；坏文件恢复默认不崩 | 文件/截图 |
| F3 | **journal 崩溃恢复**：编辑未保存内容 → 强杀/崩溃 → 启动 | 恢复提示出现；内容不丢；`%APPDATA%\HEHYMD\journal.json` 落盘 | 截图/文件 |
| F4 | **附件落盘**：粘贴图片 / 拖入图片 → 看文档同目录 `assets/` 与 Markdown 相对路径 | 落盘到 `assets/`；命名/相对路径正确；未保存文档走 unsaved 提示 | 文件/截图 |
| F5 | **贴图/拖图/剪贴板图片**：粘贴剪贴板图片（截图）/ 拖入文件 | 走 `host_attachment_save`/`import`/`read_clipboard_image`；不静默吞；失败有中文提示 | 原话/截图 |
| F6 | **assets 同步/本地相对图**（`host_assets_sync`；`md-asset://` 归 G1） | 打开文档/切标签后本地相对图显示；未保存文档占位降级 | 截图 |
| F7 | **工作区/文件树**（R4-1b 第二批 / R4-1c） | 若未落码 → 记不判/延后；已落则验新建/重命名/回收站/硬删/监听 | 截图/原话 |

### G. R4-2 真机项（`md-asset://` / 远程图 / 搜索 / 监听）

| 格 | 怎么验 | 预期/判据 | 证据 |
|---|---|---|---|
| G1 | **`md-asset://` 本地相对图**：文档同目录 `img/a.png` → 编辑期显示 + 导出 HTML 内联 | 显示正常；越界路径 404（白名单）；未保存文档降级占位（不崩）；切文档白名单整体替换 | 截图/导出 HTML |
| G2 | **远程图代取**：`https://` 远程图 → 编辑期显示 + 导出内联；断网/404/超时 | 成功内联；失败占位 + warning（不静默）；CSP 零改（ADR-0014） | 截图/原话/日志 |
| G3 | **跨文件搜索（P1=A-2 行级）**：`Ctrl+Shift+F` 搜索工作区（普通词/正则/大小写/整词）；取消；进度；上限/截窗 | 结果/高亮/跳转与旧 `scanTexts` 等价；取消留已出结果；进度/截断/500 字截窗；`host_search_start/cancel` + `host://search/batch` 生效 | 截图/原话 |
| G4 | **文件监听**：外部改文件 → 编辑器提示/重载；监听降级提示 | `host_watch_sync` + `host://watch/external-change`/`degraded`；自写不误报 | 截图/日志 |
| G5 | **大工作区/竞态**：多文件/大文件（10M 边界）/取消后立刻再搜（generation） | 不卡 UI（后台线程）；旧轮迟到事件丢弃；不 OOM | 原话/日志 |

### H. 回归抽样（R3 已验项；R4 新包只抽样，不重复全量）

| 格 | 怎么验 | 预期/判据 | 证据 |
|---|---|---|---|
| H1 | 打开/编辑/保存/导出 HTML（R3 已验主路径） | 与 R3 一致；不回归 | 截图/原话 |
| H2 | 主题/外观/菜单/快捷键（R3 已验） | 与 R3 一致 | 截图 |
| H3 | 设置/最近/标签（R4 新桥后回归） | 与 R3 一致 | 截图 |

## 3. Pod 可做 vs 必须真机/CI

| 可 Pod 本地做（纯函数/单测/静态） | 必须真机/runner |
|---|---|
| 迁移纯函数：`migrateLegacyUserData` 语义（只读复制/保留新值/失败 warn）——旧 TS 期望作向量、Rust `fye-host` 单测（R4-1a 已落） | 真实 `%APPDATA%\HEHYMD`/`md-studio` 文件系统行为、权限、OneDrive 占位、长路径 |
| 设置版本迁移：v1/v2→v3、fontSize 15→16、损坏/未知版本/partial（`packages/host/src/settings.ts` 旧期望 → Rust 单测） | 真机启动首帧设置生效/落盘/恢复 |
| 附件策略/命名/asset roots/asset URL 白名单（`attachment-policy.ts`/`asset-roots.ts`/`asset-url.ts` 旧期望 → Rust 单测） | 真盘 `assets/` 落盘、剪贴板图片、拖图 |
| 行级搜索：`SEARCH_MAX_*`/取消/generation/进度/截窗/跳过（旧 `search-engine.test.ts` 语义搬运；R4-2b 单测） | 真机 `Ctrl+Shift+F` 大工作区/取消/进度/跳转 |
| `boot` JSON 形状/`platform`/`mica` 纯逻辑（Rust `boot_script` 单测；TS `readBoot` 测试） | 真机首帧视觉（不闪默认）、`data-theme/style/platform` |
| `check-r38-installer.mjs` 静态门（tauri.conf/hooks.nsh/Info.plist 一致性）；R4-5 `test-docs-gate`/四数纯函数单测 | `makensis` 真编译、安装/升级/卸载/注册表/文件关联/打印/mac 真机 |

## 4. 与 R3 真机清单的区分

- **R3 清单**（`tests/manual/2.0.0-beta.1-acceptance.md`、`-r2-`、`-r3-`）：包是 `2.0.0-beta.1`/`r2`/`r3`；已验：安装/启动、导出 HTML 版心、表格格内 Ctrl+S/Ctrl+/、r2 的格 2 等。**不重复列入 R4-4**。
- **R4-4 清单**：用 R4-3 新包（`2.0.0-rc.N`/`2.0.0`）；只列 **R4 增量**（迁移/升级/卸载、文件关联、打印/PDF、mac、R4-1a/1b/1c、R4-2 真机项）+ **回归抽样**（H 组）。
- **旧仓 1.12.2 包**：A1/B 组需要真机先装旧包；旧包从 `release/`（旧仓）取；**不改旧仓**。
- 结果只写「对 / 不对 / 留空」；留空=未验，不代填、不推测；真机格由锋哥回填（Lead 唯一接口）。

## 5. 依赖与风险

- **依赖**：R4-3 新包（A/C/D/G 组前置）、R4-1a/1b（F 组）、R4-1c（C6/F7 部分）、R4-2 剩余（G1/G2/G4 需 `md-asset://`/远程图/监听落码；G3 需 TS `createTauriSearchService`）、R1-4（D 组）、R1-5（E3/C7）、R1-8（A/B 组即其真机格；R1-8 写区 `crates/host/**`、`docs/architecture/**`，真机格归 R4-4）。
- **风险**：① 真机由锋哥 Windows 主；mac 可能无机器（E 组留空/不判+理由）；② NSIS 自定义模板未落 → A5/A7/A6 可能按 Tauri 默认行为记差距；③ 打印/PDF 未落 → D 组不判；④ R4-2 剩余未落 → G1/G2/G4 不判；⑤ 迁移回滚：旧目录只读、旧版可用（B7）；⑥ 测试污染：A1/B 组用旧 1.12.2 包与测试机，验完清理（不删用户真实数据）。
- **不伪造**：未验格留空；未落码的组先记「不判/延后 + 理由」（待 R4-1c/R4-2/R1-4/R1-5），不硬凑。

## 6. 需 Lead 决定项

| # | 事项 | 选项 | 建议 |
|---|---|---|---|
| P1 | R4-4 真机格批次/数量 | 一次 20–30 格（A/B/C/F/G 重点 + D/E 能验则验）/ 拆 2–3 批 | **拆 3 批**：① A+B（安装/升级/迁移）② F+G（R4-1/R4-2 真机项）③ C+D+E（文件关联/打印/mac）；每批后回填/复盘 |
| P2 | 1.12.2 实机升级是否必做 | 必做（A1/B 组）/ 用测试机模拟旧数据 | **必做**（升级兼容是硬约束；R1-8 真机格） |
| P3 | mac 真机是否本轮做 | 做（E 组）/ 留正式版（留空/不判） | 视锋哥机器；不能验则 E 组留空/不判+理由，不阻塞 R4-4 Windows 主格 |
| P4 | 打印/PDF 是否 R4-4 必做 | 等 R1-4 探针落码后验 / 记不判 | **R1-4 落码后验 D 组**；未落则记不判（R1-4 pending） |
| P5 | 文件关联真机逐项是否必做 | C1–C5 必做 / 抽样 | **C1–C5 必做**（R3-8 未逐项真机验；升级兼容硬约束） |
| P6 | R4-4 与 R1-4/R1-5/R1-8 关票关系 | R4-4 关票引用探针读数 / 探针各自关 | **R4-4 关票须引 R1-4/R1-5/R1-8 读数或「不判+理由」**；探针票各自关 |

## 6.1 回填：清单已落（2026-12-24，Architect）

- **清单落档**：`tests/manual/2.0.0-beta.2-acceptance.md`（新文件，R4 新包 `2.0.0-beta.2`；未改 `tests/manual/` 既有清单）。3 批分组：**第 1 批 A+B**（A1–A10、B1–B7）、**第 2 批 F+G**（F1–F12、G1–G6）、**第 3 批 C+D+H**（C1–C6、D1、H1–H3）。
- **口径对齐 Lead 裁定**（`r4-decisions.md`）：3 批 A+B / F+G / C+D+E；1.12.2 升级必做（A1/B 组需先装旧 1.12.2 包）；mac 留正式版（E 组不列格，记不判/延后）；打印/PDF 等 R1-4（D1 不判/延后）；文件关联 C1–C5 必做（C1–C6 在列）；R4-4 关票引用 R1-4/R1-5/R1-8 读数或「不判+理由」。
- **与 R3 清单区分**：R3 的 `2.0.0-beta.1`/`r2`/`r3` 已验项不重复列格，只留 H 组回归抽样（H1–H3）+ G6 导出 HTML 抽样。
- **头部信息**：版本 `2.0.0-beta.2`；产物名/SHA-256/run 号**待出包回填**（`待出`；不代填）；安装方式：直接覆盖 beta.1/r3 即可，1.12.2→2.0 格需先装旧包；只验 Windows，mac 留正式版。
- **已知缺口/不判（清单 §二）**：打印/PDF（R1-4 未落、`host_files_export_pdf` 未注册 → D1 不判）；mac 留正式版；`notify` 未接（轮询后端 100ms + 250ms 去抖 + 500ms 自写忽略）；`host_menu_popup` 明确 Err（右键菜单暂走原生 WebView/无自绘，F10–F11）；`host_menu_copy_image` 明确 Err（F11）；`host_attachment_read_clipboard_image` 平台腿 Err（F5 纯位图粘贴预期无反应）；`edit.*` execCommand best-effort（F9）；标题栏色值不应用（无 WCO，F12）；`md-asset://` Windows 源若真机需 CSP 放行（记录现象，G1）；PDF/DOCX 不判；自定义 NSIS 模板待落（A3/A5/A6/A7 差距照实写）。
- **清单依据的现状（2026-12-24）**：R4-1a/1b/1b2/1c（settings/journal/boot、附件/asset、workspace 9 命令、关窗/菜单/外壳/诊断/启动/剪贴板）、R4-2（`md-asset://`、远程图 reqwest、行级搜索 P1=A-2、监听轮询）、R4-3（test-docs/四数/CI/mac ditto zip）已落并 run 26 全绿；R4-3 自定义 NSIS 模板待落；R1-4 未落；R1-5 mac open-file 挂（留正式版）；R1-3/R1-6 探针 pending（本轮不设必验格）。
- **未改**：产品码/根配置/CI/`docs/tickets` Status/发布物/`tests/manual/` 既有清单（新文件 `2.0.0-beta.2-acceptance.md` 仅新增；`docs/status/r4-4-migration.md` 本回填）。

## 7. 证据索引

- 旧迁移：`HEHY/src/apps/desktop/src/main/user-data-migration.ts`（`USER_DATA_DIR_NAME='HEHYMD'`、`LEGACY_APP_NAMES=['md-studio']`、`MIGRATED_FILES`、只读复制/保留新值/warn）；`HEHY/src/packages/host/src/settings.ts`（`SETTINGS_VERSION=3`、v2→v3 fontSize 15→16、`SettingsProblem`）；`HEHY/src/scripts/win-install/HEHYMD-setup.nsi`（per-user/默认目录/Uninstall 键/卸载保留数据/旧名清理）。
- 本仓：`packages/host/src/settings.ts:149-171,334`；`apps/desktop/src-tauri/installer/hooks.nsh`；`apps/desktop/src-tauri/tauri.conf.json`；`apps/desktop/src-tauri/Info.plist`；`scripts/check-r38-installer.mjs`；`crates/host/src/{settings,journal,attachment,asset_roots,asset_url}.rs`（R4-1a/1b）；`apps/desktop/src-tauri/src/commands.rs`（`boot_script`/`app_data_dir`/`REGISTERED_COMMANDS` 22 条）；`docs/tickets/R1-4*`、`R1-5*`、`R1-8*`、`R3-8*`、`R4-1*`、`R4-2*`；`tests/manual/2.0.0-beta.1*-acceptance.md`（R3 清单，区分）；`docs/status/m3-windows-issues.md`（R3-16）。
- 旧仓真机历史：`tests/manual/1.12.2-acceptance.md`；`docs/guides/release-notes.md`。
