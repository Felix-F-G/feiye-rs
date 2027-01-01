# HEHYMD 发布说明

> 面向用户的版本变更记录，随版本累积（0.6.0 起记；更早版本的出包与验收账见对应票面与 `tests/manual/` 清单）。认包以 SHA-256 为准；构建产物在 `release/`（不进库），安装与便携运行说明见 [portable-guide.md](portable-guide.md)。

## 2.1.3（2027-01-01）

> 2.1.3 = 2.1.2 + **R7-5 诊断探针**（不是修复版）：2.1.2 真机仍有**个别行**「逐字删除」跳动（大部分行已好）。本版在正文 Backspace/Delete 后采三拍读数（微任务后 / 双 rAF 后 / 180ms 后）：`|ΔscrollTop| ≥ 4px` 或折行数变化或行号变化（删换行合并）→ 记事件 `r7-5-jump` 到 `renderer.log` 与 `main.log`；**不记全文**（只带光标前后 ≤32 字片段用于定位行）＋行号/列/行高/折行数/块类型/光标行与可见首末行/scrollTop/scrollHeight/clientHeight/光标视口位置/Δ 三拍；平时零日志、不挡编辑。日志位置：`%APPDATA%\HEHYMD\logs\main.log`（mac `~/Library/Application Support/HEHYMD/logs`）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.1.3-acceptance.md`（H-1 诊断复现/H-2 回归）。
> 发布：Release id `506337748`、tag `v2.1.3`；**run 82 `53118064862`（`rewrite` @ `bf804a9`）全绿**：Windows exe **8,449,452 B** `58e1364e…7372`；macOS dmg **11,116,717 B** `bc7ab22f…aba2`；macOS zip **10,404,160 B** `976a8002…b18e`；test-docs **2,537 B** `f2befeef…77d4`。

### 变更

- **诊断探针**：`apps/desktop/src/editor/scroll-jump-probe.ts`（`scrollJumpProbeExtension` 挂 `MarkdownEditor` 的 `extensionsOf`；`view.dom` keydown capture 采 before，微任务/双 rAF/180ms 采 after；`reportRendererDiagnostic` + `host.diag.reportMain` 双落盘；事件 `r7-5-jump`，`message` 紧凑 JSON，`extra` 6 键）；单测 `scroll-jump-probe.test.ts`（跳则记、不跳不记）。
- **回归**：2.1.2 表格内选区字体、2.1.1 字体下拉/正文选区字体/双栏宽度与拖拽、护眼、mac 风格与 2.1.2 一致。
- **预检**：`release-notes.test` 16 passed（当前条无历史版本号/条目子串）；全量 vitest 305 文件/4112 条通过；`pnpm typecheck` / `pnpm build:web` 绿。

## 2.1.2（2027-01-01）

> 2.1.2 = 2.1.1 + **F-2 残留修复**（锋哥 2027-01-01 回填：表格外可以、表格内不行）：表格格内编辑面选中文字 → 设置「正文字体」/右键「格式 → 字体」只作用于格内选中文字（textarea 包 `<span style="font-family: '…'">`，Enter/点格外收尾写回格，其余格/正文/整篇设置不变）；表格档右键「格式 → 字体」也可用；格内无选区时改字体走整篇。认包以 SHA-256 为准；真机回填见 `tests/manual/2.1.2-acceptance.md`（G-1/G-2）。
> 真机回填（2027-01-01）：**G-1 对、G-2 对**（2.1.2 最终版；源码里选区字体为行内 HTML `<span style="font-family: '…'">`，设计如此）。
> 发布：Release id `506094992`、tag `v2.1.2`；**run 81 `53079816017`（`rewrite` @ `601d61e`）全绿**：Windows exe **8,448,407 B** `45c2161f…73f2`；macOS dmg **11,117,598 B** `ef31d6a3…96ea`；macOS zip **10,403,140 B** `a73833e7…2634`；test-docs **2,113 B** `4b6d0fce…ce5a`（`2.1.2-acceptance.md`+`使用说明.txt`）。

### 变更

- **表格格内选区字体**：`inline-format.ts` 加 `applyFontFamilyToCell`（复用正文 `applyFontFamilyInText` + 落笔 `commitInlineResultToCell`；无选区不落笔）；`table-edit.ts` 加 `applyFontFamilyForActiveCell`；`context-menu.ts` 的表格档与格内档「格式」子菜单都挂「字体」（`applyFontToTable`：编辑面活着改 textarea；渲染态进命中格编辑面整格选中再包；「自定义…」同路）；`App.tsx` `applyFontChange` 先问 `applyFontFamilyForActiveCell` → 改了格内文字回执（保留格内选区、不抢焦点），否则正文选区，再否则整篇设置。
  - **设置面板软 keep**：格内编辑态下点「设置」钮/设置面板控件不写回退态（`CELL_EDIT_SOFT_KEEP_ATTR`；不拦默认行为，select/input 可正常获焦开下拉；`refocus` 不抢设置面板焦点；`flushOnFocusOut` 放行）；点面板外/正文照旧写回收尾；命令栏格式面板仍是硬 keep。
- **测试**：`format-font.test`（格内包/换/清/无选区）、`context-menu.test`（表格档/格内档挂字体 + 快照）、`App.font-cell.test.tsx`（设置面板格内选区只改 textarea、doc/整篇设置不变；无选区整篇）、e2e `r7-6-font-select`（真点格→选中→改字体→Enter 写回）。
- **回归**：字体下拉、正文选区字体、双栏宽度与拖拽、护眼模式、macOS 风格外观与 2.1.0/2.1.1 一致。
- **预检**：`release-notes.test` 16 passed（当前条无历史版本号/条目子串）；全量 vitest 304 文件/4109 条通过；`pnpm typecheck` / `pnpm build:web` 绿。

## 2.1.1（2026-12-31）

> 2.1.1 = 2.1.0 + **2.1.0 真机 E-2 / E-4 反馈修复**（锋哥 2026-12-31 回填）：① 字体下拉改 `<select>`（预设 + 自定义…）——修「设置一个字体后再次打开下拉只显示当前项、无法选别的」；② 选中文字后改「正文字体」只作用于选中文字（行内 `<span style="font-family: '…'">`，无选区时整篇生效）；右键「格式 → 字体」预设/自定义… 同入口；③ 双栏宽度：左右按「侧栏之外的剩余宽度」平分（默认 50/50），中间分隔条可拖（双击回平分、方向键微调），隐藏/显示左侧边栏时两栏自动联动；④ 回归 2.1.0 护眼/mac 风格。认包以 SHA-256 为准；真机回填见 `tests/manual/2.1.1-acceptance.md`（F-1..F-4）。
> 发布：Release id `505391237`、tag `v2.1.1`（`v2.1.0` Release id `505078991` 保留）；**run 80 `52967989022`（`rewrite` @ `f32c3c4`）全绿**：Windows exe **8,443,320 B** `1e7d25cf…377a`；macOS dmg **11,118,406 B** `9dc95b81…2988`；macOS zip **10,403,696 B** `6e099865…da3d`；test-docs **2,609 B** `7569d054…c1b4`（`2.1.1-acceptance.md`+`使用说明.txt`）。

### 变更

- **字体下拉（E-2 ②）**：设置面板「正文字体 / 代码字体」由 `<input list=datalist>` 改为 `<select>`（默认 + 预设 + 「自定义…」）；选「自定义…」出现输入框（`font-family-custom` / `code-font-family-custom`），输入即生效；预设可选到别的字体，不再只显示当前项。
- **选区字体（E-2 ①）**：Markdown 无字体语法，走行内 HTML（与 `<u>` 同路线）：
  - 设置面板改「正文字体」时：正文有非空选区 → 只给选区包/换/清 `<span style="font-family: '…'">…</span>`（不改整篇设置，状态栏回执）；无选区 → 改全局 `--md-font-family`（整篇生效）；代码字体始终全局。
  - 右键「格式」子菜单末尾新增「字体」子菜单：默认（清除选中字体）/ 微软雅黑 / 宋体 / 黑体 / 楷体 / 等线 / 苹方 / 宋体-简 / 黑体-简 / 自定义…（弹 `FontPromptDialog` 输入字族名）；换字体＝替换不叠层；表格档不挂该子菜单。
  - 净化器 `ALLOWED_STYLE_PROPS` 放 `font-family`（值仍过危险声明过滤）；编辑期 html widget 与导出共用 `editorSanitize()` → 导出 HTML 保留选区字体 span。
  - 嵌套子菜单：`MenuSubmenuSpec.items` 允许子菜单；`ContextMenu` 子菜单支持逐级展开；`MenuHost` 加可选 `promptFontFamily`。
- **双栏宽度（E-4 反馈）**：根因＝2.1.0 右栏 `flex: 1 1 50%` 按整窗 50% 取基宽，左栏只剩 50% 减侧栏 → 左小右大；且无分隔条。修：`.app__body` 与 `.app__split` 都 `flex-basis: 0`、`flex-grow` 由比例给（默认各 1＝平分「侧栏之外的剩余宽度」）；中间 `split-resizer`（6px 热区，pointer capture 拖动改比例 0.25–0.75；双击/Home 回 50/50；方向键 ±5%、Shift ±10%；`localStorage hehymd:split-ratio` 记住）；侧栏显隐时两栏按比例自动联动。
- **回归**：护眼模式、mac 风格、表格多行/逐字删除、mac 标签条、打印/PDF、标签重命名、右键菜单等与 2.1.0 一致。
- **预检**：`release-notes.test` 16 passed（当前条无历史版本号/条目子串；缺口条「文件监听 notify（轮询待定）」+「mac 未公证」与全部历史条不同字面）；全量 vitest 303 文件/4106 条通过；`pnpm typecheck` / `pnpm build:web` 绿；run 80 browser smoke 431 + heavy 39 + rust/frontend/出包全绿。
- **双栏宽度实测修正**（run 79 诊断读数）：卡片风 `.app__body` 的 padding（44/48/96）计入外宽，只靠 flex-grow 平分得到 555 对 460（差 95px）；改为按「侧栏之外剩余宽度」量出两栏精确像素宽（border-box）并按比例定宽；`splitRatio` 统一为左栏占比；侧栏显隐/窗口缩放重新量。

## 2.1.0（2026-12-31）

> 2.1.0 = 2.0.11 + **四个新功能**（锋哥 2026-12-31 确认全部按推荐）：① 护眼模式（暖纸配色，开关+持久化，导出仍按亮/暗）② 字体设置（正文字体 + 代码字体 + 字号，Windows/macOS 字体栈 + 自定义，即时生效、持久化、导出一致）③ macOS 风格外观（新增 `mac` 风格，mac 平台默认、Windows 可选，与平铺风/卡片风并存）④ 双栏对比（第一版：真双栏可编辑，右栏第二编辑器/文档 + 文档下拉切换 + 可选「同步滚动」按比例跟随，右栏标题头 × 退出）。另含：表格格内逐字删除修复（auto-grow 不再 height:auto 瞬塌）与正文逐字删除 e2e 护栏。Windows 为主验收；macOS 按锋哥指示假设通过。认包以 SHA-256 为准；真机回填见 `tests/manual/2.1.0-acceptance.md`。
> 发布：Release id `505078991`，tag `v2.1.0`；**首次出包 head `5555b9c`（run 76）后补双栏同步滚动/右栏切换，重出包 head `4c2e31e`（run 77 `52934006741` 全绿）；资产以 run 77 为准**：Windows exe **8,441,013 B** `9e2ef86e…b079`；macOS dmg **11,116,874 B** `5e48139c…0692`；macOS zip **10,403,476 B** `5195d05d…cd8`；test-docs **2,493 B** `f53e3195…0fd5`（raw zip，清单头填其四数）。

### 变更

- **护眼模式**：设置面板开关（`data-eye-care`）→ themes 暖纸配色（亮/暗各一套：暖米底 `#f6f0df`、暖暗 `#1f1c15`）；导出 HTML/PDF 仍按亮/暗（不把 PDF 发黄）；首帧 boot 带出、重启记住。
- **字体设置**：设置面板「正文字体 / 代码字体」（datalist 预设 + 自定义输入，CSS font-family 串）；写 `--md-font-family` / `--md-mono-font-family` 内联；Windows（Microsoft YaHei / SimSun / Consolas / Cascadia Code…）与 macOS（PingFang SC / Songti SC / SF Mono / Menlo…）；导出 HTML/PDF 同步（`ExportRequest.fonts`）。
- **macOS 风格外观**：`ShellStyle` 增 `'mac'`（`data-style=mac`；`SHELL_METRICS.mac` 44/40/24/32；themes `STYLE_TOKENS.mac` + 交叉色：浅灰侧栏、白内容面、细边、小圆角、系统蓝）；`defaultStyleFor(platform)`：mac→mac、win→outlook（Windows 默认仍是平铺风 outlook，逐值不变）；设置「外观」三选项（平铺风/卡片风/mac 风格）；Rust `ShellStyle::Mac` 镜像。
- **双栏对比（第一版）**：标签右键菜单「在右侧打开（双栏）」→ 右栏第二 `MarkdownEditor` + 右栏文档下拉选择器（`data-testid=split-doc-select`；切到左栏当前标签时两栏互换）+ 「同步滚动」勾选（按比例跟随，`data-testid=split-sync-scroll`）+ × 退出（`data-testid=split-close`）；左栏标签条过滤掉右栏标签；右栏标签被关自动退双栏；不做 diff 高亮/合并；右栏是单文档+下拉切换（不是完整多标签条）。
- **表格格内逐字删除修复**：`table-edit.ts` auto-grow input 路径不再 `height:auto` 瞬塌（只按 `scrollHeight > clientHeight` 增高；删除零 DOM 高度写）。
- **预检**：release notes 2.1.0 不含历史版本号/条目子串；`theme-audit.tokenColors` 只读主题 mode 段 + 默认 outlook 交叉段（不含护眼/mac 覆写段）；`SelfCheckPanel.test` 组数随护眼组更新为 7；Rust 测试期望补新字段。
- 其余同 2.0.11：标签重命名 A+B、打印/PDF A 路线、表格多行编辑、mac 标签条让位、右键格式/菜单、录入跳动、安装包图标、桌面快捷方式勾选。

## 2.0.11（2026-12-30）

> 2.0.11 = 2.0.9 + 三项修（2.0.10 未单独发版，其修复并入本版）：① macOS 标签条与窗口三按钮（红黄绿灯）重叠；② 表格内多行/折行文字进入编辑态被折叠隐藏；③ 表格格内编辑面逐字删除时跳动（2.0.10 引入的 auto-grow 删除收缩 → 改 input 只增不缩）。Windows 为主验收；macOS 按锋哥指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.11-acceptance.md`。

### 变更

- **macOS 标签条与红黄绿灯重叠**：Tauri mac 不渲染 `.app__bar`（标题行），标签条从 x=0 起排压到 hiddenInset 灯组上；Tauri mac 给 `.tabs` 加 `tabs--mac-tauri` 左内衬 80px（与 m1-306 `.app__bar` 灯组位同源），标签让到灯组右边、左侧空区仍可拖窗；Windows/浏览器不命中。
- **表格多行编辑折叠隐藏**：编辑面 textarea 原 `height:100%` 在 td 高度 auto 下塌成单行（rows=1 + overflow hidden）→ 改随内容自适应高度（auto-grow，挂载/输入/Shift+Enter 重算）；Windows 与 macOS 都修。
- **逐字删除跳动（表格格内）**：auto-grow 删除时逐字收缩高度 → 行高/表格高度变 → CM6 锚点补偿逐字把 scrollTop 往上带；改为 input 路径只增不缩，进入编辑/重进仍按内容重算。
- **预检**：release notes 2.0.11 条去掉「2.0.10」版本号字面；`runEditorCommand` 格内编辑+非行内命令补回焦格内编辑面。
- 其余同 2.0.9。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `e86d2bc7c653b59569c5a726954a1891f73f7f3a`**（`rewrite`；run `52722317032`；Release `v2.0.11` id `503814941`）。
- **Windows**：`Feiye-2.0.11-setup-x64.exe`／**8,447,750 B**／SHA-256 `06e427766de5ada6f09cee2eddd5d3d29edd0cfee5c881165c21f371a32f82c6`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.11-aarch64.dmg`／**11,115,026 B**／SHA-256 `80b6f4bc71e4448c2842d379e6022551defdba7c5bcb447b019542b2c352e5aa`；zip `Feiye-2.0.11-aarch64-app.zip`／**10,402,344 B**／SHA-256 `f2213d77ba6a83a888f051f21532543016adb594982b56ba82493bbf7e9618c3`；ad-hoc 签名、未公证。
- **test-docs**：`2.0.11-test-docs.zip`／**2,201 B**／SHA-256 `e166fd783d36663f04d0b7d5990a4ab1d944cac349bdfdb3c05f71540203eaf9`；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片（置灰）；notify（轮询未做）；Windows 未签名；mac 未公证；DOCX/WiX 不判；打印/PDF 直存 `.pdf`（B 路线）未做；**正文逐字删除跳动（R7-5）待真机复验**（Chromium 腿 431 passed 复现不出，疑 WebView2 差异）。

## 2.0.9（2026-12-30，最终版）

> 2.0.9 = 2.0.8 + **T-4b 修**（PDF 中本地图/远程图不显示）；Windows 为主验收；macOS 按锋哥指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.9-acceptance.md`。

### 变更

- **T-4b PDF 图片不显示**：附件 `远程图.md.pdf` 实测 `/Subtype /Image = 0`（不是图裂，是图片没加载）。根因：导出 HTML 的 `<img>` 带 `loading="lazy"`，2.0.8 打印用隐藏 iframe 原在视口外（`left:-10000px`）→ 懒加载永不触发 → 打印时 0 图。**修**：iframe 改视口内透明层（`left:0; top:0; opacity:0; pointer-events:none; z-index:-1`）；`load` 后全部图片改 `loading="eager"`，等图片加载（3s 兜底）+ 字体就绪（4s 兜底）再 `window.print()`；本地图与远程图进 PDF。
- 其余同 2.0.8：标签重命名 A+B、打印/PDF A 路线、右键格式只作用选中文字、菜单可滚不遮挡、录入跳动、安装包图标、桌面快捷方式勾选、表格下跳、自绘右键菜单。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `f704310cae970f18082dc00d6745623c0d5f556d`**（`rewrite`；run `52673845357`；Release `v2.0.9` id `503414280`）。
- **Windows**：`Feiye-2.0.9-setup-x64.exe`／**8,441,350 B**／SHA-256 `d3f6963eea640df99f6d80cef89d20a1e0721079ac39cd9736ef72b57f7bf22c`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.9-aarch64.dmg`／**11,114,779 B**／SHA-256 `5df63e09ed9473be46d86384f2aab0c0c7afd8c6f998c0fa9b0382702e15d49e`；zip `Feiye-2.0.9-aarch64-app.zip`／**10,403,304 B**／SHA-256 `d090baf4de7c7af3d29197dc44894605244739432db33a5269e3a102b5a5f3a6`；ad-hoc 签名、未公证。
- **test-docs**：`2.0.9-test-docs.zip`／**2,124 B**／SHA-256 `1ae63b4c93c9d18852e464c6a4d8501bcbb8279ca67d2d5c332c00444fca8405`；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片（置灰）；notify（轮询未做）；Windows 未签名；mac 未公证；DOCX/WiX 不判；打印/PDF 直存 `.pdf` 文件（B 路线）未做（A 路线经系统打印对话框另存 PDF）。

## 2.0.8（2026-12-30，最终版）

> 2.0.8 = 2.0.7 + **标签重命名（A+B）** + **打印/PDF（Tauri，A 路线：系统打印对话框）**；Windows 为主验收；macOS 按锋哥指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.8-acceptance.md`。

### 变更

- **标签重命名（A+B）**：双击标签名 / 标签聚焦 F2 / 右键标签「重命名」（小菜单含关闭，复用自绘 `ContextMenu`）→ 就地输入（初值=当前名、选中主干、扩展名保留）；Enter/失焦提交、Esc 取消；走 `workspace.rename`（与文件树同通道、七态文案一致）；成功标签+文件树同步、**tab id 不动**、状态栏「已重命名为「x.md」」；失败留输入框红框+状态栏报错；未保存新文档提示先保存、右键「重命名」置灰；进行中只读。
- **打印/PDF（Tauri，A 路线）**：Tauri 2.11 无 Electron `printToPDF` 等价 API；Tauri 版「导出 PDF…」（Ctrl+Shift+P）→ 隐藏 iframe 加载打印版 HTML（复用 `createHtmlExporter` print 管线）→ `window.print()` 系统打印对话框（可直接打印；Windows 选「Microsoft Print to PDF」、macOS 选「存储为 PDF」另存）；Electron 仍直存 `.pdf`；浏览器仍不提供；纯渲染层、零新依赖/零新命令（`host_files_export_pdf` 仍不注册）。
- 其余同 2.0.7。
- 测试：`App.tab-rename.test.tsx` 4 条 + `createPrintPdfSink` 3 条；相关 5 文件 62 passed、release-notes 15 passed；typecheck 0；build:web 绿。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `bc97cec4c3d71cb3a06ad4af6bd0bb2cdcae4cac`**（`rewrite`；run `52665173481`；Release `v2.0.8` id `503360287`）。
- **Windows**：`Feiye-2.0.8-setup-x64.exe`／**8,441,064 B**／SHA-256 `cd79c80ec31a9b08fb689efae96588ec90f9e3b1f640aa379c22ee1d937b25bd`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.8-aarch64.dmg`／**11,115,434 B**／SHA-256 `93ba03db5604b5200b691e782913324e241933f07af818575425f8abf3064b20`；zip `Feiye-2.0.8-aarch64-app.zip`／**10,402,943 B**／SHA-256 `d2839c4d761801b168488bde7bd45c7a341a5b02bc2e34982630b0564e158f9b`；ad-hoc 签名、未公证。
- **test-docs**：`2.0.8-test-docs.zip`／**2,485 B**／SHA-256 `d53252dcef126921f607ee83908a385a7999254d8afddd8bc508f50be1801165`；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片（置灰）；notify（轮询未做）；Windows 未签名；mac 未公证；DOCX/WiX 不判；打印/PDF 直存 `.pdf` 文件（B 路线）未做（本版 A 路线经系统打印对话框另存 PDF）。

## 2.0.7（2026-12-29）

> 2.0.7 = 2.0.6 + 三项（纯文本录入跳动修、安装包图标、桌面快捷方式勾选）；Windows 为主验收；macOS 按锋哥指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.7-acceptance.md`。

### 变更

- **纯文本录入跳动**：回车/退格让内容跨过一屏时平台滚动条出现/消失占掉/释放正文宽度 → 全文重新折行跳几行。**修**：`.cm-scroller`/`.app__body` 钉 `scrollbar-gutter: stable`（右侧槽位常驻，宽度恒定）；m1-229 7.3 余量按 client 区量（排除槽位）；`both-edges` 会改窄窗重排几何（m1-97 徽标漂移）不用。
- **安装包图标**：`bundle.windows.nsis.installerIcon`/`uninstallerIcon` = `icons/icon.ico` → 安装包/安装器/卸载器显示「扉页」图标。
- **桌面快捷方式勾选**：`hooks.nsh` POSTINSTALL 第 8 条无条件 `CreateShortCut "$DESKTOP\扉页.lnk"`（旧口径总是建桌面入口）→ 删除；桌面入口只由模板完成页勾选（或静默/被动安装）创建；卸载段兜底删桌面 `扉页.lnk`。
- 其余同 2.0.6。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `8a0620deb47e4af5a0c9212ad73bd42f0d7d6338`**（`rewrite`；Windows 包 run 64 `52512456626`、macOS 包 run 65 `52515313003`，同 head；Release `v2.0.7` id `502339525`）。
- **Windows**：`Feiye-2.0.7-setup-x64.exe`／**8,439,368 B**／SHA-256 `c004875a1e31fa59c5c29dc0bff72e52ea1eb5e4f06d578daef7d9383e230553`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.7-aarch64.dmg`／**11,086,255 B**／SHA-256 `883c74be146abbfaef9721622bc25a7506d642d1c0450ea1b5e4dc72daf08c33`；zip `Feiye-2.0.7-aarch64-app.zip`／**10,399,176 B**／SHA-256 `07ecc7ca03c3bbb79aff30a8a075abd0b8c8aefa52267f0f9d8bfeac65cc66d3`；ad-hoc 签名、未公证。
- **test-docs**：`2.0.7-test-docs.zip`／**2,639 B**／SHA-256 `2666f2e1585ed4306f3534986618219fdd85db3fcf261173a9aaa9c7840c1266`；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片（置灰）；打印/PDF（待做）；notify（轮询未做）；Windows 未签名；mac 未公证；DOCX/WiX 不判。

## 2.0.6（2026-12-29）

> 2.0.6 = 2.0.5 + 两修（右键「格式」只作用选中文字；菜单可滚不遮挡）；Windows 为主验收；macOS 按锋哥指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.6-acceptance.md`。

### 变更

- **右键「格式」整格误伤（I-1/I-3/I-4）**：自绘菜单根没带 `data-cell-edit-keep`（命令栏格式面板有）→ 点菜单按钮瞬间 `tableCellEditGuard` 把格编辑态写回退出 → 执行时重新进入 + `select()` 全选 → 整格格式。**修**：菜单根/子菜单带 `data-cell-edit-keep="1"` → 编辑面活着、选区保留 → 只格式化选中文字（与操作栏同路）。
- **文档底部菜单无法滚动/遮挡（锋哥截图）**：根菜单 `overflow: visible` 不可滚 → 撑出视口、二级贴底被切。**修**：根菜单 `max-height + overflow-y: auto`；子菜单改 `position: fixed` 按锚点矩形定位（贴右翻左、贴底下收、限高可滚；不受根 overflow 裁切）。
- **I-4 上标显示源码**：`^…^` 不允许含空格（解析规则）——整格误伤修掉后只包选中文字，与操作栏一致。
- 其余同 2.0.5。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `70d0ae0f123d802269a8032c69b668bccec91b05`**（`rewrite`；run `52480490846`；Release `v2.0.6` id `502161605`）。
- **Windows**：`Feiye-2.0.6-setup-x64.exe`／**8,450,791 B**／SHA-256 `f5b7b87122a4da3a13385aa6bd528af1bde5da10c3bb1bcf286a6f27eec0637d`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.6-aarch64.dmg`／**11,083,564 B**／SHA-256 `8a241eb13a93a84c9d29ff0ea892a38e1183e1b092f1060aae34d1b790f5b7c0`；zip `Feiye-2.0.6-aarch64-app.zip`／**10,399,081 B**／SHA-256 `44bb7c60de8d608a00e5eb74fcd18b3a4355c1f801d4a5bcdee1a2e81e950dcd`；ad-hoc 签名、未公证。
- **test-docs**：`2.0.6-test-docs.zip`／**2,049 B**／SHA-256 `638eb3681b863bd6f91e52161606c664e8d3f54b29c6a359586b8cb362065220`；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片（置灰）；打印/PDF（待做）；notify（轮询待做）；Windows 未签名；mac 未公证；DOCX/WiX 不判。

## 2.0.5（2026-12-29）

> 2.0.5 = 2.0.4 + H-2/H-3 修（表格右键「格式」两处错位）；Windows 为主验收；macOS 按锋哥指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.5-acceptance.md`。

### 变更

- **H-2「加到下一行单元格」**：表格档自动进入格内编辑时 `hit.row` 是源码行（含分隔行），被当成 `enterTableCellEdit` 的渲染行（表头 0、体部从 1 起）→ 进错行。**修**：源码行→渲染行换算（0→0，其余 −1）。
- **H-3「正文上标显示 markdown 源码/改到格子」**：`executeMenuItem` 无条件优先路由 `activeCellEditor`；格编辑面开着时正文右键「上标」打到残留格编辑面。**修**：只有右键命中表格档（格内档/表格档）才路由格编辑面；命中正文走正文命令。
- **H-2 部分文字**：格内档走 `applyInlineFormatToCell` 对格内选区加粗，不再整格/下一行。
- 其余同 2.0.4（右键格式 11 条 + 表格档格式 + C-2/3/4/5/6 + 表格下跳 + 自绘右键）。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `61c455816515350bbd7d5426e122a8c1c68b3369`**（`rewrite`；run `52461304629`；Release `v2.0.5` id `501992326`）。
- **Windows**：`Feiye-2.0.5-setup-x64.exe`／**8,451,881 B**／SHA-256 `83859a64b124855cb734070429b72d56d7b85118cb6ad747bed9c6abaed49ea3`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.5-aarch64.dmg`／**11,084,510 B**／SHA-256 `ef99e87be4f80fcbb111841ebcae6180e1754d1baa878c6b7bf5d716f6b1a908`；zip `Feiye-2.0.5-aarch64-app.zip`／**10,398,673 B**／SHA-256 `1155b3cf0769f24bfc03b5b80ec4bc6375b9374617e37d7d1858d95ab1029abc`；ad-hoc 签名、未公证。
- **test-docs**：`2.0.5-test-docs.zip`／**2,058 B**／SHA-256 `be64880f250662c582efb3a9f20988d3da48321b68b559078e60a938010fd87a`（`2.0.5-acceptance.md` 清单头已填产物四数 + `使用说明.txt`）；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片（`host_menu_copy_image` 仍 Err，置灰）；打印/PDF（待做）；notify 轮询；Windows 未签名；mac 未公证；DOCX/WiX 不判。

## 2.0.4（2026-12-29）

> 2.0.4 = 2.0.3 + G-2 修（表格内右键「格式」自动进格内编辑态并作用到格内文字）；Windows 为主验收；macOS 按锋哥指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.4-acceptance.md`。

### 变更

- **G-2 表格内右键格式不生效**：表格档（未进格内编辑）的格式命令走 `commandByName(...).run(view)`，渲染态表格是 widget、CM6 doc 选区不在格文本上 → 落空；Ctrl+B 在格内编辑面所以好用。**修**：`executeMenuItem` 对 `hit.tier==='table'` 且未进格内编辑的行内格式命令，先 `enterTableCellEdit` + `focusTableCellEditor` 自动进入该格编辑态，再用与格内档同一执行面 `applyInlineFormatToCell` 作用到格内文字。
- 更新说明两处措辞与 2.0.3 区分（e2e `about-release-render` 历史文案子串检查）：当前条不带版本前缀、已知缺口写「打印/PDF」（2.0.3 是「打印与 PDF」）。
- 其余同 2.0.3：右键格式 11 条 + 表格档格式子菜单、C-2/3/4 子菜单、C-5 焦点/撤销、C-6 剪贴板回落、表格下跳、Tauri 自绘右键菜单。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `2fa1e19fed5fb702baf6de82d9141e8d769d2181`**（`rewrite`；run `52442597162`；Release `v2.0.4` id `501856052`）。
- **Windows**：`Feiye-2.0.4-setup-x64.exe`／**8,450,252 B**／SHA-256 `6dfc46ee865c7a9a49e9f58524a6f38bdf1ae9aefeef49e4659ebd1ac489f9bb`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.4-aarch64.dmg`／**11,082,610 B**／SHA-256 `8a70d4973a36b64233df865a001d1d7d830067ba7bf76365935f04bd226e0d0a`；zip `Feiye-2.0.4-aarch64-app.zip`／**10,396,646 B**／SHA-256 `f63d0a5ab151fe22c43b4228e25527719ea3dee28a31191bcd7cbc47ef77fb12`；ad-hoc 签名、未公证。
- **test-docs**：`2.0.4-test-docs.zip`／**1,846 B**／SHA-256 `e74760bffaea56771cd59100f4b6008878e251946d06499dc0bc28c62012bd4a`（`2.0.4-acceptance.md` 清单头已填产物四数 + `使用说明.txt`）；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片（`host_menu_copy_image` 仍 Err，置灰）；打印/PDF（R1-4，下一版）；notify 轮询；Windows 未签名；mac 未公证；DOCX/WiX 不判。

## 2.0.3（2026-12-29）

> 2.0.3 = 2.0.2 + F-1 修（右键「格式」子菜单 11 条 + 表格档格式子菜单）；Windows 为主验收；macOS 按锋哥指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.3-acceptance.md`。

### 变更

- **F-1 右键格式子菜单**：`formatMenu` 补齐 11 条（加粗/斜体/删除线/行内代码/下划线/高亮/上标/下标/清除格式/选中当前格式文本/注释，对齐命令栏格式面板；旧版/2.0.2 只有 6 条缺 5 条）；**表格右键档**也带「格式」子菜单（表格手术九项保留在后）；格内编辑档 12 条行内命令不变（F-3）。
- e2e `context-menu.spec.ts` 期望同步（格式 11 条、表格档格式+手术）。
- 其余同 2.0.2：C-2/3/4 子菜单 overflow、C-5 焦点/撤销、C-6 剪贴板回落、表格下跳、Tauri 自绘右键菜单。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `b3d24353dcd3554d22ab3272267ea90426f5edde`**（`rewrite`；run `52414222207`；Release `v2.0.3` id `501661970`）。
- **Windows**：`Feiye-2.0.3-setup-x64.exe`／**8,449,302 B**／SHA-256 `fb4112afbbd76db833df15e1eace5166879c74eb0c3dd5a5b22c28d5d2669f61`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.3-aarch64.dmg`／**11,083,277 B**／SHA-256 `1b166a6fe62932d057acd781313d2405f839a4a214c367c8d0f5f76f53046653`；zip `Feiye-2.0.3-aarch64-app.zip`／**10,398,142 B**／SHA-256 `d182a92bda8a8055ea4f73c17ad5d087040d26fe7a1786997983b3b244580722`；ad-hoc 签名、未公证。
- **test-docs**：`2.0.3-test-docs.zip`／**2,018 B**／SHA-256 `6f3a29213258b9b6af0fc9b93a056426a2814c88e7b0e9ac02ded0c32dcda45e`（`2.0.3-acceptance.md` 清单头已填产物四数 + `使用说明.txt`）；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片（`host_menu_copy_image` 仍 Err，置灰）；打印/PDF（R1-4，下一版）；notify 轮询；Windows 未签名；mac 未公证；DOCX/WiX 不判。

## 2.0.2（2026-12-28）

> 2.0.2 = 2.0.1 + 四项修复（右键二级菜单、菜单焦点/撤销、剪贴板回落、表格下跳）；Windows 为主验收；macOS 按锋哥指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.2-acceptance.md`。

### 变更

- **右键二级菜单弹不出（C-2/C-3/C-4）**：`.context-menu` 父容器 `overflow-y: auto` 裁掉右侧 `left:100%` 的格式/段落/插入子菜单 → 改 `overflow: visible`；格式 11 条/段落 12 条/插入 7 条可弹出。
- **表格手术 Ctrl+Z 不能撤销（C-5）**：菜单点击后焦点留按钮、卸载后落 body → `contextMenuExtension` 执行完菜单项后焦点回编辑器（格内编辑面不抢 textarea 焦点）。
- **复制链接不生效（C-6）**：Windows 组策略禁 PowerShell（`写剪贴板失败：管理员用策略规则…os error 786`）→ `copyText` 回落 `navigator.clipboard.writeText`（用户手势 + localhost 安全上下文）；复制链接地址/复制为 Markdown/复制图片路径都走这条。
- **表格下跳（左键点最后一行必跳）**：`focusTableCellEditor` 的 `editor.select()` 在 WebView2 下可能滚动容器 → `select()` 后同步还 `scrollTop` 到点击前值（不碰 scrollLeft、不加 rAF；m1-259 ⑦ 零位移契约不变）。
- 其余同 2.0.1：Tauri 自绘右键菜单（格式/段落/插入、表格手术、链接/图片、复制为 MD/HTML、格内档）；Electron/浏览器不回归。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `2f5e8d704645bb7507d297d377e7e207b00d6fe3`**（`rewrite`；run `52248265360`；Release `v2.0.2` id `500543783`）。
- **Windows**：`Feiye-2.0.2-setup-x64.exe`／**8,453,999 B**／SHA-256 `dc4b6c29421caa70579a6a926f939f0fba9b5aec213958d88e3f574270e92906`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.2-aarch64.dmg`／**11,083,404 B**／SHA-256 `f187630a05751d583da88247dcf7c673cf2786c4418f538c6c0172a65424d929`；zip `Feiye-2.0.2-aarch64-app.zip`／**10,398,221 B**／SHA-256 `b29b90a3e2072385e683ebdb5920718263c8a921412e8ed9578743dc2cce68c8`；ad-hoc 签名、未公证。
- **test-docs**：`2.0.2-test-docs.zip`／**2,262 B**／SHA-256 `6f832d24552cebbc9d1cbb74f358e33888acefb7413c95e388d76aedeb2ba6fc`（`2.0.2-acceptance.md` 清单头已填产物四数 + `使用说明.txt`）；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片（`host_menu_copy_image` 仍 Err，置灰）；打印/PDF（R1-4，下一版）；notify 轮询；Windows 未签名；mac 未公证；DOCX/WiX 不判。

## 2.0.1（2026-12-28）

> 2.0.1 = 2.0.0 + **Tauri 渲染层自绘右键菜单**（R7-1，A 方案：复用 TS 版右键菜单模型；不改 52 命令/18 事件、不加依赖）。Windows 为主验收；macOS 按锋哥 2026-12-28 指示假设通过（如有问题另发）。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.1-acceptance.md`。

### 变更

- **右键菜单（R7-1，A 方案）**：Tauri 右键不再走 WebView 原生菜单 → 渲染层自绘菜单（`ContextMenu.tsx`），模型复用 `buildContextMenu`：撤销/重做/剪切/复制/粘贴/全选/复制为 Markdown/复制为 HTML；**格式 11 条**（加粗/斜体/删除线/行内代码/下划线/高亮/上标/下标/清除格式/选中当前格式文本/注释）；**段落 12 条**；**插入 7 条**；表格手术（插行/列、删行/列、对齐、删表）；链接/图片档；格内档 12 条行内命令。
- 交互：点项执行并关、禁用项不触发、Esc/点菜单外关、子菜单悬停/点击展开、fixed 定位右键点、菜单超长滚动。
- Electron 仍走原生 `Menu.popup`；浏览器仍原生右键菜单（不回归）。
- 已知缺口：**复制图片**（`host_menu_copy_image` 仍 Err，菜单项置灰）、**打印/PDF**（R1-4，下一版）、notify 轮询、Windows 未签名、mac 未公证。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `d812f308f143f4b616e262314ea2399f3e4934c1`**（`rewrite`；run `52215648106`；Release `v2.0.1` id `500304019`）。
- **Windows**：`Feiye-2.0.1-setup-x64.exe`／**8,451,208 B**／SHA-256 `401302eea495df6a93573189ececa133f601f7c062ff11b6bda68be29d318ef4`（未签名 → SmartScreen 更多信息→仍要运行）。
- **macOS**：dmg `Feiye-2.0.1-aarch64.dmg`／**11,083,741 B**／SHA-256 `42e2f541cfd06cb6f5c5f62784419243fa45c3a5a8107f28d7aef0d9fc46c9cc`；zip `Feiye-2.0.1-aarch64-app.zip`／**10,397,407 B**／SHA-256 `443bc9eb0209c7920d88ce0c4de9af9d0ed89b0b07daae3969b87179df5f1928`；ad-hoc 签名、未公证（首次右键打开/`xattr -dr com.apple.quarantine`）。
- **test-docs**：`2.0.1-test-docs.zip`／**2,811 B**／SHA-256 `3b368126d40a67eaa939421158c3e6b518f86648761340b9aa7f113bf90ff3f9`（`2.0.1-acceptance.md` 清单头已填产物四数 + `使用说明.txt`）；`DIST-IDENTITY.json` / `DIST-IDENTITY-macos.json`；`r4-samples.zip`；`SHA256SUMS.txt`。

### 已知与边界

- 复制图片到剪贴板：`host_menu_copy_image` 仍 Err → 菜单项置灰（不假装成功）；打印/PDF：`host_files_export_pdf` 未注册（R1-4 下一版）；notify 轮询；Windows 未签名；mac 未公证；DOCX/WiX 不判。
- 2.0.1 候选池/后续：`docs/parity/2.0.1-candidates.md`；复盘：`docs/retro/2.0.0-retro.md`。

## 2.0.0（2026-12-28）

> 2.0.0 正式版 = Tauri 2 + Rust 重构（`feiye-rs`）；功能面对齐 1.12.2，安装/升级/数据迁移按旧口径；**Windows 主验收 R1..R10 全对；macOS 抽样 M-1..M-4 全对（2026-12-28 锋哥回填；含 dmg 安装启动/状态栏/标签条拖动/系统菜单栏/导出/宽表/双击 .md 冷热 open-file）；其余 mac E 组按 2026-12-28 指示假设通过（不逐格回填；如有问题另发）**。认包以 SHA-256 为准；真机回填见 `tests/manual/2.0.0-acceptance.md`。

### 变更

- **技术栈重构**：Electron → **Tauri 2 + Rust**（`fye-md-core`/`fye-export`/`fye-host`/`fye-ipc`/`fye-app` + 保留 React/TS/CM6 编辑器/UI）；52 条 IPC 命令 51 条接线（`host_files_export_pdf` 归 R1-4 延后）；包体从旧 Electron ~120 MB（setup）/127 MB（mac zip）降到 **Windows setup 8.4 MB / macOS dmg 11.1 MB / zip 10.4 MB**。
- **Windows 安装器对齐旧 1.12.2**：默认安装目录 `%LOCALAPPDATA%\Programs\Feiye`（卸载旧版后不再被旧注册表带回 `...\扉页`）；卸载器 `uninstall-HEHYMD.exe`；Uninstall 注册键 `HKCU\...\Uninstall\HEHYMD`；卸载确认页「删除应用数据」勾选后删 `%APPDATA%\HEHYMD` + `%LOCALAPPDATA%\HEHYMD`，不勾选保留；开始菜单「卸载 扉页」；旧名 `HEHYMD.exe`/旧快捷方式清理；1.12.2 覆盖升级沿用原目录。
- **macOS 安装包**：dmg + zip 双发（r4 起每次打包同发 Windows + macOS）；ad-hoc 签名（未公证；首次右键打开或 `xattr -dr com.apple.quarantine`）；系统菜单栏 + 原设计（无命令栏/应用名 Feiye）；标签条空区可拖窗；双击 `.md` open-file（冷/热，r10）。
- **编辑/导出/搜索/监听/图片**：导出 HTML 本地相对图内联（`md-asset://` + CORS）与远程图代取；本地图编辑期/拖图；表格格内编辑打字不跳、Ctrl+S 纵向不跳、宽表横向不跳最左；跨文件搜索/外部改动轮询监听/工作区/附件/剪贴板图片；关窗确认、崩溃恢复、设置/最近。
- **界面**：状态栏首段「扉页」（不再显示 Tauri/Electron）；应用菜单入口 Windows 为工具栏最右「⋯ 菜单」、mac 走系统菜单栏；命令面板 **Ctrl+Shift+P / Cmd+Shift+P**（Ctrl+K 仍是链接）；图标 B（圆角蓝底半开门扇+红把）；宽表/长表滚动保护。
- **数据与迁移**：`%APPDATA%\HEHYMD`（mac `~/Library/Application Support/HEHYMD`）沿用；旧 `md-studio` 目录一次性只读复制迁移；设置 v1/v2→v3 兼容；旧仓 1.12.x 只修 P0、数据两线共用可互切/回滚（见 [old-repo-1.12.x-maintenance.md](old-repo-1.12.x-maintenance.md)）。

### 包身份（本版出包笔）

- **打包 HEAD ＝ `c9b9d41f81be7ef4d84bdc133e6e27e7d58d0907`**（`rewrite`；run `52199087670`；Release `v2.0.0`）。
- **Windows 安装包（主交付）**：`Feiye-2.0.0-setup-x64.exe`／**8,449,873 B**／SHA-256 `0cbda8e8765b5f167767ba0fa8bb73cee28959867d8d63487f1271b2b5ea6e9b`／未签名（SmartScreen → 更多信息→仍要运行）。
- **macOS（Apple Silicon）**：dmg `Feiye-2.0.0-aarch64.dmg`／**11,083,533 B**／SHA-256 `0652adb92a6b8f7702037c1a315af9809a79e7318cf9bde4b0a46e022e45e0ba`；zip `Feiye-2.0.0-aarch64-app.zip`／**10,396,252 B**／SHA-256 `e63cd9b8c648208bb1547120c4a94277882f7f6990dbf166c37a40d79c4ccd93`／**ad-hoc 签名、未公证**（首次右键打开/`xattr -dr com.apple.quarantine`）；最低 macOS 13。
- **test-docs**：`2.0.0-test-docs.zip`／**5,355 B**／SHA-256 `41d254a41c88238bf354330e4ac15a29167e61c6a90ab3ecd3d6bdb13a97b691`／2 条目（`2.0.0-acceptance.md`（清单头已填本版产物四数）+ `使用说明.txt`；清单头 HEAD 取发布提交 c9b9d41，包内构建 HEAD 记 `dadff33`（本地发布提交，与 c9b9d41 同树））；`DIST-IDENTITY.json`（Win）/ `DIST-IDENTITY-macos.json`（mac）；`r4-samples.zip`；`SHA256SUMS.txt`。
- **四数**：Windows setup `8,449,873` / `0cbda8e8765b5f167767ba0fa8bb73cee28959867d8d63487f1271b2b5ea6e9b` / 1 / `c9b9d41f81be7ef4d84bdc133e6e27e7d58d0907`；mac dmg/zip 四数见 `DIST-IDENTITY-macos.json`。

### 安装与首次打开

- Windows：直接覆盖 r10/beta.2 或旧 1.12.2（见 `tests/manual/2.0.0-acceptance.md` R1/R2）；SmartScreen 提示属预期（未签名）。
- macOS：首次打开见 [macos-first-run.md](macos-first-run.md)；未公证。
- 升级前请完全退出「扉页」；数据在 `%APPDATA%\HEHYMD`（删数据勾选才会删）。

### 已知与边界（不判/延后）

- **打印/PDF**：`host_files_export_pdf` 未注册、`exportPdf=null`（R1-4 未落，**延后 2.0.1**，见 `docs/parity/2.0.1-candidates.md`）；DOCX 旧 1.12.2 无 → 不判。
- **右键菜单弹层/复制为图片**：`host_menu_popup`/`host_menu_copy_image` 明确 Err，Tauri 右键走原生 WebView 菜单 → 不判/后续；**`notify` 文件监听**：当前轮询后端（100ms + 250ms 去抖 + 500ms 自写忽略）→ 不判/后续。
- **Windows 代码签名**：锋哥决定暂不做（未签名包，SmartScreen 提示属预期）；**macOS 公证**：未做（ad-hoc 签名）；**WiX**：按裁定 NSIS 为主，不判/延后。
- **R1-3/R1-6 探针**：系统菜单/快捷键、中文 IME/高 DPI 未单独收口（随真机回归抽样）→ 不判；mac 真机 E 组按锋哥 2026-12-28 指示假设通过（未逐格回填）。
- **已知缺口与 2.0.1 候选**：见 `docs/parity/2.0.1-candidates.md`；复盘见 `docs/retro/2.0.0-retro.md`；旧仓维护见 [old-repo-1.12.x-maintenance.md](old-repo-1.12.x-maintenance.md)。

## 1.12.0（2026-12-09）

### 变更

- **Windows 快捷键与 Typora 对齐**：`F8` 专注模式、`F9` 打字机模式、`Ctrl+Shift+L` 侧栏开关、`Ctrl+Shift+T` 亮暗主题直切、`Ctrl+\` 清除格式；原来的 `Ctrl+Shift+D` 与 `Ctrl+Shift+\` 自本版起不再响应。
- **三条格式命令的结构修复**：在列表／引用块里按标题，不再把前面的列表或引用符号顶掉；在加粗文字上按 `Ctrl+I` 得到粗斜体，不再把加粗吃掉；删除线里嵌下标（`~~H~2~O~~`）能正确显示。
- **macOS 外壳按系统规范重排**：标题下面那排命令全部收进原生菜单，「设置」进应用菜单并可用 `⌘,` 打开；窗口改用系统原生标题栏，文件名只在标题行出现一次，红黄绿灯回到标题行左侧。**Windows 观感本版没有任何变化。**

### 包身份（本版出包笔）

- **打包 HEAD ＝ 出包 HEAD `48b1ef3a6dd9f090805be92758250c59ca354b97`**（提交时刻北京时间 2026-12-09 14:57:25；出包后 HEAD 未动）。
- **Windows 安装包（主交付）**：`release/Feiye-1.12.0-setup-x64.exe`／**120,548,170 B**／SHA-256 `1f7a7a8d36ef2b34e4d1395396db2bb4c1cd70e65589fbb42ff8edcdd4a800d5`／PE FileVersion＝ProductVersion＝**1.12.0**（FIXED 1.12.0.0）／生成北京 2026-12-09 15:05:56（UTC+8；UTC 07:05:56Z）。
- **macOS（Apple Silicon）**：`release/Feiye-1.12.0-mac-arm64-app.zip`／**126,902,593 B**／SHA-256 `d1f9423821d5287f00c84c4ef5a9c8e5a8ac161456b36ebdd0d826ab38bbe64f`／**601 条目**（319 目录＋268 文件＋14 符号链接）／解压得 `Feiye.app`，最低 macOS 13；**ad-hoc 签名，未做 Apple 开发者签名、未公证**／生成北京 2026-12-09 15:15:47（UTC+8）。
- **test-docs**：`release/Feiye-1.12.0-test-docs.zip`／**7,635 B**／SHA-256 `f2652ce1df6eb4bd691443bdfb77ebfaa1b883557f128820ea3294816bd853c0`／**2 个文件条目**（`使用说明.txt` 3,670 B、`1.12.0-acceptance.md` 12,643 B；包内两份与仓库同件 `cmp` 一致）／生成北京 2026-12-09 15:11:48（UTC+8）。
- **包内身份**：asar **481 个文件**（＝构建产出 479＋`package.json`＋`resources/icon.ico`），asar SHA-256 `1a07e7fb1b91c0b631485b61df0c7da38a1748aee7265003b9627b7544c86509`；Windows 包内 asar 与 mac 包内 asar 逐字节相同（同值）。包内 `package.json` version＝**1.12.0**，包内可见本版独有条目：`hiddenInset`（主进程 1 处）、`⌘,`／`Cmd+,`（渲染层 2 处）、`1.12.0`（渲染层关于页 4 处）。

### 安装与首次打开

- Windows：双击 setup，按向导装完即可；覆盖升级前请先完全退出「扉页」，安装器检测到旧进程在跑会中止并提示。
- macOS：本版是未签名包，首次打开会被系统拦下，正规路径见 [macos-first-run.md](macos-first-run.md)。

### 已知与边界

- 本版产物在容器内出包并做静态自证（构建比对、包内字串、asar 数与 PE 版本、安装器静态审）；Windows 装／开／卸与 macOS 首次打开需在真机按 `1.12.0-acceptance.md` 五格逐格确认，未验格按「未验」记，不代填。
- `release/` 本版动作：保留 setup 两版（`Feiye-1.10.1-setup-x64.exe`、`Feiye-1.12.0-setup-x64.exe`）与同集 test-docs；`Feiye-1.10.0-setup-x64.exe`／`Feiye-1.10.0-test-docs.zip` 已清。mac 包 `Feiye-1.10.2`／`1.11.0`／`1.12.0` 三件均在，1.11.0 件出包后复核 sha 未变。

## 1.2.0（2026-11-29）

### 包身份（本版出包笔）

- **打包 HEAD `90c3915f96ae5700c1f2461739d65e546d4ecda2`**（提交时刻北京时间 2026-11-28；出包后 HEAD 未动）。
- **setup 主交付**：`release/HEHYMD-1.2.0-setup-x64.exe`／**120,435,908 B**／SHA-256 `2a5a31b202827111d61b66b3b416f5085d665acdf8ce5c22a6c6dd66e6128a7f`／生成北京 2026-11-29 00:25:27（UTC+8；UTC 16:25:27Z）。
- **test-docs**：`release/HEHYMD-1.2.0-test-docs.zip`／**13,655 B**／SHA-256 `211a7c5a2588f39ffa952bdd3699b8bb0b04c6b117d9718b2a7587813e66e231`／生成北京 2026-11-29 00:20:28（UTC+8）／**8 个文件条目**（`1.2.0-checklist.md` 14,082 B、`使用说明.txt` 2,565 B、`fixtures-1.2.0/` 六件）。
- **包内身份**：PE FileVersion＝ProductVersion＝**1.2.0.0**；asar 文件数 **481**（＝out 479＋2：`package.json`、`DIST-IDENTITY.json`）；asar 内 node_modules 叶子 **0**。
- **包内清单**＝`tests/manual/1.2.0-checklist.md` 同件（`ab48a3f2…789f`／14,082 B／143 行，`cmp` EXIT=0）。

### 门禁读数（本版）

- `BUILD_EXIT=0`；启动插桩门 `STARTUP_LOG_CHECK=PASS segments=5 max=20`；`SETUP_EXIT=0`；复核臂 `PAYLOAD_VS_TREE=MATCH`／`PAYLOAD_DIFF_COUNT=0`／`PAYLOAD_FILES=75`／`SETUP_PAYLOAD_GATE=OK`。

### 已知与边界

- **发前自走＝B 路（容器不可执行，不是通过）**——容器 Linux 跑不了 Windows exe，装／开／版本号／关／卸五项须真机补；静态替代＝MZ 头＋PE 版本＋asar 481＝out 479＋2＋插桩门 PASS＋PAYLOAD_VS_TREE。

### 真机验收（2026-11-29，append-only）

- 锋哥按 `tests/manual/1.2.0-checklist.md` 在真机逐格回填，表前原话「1.2.0 验证完毕：全部OK」（北京 2026-11-29 08:33，UTC 2026-11-29T00:33Z）。
- 4 行结果＝3 格「对」（格 1 文内锚点／格 2 跨文档带锚点／格 4 Ctrl+P）＋1 格「本格不判」（格 3 后台标签，容器侧已过），零红。
- 回填表入库 `tests/manual/1.2.0-acceptance.md`。
- `release/win-unpacked/` 已由 Chief 清出（北京 2026-11-29 08:34），`release/` 剩 1.1.0＋1.2.0 正版四件与三个 fixtures 目录（约 264 MiB）；本版两件读数不变。

> 本节由 Architect 按 Chief 2026-11-29 令代记（本文件写区归 Packager；代写：Architect／维护：Packager）。

### release/ 保留与清理（本版动作）

- 保留 **1.1.0＋1.2.0 两版**，清掉 **5 批 10 件**（0.31.0／0.32.0／0.32.1／1.0.0／1.0.1）；`release/win-unpacked/` 按 §12 留到交付确认之后。

> 本节由 Architect 按 Chief 2026-11-28 #W141 令代记（本文件写区归 Packager；代写：Architect／维护：Packager）。

## 1.1.0（2026-11-28）

本版四条变更与关于页「更新内容」逐字一致。

### 变更（用户可见四条）

1. 设置里的「正文字号」现在真的会把正文放大缩小，正文那一列跟着变宽变窄，每行仍约 40 个字
2. 文件树里多了一个刷新按钮，在资源管理器里新建、改名或删掉文件后点一下，树上立刻同步，展开状态和选中项都不丢
3. 菜单和设置面板更好点了，按钮与每行都高一点、松一点；窗口拉到最矮时设置面板也能滚到底，底部几行看得全、点得着
4. 安装包里现在带着这一版构建的身份信息，能从包里反读出打包时的代码状态，包与代码对不上就不会发出来

## 1.0.0（2026-11-27）

本版是 **1.0 正式版**：界面观感整体收口——透明效果下三处底色一致、工具栏图标统一、正文行高调到 1.8、「最近」标相对时间，装前拦主窗口。关于页就是下面六条，逐字为准确稿（源 `docs/design/1.0.0-release-notes.md`，Chief 2026-11-27 定稿）。

### 变更（用户可见六条）

1. 统一透明效果下标签条、侧栏、命令栏的底色，三处深浅一致
2. 给工具栏图标统一成 1.6 设计的观感，导出 HTML 与导出 PDF 各用一颗，视图按钮加了下拉箭头
3. 把正文行高调到 1.8，行间更宽松
4. 在侧栏「最近」一栏，文件行尾标出「12 分钟前」「2 天前」这样的相对时间
5. 让横栏的深浅分成两层，标题行更深
6. 安装前先看主窗口是不是还开着，开着就先拦下，不覆盖正在用的文件

### 包身份

- 产物：`HEHYMD-1.0.0-setup-x64.exe`，**120,449,437 B**，PE `1.0.0.0`（FileVersion／ProductVersion 字符串 `1.0.0`）。
- SHA-256：`b48e056b2fa327b896fbb4fd49eb0bc49fee501163fe8f45fd28498efa6efc2c`。
- 日期：2026-11-27。

## 0.31.0（2026-11-26）

本版是**安装器加固包**：产品面只有关于页「更新内容」的三行文字，用户能感觉到的三处变化都在装／卸环节。关于页就是对下面三条，逐字为准确稿（源 `docs/design/0.31.0-release-notes.md`，Chief **2026-11-26T03:14Z** 定稿；落地 `97efeed`，三组键逐字＝定稿）。

### 变更（用户可见三条）

1. 安装前先看主窗口是不是还开着，开着就先把你拦下，不会边装边覆盖正在用的文件
2. 卸载时只清掉自己装进去的文件，目录里别的东西原样留着
3. 卸载后把 .md 的文件类型登记还回装之前的样子，不给系统留下被改过的值

**对应票（内部对照，不进关于页）**：第 1 条＝**M1-205**（覆盖安装前探测旧版是否在运行；判定口＝NSIS 内建 `FindWindow` 一次调用，查类名 `Chrome_WidgetWin_1`、窗口标题全等于 `HEHYMD`，命中即中止并提示先完全关闭 HEHYMD 主窗口再重跑；零循环、零 `System::Call`、无「确认不了」分支——0.31.0 前两刀（进程枚举／窗口遍历）都在真机上卡在循环里，第三刀把循环整段删掉）；第 2 条＝**M1-206**（卸载段 `RMDir /r "$INSTDIR"` 加路径守卫——目录里没有 `HEHYMD.exe`、或 `$INSTDIR` 为空串／盘根，一律跳过整目录删除，注册表与快捷方式照常清）；第 3 条＝**M1-207**（`.md` Content Type 条件写＋卸载还原——装前读现值：空则直接写不备份、已是 `text/markdown` 幂等不备份、别家值先备份再写；卸载在 ProgID 整键删除**之前**还原并删备份，无备份则删本票写的值）。

**版本号三处升 0.31.0**：根 `package.json` 与 `apps/desktop/package.json`（Host 一笔）；`tests/manual/使用说明.txt` 第 4 行安装包名与第 28 行版本行（QA 一笔，`HEHYMD-0.31.0-setup-x64.exe`／`版本 0.31.0`）。关于页 `release-notes.ts` 的 `'0.31.0'` 键按上三条逐字；0.30.0 那三条落进历史折叠区，**历史折叠钮现在是 4 组**（0.30.0／0.29.0／0.28.0／0.25.0，与 `release-notes.ts:26-27` JSDoc 同值）。

### 包身份（本版出包笔）

- 交付两件，均在 `release/`（不进库）：`HEHYMD-0.31.0-setup-x64.exe`、`HEHYMD-0.31.0-test-docs.zip`。
- **setup**：120,452,135 B／SHA-256 `3878739481933775956474a5bc8b46b606378958c239c9347ed9607701f1ab4e`／PE 固定块（`FEEF04BD`）FileVersion＝ProductVersion＝**0.31.0.0**／PE machine `4c 01`（i386）／makensis EXIT=0、0 warning（日志全文无 warning 行，`Total size: 120452135`、`CRC (0x77DA9918)`）／生成北京 2026-11-26 18:35（UTC 10:35:20）／由 `scripts/dist-win-nsis.mjs --keep-unpacked --electron-dist /tmp/electron-win45` 直接写入 `release/`（构建 10:30:01Z 起、pid 628822）／包内 **78 条目**（7-Zip 实列：74 payload＋`$PLUGINSDIR` 三件＋`uninstall-HEHYMD.exe`）／载荷 `release/win-unpacked/` 74 件／399,365,001 B、`resources/app.asar` 24,880,118 B／`c0004fe8…`／ASAR_FILES 480、asar 内 `package.json` version 0.31.0／所编 `.nsi` `909e05fc…`（14,417 B，最后一笔 `53fb30c`）。NSIS 把源文件 mtime 烤进包，同树两遍字节必不同，故字节数只与本件自比，不作复现判据。旧件读数（`a3efba34…`／120,409,154、`df74a195…`／120,396,004）全部作废。
- **test-docs**：5,116 B／SHA-256 `06b18efc2ee05b62a288300c800b673b0bd7f4d530b70ae7efb7f01cc135aa31`／md5 `0e87cd0fcf364e3daaf1fb4ec997fab2`／**1 条目**（`0.31.0-checklist.md` 12,082 B／208 行／SHA-256 `736560fb2b828cad26feb421d75348ddec2b8abf35250ac450c3e2395c379f64`＝入库件 `b1361cf` 的 blob `505690d`，解出与 `git show HEAD:tests/manual/0.31.0-checklist.md` `cmp` EXIT=0 逐字节相同）；条目 mtime 钉 UTC 2026-11-26 10:51:02（DOS 2 秒粒度原值，未舍）、条目模式位 0（未置 Unix 权限位）、flag `0x800`（UTF-8）／`unzip -t` EXIT=0／盘上定稿件 mtime UTC 11:03:46.751Z（北京 19:03:46）。**本版不带夹具**：0.31.0 清单各格要锋哥自己造素材（格 8 桌面放一个 `.md`、格 9 宽表正文里直接粘），清单正文对随包素材 0 处引用。同版另三件判废、未删、原样隔离在 `/tmp`：13,358 B／`3fc308f9…`（5 条目，夹带 `格1-文件关联.md`／`格4-IME组合.md`／`格5-PDF导出.md`／`格6-无障碍.md` 四份按 0.30.0 格号命名的夹具，与 0.31.0 清单格号全错位；`/tmp/quarantine-0.31.0-docs-wrong-13358/`）、5,361 B／`8a3b6eff…`（包内是旧 blob `0c30ee09…`；`/tmp/quarantine-0.31.0-docs-5361/`）、5,116 B／`06b18efc…` 早先一份副本（`/tmp/packager-testdocs-r3b/`）、4,954 B／`4ffc35fb…`（`/tmp/quarantine-0.31.0-docs-4954/`）——均不作交付。
- **打包 HEAD `7f7e54f9`**（2026-11-26T10:29:11Z；构建窗口 10:30:01–10:35:20Z）。相对界面与功能代码最后一笔 `97efeed`（2026-11-26T03:17:59Z），`97efeed..7f7e54f9` 的 `apps/**`／`packages/**`／`themes/**` **0 文件**；非文档面只有 `scripts/win-install/HEHYMD-setup.nsi`（本包所编脚本 `909e05fc…`，最后一笔 `53fb30c`，属本版安装器面）与 `scripts/win-install/assoc-wiring.test.mjs`，其余全在 `docs/**` 与 `tests/manual/**`。出包后自查：`git diff --name-only 7f7e54f9..HEAD` 只列 `docs/`、`design-lab/`、`tests/manual/` 下的 8 个文件，产品面 0 文件。
- 出包前三处版本一致 0.31.0 由出包脚本自检（机读行「版本三处一致：0.31.0」）；四数里字节与 SHA-256 由 Packager 拷贝后从 `release/` 路径独立复算、PE machine 与固定块版本块由 Packager 直接解 PE 复核，条目数（78）与载荷逐字节一致由 Chief 机核；两路逐位一致。

### 门禁读数（本版）

- 单元侧：`pnpm check`（起 `62fcc1c`、止 `4d94249`，两笔 doc-only、产品面 0 行）**EXIT=0，262 文件／3553 passed**，depcruise 两套与 workspace imports 全干净（Runner 持锁跑、Chief 采信）。耗时 67.38s 跨了两扇别人的窗（负载 48→52），**绿数与条数可信、耗时不可作性能基线**（Runner 自查主动报）。
- 安装器静态门（`scripts/win-install/` 目录口径，只含 `assoc-wiring.test.mjs`）：**1 文件／86 passed／EXIT=0**（Chief 自跑复算）。两文件口径（再加 `scripts/win-installer.test.mjs`）是 105 passed，本版没跑，不混写。
- makensis：终件出包日志 **EXIT=0／0 warning／`Total size: 120452135`**。`.nsi` 最后一笔 `53fb30c`（2026-11-26T09:19:28Z，探测改内建 `FindWindow` 一次调用），sha256 `909e05fc7e39d0bbdbfb1da5266d8a1b3948941992f31cd15d796521662f3c6f`／14,417 B；`git show HEAD:scripts/win-install/HEHYMD-setup.nsi | sha256sum` 与工作树同值，即打完包之后树里这份文件一字未变。旧读数 311,353 B 与「`.nsi` 自 02:41 未再变」作废——前者是旧 `.nsi` 的编译中间读数，与终件不是一回事。
- **全量 e2e（终版实跑，Runner 持锁跑完、Chief 采信）**：**360 passed／0 failed／0 skipped／0 flaky，EXIT=0**，耗时 6.3 分钟；起跑与收尾同一 HEAD `f17dd89`，`dist` 构建 sha `ce2f3cea…`，锁正常释放、4173／4183 两端口跑完为空。

### release/ 保留与清理（本版动作）

- 现留两版：0.31.0 两件＋0.30.0 两件（0.30.0：setup 120,495,083 B／SHA-256 `b3ab3bb2783deab439e6398cd86c81da4856596b1993733f3251c62ca8f9798f`、test-docs 20,641 B／SHA-256 `e72bc0dc85895813d8359661a85183b430b8e4ac5f8d36f8892add38083b49a2`）。
- 0.29.0 两件由 `dist:win:setup` 的「保留最近两版」语义**自动清掉**（非手删；删前读数：setup 120,400,704 B／SHA-256 `841d474c3b5becec35261139e8b51744dfcc37446ff5d9b4a649df03b5e1388a`、test-docs 85,341 B／SHA-256 `2a52c67e6e2e4e4f1f3fbf35db0094a4491823aae868d80fbab123b0ea15ae5d`）。

### 本版不包含

- 安装器坑 **B**（升级覆盖残留旧文件）不做，留 1.1；**M1-208**（文内锚点跳转）与 **M1-210**（宽表导出 PDF 右缘硬裁）不进本版——范围与理由见 `docs/spec/0.31.0-candidates.md`（锋哥 2026-11-26 08:28 北京原话「都按推荐」，A／C／D 收进本版）。

### 出包笔追加（2026-11-26 CST，append-only，不改上文历次字面）

- **第一刀 setup 作废（原因＝装不上）**：`release/HEHYMD-0.31.0-setup-x64.exe` 120,436,126 B／SHA-256 `50983e4aff7b3808df28d6e5f3f44d937e73b1b0e71000fea7976b1468a1d21a`（四数见上文「包身份」节，原样留档不删）——锋哥真机停在安装页、进度 0、取消灰，同机同时刻 0.30.0 旧包能装完；根因＝装前进程枚举循环不终止。
- **第二刀 setup 作废（原因＝装前探测段失败中止）＋已隔离出 `release/`**：2026-11-26 08:14:18Z 生成，**120,404,419 B**／SHA-256 **`345c193df26578b5f31c7c7dbbdee709b0775bfbeef4a7173c51bbe3230a947c`**／PE 固定块 FileVersion＝ProductVersion＝**0.31.0.0**／包内 **78 条目**（74 payload＋4 个 setup 自带）／`resources/app.asar` 24,880,118 B／`c0004fe8c21c08b4e62e80b2d2af549aa99d3d35ccd255918ea72cfb4ba69a7d`／**ASAR_FILES 480**／所编 `.nsi` `fcf81bbb5f50670ec57d517806bea81d5983083ac841ef7e0c6b3a8c56fcd04c`（17,223 B，取自落库笔 `22df133`）。锋哥真机装到装前探测段失败中止，**判废**；该件已从 `release/` 移出至 `/tmp/quarantine-0.31.0/`（移动非删除、未改名、移后从新路径复算 SHA-256 同值），`release/` 内 0.31.0 已无 setup。
- **`release/HEHYMD-0.31.0-test-docs.zip` 删除（判废作废，重打覆盖）**：原 4,713 B／SHA-256 `aeb6e35b95525bbe0364052a19b4f566808689e350b4eb2508bcc62727f0e43d`（包内 `0.31.0-checklist.md` 11,518 B／`022b8eb9e09e4a07e79ceda3101996f082a51b87ea26e0cc522ee24bed878d9b`＝入库件 `15e4d32` 的 blob，200 行），于 **2026-11-26 08:24 至 08:46（CST）之间由 Packager 按 Chief 令删除**（`readlink -f` 核路径后 `rm`，删前四数已报台账；Chief 当日群内认此笔）。该件内容本是第一刀废读数，据此作废，下一刀按 QA 落库定稿清单重打并覆盖。
- **`release/` 现状（2026-11-26 16:46 CST）**：只有 0.30.0 两件（setup 120,495,083 B／`b3ab3bb2783deab439e6398cd86c81da4856596b1993733f3251c62ca8f9798f`、test-docs 20,641 B／`e72bc0dc85895813d8359661a85183b430b8e4ac5f8d36f8892add38083b49a2`）＋三套 fixtures＋`win-unpacked/`；0.31.0 两件均不在。新 setup 待放行后，由 Host 在 `/tmp` 实编件按给定 SHA-256 复算一致再 `cp -n` 拷入。

### 真机验收与基线翻转（2026-11-27 CST，append-only）

**真机验收通过**：锋哥按 `tests/manual/0.31.0-checklist.md` 在真机逐格回填，表前一句「0.31.0 测试完毕，回填表如下」（北京 2026-11-27 00:39，UTC 2026-11-26T16:39Z）。14 行结果＝**10 格「对」／4 格「本格不判」，零红**（无「不对」「没看到」）；「你看到什么」列 **14 行全空，用户该列未填**。逐格照录（对应票号照锋哥表原样搬）：

| 格 | 验什么 | 对应票号 · 验收条号 | 结果 |
|---|---|---|---|
| 1 | 文件名、版本和大小对得上 | —（包身份） | 对 |
| 2 | 装前旧版是 0.30.0 | —（装前记录） | 本格不判 |
| 3 | 新版开着时被拦住、关于里还是 0.31.0 | M1-205 · 验收 ④ | 对 |
| 4 | 退出旧版后装完，两处 0.31.0 | M1-205 · 验收 ⑤ | 对 |
| 5 | 卸载后安装目录清干净、目录外两样还在（可跳过） | M1-206 · 验收 ④ | 对 |
| 6 | 自选目录卸载 | M1-206 · 验收 ⑤ | 本格不判 |
| 7 | 目录里没有 `HEHYMD.exe` 时卸载 | M1-206 · 验收 ⑥ | 本格不判 |
| 8a | 双击 `.md` 用本应用打开 | M1-204 · 验收 ① | 对 |
| 8b | 深色没有白边 | M1-78 · 验收 ② | 对 |
| 8c | 最小窗宽下「更多」可达，里面有「导出 PDF」 | M1-79 · 验收「真机复核」条 | 对 |
| 8d-1 | Ctrl+Z 撤销、Ctrl+Shift+Z 找回 | M1-81 · 验收 ④ | 对 |
| 8d-2 | Ctrl+Y 重做 | M1-81 · 验收 ② | 对 |
| 8e | 组合输入不被打断、全角括号不补另一半 | M1-85 · 验收「中文输入法」条 | 对 |
| 9 | 宽表导出 PDF（只记现象） | M1-210（1.1 挂账，本版只记现象） | 本格不判 |

- 格 5 是可选格，跳过不扣分；锋哥顺手做了，记「对」。
- **M1-206 只勾验收 ④**（⑤、⑥ 两格「本格不判」）；**M1-207 不在这张表内，本表不就它签任何条**；M1-210 仍 1.1 挂账，格 9 只记现象、本版不判。
- **格 7↔票面⑥**：票面⑥已按 2026-11-26 订正由结构门代证勾选，用户对本格判「本格不判」，两者不冲突。
- **基线翻转**：0.31.0 真机验收通过，**0.31.0 两件立为现行基线，0.30.0 两件退为上一版**。`release/` 实为四件、按 M1-96「主包只留最近两版」原样保留，本笔只动本文件、包内字节零改动：0.31.0 setup 120,452,135 B／`3878739481933775956474a5bc8b46b606378958c239c9347ed9607701f1ab4e`、0.31.0 test-docs 5,116 B／`06b18efc2ee05b62a288300c800b673b0bd7f4d530b70ae7efb7f01cc135aa31`、0.30.0 setup 120,495,083 B／`b3ab3bb2783deab439e6398cd86c81da4856596b1993733f3251c62ca8f9798f`、0.30.0 test-docs 20,641 B／`e72bc0dc85895813d8359661a85183b430b8e4ac5f8d36f8892add38083b49a2`。上文 2026-11-26 16:46 CST 的「release/ 现状」是当时快照（0.31.0 两件尚未拷入），本条为其后的现况，不改旧字。

## 0.30.0（2026-11-25）

本版是 **1.0-rc 收口包**，产品面只有一件用户可见的变化：**双击 `.md` 文件用 HEHYMD 打开**。关于页「更新内容」区就是下面三条，逐字为准确稿（源 `docs/design/0.30.0-release-notes.md`，Chief 2026-11-25 定稿）。

### 变更（用户可见三条）

- **双击 `.md` 文件即可用本应用打开，安装时自动登记文件关联**：安装器在装的时候写自己的 ProgID 与 `.md` 关联，装完就能双击打开，不用手动设置。`.md` 原本被别的编辑器占着时安装器不抢，双击仍走原来那家——这是 Windows 的既定行为、不是缺陷，属于验收须知（清单格 1 备注）。
- **应用已在运行时再次双击 `.md`，文件送到当前窗口并聚焦，不再开第二个实例**：第二次双击不会留驻第二个进程，文件直接进已经开着的窗口，窗口提到前面。
- **卸载时只清除本应用登记的文件关联，不动你设给其他编辑器的打开方式**：卸载段只删自己那条 ProgID、条件清 `.md` 默认值、摘掉自己写的 `OpenWithProgids`，你设给别家的打开方式保留。

**版本号三处升 0.30.0**：根 `package.json` 与 `apps/desktop/package.json`（Host 一笔）；`tests/manual/使用说明.txt` 第 4 行安装包名与第 17 行版本行（QA 一笔，`HEHYMD-0.30.0-setup-x64.exe`／`版本 0.30.0`）。关于页 `release-notes.ts` 的 `'0.30.0'` 键按上三条逐字；0.29.0 那五条自动落进历史折叠区，**历史折叠钮现在是 3 组**（展开见 0.29.0／0.28.0／0.25.0）——0.26.0／0.27.0 从未出过包，所以没有它们的组。

### 机读判据（本版新增两条，准出用）

- **dist 来源门**（`scripts/verify-dist-provenance.mjs`）：包内 `out/renderer/index.html` 的 sha256 必须等于本次 build 的基准文件。0.29.0 第一次坏包（内容对、dist 是旧的）即此根因。承重的一半是 `--not-before`：不带它，旧 dist 与旧 dist 必然自洽、这道门必判绿——所以出包回执必须同时出 `notBefore` 与 `baselineMtime` 两值，且 `notBefore ≤ baselineMtime`，缺一或关系反了就判这道门没跑。
- **关于页渲染 e2e**：上面三条文案的实际渲染进 e2e（文字真在 DOM 里＋历史折叠钮数字），补上 0.29.0 只能靠真机肉眼的窟窿。

### 门禁读数（本版）

- 单元侧：`pnpm check` **262 文件／3474 passed**（Host 提交时刻自跑，日志 `/tmp/host-030-check.log`；lint／typecheck／`check:e2e-src`／`check:styles-css`／test／boundaries 全过，boundaries 两段 726／2377 与 723／2032 依赖零违规）。
- 全量 e2e：**360 passed／87 files／0 failed／0 skipped／0 flaky**（holder `QA-full-395630`，`2026-11-25T10:38:01Z→10:42:53Z`，被测树 HEAD `774a2d7`；跑后 4173／4183／4320 三口全空、锁 FREE、树 0 行）。全量跑在源码树，不在包内产物上。
- 产品面基线 `774a2d7`；本版文档提交会让 HEAD 往前走，判据换成两条：`git diff --stat 774a2d7..<出包 HEAD>` 的**产品面**（`apps/` `packages/` `themes/` `scripts/` 根配置）**0 文件**，清单按入库 blob 对（`git show <出包 HEAD>:tests/manual/0.30.0-checklist.md` 的 sha256＝`9a002f45d8ac2fe4fb9adf1de55c587e7cd150d9e8fc3ed54246f8a56dfb2433`）；窗内 `HEAD_START==HEAD_END` 照旧是硬条件。

**本版不包含**：M1-201（文件树焦点与确认框对齐）整件挪 0.31.0，判据不动、y 轴四格读数按红记（装置缺陷随票进 0.31.0，不解释成绿）；M1-193／196／200 已在 0.29.0 交付。免安装 zip 主包早在 2026-11-21 作废，交付形态是 setup.exe＋test-docs.zip。

## 0.29.0（2026-11-25）

本版两件事：**文件树键盘可达＋确认框 Tab 循环**（M1-200）、**三处视觉修复**（叫回按钮居中／暗色面板浮起／遮罩压暗）。关于页「更新内容」五条逐字如下（源 `docs/design/0.29.0-release-notes.md`，Architect 定稿、Chief 逐条核准）。

### 变更（用户可见五条）

1. 打开文件夹后，按 Tab 即可将焦点移入文件树，方向键选择、Enter 确认
2. 支持在文件树确认框内用 Tab 循环选择按钮，删除与重命名的提示更清楚
3. 修复：侧栏收起后悬停出现的叫回按钮，箭头图标未在按钮内居中
4. 修复：暗色主题下，菜单、关于、设置等弹出面板的底色与编辑区过于接近，看不出浮起
5. 修复：弹窗背后的遮罩改为压暗，暗色下弹窗不再像凹进背景里

**版本号三处升 0.29.0**：根 `package.json` 与 `apps/desktop/package.json`；`tests/manual/使用说明.txt` 第 4 行安装包名与第 17 行版本行。关于页 `release-notes.ts` 的 `'0.29.0'` 键按上面五条逐字，顺序号照原样。

**一条要留档的返工**：0.29.0 第一次打出的包内容对、`out/renderer` 是旧的（复用上一窗产物），判红作废、同日重打。0.30.0 因此新增 dist 来源门——包内 `out/renderer/index.html` 的 sha256 必须等于本次 build 基准，且必须带 `--not-before`（不带它旧 dist 与旧 dist 必然自洽）。

**关于页第 3 条的后续**：0.30.0 机核发现该居中在设备像素层面仍有 0.5px 残差（墨迹掩膜阈值对亚像素 AA 端头上下不对称），随 M1-201 整件挪 0.31.0 按红记，判据不动。

## 0.28.0（2026-11-24）

本版是 0.26.0／0.27.0 两版内容的**第一次出包**——那两版从未打出交付包，所以有些修复是「早修了、用户第一次见到」。关于页「更新内容」六条逐字如下（源 `apps/desktop/src/shared/release-notes.ts` 的 `'0.28.0'` 键，源码已冻＝权威源）。

### 变更（用户可见六条）

1. 新增关于页「更新内容」：只显示当前版本，历史版本可展开查看
2. 按 Ctrl+\ 收起侧栏，把宽度让给正文，再按一次叫回
3. 按 Ctrl+Shift+L 在亮色与暗色主题之间直接切换
4. 修复：窗口较矮或「最近打开」较多时，应用菜单显示不全且无法滚动
5. 修复：按 Alt 唤出应用菜单后，再按一次 Alt 无法关闭
6. 修复：点击小图后光标落点向下偏 1px

第 6 条修在 0.26.0 期间，0.26.0／0.27.0 从未出包，随本版第一次到用户手里（`release-notes.ts` 头注释留的就是这条口径）。

**版本号三处升 0.28.0**：根 `package.json` 与 `apps/desktop/package.json`；`tests/manual/使用说明.txt` 第 4 行安装包名与第 17 行版本行。关于页当时只有当前版本区，历史折叠从 0.29.0 起才有。

## 0.25.0（2026-11-23）

出包基线：**两件不同 HEAD，如实记两个**——**setup 钉 `d61071c`**（提交时刻 UTC 2026-11-23T11:10:14Z＝北京 19:10:14），**test-docs 钉 `90a8b89`**（清单入库那笔，UTC 2026-11-23T11:21:02Z＝北京 19:21:02）；两笔差异**仅 `tests/manual/0.25.0-checklist.md` 1 file +208，产品面 0 文件**（`git diff --stat d61071c..90a8b89 -- apps packages themes scripts` 空输出）。**不写「两件同一 HEAD」**。`4afaebe`（0.24.0 那版之后的起点）→`d61071c` 产品面 **20 个文件、+1,038/−56**（`apps/**`＋`packages/**`＋`themes/**`，含测试件与 `apps/desktop/package.json` 版本行）；**不进包**：`tests/**`、`docs/**`、`.github/**`。两件包出完时树停在 `90a8b89`，无未入库改动（其后 QA 另落容器侧读数卷 `bf34758`，只动 `tests/manual/0.25.0-container-readings.md`，不进包）。

### 变更（用户可见六条＋版本号）

- **整片界面的线变淡、控件边界不跟着淡（M1-179，`cba4dcb`；本版主判之一）**：分隔线从控件边框那支 token 里拆出来单独一支——亮 `#bbb7ae`（对底 1.90:1／1.74:1）、暗 `#494741`（1.87:1／1.69:1）；控件必需边界（亮 `#7a7566`、暗 `#858175`）取值一律不动。侧栏竖缝、标签条下沿、状态栏上沿、正文分隔线、表格框线、引用块竖线整片变淡；命令栏按钮、输入框、菜单面板的框一眼仍在。判红口径：控件边界跟着淡到看不清就是做坏了，不只是审美。
- **图片占位高度补齐（M1-164，`65661d5`）**：小图加载前的灰骨架从内容区约 1.84 行盒（82px）补到 3 行盒（114px＝3×行高＋2×blockGap），加载完往下跳的幅度变小。1px 图在短文档下点击落点下偏（55–89px）归 **M1-181**，挂 0.26.0，本版不修、不验。
- **保存链「文件已被外部修改」改自绘两键弹窗（M1-173，`0fc6113`）**：0.24.0 把「关脏标签／关窗」换成自绘框，本版把保存链上最后一处系统原生消息框也换掉——标题「覆盖磁盘上的版本？」，两个键 `取消` ｜ `继续保存`（主按钮默认带焦点，正文带文件名）；`取消` 不写盘且改动留在编辑器里，`继续保存` 只写一次。框开着再按 `Ctrl+S` 只把焦点移回该框、不叠第二层；关窗序列中途撞上外部修改也不叠两层，只出这一个框。
- **崩溃兜底卡换产品色（M1-165，`7ecdc1d`）**：`.diag-fallback` 七处写死的旧色改指产品 token，`var(--md-bg, …)` 这类**回退参数保留**；兜底行为一字未变，这张卡只在渲染层崩了才出现（不主动撞，撞见才记）。
- **悬停底色入单源（M1-166，`8df1491`）**：标题栏菜单触发钮、菜单项、关于弹窗关闭钮三处悬停改用产品自己的悬停层——亮 `#eae7e0`（`ΔL\*` 6.253，参照页底 `#faf9f7`；`ΔL\*` 2.800，参照 `--md-bg-subtle` `#f1efeb`）／暗 `#2b2926`，不再用临时写死的 `rgba(127,127,127,0.12)`（改后全库零命中）。判红：悬停还是旧那层灰糊色、或干脆没有底色。
- **面板出现与位移动效（M1-167，`c3fda90`）**：应用菜单面板、设置面板、命令面板出现时 160ms 标准曲线（`--shell-duration-normal`＋`--shell-ease-standard`，`@starting-style` 淡入＋位移），**关闭不做动画**（直接消失＝设计口径）；悬停／按下仍瞬时（`.appmenu__item` 明确不进动效组）；系统开「减少动态效果」后三处一律瞬时。`.about` 不在本票消费面。
- **版本号三处升 0.25.0（`d61071c`）**：根 `package.json`／`apps/desktop/package.json` 一笔（Host，2 files +2/−2）；`tests/manual/使用说明.txt` 末行＋`:4` 安装包名一笔（QA `51e2ca3`，1 file +2/−2，1,047 B）。**M1-174（焦点／打字机初值）没有进 0.25.0**（初判记进范围、实际没落），本版不验；M1-181 挂 0.26.0；M1-162／M1-163／M1-139 不在本版范围。

门禁读数：`pnpm build` EXIT=0（14 s，`BUILD_EXIT=0`，尾行 `[worker-chunk-check] OK: files=3 (769.7 KB)`）；启动插桩硬门 `STARTUP_LOG_CHECK=PASS`／`segments=5`／`max=20`／`checks=21`／`payload=4`／`tests=11`（3 s，只验门不写盘、不出包）；NSIS 段 276 s、`NSIS_EXIT=0`；PE 读与 release 段 EXIT=0。全量 e2e：**352 passed／85 files／0 failed／0 skipped**（holder `QA-0250-full-2993085`，被测树 `c3fda90`，4.5 分钟；六口跑后全空、锁已释放）；**全量跑在源码树，不在包内产物上**；`c3fda90`→`d61071c` 除两处版本行外源码零文件，故这份绿对包内产品面成立。

### 出包窗与确切命令（本版原文）

窗由 Chief 于点窗时刻 **2026-11-23T11:10Z（北京 19:10）** 开设，群原话「0.25.0 出包，只出 setup.exe＋test-docs」；holder 两段：`Packager-0250-4054357`（build＋NSIS 段）／`Packager-0250-4056089`（test-docs 段），单 writer，窗内其他线全冻结，出包窗 **CLOSED 11:36Z**。

```bash
cd md-studio
git rev-parse HEAD && git status --porcelain            # 记账：HEAD=d61071c、树净
pnpm build                                              # ① 打包树（EXIT=0，14 s）
node scripts/dist-win-nsis.mjs --check-startup-log      # ② 启动插桩硬门：只验门，不出包、不写盘
node scripts/dist-win-nsis.mjs                          # ③ 正式出包：无参数＝默认 release/、默认 retention
```

test-docs 只走 `acquire →` 组装六件并 `touch` 钉 `90a8b89` 提交时刻 `→ scripts/lib/zip.mjs` 的 `writeZip →` `unzip -t`＋`cmp` `→ release`（`ACQ_EXIT=0`／`MKZIP_EXIT=0`／`UNZIP_T_EXIT=0`／`ENTRIES=6`／`CMP_EXIT=0`／`REL_EXIT=0`，release 审计行 `2026-11-23T11:33:24Z verdict=RELEASED`、caller 在 pid 集内）；**不重跑 build、不重出 setup**。坑一（③ 不带 flag 不跑插桩门，必须 ①→②→③ 分腿）、坑二（`ENOTEMPTY … out/renderer/assets` 先查并发写者、别手删 `out/`）照 0.24.0，未变。

### 包信息（两件不同 HEAD）

- 主交付 `HEHYMD-0.25.0-setup-x64.exe`：**120,353,494 B**／SHA-256 `b3d95e07515d18ea39aaea89f8d93bbebc727d2c45f4bfc902e5bd2ee6f1fc33`（北京 19:15:44 生成，UTC 11:15:44）；PE `FileVersion`＝`ProductVersion`＝**0.25.0**（PE 里 UTF-16 `0.25.0` 出现两次、`0.24.0` 零次；ProductName `HEHYMD`、FileDescription「HEHYMD 安装程序」）；未签名；`ASAR_FILES=479`、包内 asar 本体 **24,731,014 B**／sha256 `5f443b648fea9ecfc999c7475ac279ba08a230dc2eb0a86497675d9e9405c165`；包内 payload 门 `SETUP_PAYLOAD_GATE=OK`／`PAYLOAD_VS_TREE=MATCH`／`PAYLOAD_DIFF_COUNT=0`（**74 条 payload＋4 条 setup-only 留痕**：`$PLUGINSDIR/System.dll` 29,696／`$PLUGINSDIR/modern-wizard.bmp` 26,494／`$PLUGINSDIR/nsDialogs.dll` 14,336／`uninstall-HEHYMD.exe` 229,136，reason 全在 `nsis-plugins-dir`／`installer-generated` 闭集内；该门随出包自动跑、对照树 `win-unpacked` 随即被清，**事后不可重跑**，故只有出包时这一份 MATCH 读数）；payload 展开合计 **399,215,897 B**（「应用」估计大小 **389,859 KB**）；`EXE_ICON_PATCH=APPLIED RT_ICON=7 ICO_ENTRIES=7`；makensis `3.08-3+deb12u1`；体积 120,353,494 B ≤ 硬线 209,715,200 B（余 89,361,706 B）、软线 178,257,920 B 未超（余 57,904,426 B）。
- 测试文档包 `HEHYMD-0.25.0-test-docs.zip`：**174,235 B**／SHA-256 `23746d6b16c41955575092a47a2e53c7bfca98d2e6ef94cb49ca797b356603c2`（北京 19:33:23 生成，UTC 11:33:23）；**6 条目**、解压合计 **1,690,128 B**，条目 mtime 全钉 `90a8b89` 提交时刻 `2026-11-23T11:21:02Z`（北京 19:21:02）；`unzip -t` 六条目全 OK，包内清单与入库件 `cmp` 逐字节相同；五个夹具 sha 与 0.24.0 那包同值（只清单换新件）：

| 条目 | 字节 | SHA-256 |
|---|---|---|
| `0.25.0-checklist.md` | 29,285 | `7ef46fc8a711740d94ecee7333152fd57981dd32be223c4e2b6cc6062a0fb589` |
| `list-markers.md` | 15,354 | `7b6fc69d3dedeef8cef84b34b51e69125c553067f54c891587479652d233773d` |
| `210-blocks.md` | 33,541 | `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84` |
| `1200-blocks.md` | 195,427 | `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6` |
| `big.md` | 578,894 | `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834` |
| `5000-blocks.md` | 837,627 | `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4` |

- 保留：0.23.0 两件由 `applyRetention` 出包时自动清掉（非手删）；现 `release/` 四件＝0.24.0 两件＋0.25.0 两件；三个夹具目录未动。

### 作废轮留痕（如实记）

本窗内我先按旧口径（沿用 0.24.0 清单）打过一版 test-docs（**172,405 B**／`e51ee6a99acbb99d024ded9b9c35cadf24706b5e92bcb21703293797d019d4b6`，包内是 `0.24.0-checklist.md`）；Chief 随即定 **②**——test-docs 必须等 0.25.0 清单入库后同窗重打，**不许拿 0.24.0 清单顶着 0.25.0 的包发**。该件当场作废删除、**未外发、未入交付账**，源头文件未动；正式件即上表这一发。规矩记下：清单没入库就不打 test-docs。

### 已知与边界

- **未签名**：首次运行会撞 SmartScreen「Windows 已保护你的电脑」，走「更多信息 → 仍要运行」（见 `portable-guide.md` 第 4 节）；代码签名排 M2。
- **真机验收（2026-11-24，北京 08:13）**：锋哥原话「0.25.0 验证完毕：格6和格7 不会验证，其他没有问题。」读数：按 `tests/manual/0.25.0-checklist.md` 走 19 格，**17／19 格过**；格 6【现场】、格 7【现场】未验——锋哥明确「不会验证」，**非红非过、不在本版判红**（清单回填区在附录 C，格 13／14／15 动效三面已过）。结论照原话只写「其他没有问题」。去向：格 6／7 的真机场景随 **M1-181（0.26.0）** 现场一并看；M1-164 票不因此关。
- **本版不验项**：M1-174（焦点／打字机初值，没落）、M1-181（1px 图点击下偏，挂 0.26.0）；M1-162／M1-163／M1-139 不在范围。
- **崩溃兜底卡不主动撞**：只在渲染层崩了才出现，撞见才记，不算本版判红格。
- **面板关闭无动画**是设计口径，不是卡顿；悬停／按下瞬时同理。
- **悬停层上 muted 文字 4.2514:1，低于 4.5 一档**（这是对比度比值，与上文悬停底色的 `ΔL\*` 不是同一量纲）：本版不改，记 0.26.0 候选。
- **全量 e2e 跑源码树**，不在包内产物上；包内产品面靠 `PAYLOAD_VS_TREE=MATCH`＋`d61071c..90a8b89` 产品面零差异对齐。
- **本版不含性能承诺**：无性能读数，大文档首个窗口与主题切换那组旧读数（0.14.0 前后）不是本版账。
- **清单两处口径待 0.26.0 改**：§0 第 30 行「本版没有 zip 包」与后句自相矛盾（旧话指免安装 zip 主包）、§6 第 148 行证据包名未注明「证据压缩包」；本版冻结不动，已记入 0.26.0 待改。

## 0.24.0（2026-11-23）

出包基线：**打包 HEAD `6f344dc`**（提交时刻 UTC 2026-11-23T04:40:59Z＝北京 12:40:59；出包时 `git status --porcelain` 为空）。**setup 与 test-docs 同一棵树出完、同一 HEAD 记账**，不分两个 HEAD。`8678d76`（0.23.0 打包 HEAD）→`6f344dc`，产品面 **21 个文件、+2,067/−161**（`apps/**`＋`packages/**`＋`themes/**`，含测试件与 `apps/desktop/package.json` 版本行）；**不进包**：`tests/**`、`docs/**`、`.github/**`。`3c34fb6`（QA 全量门被测树）→`6f344dc` 之间只有 `tests/manual/` 三笔，产品面零改动，故 setup 的 `out/` 与 test-docs 同源产品面；`6f344dc` 之后再无提交。

### 变更（用户可见五条）

- **标签关闭两件（M1-168，本版主判之一）**：点标签右边那枚「未保存圆点」不再把标签关掉（圆点与 × 之间留 4px）；脏标签点 × 弹的是**应用自己画的**关闭确认框，三键按作用域分列——关单个标签时第三键「保存并关闭」，关整窗时「全部保存并关闭」；`Esc`＝取消；「保存并关闭」只存当前标签，不连带关掉别的脏标签。
- **空态有了入口（M1-169）**：空白文档上出现「开始写作」浮层（打开文件／选择文件夹），**不铺底色、不抢光标**——什么都不点直接打字，字照样进正文；侧栏「文件」把「还没选文件夹」「读取中…」「这个文件夹里没有 Markdown 文件」三种状态分开，选择器点取消退回第一态、不一直转圈。
- **命令栏改版（M1-170，本版最大可见变化）**：8 颗按钮全改「图标＋文字」，分三组、组间 16px 空隙、不画竖线；窗口拖到最窄（544）时收起 3 颗进「更多」、5 颗留在栏上，不出横向滚动条。
- **悬停标题栏按 Ctrl+Alt 不再弹菜单（M1-178，0.23.0 真机报的缺陷，本版修）**：弹出的是应用自己画的顶栏菜单下拉，不是 Windows 原生菜单栏；单按 Alt 照旧。
- **对比度改值（M1-171）**：亮色警告文字变深（状态栏里的前置元数据报错、查找面板非法正则的计数），亮／暗两套的控件边框都加深；暗色警告色不动。

门禁读数：`pnpm build` EXIT=0，**正式件所用打包树于北京 12:46:24 完成**（日志 `/tmp/pk-024/build.log`，尾行 `[worker-chunk-check] OK: files=3 (769.7 KB)`，`BUILD_EXIT=0 SEC=15`）；**12:35:19 那次 build 属作废轮，不进本版账**；启动插桩硬门 `STARTUP_LOG_CHECK=PASS`／`segments=5`／`max=20`／`checks=21`／`payload=4`／`tests=11`（**本版同树复核门（正式）**：`12:55:15` 起／`12:55:17` 止（日志 mtime），跑前跑后 `release/` 目录 md5 同值 `8af8bf58753af5263d55778f421213b2`（不写盘自证；第二道 `12:56:05` 起／`12:56:07` 止、同树复跑同值，日志 `/tmp/gate-0.24.0-final.log`／`/tmp/pk-0240-gate2.log`）；`12:35:36`＝**作废轮前置门，仅作旁证**）；QA 全量 e2e **352 passed／85 files／0 failed**（holder `QA-m0.24-full-3869539`，被测 HEAD `3c34fb6`，`run.log:457`，4.3 分钟；六个 EXIT 全 0、跑前跑后端口空、锁已释放）；全量跑在源码树，不在包内产物上。版本三处一致 **0.24.0**：根 `package.json`／`apps/desktop/package.json`／`tests/manual/使用说明.txt` 末行。真机验收清单 `tests/manual/0.24.0-checklist.md` v1.1（**24,809 B**／`189ad1174471c48af8536271bbf9e055acd821d17cc712865e727fd806d416a4`，`6f344dc` 入库；包内这一份同 sha）。

### 出包确切命令（本版原文）

```bash
cd md-studio
git rev-parse HEAD && git status --porcelain            # 记账：HEAD=6f344dc、树净
pnpm build                                              # ① 打包树（EXIT=0，正式件树 12:46:24 完成）
node scripts/dist-win-nsis.mjs --check-startup-log      # ② 启动插桩硬门：只验门，不出包
node scripts/dist-win-nsis.mjs                          # ③ 正式出包：无参数＝默认 release/、默认 retention
```

**坑一（写死）**：③ 不带任何 flag，**正式出包不会跑启动插桩门**——那条门只在 `--check-startup-log` 或 `--dry-run` 时才执行，所以必须 ①→②→③ 分腿，② 不 PASS 不许 ③。② 不写盘：`mkdir`／`applyRetention` 都在 early return 之后，可自证（本版 12:55:15 复核前后 `ls -la release/ | md5sum` 同值 8af8bf58…）。
**坑二**：`pnpm build` 报 `ENOTEMPTY … out/renderer/assets`，多半是并发写者或手工删 `out/` 所致——先查有没有第二个 build／出包进程，脚本要重建就让它重建，别手工删 `out/` 来凑一遍。
**账**：0.23.0 的确切命令当年没入档（只留四数），本版起每版在此记命令原文。

### 包信息（同 HEAD `6f344dc` 两件）

- 主交付 `HEHYMD-0.24.0-setup-x64.exe`：**120,467,341 B**／SHA-256 `2a834effb3225915a1dee9d0d0f625c112a5a6bdbd5b9f7fba9951ad122a8913`（北京 12:50:42 生成）；PE `FileVersion`＝`ProductVersion`＝**0.24.0**（ProductName `HEHYMD`、FileDescription「HEHYMD 安装程序」）；`ASAR_FILES=479`、包内 asar sha256 `a84971cc7c18fd0b655099b13787e5f23000b8b630e3c6d4eed186ee1de7f17d`；包内 payload 门 `PAYLOAD_VS_TREE=MATCH`／`PAYLOAD_DIFF_COUNT=0`（74 条 payload＋4 条 setup-only 留痕）；makensis `3.08-3+deb12u1`；体积 120,467,341 B ≤ 硬线 209,715,200 B（余 89,247,859 B）、软线 178,257,920 B 未超。
- 测试文档包 `HEHYMD-0.24.0-test-docs.zip`：**172,405 B**／SHA-256 `2bfb7bdd1dae495a77c39ede360f1e84312562be6ca3c4979a803d273dbaef61`（12:50:58 生成）；**6 条目**、解压合计 1,685,652 B，条目 mtime 全钉 `6f344dc` 提交时刻 UTC 2026-11-23T04:40:59Z（zip DOS 2 秒粒度记 `04:40:58`）；由仓内 `scripts/lib/zip.mjs` 的 `writeZip` 生成，`unzip -t` 六条目全 OK，包内清单与入库件 `cmp` 逐字节相同：

| 条目 | 字节 | SHA-256 |
|---|---|---|
| `0.24.0-checklist.md` | 24,809 | `189ad1174471c48af8536271bbf9e055acd821d17cc712865e727fd806d416a4` |
| `list-markers.md` | 15,354 | `7b6fc69d3dedeef8cef84b34b51e69125c553067f54c891587479652d233773d` |
| `210-blocks.md` | 33,541 | `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84` |
| `1200-blocks.md` | 195,427 | `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6` |
| `big.md` | 578,894 | `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834` |
| `5000-blocks.md` | 837,627 | `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4` |

### 保留与清退（retention 默认走，未用 `--out-dir`）

0.22.0 两件（`HEHYMD-0.22.0-setup-x64.exe`／`HEHYMD-0.22.0-test-docs.zip`）已按「保留最近两版」由 `applyRetention` 清掉（非手删）；留 **0.23.0 两件**（setup 120,454,138 B／test-docs 169,967 B，原样未动）＋**0.24.0 两件**；中间物 `win-unpacked/`、`builder-debug.yml` 已清；三个夹具目录 `fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 未动。

### 出包事故留痕（2026-11-23，如实记）

北京 12:37–12:44，**两条 Packager 线各起 makensis 同写一个路径**（`release/HEHYMD-0.24.0-setup-x64.exe`），产物边写边读、解包全件 `Data Error`，判废并改名 `HEHYMD-0.24.0-setup-x64.exe.VOID-race-0440Z`（**120,474,908 B**／`c9b377e81ccfc0807a65a6f3f65b027075677984818a94a00a1bd0a2f90b676f`）。事故件已移出 `release/`、留档 `/tmp/void-0.24.0/`（不删、不再发）。单 writer 重出（北京 12:46:08–12:50:59，锁 holder `Packager-m0.24-3885546`，HEAD `6f344dc`，跑前 4173／4183 端口空、跑后端口空）得正式件。**规矩：出包期须单 writer，其他人零写树、零提交。**

### 已知与边界

- **未签名**：容器内无证书，SmartScreen 第一次运行仍会拦，放行步骤见手册；代码签名排 M2。
- **真机验收待锋哥**：五件主判按 `tests/manual/0.24.0-checklist.md` 走，附录 C 是回填区；真机读数到手前不写「本版全绿」。
- **不含任何性能提速承诺**：启动慢归因票 M1-139 只插桩、不动优化码，真机要记秒数（`%APPDATA%\HEHYMD\startup-timings.log`）。
- **e2e 跑在源码树**：352 passed 证明的是 `3c34fb6` 源码树的行为，「装出来的 exe 里也这样」要真机验。

## 0.23.0（2026-11-22）

出包基线：**打包 HEAD `8678d76`**（提交时刻 UTC 2026-11-22T11:16:34Z＝北京 19:16:34；setup 同该树打出；test-docs 的清单条目取 `9f0dd85`，见包信息）。`1d65db7`（0.22.0 打包 HEAD）→`9f0dd85`，**产品面 45 个文件、+3,909/−245**（计入测试件），只有三张票：M1-157 单入口应用菜单（`8b25cef`，09:15:34Z）、M1-161 表格估高计 cell 内 `<br>`（`cb083ac`＋`cfd1cf7`，09:51Z／10:04Z）、M1-155 图标 V4 与四处接线（`d8622db`，11:07:48Z）；其余全是票面、判据、设计稿说明、CI 配置与文档。**不进包**：`scripts/**`（图标 patch 接 NSIS 链的接线改动在脚本侧，装置本身不进包）、`tests/**`、`docs/**`、`.github/**`。`8678d76` 之后到当前 HEAD 只有三笔 `docs/tickets` 记账（`927ad50`／`e762c11`／`e341337`），产品面 0 文件。

单元测试（Packager 亲自跑）：`pnpm test` **EXIT=0，235 个测试文件／2,962 条用例全过**（北京 2026-11-22 19:30:26 起，22.57s，HEAD `9f0dd85`）。端到端（e2e）：**批次总门禁全量由 Host 自跑**（不是 Runner 那一发）——收集 **342 tests／83 files**、`Running 342 tests using 4 workers` → **342 passed／0 failed／0 skipped／0 flaky、`E2E_EXIT=0`，3.9 分钟**；锁 holder `host-m1230-3538563`（`ACQ_EXIT=0`／`PIDSET_EXIT=0`／`REL_EXIT=0`、跑前 4173 与 4183 端口空、跑后端口空）。全量跑在**源码树**（vite dev server）dev 腿，不在包内产物上。版本三处一致 **0.23.0**：根 `package.json`／`apps/desktop/package.json`（`ca001e3`）／`tests/manual/使用说明.txt` 末行（`8678d76`）——两笔只改版本字，产品面零文件。真机验收清单：`tests/manual/0.23.0-checklist.md`（QA 定稿，**18,298 B**／sha256 `c8df9cc2835018c813eb7b327a4da52914a2d600fe10b6a9cbd8a5d6fedd23fe`，16 格：版本两处／图标四处一致主判／菜单真机两格＋抽验／覆盖升级／表格行高抽验）。**本版交付形态不变＝setup＋test-docs 两件、不出 zip；0.22.0 两件原样存档不动**；**不含任何性能提速承诺**。

### 真机验收结论（2026-11-22）

**通过——五块全过、无问题。** 锋哥 2026-11-22 北京 20:30（UTC 12:30）原话：「0.23.0 我已经测试了。真机上没有问题。」验收人：锋哥。包身份：`HEHYMD-0.23.0-setup-x64.exe`／SHA-256 `203524f068089630adceeeeb40645ccabea2976722f9b245672c7cebd8df9795`（与下方「包信息」逐位一致）。五块＝①图标四处一致（本版主判）②图标设计 V4 定稿交付③单入口菜单：菜单项与快捷键对账④关菜单后焦点交回编辑器⑤拖窗口正常；真机清单 `tests/manual/0.23.0-checklist.md`。

> 本条由 Architect 按 Chief 2026-11-22 令代记（代写：Architect／维护：Packager）。下文「已知问题与诚实边界」中「真机面未验」等条系出包时点口径，已被本结论覆盖；按「不改既有正文」令原文保留。

### 变更

- **图标统一到 V4，四处消费方同一源（M1-155；本版主判）**：`icon.ico` 重出为 **129,759 B／`786f670229d4af9f3f637f836441955568c1df9fd11cba0607546ad08d815aca`**，七档 16/24/32/48/64/128 走 BMP DIB、256 走 PNG（形态门 `checkIcoFormat` ok=true）。四处消费方在同一个源上闭合：① 应用 exe 的 PE `RT_ICON` 七档载荷与 `icon.ico` 逐档相同（出包链在 `makensis` 之前调 `patch-exe-icon.mjs`，四门校验不过即拒绝出包；本包读数 `EXE_ICON_PATCH=APPLIED RT_ICON=7 ICO_ENTRIES=7 DELTA_BYTES=92672`）；② 窗口与任务栏（`apps/desktop/src/main/app-icon.ts:17` 解析 `resources/icon.ico`）；③ 安装器／卸载器取同一 `NSI_ICON`，桌面与开始菜单快捷方式由 `.nsi` 的 `CreateShortCut` 建、继承目标 exe 图标；④ 注册表「应用和功能」的 `DisplayIcon`（`HEHYMD-setup.nsi:86`）随 exe 走、不需单独改。**16px 档如实**：DIB 16 档在 14× 放大下读作「笔尖压墨弧」——深色块上宽 6px 收到下端 1px 尖、隔一行是横跨 x=3–12 的蓝弧，整支笔的腰与肩在 16px 已被降采样吃掉；这是 V4 的已知取舍，交付说明不称 16px 是整支笔。`icon-16.png`（823 B／`6c3414bc…0f1e03`）随包发出但目前无代码消费方，渲染层引的是 `icon-32.png`（`App.tsx:69`）。
- **单入口应用菜单（M1-157，`8b25cef`）**：顶栏左侧新增一个应用菜单按钮，点开四组——**文件**（打开／保存／另存为／导出 HTML／导出 PDF／最近打开／退出）、**编辑**（撤销／重做／剪切／复制／粘贴／全选／搜索工作区）、**视图**（专注模式／打字机模式／缩放三档／重新加载／开发者工具）、**帮助**（关于 HEHYMD）。**原生菜单继续注册、栏不显示**（`setMenuBarVisibility(false)`；快捷键一条不改，否决了 `removeMenu` 与 `autoHideMenuBar` 两条路子）；「设置」与工具栏齿轮同源，「最近打开」上限 10 条、按时间倒序、路径按 Windows 不区分大小写去重、失效路径弹一句「文件不存在，已从最近打开移除」并从列表剔除、不留死链，列表空时置灰；新增「关于」弹窗，版本号来自运行时 `app.getVersion()`（禁 `import package.json`、禁字面量），版本串与包身份同源。关闭菜单后**焦点回编辑器**（Esc／Tab／回车与鼠标执行路径统一归还；外点关闭不抢焦点）。组内顺序、文案、加速键由 `shared/app-menu.ts` 一份模型出，原生模板与下拉同读，三列对账表 `appMenuLedger` **33 行**（24 条命令＋7 条分隔线＋2 条最近打开样例）。
- **表格估高把 cell 内 `<br>` 计进行数（M1-161，`cb083ac`＋`cfd1cf7`）**：表格许高从「只数 `tableRow`」改成 **`estimateHeight(rows + brs) + rows × tableRowExtraHeight`**——`<br>` 计进行数、**padding 项仍按行数走、不随 `<br>` 多乘**（否则 M1-148 的 per-row extra 会跟着 br 多算约 9px）。做法是 `packages/widgets/src/registry/instance.ts` 的 `countCellBreaks()` 只遍历 `tableRow`→`tableCell` 后代、两条路都数（mdast `break` 节点＋行内 html `/^<br\b/i`，`<b>` 等其他行内 html 不计、strong/link 等嵌套 inline 一并下钻）；估高接口缝一字未动。单测侧 `registry.test.ts` **61/61**、包级 **195/195**（EXIT=0）；e2e 腿（QA `1403b8e`）同一夹具 0→3 个 `<br>`，实测高 **Δ=81.563px＝3.000 行盒**（行盒 27.1875px，误差 0.0005px），按收紧后的 **0.5 行盒**判据过（判据只收紧、票面「≤1 行盒」原文不改）。**机理注**：GFM 管道表 cell 内只有行内 html `<br>` 路可达，`break` 节点只在程序化 AST 可达——两条路照盖不漏，e2e 腿实际走 html 路。
- **出包链（不进包，过程事实）**：图标 patch 本版起进 NSIS 链——`scripts/dist-win-nsis.mjs` 在 `makensis` 之前调 `patchExeIcon`，图标源＝`NSI_ICON` 单源，换图后逐档回读、四项校验红即拒绝出包；结构门单测含四处注入自证能红。CI 侧（`.github/workflows/ci.yml`、perf job、产物腿 job）只是接线，仓库推上 GitHub 后首跑读数尚待补，不影响本地出包。M1-153／M1-154／M1-158／M1-159／M1-160 属装置票。

### 已知问题与诚实边界

- **真机面未验，真机验收前不写「本版全绿」**：图标「四处一致」要锋哥在装好的机器上肉眼比（桌面快捷方式 / 开始菜单 / 窗口左上角 / 「应用和功能」图标）；M1-157 的两条真机格（WCO 真实窗口拖动、顶栏按钮点得动／拖得动）与焦点归还的真机手感未验——容器没有 DISPLAY，只能做机读断言。M1-157 票面保持 `ready-for-human`，真机两格不勾不能翻 done。
- **16px 档的读法照实说**：见「变更」第一条——V4 在 16px 只剩笔尖与一道墨弧，不是整支笔；16px 可辨性这一格也只能真机肉眼判，快照与机读都不作门。
- **e2e 跑在源码树、不在包内产物上**：342 passed 证明的是门禁 HEAD 源码树的行为；包内是同一产品面的 asar 产物，「装出来的 exe 里也这样」要真机验。
- **CI 首跑未发生**：`origin` 已接 `Felix-F-G/HEHY`（private）、Actions 为主路，但首跑读数还没拿到；本地等价腿与代理读数只作参考、不作 CI 读数。「推上去了」≠「首跑通过」，两条分开记账。
- **表格估高只计可静态数的 `<br>`**：长文本在 cell 内的软换行量不可预知，不设门也不估；这条边界不因本版收窄。
- **未签名**：容器内无证书，SmartScreen 第一次运行仍会拦，放行步骤见手册第 4 节；代码签名排 M2。
- **retention 本版由出包动作自动跑**：Host 出包时 `applyRetention` 按「保留最近两版」清掉 0.21.0 两件（日志两条「清理旧产物」），**非手删**；`release/` 现 4 个交付文件＋`fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 三个夹具目录（未动）。

### 包信息

- 主交付 `release/HEHYMD-0.23.0-setup-x64.exe`：**120,454,138 B（114.9 MB）**，SHA-256 `203524f068089630adceeeeb40645ccabea2976722f9b245672c7cebd8df9795`，PE FileVersion＝ProductVersion **0.23.0**，`ASAR_FILES=479`／`ASAR_SHA256=db666004a24e2b723c21aa0915b29cfb43b5f00d28c7a400448362fc5bc53ff7`（asar 文件本体 24,693,479 B）；`PAYLOAD_FILES=74`／`PAYLOAD_VS_TREE=MATCH`／`PAYLOAD_DIFF_COUNT=0`（**直接证据**，自 0.22.0 起出包链直接解 setup 核包内 payload；setup-only 4 件按闭集 `nsis-plugins-dir`／`installer-generated` 留痕）；payload **399,178,362 B**、NSIS `EstimatedSize` **389,823 KB**；`makensis` 3.08-3+deb12u1；体积门 **209,715,200 B 通过**（余 89,261,062 B）、软线 178,257,920 B 未超（余 57,803,782 B）；**未签名**（代码签名排 M2）；安装到 `%LOCALAPPDATA%\Programs\HEHYMD`（per-user、不弹 UAC）；生成北京 **2026-11-22 19:20**（UTC 11:20）；打包 HEAD `8678d76`。
- 测试文档包 `release/HEHYMD-0.23.0-test-docs.zip`：**169,967 B**，SHA-256 `ed167c2e8e0ad014a25ffd5bf319c777abb968edbb2424c534f0115a42b7b813`，**6 条目**（`unzip -t` 6 条全 OK），条目 mtime 全钉 **`2026-11-22T11:27:28Z`**（DOS 2 秒粒度记 11:27:28）＝清单提交 `9f0dd85` 时刻，解出合计 1,679,141 B，生成北京 **2026-11-22 19:29:43**（UTC 11:29:43）；由官方打包链 `scripts/lib/zip.mjs` 的 `writeZip` 生成，连打两次 `cmp` **逐字节相同**；打包 HEAD `9f0dd85`。
  - `0.23.0-checklist.md`（清单定稿）＝`tests/manual/0.23.0-checklist.md`，**18,298 B**，sha256 `c8df9cc2835018c813eb7b327a4da52914a2d600fe10b6a9cbd8a5d6fedd23fe`——**判红门通过**：包内件与入库件 sha 逐位相同、`cmp` 逐字节相同。
  - `list-markers.md` **15,354 B**，sha256 `7b6fc69d3dedeef8cef84b34b51e69125c553067f54c891587479652d233773d`；
  - `210-blocks.md` **33,541 B**，sha256 `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`；
  - `1200-blocks.md` **195,427 B**，sha256 `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`；
  - `big.md` **578,894 B**，sha256 `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`；
  - `5000-blocks.md` **837,627 B／50,005 行**，sha256 `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`。
- 保留两版：`release/` 现 **4 个交付文件＋3 个夹具目录**＝0.23.0 两件（setup 120,454,138 B／test-docs 169,967 B）＋0.22.0 两件（setup `120,360,002 B`／`2219fdc3…5f58cf`、test-docs `170,235 B`／`7d2480d8…ea600`，原样存档不动）；0.21.0 两件由 `applyRetention` 自动清掉（非手删），三个夹具目录未动。

## 0.22.0（2026-11-22）

出包基线：**打包 HEAD `1d65db7`**（提交时刻 UTC 2026-11-22T07:41:37Z＝北京 15:41:37；两件同该树打出）。`d8d05e5`（0.21.0 打包 HEAD）→`1d65db7` 共 **55 笔**，其中**产品面 23 个文件、+2,087/−40**（`3694229` 0.21.0 版本号那笔起算，与 0.21.0 已交付面零重叠）：`packages/editor-core/src/preview.ts`（M1-151，+40/−17 区间）＋新增 `preview-seed-lifetime.test.ts`（182 行）；`apps/desktop` 的 M1-152 一批——`src/main/close-confirm.ts`＋`.test.ts`、`src/main/index.ts`、`src/main/ipc-pairing.test.ts`、`src/preload/index.ts`、`src/shared/api.ts`、`src/renderer/src/App.tsx`、`src/renderer/src/close-confirm/` 五件（`CloseConfirmDialog.tsx`／`.test.tsx`、`port.ts`／`.test.ts`、`sequence.ts`／`.test.ts`、`state.ts`／`.test.ts`）、`src/renderer/src/services/index.ts`＋`services-assembly.test.ts`、`styles.css`、`testing/test-bridge.ts`＋`test-bridge.close-confirm.test.ts`；另加根与 `apps/desktop/package.json` 两处版本行（`42d86e0`，lockfile 未动）。**不进包**：`scripts/**`（M1-153 的 setup payload 机读门 `verify-package.mjs --setup` 与 `dist:win:setup` 接线、M1-154 门禁产物腿）、`tests/**`（清单、归档卷与 e2e spec）、`docs/**`；其余全是票面、判据与文档。0.22.0 **只有两条用户可见线**：M1-151（复选框勾选切回显示丢）与 M1-152（关窗未保存确认改自绘）；M1-153／M1-154 是出包与门禁装置，不进包。

单元测试（Packager 亲自跑）：`pnpm test` **EXIT=0，220 个测试文件／2,788 条用例全过**（北京 2026-11-22 15:57:10 起，16.80s，HEAD `d8d3a47`；该 HEAD 相对打包 HEAD `1d65db7` 只多一笔 docs-only 提交 `d8d3a47`（`docs/parity/m1-153-setup-payload-machine-readable.md`，+33/−1），**产品面零文件**）。端到端（e2e）测试：**QA 自跑全量**（不是 Runner 那一发）**80 个 spec 显式列全、`Running 334 tests using 4 workers` → 334 passed／0 failed／0 skipped／0 flaky、`E2E_EXIT=0`，4.1 分钟**（holder `QA-0220-full-3409622`，`reuseExistingServer` 关闭、跑前 4173 端口空（`PORT_PRE_LISTEN=0`）、跑后 HEAD `d8d3a47`、锁已释放）。全量跑在**源码树**（vite dev server），不在包内产物上。版本三处一致 **0.22.0**：根 `package.json`／`apps/desktop/package.json`／`tests/manual/使用说明.txt` 末行。真机验收清单：`tests/manual/0.22.0-checklist.md`（QA 定稿，**18,735 B**／sha256 `35f5d7c763e1430a7b8c94c73ca1a4572b536df07c80a3a64ab5f6c926604e3d`，五块：M1-151 勾选切回／M1-152 L3 五格／M1-145 三复查／0.21.0→0.22.0 覆盖升级／估高四条抽验）。容器侧读数归档卷 `tests/manual/0.22.0-container-readings.md`（`b990b78`）。**本版交付形态不变＝setup 唯一交付＋test-docs 两件**，**不含任何性能提速承诺**。

### 变更

- **复选框勾选后切标签再切回，勾选框回到空框（M1-151；本版第一优先，锋哥 0.21.0 真机报、0.20.0 也有）**：内容从未丢——QA 机读反证分叉 A（`markSurvived=true`、dirty 守恒、重开文件勾在），丢的只是显示层。定因＝**种子直通链**：开档时烘进 state 的文档串（`previewDocStringSeed`）终身不刷新，切回命中重配腿（M1-108）时新 field 的 `create` 读到 T0 旧串，长度门＋三点抽查放行旧串，整篇按 `[ ]` 出装饰，doc 本身没人动。复现条件＝真清单 13,114 B／6,812 字符／17 任务项、勾选是唯一改动、被编辑行落在头/中/尾三个 64 字符抽查窗外、同长度替换；小文档与「先有打字编辑的脏态」不复现。修法（Chief 批准四条硬约束，`6053dda`）：校验改**流式全等**（逐行 `seed.slice(from, to)` 对位，禁三点抽查）＋**种子单用寿命**（只对建 state 那一帧有效，读到即消费，重配帧 handle 已消费即拒）；回归两条＝13KB 真清单经重配帧框仍勾、种子与 doc 差一字符必被拒。修后 QA 真清单装置修前红、修后绿（浏览器端）。**真机复验未回**，票面按 Chief 令保持未关。
- **关窗未保存确认框改自绘（M1-152，`7c87569`→`98e0376`→`8400ccd`→`a828ebc`）**：此前是系统原生 `dialog.showMessageBoxSync`，字体/按钮/圆角全是 Windows 默认。本版改自绘 `alertdialog`（`role="alertdialog"`），视觉与主界面一致，交互语义不回退：三按钮（锋哥拍板）`取消`｜`不保存，直接关闭`（危险色、次要）｜`全部保存并关闭`（主按钮、默认焦点）；Esc＝取消；遮罩点击无动作（防误触）；弹窗期间再点关闭不叠加。**数据丢失红线**：`全部保存并关闭` 逐个保存所有脏标签、全部成功才关窗，任何一步失败立刻中止关闭、脏状态不丢并换文案说清哪几个没存上（退成 `取消`／`重试`）；未命名文档先弹保存位置、取消即中止；保存序列串行、执行中禁用其他按钮；渲染层不响应或 **10 秒超时一律按取消**，主进程不静默放行。主进程 `close` 改「先 `preventDefault()` → `host:close:prompt` → 等回话 → 按裁决放行或销毁」。L1 单测与 L2 浏览器腿（QA 判据 8 格，含生产不挂桥一格）已绿；**L3 真机五格未回**。
- **出包链升级（不进包，过程事实）**：M1-153 把 setup 包内 payload 做成**机读全清单**（`verify-package.mjs --setup`：解 setup 出 **74 条 `FILE` 行**、与打包树 `app.asar` sha 两臂对账 `PAYLOAD_VS_TREE=MATCH`／`PAYLOAD_DIFF_COUNT=0`），自 0.22.0 起随 `dist:win:setup` 在清理 `win-unpacked` 之前自动跑；setup-only 件按闭集两个 `reason`（`nsis-plugins-dir`／`installer-generated`）逐条留痕（本版 4 件：`$PLUGINSDIR/System.dll`、`modern-wizard.bmp`、`nsDialogs.dll`、`uninstall-HEHYMD.exe`），新增第三个值须先改判据并经 Chief 批。M1-154 门禁跑批产物腿同批。**该门解包跑完即清理、不可重跑**，读数落归档卷。

### 已知问题与诚实边界

- **真机面未验，真机验收前不写「本版全绿」**：M1-151 修后绿只在浏览器端（真清单装置），真机那一格未回；M1-152 L3 五格（全部保存真落盘且窗关／只读混脏列中止／未命名先弹位置／观感自绘／连点关闭不叠加）未回。团队侧读数只到「L1 单测 220 文件／2,788 条＋L2 浏览器腿＋QA 全量 e2e 334 条」。
- **M1-151 的修法有性能代价，按结构量判**：种子单用寿命意味着**每次切回都走一次 `docMaterialize`（一次 `toString`）**，与是否编辑无关；开档腿主判仍是 `docMaterialize.count=0`（A1 收益不退），ms 只作参考、不写「降了 X%」。13KB＋640KB 两档同窗对账、单次物化 >16 ms 或总耗时相对 M1-108 基线明显变差 → 回去谈替代案（Chief 定的触发器，不是红绿主判）。
- **M1-151 的触发面收窄为同长度替换**：长度变化的编辑被长度门挡下，不复现；同型「烘进 extensions 的文档文本在重配帧变陈旧」被立为通用规则（凡此类种子寿命只到建 state 那一帧），本版只修种子这一处。
- **全量 e2e 跑在源码树、不在包内产物上**：334 passed 证明的是门禁 HEAD 源码树的行为；包内是同一产品面的 asar 产物，「装出来的 exe 里也这样」要真机验。
- **包内身份自本版起是直接证据**：`verify-package --setup` 直接解 setup 出 74 条 `FILE` 行、`PAYLOAD_VS_TREE=MATCH`，包侧 asar sha `131e8588…dbf21e` 与打包树同值，比 0.21.0 及以前的「打包前 asar sha」强一档；但它仍不替代「装到 `%LOCALAPPDATA%` 后再比一次 sha」的真机动作。
- **`tests/manual/使用说明.txt` 不进 setup**：只作版本三处一致校验的第三来源，不进任何交付件。
- **0.21.0 未回填的真机项顺延到本版清单**：M1-145 三复查、安装/覆盖升级、估高四条抽验，作为 0.22.0 清单的后两块补验；M1-145 票面保持未关。
- **retention 本版由出包动作自动跑**：Host 出包时 `applyRetention` 按「保留最近两版」清掉 0.19.0／0.20.0 六件（日志六条「清理旧产物」），**非手删**；`release/` 现 4 个交付文件＋`fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 三个夹具目录（未动）。

### 包信息

- 主交付 `release/HEHYMD-0.22.0-setup-x64.exe`：**120,360,002 B（114.8 MB）**，SHA-256 `2219fdc3027846902804ed4e1b9a0a99879c08da3690c255a824ba9c2b5f58cf`，PE FileVersion＝ProductVersion **0.22.0**（用 `resedit` 直接读产物，语言块 2052/1200、ProductName=HEHYMD、CompanyName=HEHYMD、FileDescription「HEHYMD 安装程序」），`ASAR_FILES=479`／`ASAR_SHA256=131e85880b78c7e3f83e06a2eab18fc5d1f273eb4e89c91f95826590a8dbf21e`（asar 文件本体 24,628,208 B、包内 `package.json` version 0.22.0）；`PAYLOAD_FILES=74`／`PAYLOAD_VS_TREE=MATCH`／`PAYLOAD_DIFF_COUNT=0`（**直接证据**，见上节）；payload **399,020,419 B**、NSIS `EstimatedSize` **389,668 KB**；`makensis` 3.08-3+deb12u1；体积门 **209,715,200 B 通过**（余 89,355,198 B）、软线 178,257,920 B 未超（余 57,897,918 B）；**未签名**（代码签名排 M2）；安装到 `%LOCALAPPDATA%\Programs\HEHYMD`（per-user、不弹 UAC）；生成北京 **2026-11-22 15:48:20**（文件 mtime；UTC 07:48:20）；打包 HEAD `1d65db7`。
- 测试文档包 `release/HEHYMD-0.22.0-test-docs.zip`：**170,235 B**，SHA-256 `7d2480d8021c8b6b39e90846466b854933f12c4931db6ba6c6a0aabc242ea600`，**6 条目**（`unzip -t` 无坏条目），条目 mtime 全钉 **`2026-11-22T07:41:37Z`**（DOS 2 秒粒度记 07:41:36）＝打包 HEAD `1d65db7` 提交时刻，解出合计 1,679,578 B，生成北京 **2026-11-22 15:56:16**（UTC 07:56:16）；由官方打包链 `scripts/lib/zip.mjs` 的 `writeZip` 生成，连打两次 `cmp` **逐字节相同**；打包 HEAD `1d65db7`。
  - `0.22.0-checklist.md`（清单定稿）＝`tests/manual/0.22.0-checklist.md`，**18,735 B**，sha256 `35f5d7c763e1430a7b8c94c73ca1a4572b536df07c80a3a64ab5f6c926604e3d`——**判红门通过**：包内件与入库件 sha 逐位相同、`cmp` 逐字节相同（QA 独立复核同值）。
  - `list-markers.md` **15,354 B**，sha256 `7b6fc69d3dedeef8cef84b34b51e69125c553067f54c891587479652d233773d`；
  - `210-blocks.md` **33,541 B**，sha256 `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`；
  - `1200-blocks.md` **195,427 B**，sha256 `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`；
  - `big.md` **578,894 B**，sha256 `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`；
  - `5000-blocks.md` **837,627 B／50,005 行**，sha256 `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`。
- 保留两版：`release/` 现 **4 个交付文件＋3 个夹具目录**＝0.22.0 两件（setup 120,360,002 B／test-docs 170,235 B）＋0.21.0 两件（setup `120,293,620 B`／`b7eb5de7…a4a9`、test-docs `167,812 B`／`8fb35a16…9fa7`）；0.19.0／0.20.0 六件由 `applyRetention` 自动清掉（非手删），三个夹具目录未动。

## 0.21.0（2026-11-22）

出包基线：**打包 HEAD `d8d05e5`**（出包前 `git status --porcelain` 0 行；两件同该树打出；提交时刻 UTC 2026-11-22 03:22:07＝北京 11:22:07）。`e666500`（0.20.0 打包 HEAD）→`d8d05e5` 共 **62 笔**，**产品面 17 个文件**：`apps/desktop/src/renderer/src/App.tsx`（+60/−1）、`.../editor/MarkdownEditor.tsx`（+8）、`.../testing/test-bridge.ts`（+16/−9）、`.../services/browser-file-service.ts`（+38/−3）、`.../services/virtual-workspace.ts`（+83/−3）、`.../services/index.ts`（+6/−1）与三份对应测试；`packages/widgets/src/registry/instance.ts`（+96/−5）、`.../registry/metrics.ts`（新增 43）、`.../registry/image-size.ts`（新增 38）与两份对应测试；`themes/widgets.css`（+21/−2）与 `themes/src/tokens.test.ts`（新增 20）；另加两处 manifest 的版本行（`3694229`）。**不进包**：`scripts/**`（zip 停出硬闸 `405ecde` 与 CI 闸 `a524b6a` 都在打包之后落库，与包内容无关）、`tests/**`（e2e spec、`tests/manual/**` 清单与归档卷）、`docs/**`；其余全是票面、清单与文档。

打包过程一条如实记录如下：首次出包被 setup 出包链自身的**版本三处一致校验**拦下（`[dist:win:setup] 失败：三处版本源不一致，拒绝出包：`／`版本错位：package.json version=0.21.0，使用说明版本行=0.20.0`），没有生成任何产物、`release/` 未受影响；QA 提交两件补件（commit `d8d05e5`：把 `tests/manual/使用说明.txt` 改成 0.21.0，并把 `tests/manual/0.21.0-checklist.md` 入库）后，同一命令重跑 `EXIT=0`。出包命令原文：`pnpm build && node scripts/dist-win-nsis.mjs --electron-dist /tmp/electron-win45 --out-dir /tmp/hehymd-0210-out`（`--out-dir` 用于绕开打包脚本内的 `applyRetention`，避免动 `release/` 旧件）。

单元测试（Packager 亲自跑）：`pnpm test` **EXIT=0，210 个测试文件／2,687 条用例全过**（北京 2026-11-22 11:44:05 起，17.06s，HEAD `a524b6a`；该 HEAD 与打包 HEAD `d8d05e5` 的差集只有 `scripts/**` 三件与 `tests/manual/0.21.0-container-readings.md`，**产品面零文件**）。端到端（e2e）测试：**QA 自跑全量**（不是 Runner 那一发）**HEAD `d8d05e5`，`Running 324 tests using 4 workers` → 324 passed／0 failed／0 skipped／0 flaky、`E2E_EXIT=0`，3.6 分钟**（holder `QA-0210-head2b-3356969`，`reuseExistingServer` 关闭、78 个 spec 显式列全、跑前／取锁后／跑后 4173 端口全空、跑前跑后 HEAD 同为 `d8d05e5`）；C5 `m1-125-theme-tab-restore.spec.ts:77` ✓、C4 `m1-125-theme-widgets.spec.ts:196` ✓，`Expected to fail, but passed` 0 处。全量跑在**源码树**（vite dev server），不在包内产物上。版本三处一致 **0.21.0**：根 `package.json`／`apps/desktop/package.json`／`tests/manual/使用说明.txt` 第 4 行 setup 名与末行版本（前置校验 `problems=[]`）。真机验收清单：`tests/manual/0.21.0-checklist.md`（QA 定稿 v1，13,114 B／sha256 `0007b459eba8dc417c00e5b01430728d7a93c0b93a4142b9985af45d7f756b91`，主验 M1-145 一格＋估高四条抽验＋安装与覆盖升级各一格）；容器侧读数归档卷 `tests/manual/0.21.0-container-readings.md`（HEAD `7420357`）。**本版交付形态换代＝setup 唯一交付＋test-docs 两件**（zip 停出），产品面五票（M1-145／146／147／148／149）＋一条内部面（M1-144），**不含任何性能提速承诺**。

### 变更

- **多标签切换后选区不保留（M1-145；本版第一优先，0.20.0 真机红）**：症状是选中一段文字、点到另一个标签再切回来，选区不见了。定责读数＝state 在、绘制没画（`f3302ee`）；修法＝切标签后把焦点交回编辑器，**只在「切走前焦点本来在编辑器内」时交**（键盘激活标签时按规矩不抢焦点）。修复链 `58b7344`（焦点交回＋`MarkdownEditorHandle.hasFocus()`）→`3ffc40c`（点当前已活动的标签也清 pending 并把焦点交回）→`f27f4a0`（`tab__label` 的 `onMouseLeave` 清 pending，拖出去视为放弃）；判据链 `722c0a5`（四条腿：真实点标签切回／程序化切回对照／焦点交回机理／点当前活动标签）→`9c9fda5`→`dc8d998`（撤硬焦点断言、焦点降 readout，leg3 保留机理硬断，新增 leg5 键盘聚焦标签栏后点另一标签不抢焦点）。判红只看「切回来选区消失」，前三条腿在修复前树上为红、第四条在 `3ffc40c` 前为红。**真机复验未回**，票面按 Chief 令保持未关、等真机那一格。
- **图片加载前先占位，加载后不再跳（M1-146，`28875ca`）**：此前图片块在 `load` 之前按单行估高，图一进来整篇内容往下窜。本版给块级未 `load` 图片挂骨架占位盒（估高与 3 行盒下限取大，防单行盒被 strut 吞掉），`load`／`error` 后清盒并 `requestMeasure`；同一 URL 第二次渲染直接写 `width`／`height`（会话内 `Map`，上限 4096），避免图片解码后又跳一次。`themes/widgets.css` 加骨架微光规则，**token 值零变更**。e2e 五腿（未 load 占位盒／load 后补偿链／会话内尺寸缓存／lazy 不变／M1-92 降级），判据按 QA 订正口径量「tile 内容高 > 1.2×自校准行盒高」与「补偿链量 `.cm-scroller` `scrollHeight` 且用长夹具」。
- **mermaid 图切主题不闪骨架高度（M1-147，`3ba26a9`）**：骨架盒此前按默认估高，切主题重渲染时可见一跳。本版把**实测高度按「主题无关键」（源码哈希）记缓存**，切主题时骨架先用上次实测高，`0`／`NaN` 不记，同步路径零测量；SVG 仍按含主题的键存（配色不同不串）。判据根由 `fe2c85d` 修正：同 key 二次骨架产品不可达，故高度与 SVG 用两套键。
- **表格估高补每行 padding／border 项（M1-148，`542439e`）**：表格块估高原先漏算单元格的上下内边距与边框，每多一行累计偏小，滚动时可见微跳。本版按 `--md-space-1 × 2 ＋ collapse 摊 1px` 补进去，公式钉住＋形状断言先红后绿；换行造成的残差只记录、不设门。
- **图片占位盒残留（M1-149，`e817313`）**：`update` 把一张已加载的图换成同步 `complete` 的另一张时，旧加载占位盒会留在块里。修法＝`render()` 顶部 `cancelAsync()` 之后立刻清占位盒，并补一条「换同步 complete 图不残留」用例（先红后绿）。属 M1-146 连带实现缺陷。
- **浏览器腿 `fileService.readText` 缺口（M1-144，`142c498`；内部面、用户不可见）**：浏览器（非 Electron）腿的 `readText` 改为从虚拟工作区表读，键口径经 `normalizeVirtualPath` 归一化后分档定位（精确→段边界后缀→唯一同名），最高档并列时返 `null` 不猜；`mtimeMs` 按契约缺省、不伪造；桥口径不改、仍逐字同串。e2e 17 passed、契约 `{ text }`。
- **M1-150 定性＝判据缺陷、产品缺陷不成立（产品码零改）**：C5 守卫腿（`m1-125-theme-tab-restore.spec.ts`）红，根因是断言断的是视口覆盖而不是主题色——M1-147 让估高更准之后这条断言的位置依赖暴露出来。QA 订正笔 `ee3af9a`（换 `.cm-line.cm-md-hr--rendered` 定位＋主题色断言）后转绿；`3ba26a9` **不回滚**，产品码零改动。
- **交付形态换代（用户可见）**：锋哥 2026-11-22 定「以 exe 安装包为唯一使用载体」（Chief 本群 #24511，`ae63eee` 落档）——**自 0.21.0 起只出 `setup.exe` ＋ `test-docs.zip`**，免安装 zip 停止出包（脚本留作回溯、逻辑不删，`405ecde` 起 CLI 入口硬闸只认 `ALLOW_ZIP_BUILD=1`）。已装旧安装版的直接跑新安装包覆盖升级；之前用 zip 版的直接装 setup、装完把旧解压目录整个删掉，配置与文稿都在 `%APPDATA%\HEHYMD`、不需要迁移。

### 已知问题与诚实边界

- **真机面未验，真机验收前不写「本版全绿」**：清单五格全在真机侧（版本行、M1-145「选中→切标签→切回仍高亮」、估高与图片四条抽验、安装、0.20.0／zip 老用户→0.21.0 覆盖升级）。团队侧读数只到「单元 210 文件／2,687 条＋QA 全量 e2e 324 条」。
- **M1-145 只到机读面**：修复链与五条腿在容器里绿，**真机那一格未回**；票面按 Chief 令保持未关，不预设通过。
- **全量 e2e 跑在源码树、不在包内产物上**：324 passed 证明的是 `d8d05e5` 源码树的行为；包内是同一产品面的 asar 产物，但「装出来的 exe 里也这样」要真机验。
- **`ASAR_SHA256` 是间接证据**：`6a953fcb…e6e637` 取自打包前 `win-unpacked/resources/app.asar`（与打包链日志逐位相同），证明「被打进去的是这份 payload」，**不**证明「从 `setup.exe` 里解回来逐文件对过」——容器无 `7z`，真机可在安装目录比一次 `resources\app.asar` 的 sha。
- **`tests/manual/使用说明.txt` 不进 setup**：它只作版本三处一致校验的第三个来源，NSIS 链不把它装进包；zip 停出后它不进任何交付件。本版改它不影响包内容，所以没有因此重打。
- **retention 本版未跑**：`release/` 现 **8 件**＝0.21.0 两件＋0.20.0 三件＋0.19.0 三件（`fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 三个夹具目录未动）；0.19.0 三件何时清，等 0.21.0 真机验收通过后由 Chief 下令，本版不手删。
- **性能面本版无承诺**：M1-146／147／148 改的是估高与占位，收益是「滚动、切主题时内容不跳」的观感，真机读数未回；**不含任何提速结论**。
- **`0.21.0-checklist.md` 末尾「容器侧已核」是占位句**：冻结后回填必然撞「包内 sha＝入库 sha」门，故本版读数改落归档卷 `tests/manual/0.21.0-container-readings.md`；0.22.0 手册要把该行在冻结前写成实句。

### 包信息

- 主交付 `release/HEHYMD-0.21.0-setup-x64.exe`：**120,293,620 B（114.7 MB）**，SHA-256 `b7eb5de788f8d824e0257aade4c65f4d8d82c3dce2f254fc80bd2cafa071a4a9`，PE FileVersion＝ProductVersion **0.21.0**（用 `resedit` 直接读取产物，语言块 2052/1200、ProductName=HEHYMD、FileDescription「HEHYMD 安装程序」），`ASAR_FILES=479`／`ASAR_SHA256=6a953fcbd56d3942728a67863577f08ae63737bb1b301f4bd3b166e60ca6e637`（asar 文件本体 24,605,681 B、packed 24,477,621 B，包内 `package.json` version 0.21.0、`main=out/main/index.js`、`node_modules` 叶子 0；**间接证据**，口径同上）；payload **398,997,892 B**、NSIS `EstimatedSize` **389,646 KB**（同一 payload 体积按 KB 取整）；`makensis` 3.08-3+deb12u1；体积门 **209,715,200 B 通过**（余 89,421,580 B）；**未签名**（代码签名排 M2）；安装到 `%LOCALAPPDATA%\Programs\HEHYMD`（per-user、不弹 UAC）；生成北京 **2026-11-22 11:32:07**（文件 mtime）／报告取 **11:32:08**（UTC 03:32:08）；打包 HEAD `d8d05e5`。
- 测试文档包 `release/HEHYMD-0.21.0-test-docs.zip`：**167,812 B**，SHA-256 `8fb35a1663b07a9e10c507f9e76c59b0dca210ec4b9d482cc5bb65bb39e89fa7`，**6 条目**（`python3 zipfile.testzip()` 无坏条目），条目 mtime 全钉 **`2026-11-22T03:22:07Z`**（DOS 2 秒粒度记 03:22:06）＝HEAD `d8d05e5` 提交时刻，生成北京 **2026-11-22 11:28:10**（UTC 03:28:10）；由官方打包链 `scripts/lib/zip.mjs` 的 `writeZip` 生成，连打两次 `cmp` **逐字节相同**；打包 HEAD `d8d05e5`。
  - `0.21.0-checklist.md`（清单定稿 v1）＝`tests/manual/0.21.0-checklist.md`，**13,114 B**，sha256 `0007b459eba8dc417c00e5b01430728d7a93c0b93a4142b9985af45d7f756b91`——**判红门通过**：包内件与入库件 sha 逐位相同，`cmp` 逐字节相同（QA 独立复核同值）。
  - `list-markers.md` **15,354 B**，sha256 `7b6fc69d3dedeef8cef84b34b51e69125c553067f54c891587479652d233773d`（取自 `tests/manual/fixtures-0.17.0/`）；
  - `210-blocks.md` **33,541 B**，sha256 `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`（`tests/manual/fixtures-0.10.0/`）；
  - `1200-blocks.md` **195,427 B**，sha256 `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`（`tests/manual/fixtures-0.12.0/`）；
  - `big.md` **578,894 B**，sha256 `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`（四份候选副本字节与 sha 完全一致）；
  - `5000-blocks.md` **837,627 B／50,005 行**，sha256 `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`（与 0.20.0 test-docs 同名件同值）。
- 保留两版：`release/` 现 **8 件**＝0.21.0 两件（setup／test-docs）＋0.20.0 三件（setup `120,292,678 B`／zip `154,961,577 B`／test-docs `167,049 B`）＋0.19.0 三件（setup `120,365,773 B`／zip `154,957,997 B`／test-docs `169,939 B`），旧 6 件字节与 sha256 与 0.20.0 记档逐位相同、零变化（拷贝前后各核一次）；`fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 三个夹具目录未动。**retention 本版未跑**，见上节。

## 0.20.0（2026-11-22）

出包基线：**打包 HEAD `e666500`**（出包前 `git status --porcelain` 0 行，三件同该树打出；提交时刻 UTC 2026-11-21 16:40:28＝北京 2026-11-22 00:40:28）。`e809591`（0.19.0 打包 HEAD）→`e666500` 共 **125 笔**，**产品面只有 M1-143 一条线**：新增 `packages/editor-core/src/scroll-restore.ts`（437 行）＋`packages/editor-core/src/index.ts`（+22 导出面）＋新增 `packages/editor-core/src/scroll-restore.test.ts`（698 行）；`apps/desktop/src/renderer/src/editor/MarkdownEditor.tsx`（106）、`.../App.tsx`（45）、`.../editor/document-sessions.ts`（+28）与 `document-sessions.test.ts`（+42）、新增 `markdown-editor-reload-scroll.test.tsx`（115）、`testing/test-bridge.ts`（+88）与新增 `testing/test-bridge.reload-from-disk.test.ts`（99）；`tests/e2e` 新增 `m1-143-tab-switch-large-doc.spec.ts`／`m1-143-reload-scroll-top.spec.ts` 并扩写 `tabs.spec.ts`／`bridge.ts`。**不进包**：`scripts/dist-win-nsis.mjs`／`dist-win-zip.mjs`／`scripts/lib/electron-win-dist.mjs`／`scripts/electron-win-dist.test.mjs`（M1-141 出包链）与 `tests/perf/**`（M1-127／M1-142 跑批装置）；其余全是票面、ADR-0021、spec、清单与文档。单元侧（Packager 第一手）：`pnpm test` **EXIT=0，207 个测试文件／2,646 条用例全过**（北京 2026-11-22 00:50:08 起，16.68s；跑前跑后 HEAD 同值 `e666500`、工作树 0 行）。e2e 侧：**全量跑批 EXIT=0，76 个文件／313 条用例＝313 passed／0 failed／0 skipped／0 flaky**（Runner 第一手，HEAD `935166a`，2026-11-22 北京 01:00:01 起跑、用时 3.6 分钟；持通道锁 `Runner-full-e2e-3232378`、`reuseExistingServer` 关闭由 Playwright 自管 4173、跑前跑后各验一次端口 `000`、日志不接管道；对比 0.19.0 的 73 文件／309 条，增量为这几轮 spec 新增（含 M1-143 δ 恒定性一条，该条在全量里确实执行并 1 passed），不是漏收）。全量跑在源码树（vite dev server）而非包内产物；产品面自打包 HEAD `e666500` 起零改动（HEAD `935166a` 的 `scroll-restore.ts` sha256 仍 `e1e89ddb…4a84`，`apps`／`packages`／`themes` diff 0 文件），故该读数对 0.20.0 产品面成立。M1-143 的四条专判腿另作专判证据保留（原在 `tests/e2e/README.md`「M1-143 转绿」段，落盘 HEAD `ed560d1`，同一产品面）：① 400 行腿 `LEG400_EXIT=0`／1 passed（5.9s）`finalTop=5497=target`、`finalDelta=0`、`deltaPx=8`、`frames=2`、`writes=1`、`stopReason='settled'`、`anchorTopMinusCapture=0`；② 大文档主判据③ `LEGMAIN_EXIT=0`／1 passed（17.6s）`caretInView=true`、`topBlock 1071=1071`、`caretBlockAfter=1075`、`delta=75625`、`docLength=627417`、`trajectoryFrames=147`；③ 让路腿 v4 正常态 `GREEN_EXIT=0`／1 passed（15.6s）`stopLatencyFromWheelEventMs=0.2`、`writesAtWheel=1=writesStable=1`、`writesAfterStop=0`、`controlWheelMovedPx=900`、`gateToWheelEventMs=0.6`，注入态 `INJECT_EXIT=1` 三条全红 3/3（`cancelled`／`1→2`／`1057.4ms`，`swallowed=3`）；④ reload 腿 `LEGRELOAD_EXIT=0`／1 passed（5.1s）`scrollBefore=7755`、`scrollAfter=0`。登记面 `--list` **312 条／75 文件**（`LIST_EXIT=0`，本轮页内零新增用例——两新增 spec 与既有 `tabs.spec.ts` 扩写均记在既有条目名下）。判绿双条件（大文档自然转绿＋400 行仍绿）同树成立，Chief 于本群 UTC 2026-11-21 16:37 判「**M1-143 判定通过**」，关票笔 `8ee4580`。版本三处一致 **0.20.0**：根 `package.json`／`apps/desktop/package.json`／`tests/manual/使用说明.txt` 第 4 行 setup 名与末行版本（前置校验 `problems=[]`／`EXIT=0`，Host 与 Packager 各跑一次）。真机验收清单：`tests/manual/0.20.0-checklist.md`（QA 定稿 v1，91 行／11,365 B／sha256 `bd8ac0003da49de40bdb53a9419b2756432eac3cb14873f2d65dddb5254aaa4d`，真机恰好五格）。本版交付＝**setup 主交付＋zip＋test-docs 三件**；产品面一项（M1-143），**不含任何性能提速承诺**。

### 变更

- **大文档切走标签再切回：滚动位置与光标落点复原（M1-143；ADR-0021）**：0.19.0 真机症状是 5,000 块级大文档切走再切回后落点错、光标跑出视口。根因按实现链逐处收口：`c30cc96`／`bbdbaca` 修**量纲混算**（`coordsAtPos` 的视口系读数直接减 `lineBlockAt` 的文档系块顶，`deltaPx` 恒偏约 738px，派发被钳到边界、每帧重派打满帧上限）；`00c0863` 把**用户滚动优先**做成不变量（滚轮事件一到即 `stop('user-scroll')`，此后不再写像素）；`e8ac970` 把左轴写提前到恢复首帧；`ca432a3` 补 reload 桥（`reloadFromDisk` 后显式归零，回到文档顶）。载体重写记在 `6889a76`。**用户可见口径（清单 §2 两格）**：① 5,000 块档两标签来回切，切回位置＝切走那一刻、光标那行在视口内；② 切回瞬间自己滚滚轮必须跟手、之后不被拉回。切走标签、编辑中、滚动中、reload 四种入口共用同一恢复语义。
- **测试面随包入库（用户不可见）**：`scroll-restore.ts` 的纯函数层单测 698 行（采集／换算／写回／让路四段，含 δ 定值与视口钳位），渲染层 `markdown-editor-reload-scroll.test.tsx` 覆盖 reload 归零，测试桥 `test-bridge.reload-from-disk.test.ts` 覆盖桥路径；e2e 两条 M1-143 腿（切换／reload）＋既有 `tabs.spec.ts` 扩写。登记面 **312/75**。
- **出包链（不进包，仅记过程事实）**：M1-141 修成**默认解析 Electron 发行目录**（五级解析链，解析不到在起 builder 前红），自本版起出包不再需要人手传 `--electron-dist`；0.19.0 那三次 SIGTERM（`EXIT=143`）的根因就此关闭。本版三件实物由 `e666500` 树按 zip → setup → test-docs 一次出齐。

### 已知问题与诚实边界

- **恢复生效的那一毫秒窗内到达的第一下滚动可能被覆盖一次**（毫秒级、同一测量拍，ADR-0021 已登记，清单 §5 明写**不算红**）：判红只看「你滚了它不跟」与「滚完又被拉回去」，这两条实测不成立（让路腿正常态 `stopLatencyFromWheelEventMs=0.2`、`writesAfterStop=0`）。
- **全量 e2e 已跑通，但跑在源码树、不在包内产物上**：HEAD `935166a` 全量 **76 文件／313 条＝313 passed／0 failed／0 skipped／0 flaky、EXIT=0、3.6 分钟、红清单空**（2026-11-22 北京 01:00:01 起，Runner 持锁跑，这是 0.20.0 首次全量；距打包 HEAD `e666500` 只多出 QA 的 δ 用例与文档提交，产品面零改动）。它与四条专判腿是两件事：专判腿证 M1-143 这一条线的落点与让路，全量证「没有不认识的失败」；两者都不等于真机五格已过。
- **真机面未验，真机验收前不写「本版全绿」**：五格全在真机侧（版本行、5,000 档切标签落点、切回后滚轮跟手、继承四点抽验、0.19.0→0.20.0 覆盖安装），团队侧读数只到「单测 207 文件／2,646 条＋四条专判腿」。
- **0.19.0→0.20.0 覆盖安装＝本版首验读数未回**：判据写在清单 §4（不卸载直接覆盖装），读数未回不预设通过。
- **`ASAR_SHA256` 是间接证据**：值取自打包前 `win-unpacked/resources/app.asar`，证明「被打进去的是这份 payload」，**不**证明「从 `setup.exe` 里解回来逐文件对过」；真机可在安装目录比一次 `resources\app.asar` 的 sha。
- **性能面本版无承诺**：M1-127（47k 档键入延迟）归因仍在 spec 阶段，M1-142 的 parse 归因 H4 为「有条件通过」且 `buildParsed` 阳性对照未过——**0.20.0 不含任何提速结论**，看到的延迟改善不作承诺。
- **装置历史（账面留档，不影响包内容）**：M1-143 本票装置三次失败（含一次字段取值问题 `domLine.domTop=null`，测试侧探针取值问题、产品侧由 `anchorTopMinusCapture=0` 直证覆盖）；让路腿闸门曾在 v3「等帧」弱判下假绿，v4 改为页内派发 wheel 走产品同一冒泡监听器——**不许改回 v3**。

### 包信息

- 主交付 `release/HEHYMD-0.20.0-setup-x64.exe`：**120,292,678 B（114.7 MB）**，SHA-256 `f68deecd8db5be330eee9f446b06a6ad2583109319025c4506cbcdc946cfaa7f`，PE FileVersion＝ProductVersion **0.20.0**（用 resedit 独立读，语言块 2052/1200、ProductName=HEHYMD），`ASAR_FILES=479`／`ASAR_SHA256=0e8a22e977d0a54d4a3973648c6cb0cbe7311b47a40248d9b0a01b96a9797655`（**间接证据**）／`ASAR_PACKED_PATH=resources/app.asar`，makensis **3.08-3+deb12u1**，打包 HEAD **`e666500`**，生成北京时间 **2026-11-22 00:48:04（UTC+8；UTC 16:48:04）**，`SETUP_EXIT=0`。体积门硬线 209,715,200 B 过（余 89,422,522 B）、软线 178,257,920 B 未超（余 57,965,242 B）。`ASAR_FILES=479` 与 zip 的 `resources/app/**` 479 条目交叉相等（间接证据成立）。四数由出包笔机读、Packager 按实物独立复算。
- zip `release/HEHYMD-win-x64-0.20.0.zip`：**154,961,577 B（147.8 MB）**，SHA-256 `16f691f474086047c638c8901ed4fb5a0285b0d8addb51fb78d11b2e2d2f801a`，**504 条目**（Packager 按 listing 分解＝**顶层 22 件＋`resources/app/**` 479＋`locales/` 3**，`unzip -t` 无坏条目，`ZIP_EXIT=0`、`verify-package` EXIT=0），`resources/app/` 为解包形态、**无 `app.asar`**，包内 `resources/app/package.json` version **0.20.0**，包根 `使用说明.txt` **1,498 B／sha256 `b3889643e1a08638e219954a48366b4e4162b1fef477c980b0aa5d021fc86040`**、第 4 行 `1. 双击 HEHYMD-0.20.0-setup-x64.exe，按向导装完即可。`、末行「**版本 0.20.0**」，`node_modules` 条目 **0**，打包 HEAD **`e666500`**，生成北京时间 **2026-11-22 00:42:43（UTC+8；UTC 16:42:43）**。体积硬线余量 54,753,623 B、软线未超（余 23,296,343 B）。四数由出包笔机读、Packager 按实物独立复算（`stat`／`sha256sum`／`unzip -t`／包内 manifest 与 `使用说明.txt` 逐件解出比对）。
- 测试文档包 `release/HEHYMD-0.20.0-test-docs.zip`：**167,049 B**，SHA-256 `25577b2243e0ad9218917442debe77bb8f3c7335da75e01c0189a6e61ecf9055`，**6 条目**（`unzip -t` 无坏条目），条目 mtime 全钉 **`2026-11-21T16:40:28Z`（北京 2026-11-22 00:40:28）**＝HEAD `e666500` 提交时刻，zip 落盘北京 **00:49:07**，打包 HEAD **`e666500`**（出包前树面 0 行；同 stage 连打两次 `cmp` 逐字节相同）。六件：
  - `0.20.0-checklist.md`（清单定稿 v1）＝`tests/manual/0.20.0-checklist.md`，**11,365 B**，sha256 `bd8ac0003da49de40bdb53a9419b2756432eac3cb14873f2d65dddb5254aaa4d`——**判红门实跑通过**：包内件与入库件 `cmp` 逐字节比对 `CMP_EXIT=0`，sha 逐位相同（Host 另用 `git show HEAD:` 独立复核同值）；
  - `list-markers.md` **15,354 B**，sha256 `7b6fc69d3dedeef8cef84b34b51e69125c553067f54c891587479652d233773d`；
  - `210-blocks.md` **33,541 B**，sha256 `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`；
  - `1200-blocks.md` **195,427 B**，sha256 `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`；
  - `big.md` **578,894 B（10,000 行）**，sha256 `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`；
  - `5000-blocks.md` **837,627 B／50,005 行**，sha256 `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`（按官方链从库内 `1200-blocks.md` 现场重生成，字节数／行数／sha 三数全对，且与预取副本 `cmp` 相同；`grep -c '^```'`＝10,000。清单 §2 两格靠这一件，缺它则本版清单不可执行）。
  - 五件夹具从 `release/HEHYMD-0.19.0-test-docs.zip` 解出后逐件核 sha，清单从入库件取；六件同 stage、mtime 统一钉死，用官方打包链 `scripts/lib/zip.mjs` 的 `writeZip` 一次打出。
- 保留两版：`release/` 现 **6 件**＝0.20.0 三件（setup／zip／test-docs）＋0.19.0 三件（`HEHYMD-win-x64-0.19.0.zip` 154,957,997 B、`HEHYMD-0.19.0-setup-x64.exe` 120,365,773 B、`HEHYMD-0.19.0-test-docs.zip` 169,939 B）；0.18.0 三件由出包动作按「保留最近两版」语义**自动清掉**（非手删），`fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 三个夹具目录未动、无 `.part` 残留。

## 0.19.0（2026-11-21）

出包基线：**打包 HEAD `e809591`**（冻结点；出包前后 `git status --porcelain` 均 0 行）。`0bc0048`（0.18.0 打包 HEAD）→`e809591` 共 50 笔，其中**产品面只有 `packages/editor-core/src/syntax.ts`（M1-99 甲案 `ac00ca7`，+26/−6）＋三份新增测试文件＋`packages/editor-core/DESIGN.md`（内存有界性论证）＋两处 manifest 的版本行（`7e33d38`，0.18.0→0.19.0）**，另 `scripts/lib/asar-header.mjs`／`scripts/asar-header.test.mjs`／`scripts/dist-win-nsis.mjs`（M1-140 的 asar 守卫，**不进包**：包内 `scripts` 条目 0），其余全是票面、ADR、清单与文档。单元侧：`pnpm test` **EXIT=0，203 个测试文件／2,582 条用例全过**（Packager 第一手，北京 19:31:03–19:31:18；跑前 HEAD `9477833`／跑后 `6999ad4`，窗口内仅一笔票尾文档提交，`apps/desktop/src`／`packages`／`themes` 零改动）。e2e 侧：全量跑批 **EXIT=0，73 个文件／309 条用例＝309 passed／0 failed／0 skipped／0 flaky**（QA 第一手，2026-11-21，`--workers=1`、持锁、用时 10.4 分钟，11:19:34→11:30:02Z＝北京 19:19:34–19:30:02；跑前跑后 HEAD 同值 `9477833`，4173 跑前跑后各验一次 `000`，日志不接管道）。两条本批专判取的是**同一次全量跑**的 QA-READOUT 行，不是另跑：① 稳态重算轮数 `roundEnd{totalBuilds:15, blocksBuilt:15, maxPerBlock:1}`＝**1 ≤ 2 成立**（阈值行 `maxReconstructRounds:2`）；② 静默窗后真实键入一轮的广播增量 `roundTyped{totalBuilds:1, blocksBuilt:1, maxPerBlock:1, highlightInitiated:0}`＝**增量 0 成立**（该轮确有 1 次块构建，证明测量装置非空）。版本三处一致 **0.19.0**：根 `package.json`／`apps/desktop/package.json`／`tests/manual/使用说明.txt` 末行。真机验收清单：`tests/manual/0.19.0-checklist.md`（QA 定稿 v1，附录 B 的「包内 checklist sha＝入库 sha」门**自本版正式生效**且已实测通过，见包信息）。本版交付＝**setup 主交付＋zip＋test-docs 三件**；产品面一项（M1-99），性能面不含任何提速承诺。

### 变更

- **带 lang 代码块超过缓存上限的大文档：高亮通知收敛，不再每帧淘汰—重填空转（M1-99 甲案，`packages/editor-core/src/syntax.ts`；ADR-0020 Decision 1／2／4）**：此前缓存按条淘汰（M1-98 的 cap 4096）把某个带 lang 的块剔出后，下一帧它又被重新拉进缓存并触发一次 syntaxReady 广播，于是块数超过上限时每帧都在「淘汰→重填→再淘汰」之间来回，通知永不收敛——窗口表现为持续卡顿、静置也不降 CPU。本版把**淘汰过的块记入集**（`cappedOut`），重填时**静默**（不再发通知），换文档时与缓存**同清**（堵跨文档碰撞面）；接口零变化。模块契约层判据（Core 单测承担）：rotation 收敛两腿摘壳后 **2 passed／EXIT=0**、≤cap 守卫腿 **4/4**、装载通知守卫 N=120／5000 均＝1、换文档腿「淘汰史→同清→合法 fill 必广播」。**用户可见口径（清单 §2 四组）**：① 打开 5,000 带 lang 块档**不卡死、不白屏**；② 滚动和编辑时**颜色不掉**、不闪断超过 1 秒；③ 静置 10 秒后 CPU **能降下来**、不持续空转；④ 换文件或切标签**不串色**。**超上限块晚一帧上色是既定语义、不算红；一直不恢复才是红。**
- **母票另附内存有界性论证（`packages/editor-core/DESIGN.md` §10）**：淘汰登记集随缓存同界（≤ cap 条），不随文档块数线性增长；`MAX_CACHED_BLOCKS` 的注释同步收口到 ADR-0020 的有界降级契约。用户不可见。
- **测试面三件随包入库（用户不可见）**：`syntax.rotation-convergence.test.ts`（轮转终止）／`syntax.eviction-registry.test.ts`（淘汰登记与同清）／`preview.syntax-ready-zero-recall.test.ts`（装载零重调）；e2e 侧新增 5,000 带 lang 块收敛腿与两条专判腿（`tests/e2e/m1-99-extreme-convergence.spec.ts`，登记面 309/73）。

### 已知问题与诚实边界

- **文档不变时「手动广播」的严格验证没有桥钩子（已知边界，不立票）**：e2e 桥没有 force-notify 入口，端到端只能在真实事件上取数，故端到端判据定为「`maxPerBlockSinceReset ≤2`」与「真实键入一轮增量＝0」；模块契约层的严格验证由 Core 的单测承担。要端到端严格验证需另立钩子票，本版不承诺。
- **47k 档键入延迟**：本版只做收敛，不做提速承诺；A-scope 归因转 M1-127／0.20.0。出包后在**出货实物**（zip 内 `resources/app/out/renderer`，index `d44ecaad…1af75a7`）上补测的 47k 档 `home` 光标腿 p50 中位 **11.65 ms ≤ 33 ms**、带 gate 行（cpu some `0.00`／io full `0.04`），该读数用于回填 M1-99 验收②，**不是本包出包时的门禁**。40k 两腿绝对值偏出 36 ms（64.05／69.6），按「敏感带、负载更高」如实记，不作退化结论。
- **真机面未验，真机验收前不写「本版全绿」**：四条不变量、跨版本覆盖升级、日志取法都在真机侧（清单 §2、§6、§8），团队侧读数只到「单测 203 文件／2,582 条＋e2e 309 条」。
- **跨版本覆盖升级＝本版首验（0.18.0 欠账）**：0.18.0 setup→0.19.0 setup 不卸载覆盖装的判据写死在清单 §6，本版第一次可跑；读数未回不预设通过。
- **`ASAR_SHA256` 是间接证据**：值从打包前树面的 `win-unpacked/resources/app.asar` 算出，证明「被打进去的是这份 payload」，**不**证明「从 `setup.exe` 里解回来逐文件对过」；真机可在安装目录比一次 `resources\app.asar` 的 sha。
- **出包链注记（出包过程事实，不影响包内容）**：本版 setup 前两次在 `electron-builder --win dir` 阶段被外部 SIGTERM 打断（`EXIT=143`，约 83 秒），根因＝调用参数漏了 Electron 发行目录、builder 转去下载 Electron 卡在网络；第三次带 `--electron-dist` 跑通。该链已由 M1-141 修成默认解析（五级解析链、解析不到起 builder 前红），**0.20.0 起出包不再需要人手传参**；本版三件实物由 `e809591` 树打出，与这条注记无关。

### 包信息

- 主交付 `release/HEHYMD-0.19.0-setup-x64.exe`：**120,365,773 B（114.8 MB）**，SHA-256 `d73e789b0918577d8d2b41b76cf9fd4fc0ef042ab86603970ea2c3b409c7b8b3`，PE FileVersion＝ProductVersion **0.19.0**，`ASAR_FILES=479`／`ASAR_SHA256=fae0fc656330d58cb77f37f8b371dfea7f465e1a010c833ff64e513f22bcad3b`（**间接证据**）／`ASAR_PACKED_PATH=resources/app.asar`，makensis **3.08-3+deb12u1**，打包 HEAD **`e809591`**，生成北京时间 **2026-11-21 19:49:06（UTC+8；文件 mtime 11:49:06Z）**。体积门硬线 209,715,200 B 过（余 89,349,427 B）、软线 178,257,920 B 未超（余 57,892,147 B）。`ASAR_FILES=479` 与 zip 的 `resources/app/**` 479 条目同值（间接证据成立）。四数由出包笔机读、Packager 按实物独立复算。
- zip `release/HEHYMD-win-x64-0.19.0.zip`：**154,957,997 B（147.8 MB）**，SHA-256 `7497005bf784e760fc96e8b53b46ba3e5390c7f7a6acef727b892b703d94ce68`，**504 条目**（Packager 按 listing 分解＝**顶层 22 件＋`resources/app/**` 479＋`locales/` 3**，`unzip -t` 无坏条目），`resources/app/` 为解包形态、**无 `app.asar`**，包内 `resources/app/package.json` version **0.19.0**，包根 `使用说明.txt` **1,498 B／sha256 `455acde052fac964a9342425ae5d209d5e09e79e2f77672f9e3a1f6335736266`**、第 4 行 `1. 双击 HEHYMD-0.19.0-setup-x64.exe，按向导装完即可。`、末行「**版本 0.19.0**」，`node_modules` 条目 **0**，打包 HEAD **`e809591`**，生成北京时间 **2026-11-21 19:37:52（UTC+8；zip mtime 11:37:52Z）**。体积硬线余量 54,757,203 B、软线未超（余 23,299,923 B）。四数由出包笔机读、Packager 按实物独立复算（`stat`／`sha256sum`／`unzip -t`／包内 manifest 与 `使用说明.txt` 逐件解出比对）。
- 测试文档包 `release/HEHYMD-0.19.0-test-docs.zip`：**169,939 B**，SHA-256 `45340335587c523eff453bb5e597fe6a80e299723415d1797ca2779a4029b411`，**6 条目**（`unzip -tq` 无坏条目），条目 mtime 全钉 **`2026-11-21T12:10:00Z`（北京 2026-11-21 20:10:00）**，zip 落盘北京 **20:10:12**，打包 HEAD **`e809591`**（出包前树面 0 行）。六件：
  - `0.19.0-checklist.md`（清单定稿 v1）＝`tests/manual/0.19.0-checklist.md`，**17,792 B**，sha256 `0e12459b3e3fbb6acd0d979b757a9dbcfd0091950510d679cc5c3a8eb7264f13`——**附录 B 门实跑通过**：`cmp` 逐字节比对 `CMP_EXIT=0`，包内件与入库件 sha 逐位相同（该门自本版正式生效，0.18.0 遗留欠账结清）；
  - `list-markers.md` **15,354 B**，sha256 `7b6fc69d3dedeef8cef84b34b51e69125c553067f54c891587479652d233773d`；
  - `210-blocks.md` **33,541 B**，sha256 `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`；
  - `1200-blocks.md` **195,427 B**，sha256 `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`；
  - `big.md` **578,894 B（10,000 行）**，sha256 `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`；
  - `5000-blocks.md` **837,627 B／50,005 行**，sha256 `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`（§2 四组不变量全靠这一件，缺它则本版清单不可执行）。
  - 五件夹具从 `release/HEHYMD-0.18.0-test-docs.zip` 解出后逐件核 sha（`5000-blocks.md` 是生成式夹具、树面无 tracked 源，取包内件并按上表 sha 钉住），清单从入库件取；六件同 stage、mtime 统一钉死，用官方打包链 `scripts/lib/zip.mjs` 的 `writeZip` 一次打出。
- 保留两版：`release/` 现 **6 件**＝0.19.0 三件（setup／zip／test-docs）＋0.18.0 三件；0.17.0 两件由出包动作按「保留最近两版」语义**自动清掉**（非手删），`fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 三个夹具目录未动、无 `.part` 残留。

## 0.18.0（2026-11-21）

出包基线：**打包 HEAD `0bc0048`**（冻结点，出包前后 `git status --porcelain` 均 0 行）。单元侧：`pnpm test` **EXIT=0，200 个测试文件／2,575 条用例全过**（Packager 第一手，北京 17:57:06–17:57:26；用例不含时间断言）。e2e 侧：全量跑批 **EXIT=0，72 个文件／307 条用例＝307 passed／0 failed／0 skipped／0 flaky**（QA 第一手，2026-11-21，`--workers=1`、持锁、用时 10.1 分钟；跑前 HEAD `b5267e9`／跑后 `c79e8e7`，4173 跑前跑后各验一次 `000`，日志不接管道）。该窗口内北京 17:57:06–17:57:26 与上面那轮整仓单测重叠 20 秒，用例不含时间断言、本轮无超时类红。跑批窗口内 HEAD 只随纯文档提交漂移，`0bc0048..HEAD` 产品面（`apps/desktop/src`／`packages`／`themes`）零改动，故读数对 `0bc0048` 这个包成立。版本三处一致 **0.18.0**：根 `package.json`／`apps/desktop/package.json`／`tests/manual/使用说明.txt` 末行。真机验收清单：`tests/manual/0.18.0-checklist.md`（QA 定稿 v2，附录 A 数值格已按正式包回填）。本版交付形态换代：**`setup.exe` 主交付**＋zip（顶层一键安装脚本）＋test-docs 三件同批；产品面只两件——安装形态（M1-138／M1-140）与启动插桩（M1-139）。

### 变更

- **交付形态换代：NSIS 安装包成为主交付（M1-140；`scripts/dist-win-nsis.mjs`＋自写 `.nsi`）**：走 B 路——`scripts/fetch-nsis-linux.mjs` 从 Debian 现取现解 nsis `3.08-3+deb12u1` 与 nsis-common 到 `.cache/nsis-linux/`（不进库、不进 `release/`），`makensis` 直编自写 `.nsi`，**构建期全程不碰 wine、不要 root**；卸载器由 NSIS `WriteUninstaller` 在编译期生成（安装目录里的 `uninstall-HEHYMD.exe`），PE 版本资源由 `VIProductVersion`／`VIAddVersionKey` 写入。A 路（`electron-builder --win nsis`）判死、不落库，根因＝makensis 对 **≥256 字符 `!include` 绝对路径栈溢出**（最小复现 218 字符 OK／260 崩，3.0.4.1 与 3.12 同崩），**不是 glibc、不是版本**。六条安装行为：装到 per-user `%LOCALAPPDATA%\Programs\HEHYMD`、`RequestExecutionLevel user` 不弹 UAC、桌面＋开始菜单快捷方式（开始菜单 `HEHYMD` 文件夹内另有第二条「卸载 HEHYMD」，属预期的第二条）、`HKCU` 一条卸载项（`…\CurrentVersion\Uninstall\HEHYMD`，`NoModify`／`NoRepair`=1）＋应用键 `HKCU\Software\HEHYMD`、开机自启三处（`Run`／启动文件夹／计划任务）零写入、卸载保留 `%APPDATA%\HEHYMD`（期望行为，删了判红）。向导四页（WELCOME→DIRECTORY→INSTFILES→FINISH），目录页允许改路径；完成页「运行 HEHYMD」默认勾上。真机逐条核法见清单附录 A。
- **zip 顶层带一键安装／卸载脚本（M1-138；过渡形态，仍可解压直用）**：zip **顶层四件**＝`install-HEHYMD.ps1`／`uninstall-HEHYMD.ps1`／`安装 HEHYMD.cmd`（双击入口）／`卸载 HEHYMD.cmd`；只用 Windows 自带能力（cmd／PowerShell／`WScript.Shell`），不下载、不提权、只写 `HKCU`、不注册自启。装到与 setup **同一位置**、写**同一条**卸载项——两形态绝不能同机并存，换形态必须先卸旧（清单 §4）。`scripts/verify-package.mjs` 增门（`f3b76b8`）：包根缺任一件即判红，两个 `.ps1` 必须带 UTF-8 BOM；`--no-installer` 降为仅供人工取证历史包的逃生口（带它一律 EXIT=2，还须前置 `VERIFY_PACKAGE_MANUAL=1`，0.18.0 包带着即取证作废）。因此条目 **504＝0.17.0 的 500＋顶层四件**，`resources/app/**` 仍 **479**、`node_modules` **0**。
- **启动计时插桩 `startup-timings.log`（M1-139，用户不可见）**：每次启动向 `%APPDATA%\HEHYMD\startup-timings.log` 追加一行 JSON，字段 = `version`／`mode`／`totalMs`／`segments`（五段：`processToMainLog`／`mainLogToWindow`／`windowToFirstFrame`／`firstFrameToInteractive`／`interactiveToDocument`）／`firstDoc`（`kind`／`name` 截 80 字／`bytes`）／`timezone`／`tzOffsetMinutes`／`ts`。**冷启＝本次启动前该文件不存在**（即装完第一次），此后均记 `warm`，重启机器后文件还在也仍是 warm；保留最近 **20** 行（滚动语义由单测钉住，真机只需核「行数 ≤20、末行最近」）；某段没测到记 `null`、**不补零**，主进程 60s 兜底同样落一行带 `null` 的条目；写入发生在窗口可交互之后、异步。**只插桩、不动优化码**，本版不承诺启动提速；取法与逐格核法见清单 §8。

### 已知问题

- **启动慢未修（M1-139 只插桩）**：「仍要运行」到窗口打开十几秒的慢本版照旧；慢本身不判红，但须记秒数，读数随 `startup-timings.log` 一个文件回。
- **跨版本覆盖升级＝本版欠账**：0.17.0 及更早只有 zip、没有上一版 setup，直接跑新版 setup 覆盖装的判据已写死在清单 §7，等 0.19.0 补验，**不假造读数**。
- **三形态不验并存**：zip 直用／脚本安装／setup 共用同一 `%APPDATA%\HEHYMD`，三选一用；脚本安装与 setup 装同一位置、写同一条卸载项，同机并存会互相覆盖卸载项，换形态先卸旧。同机混放出问题只记现象、不判红。
- **未签名（Chief 裁：无证书）**：SmartScreen／安全软件拦截属预期、不判红；`setup.exe` 被拦概率高于 zip，走「更多信息→仍要运行」并记秒数。
- **性能面本包无账**：M1-99（>4,096 个带 lang 代码块同型不收敛的根治）／M1-105／M1-127 均推 0.19.0，收益不作承诺。
- **真机面未验，真机验收前不写「本版全绿」**：安装／卸载行为、快捷方式、HKCU 键、启动日志全在真机侧（清单 §1–§4、§7、§8、附录 A），团队侧读数只到「单测 200 文件／2,575 条全过＋e2e 见本节开头」。
- **`ASAR_SHA256` 是间接证据**：值从打包前树面的 `win-unpacked/resources/app.asar` 算出，证明「被打进去的是这份 payload」，**不**证明「从 `setup.exe` 里解回来逐文件对过」；真机侧可在安装目录比一次 `resources\app.asar` 的 sha。

### 包信息

- 主交付 `release/HEHYMD-0.18.0-setup-x64.exe`：**120,294,023 B（114.7 MB）**，SHA-256 `5d7a2aaecccb83abd861e6d75df958901bdf37558686ef6451353bc577dc0674`，文件头 `MZ`，PE FileVersion＝ProductVersion **0.18.0**（四段式 0.18.0.0；PE lang 2052），`ASAR_FILES=479`／`ASAR_UNPACKED=0`／`ASAR_SHA256=277351d5…d65a69b8`（首尾截取，**间接证据**）／`ASAR_PACKED_PATH=resources/app.asar`，makensis **3.08-3+deb12u1**，打包 HEAD **`0bc0048`**，生成北京时间 **2026-11-21 17:49:50（UTC+8）**。体积门硬线 209,715,200 B 过（余量 89,421,177 B），软线 178,257,920 B 未超。四数由出包笔机读、Packager 按实物独立复算（`stat`／`sha256sum`／PE 版本资源只读探针／`MZ` 头），不采信打包脚本日志。
- zip `release/HEHYMD-win-x64-0.18.0.zip`：**154,957,462 B（147.8 MB）**，SHA-256 `9d9001807ca18170b64868ed2b75ca81c4357da6577edfb1eb7e0630369672c8`，**504 条目**（我按 listing 分解＝顶层 22 件＋`resources/app/**` 479＋`locales/` 3，`unzip -t` 无坏条目），`resources/app/` 为解包形态、**无 `app.asar`**，包内 `resources/app/package.json` version **0.18.0**、包根 `使用说明.txt` 末行「**版本 0.18.0**」，包内 `HEHYMD.exe` **250,164,224 B／sha256 `66590db1913ec736c723350bf0c11d92c8ffb9bf3b18d397533be7a1858ecead`**、FileVersion＝ProductVersion **0.18.0.0**（PE lang 1033），`node_modules` 条目 **0**，打包 HEAD **`0bc0048`**，生成北京时间 **2026-11-21 17:45:15（UTC+8）**。体积硬线余量 54,757,738 B、软线未超（余 23,300,458 B）。
- 测试文档包 `release/HEHYMD-0.18.0-test-docs.zip`：**172,044 B**，SHA-256 `f28835f927071045de275a1caa1c855272d651bc5cf21e5b7bb49ad3890778b7`，**6 条目**（`unzip -tq` 无错，`writeZip` 同 stage 连打两次逐字节相同），条目 mtime 全钉 `2026-11-21T09:56:07Z`，生成北京时间 **2026-11-21 17:56:07（UTC+8）**。六件：
  - `0.18.0-checklist.md`（清单定稿件）＝`tests/manual/0.18.0-checklist.md`，**24,268 B／188 行**，sha256 `413c237a4a184d6a5f4f2a4f2a46ed6618bb8449ac2507f2e20f0edd10c17e6f`——**包内件与它入库那一版的 sha256 逐位相同**（交件前机核；该版为 `731bc7c` 之前入库的 v2，此后追加的附录 B 三行不随本批交付，见下条）；
  - `list-markers.md` **15,354 B**，sha256 `7b6fc69d3dedeef8cef84b34b51e69125c553067f54c891587479652d233773d`；
  - `210-blocks.md` **33,541 B**，sha256 `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`；
  - `1200-blocks.md` **195,427 B**，sha256 `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`；
  - `big.md` **578,894 B（10,000 行）**，sha256 `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`；
  - `5000-blocks.md` **837,627 B／50,005 行**，sha256 `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`。
- **首出的 test-docs v1 已作废**：169,478 B／`5ae0e4f19a6ea52e4bb91a6a5198d2100222653d87619fa6ef2d2ba535c9ff8e`／6 条目，包内清单是 **18,465 B／`6aee238b…` 的旧手册（v1）**——手册 v2 定稿比 test-docs 出包晚 4 分钟，装进去的是旧版，锋哥按旧手册装会看到附录 A 数值格是空的。重建为 v2 后重出，旧 hash 不再有效。据此写死两条：① 出包顺序 **「手册先定稿、test-docs 后出」**；② 交件前机核「包内 `<ver>-checklist.md` 的 sha256 ＝ `tests/manual/<ver>-checklist.md` 的 sha256」。**本批交付件停在 v2**：`731bc7c` 的附录 B 三行追加（机核门写法）**不随本批交付**，该门线自 **0.19.0** 起生效——不为三行说明重打 test-docs（重打会连带换掉票面、核对单、本页、手册附录四处的数）。
- 保留两版：`release/` 现 **5 件**＝0.18.0 三件（setup／zip／test-docs）＋0.17.0 两件（zip／test-docs）。0.16.0 两件由出包动作按「保留最近两版」语义**自动清掉**（非手删），`fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 三个夹具目录未动、无 `.part` 残留。

## 0.17.0（2026-11-21）

出包基线：**门禁基线 `22681d7`**——全量 e2e **EXIT=0**，72 spec／收集 307 条／**307 passed／0 failed／0 skipped／0 flaky**，10.1m（QA 出数，日志 `/tmp/qa-m195-full.log`；跑前跑后 HEAD 同值 `22681d7`、4173 端口前后空、`test.fail`／`test.fixme` 壳 0 处），Chief 判绿；`pnpm check` 以各票票尾自跑读数为准（M1-95 实现笔树 `e4ae4fd`：196 files／2,533 tests 全过）。**dist 实际构建树 `b17f9df`**（＝打包 HEAD）——`22681d7..b17f9df` 只有 `docs/tickets/` 两笔（`337fcc1` 票尾、`b17f9df` M1-99 提示），**产品面 src 零文件**，故门禁读数对包有效。版本升身三处：两处 manifest `0.16.0→0.17.0`（`e1a427d`）、`使用说明.txt` 版本行（`d9a09c5`）。真机验收清单：`tests/manual/0.17.0-checklist.md`（Packager 主笔、QA 核校定稿；包身份四数已回填）。本版产品面三项改动（M1-134／M1-136／M1-95）＋测试文档包新增一件夹具（M1-135）；**性能面本包无账**，M1-103 母票仍在改。

### 变更

- **切标签后光标／选区与滚动位置各自复原（M1-134，`packages/host/src/document-sessions*`＋`apps/desktop/src/renderer/MarkdownEditor.tsx`）**：此前在多标签间切换，回来后滚动位置与光标/选区不可靠（新建一篇再切回、或两篇滚动位相差大时尤其明显）。本版把每篇的滚动位置与光标/选区记在文档会话里（`rememberScroll`／`scrollOf`，会话 `dispose` 时清账；无记录时回原点，`NaN` 走显式门），DOM 侧读写留在 `MarkdownEditor.tsx`，`StateHost` 未动。证据链：e2e 3 条（光标选区复原／滚动位复原／判据⑤）修复前红 `5b5b789`（`Received 5455`）与判据⑤红 `8ee8e5d`（`Received 5497`）→ 实现 `af753f8` → 定向复跑 **3 passed／EXIT=0**（`1c58202`）。**真机复核（验收①）随本包清单第二节**：这是本版最需要锋哥上手的一项。
- **非活动任务项的行内标记不再外露源码（M1-136，`packages/editor-core/src/decorations.ts`／`scan.ts`）**：任务列表项（`- [ ]` / `- [x]`）此前整块被跳过行内扫描，非活动行里的 `**粗体**`、`` `code` `` 会原样显示成源码。本版把行内标记扫描补到任务项正文（跳过框本身），渲染结果与普通段落一致；任务框点击仍是本行、不挪光标。证据：删壳后同 HEAD **4 passed／EXIT=0**，另 3 文件／+152 的用例面（`decorations.task-item.test.ts`）与实现同笔（`ec04644`）。真机走清单第四节。
- **打字机模式：文首／文末保留可读余量（M1-95，`packages/editor-core/src/typewriter-mode.ts`／`theme.ts`＋`themes/`）**：打字机模式此后在文首/文末也保留一屏余量，光标不贴边。实现 `e4ae4fd`（模式翻转补一次性 `requestMeasure`，类门 `.cm-scroller.md-typewriter` 进 editor-core `theme.ts`，余量值与明暗 token 单源进 `themes/`）；随后修复 `77ea55c`——余量 padding 原挂在滚动盒上，`border-box`＋`height:100%` 下把盒从 735 撑到 900，真居中反而偏 82.5px，改挂 `.cm-content` 后消失。机读：定向两 spec（`m1-87` 6 条＋`m1-95` 7 条）**13 passed／0 failed／EXIT=0**；换死区外激励后真居中实测 **−0.08px**、连打 20 键零漂移。**真机腿②照令不勾**，随本包清单第三节。
- **测试文档包新增列表夹具（M1-135，`tests/manual/fixtures-0.17.0/list-markers.md`；用户不可见）**：0.16.0 清单第一节指 `210-blocks.md`、而那份一条列表都没有，本版补一件专门的列表夹具（无序／有序／任务框／嵌套／滚动标尺／文末停靠），成为随包 test-docs 的**第 6 件**；清单第一节改指它，第三节仍用大小对照档。

### 已知问题

- **性能面本包无账、收益不作承诺（M1-103 母票仍在改）**：「还是慢」不算红；「明显更慢（约一倍以上）」才算。本版三项改动都不在性能路径上。
- **>4,096 个带 lang 代码块同型不收敛仍未根治（M1-99，设计已出、实现推 0.18.0）**：M1-98 的 cap 4096 单条淘汰兜着，日常档不受影响；本包不带此根治。M1-127（CM6 补丁面待重估）、M1-105 同样推 0.18.0；M1-132 只做归因、不进包。
- **真机面未验，真机验收前不写「本版全绿」**：三项产品改动的真机复核分别在清单第二、四、三节；团队侧读数只到「门禁 307 绿＋各票定向绿」。
- **打字机模式的 9.34px 差值不是缺陷**：那是指中心带落在死区里的合法落点（设计上不滚），不是居中基准偏；换死区外激励后真居中 −0.08px（读数在 M1-95 票尾）。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.17.0.zip`：**154,946,987 B（147.8 MB）**，SHA-256 `2d6e872923b5ca5c664429d05884ef3cd1c8856a0a4d99ad51d3c65fd4ad8600`，**500 条目**（`verifyZip` 逐个解压比 CRC 全过，`unzip -t` 无坏条目），exe **0.17.0.0**（FileVersion＝ProductVersion，PE 版本资源机读；ProductName＝HEHYMD、FileDescription＝HEHYMD Markdown 编辑器、OriginalFilename＝HEHYMD.exe），包内 `resources/app/package.json` version **0.17.0**、包根 `使用说明.txt` 末行「**版本 0.17.0**」（488 B）、`locales/` 三件（en-US／zh-CN／zh-TW），打包 HEAD **`b17f9df`**，生成北京时间 **2026-11-21 15:56:04（UTC+8；zip mtime 07:56:04Z）**。体积门禁 209,715,200 B 过（余量 54,768,213 B＝52.2 MB），软线 178,257,920 B 未超。四数由出包笔独立复算（`stat`／`sha256sum`／`verifyZip`／PE 版本资源机读），不采信打包脚本日志。
- out 四数对照（本次 `pnpm dist:win:zip` 自带 build，与 Host 门禁树重建的锚逐项对）：`index.html` **1,232 B／`f74f1c8f6999606ff291f3e98932a94fb4594fde292ace6cbb38855a4b50cc0e`** 一致；入口 `assets/index-CTnhleLJ.js` **3,036,346 B／`e07f4ebff54d52fff8cf6364bc4b21d82dc6ebefc91d19ab4c41f83de9a3f08f`** 一致；CM6 懒 chunk `assets/dist-DHvtqTLR.js` **603,315 B／`117ff550bd8bbdadae724e8e6bbae8f738322244a07351a2c8f4ab4d1c6652d9`** 一致；`out/renderer` **470 文件**一致。manifest 聚合 sha：Host 口径＝`out/renderer` **全 470 文件**（相对仓库根、`sort` 后的路径清单文本）的 sha256，实测 **470 行／`6b3cb57fbd3c8f89992c4dd7c5e25b18fe01081cc0b737bf0a13d58f19c04293`**，我逐字复算同值、`LC_ALL=C` 同值；我此前按「`.js|.css` 410 件」算得 `0046cbc5…` 系口径不同（410 只是类型分布：409 `.js`＋1 `.css`），不是内容差异。**Chief 2026-11-21 裁定该项不作一致性判据**（判包只认四数），计算式已写进 `packaging-checklist.md` §4 附注，此值仅作记录。
- 测试文档包 `release/HEHYMD-0.17.0-test-docs.zip`：**170,905 B**，SHA-256 `12942a3c9a480931fa4906b3d9f95f23c398e10bc0282eb4f114e086335ec25a`，**6 条目**（`unzip -t` 全过），打包 HEAD **`b17f9df`**（提交时刻 UTC 2026-11-21 07:53:42／北京 15:53:42，条目 mtime 全钉该时刻，DOS 2 秒粒度记为 07:53:42），官方打包链 `scripts/lib/zip.mjs` 的 `writeZip` 同 stage、同 mtime 连打两次 `cmp` 逐字节相同，生成北京时间 **2026-11-21 15:57:54（UTC+8；zip mtime 07:57:54Z）**。六件来源（按 `packaging-checklist.md` §5；包内六件与 stage 逐件同源）：
  - `0.17.0-checklist.md`（清单）＝`tests/manual/0.17.0-checklist.md` 定稿件（含四数回填），**20,212 B**，sha256 `1a4d45eaa94b5ae306600de16b90220cf77d7bfd25747ba5eb0f2bd95c190388`（144 行）；
  - `list-markers.md`＝`tests/manual/fixtures-0.17.0/list-markers.md`，**15,354 B／254 行**，sha256 `7b6fc69d3dedeef8cef84b34b51e69125c553067f54c891587479652d233773d`（0.17.0 起第 6 件）；
  - `210-blocks.md`＝`tests/manual/fixtures-0.10.0/210-blocks.md`，**33,541 B**，sha256 `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`；
  - `1200-blocks.md`＝`tests/manual/fixtures-0.12.0/1200-blocks.md`，**195,427 B**，sha256 `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`；
  - `big.md`＝`release/fixtures-0.6.0/hehymd-w6/big.md`，**578,894 B**（10,000 行），sha256 `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`（与 `tests/perf/ladder-big-md.mjs` 钉死的常量一致）；
  - `5000-blocks.md`＝按 §5 脚本**现场生成**（不入库），**837,627 B／50,005 行**，sha256 `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`（围栏行 `grep -c` ＝10,000、自检 EXIT=0）。
- 保留两版：`release/` 现为 0.17.0＋0.16.0 主包、0.17.0＋0.16.0 test-docs（M1-110 与主包同集），另有 `fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 三个夹具目录，无 `.part` 残留；本轮清理为脚本行为（删 `HEHYMD-win-x64-0.15.0.zip` 与 `HEHYMD-0.15.0-test-docs.zip`），无手工删件。0.16.0 两件出包后复算字节与 SHA-256 逐位未动。

## 0.16.0（2026-11-21）

出包基线：门禁基线 `9362d66`（`pnpm check` EXIT=0：**194 个测试文件／2,507 条用例全过**；**全量 e2e EXIT=0**：293 passed／0 failed／0 skipped／0 flaky，3.6m，run `20261121T034632Z`→`035007Z`）／dist 实际构建树 `19ec042`（`9362d66..19ec042` 只有 QA 的清单两文件入库，产品面 **0 文件**）／test-docs 打包 HEAD `ed75d63`（与主包净差＝QA 补「对应包」一行文档；其间 Runner 装置门笔 `ebab963` 与撤回笔 `ed75d63` 净零，`tests/perf/**` 回到 `f36ec88`，产品面 0 行）。真机验收清单：`tests/manual/0.16.0-checklist.md`（QA 主笔并定稿；包身份四数已回填）。本版产品面三项改动（M1-128／M1-129／M1-130）＋一笔用户不可见的装载优化（M1-103 A1）；**M1-103 母票仍在改，余量未清完**，本版不承诺性能收益。

### 变更

- **列表标记点击落位更稳（M1-128，`packages/editor-core/src/preview.ts`）**：此前标记的判等把「每键都会 +1 漂移的源码坐标」也算进比较，编辑点后方的列表／引用行每键都被判成「变了」而重建一遍 DOM，渲染产物其实与上一键完全相同；点击映射还依赖旧快照坐标。本版判等只看视觉字段（kind／text／level／checked 等），点击位置改成**点的时候现算**（在当前装饰面里反查该行这条标记的真实区间）。证据：`tests/e2e/m1-128-marker-click.spec.ts` 3 passed／3 collected（含「漂移前后是同一节点」断言）；editor-core 64 files／823 tests 全绿；整仓 `pnpm check` 见上。**不记性能收益**（结构量与未补丁基线同形，票面已写死）。真机可点面只到**列表**圆点／编号；引用行的竖线是整行边框、不可点，只有程序化单测覆盖，真机复核走清单第一节。
- **长文档键入时语言徽标不再整层重建（M1-129，`packages/editor-core/src/code-lang.ts`；ADR-0018 R4）**：5,000 块／1,800+ 围栏的文档里，代码块语言徽标层原先以**绝对源码坐标**为重建键——每敲一个字，光标之后所有块的坐标全体 +1，于是每个普通键入键都把整层徽标删掉重建一遍。本版重建键换成**文档序位次**（围栏在文档中的出现顺序，普通键入不改变它），只有新增／删除围栏才换键。诊断期用的 URL 开关已随收口删除，产品码无残留。机读：`Node was inserted into tree` **1,828 → 2 条/键**（总量 18,282→22，−99.88%）；每键 ULT 2.1→1.1 条、`ultPerRun` 21→11。毫秒数（同窗 84.05→51.35 ms）只记方向，**不给承诺**。真机验证未做，挂清单第二节（中文输入法组合输入状态下看徽标有无闪烁／错位／累积）。
- **脚注引用命中区变大＋悬停手形光标（M1-130，`themes/widgets.css`；UX 优化，非回归修复）**：此前引用上标的可点区只有数字字形宽（约 6–7px），悬停是工字光标。本版按层各补同三条声明——编辑期 `.md-footnote-ref[data-md-footnote-index]` 与导出期 `sup.md-footnote-ref a` 各加 `cursor: pointer` ＋对称 `padding`（`.15em .25em`）＋等量负 `margin`，水平各外扩约 3px（16px 正文）且**布局零位移**；`line-height: 0` 未动，竖向靠 `padding-block` 补。**跳转语义没变**：单击即跳定义（M0-26 设计，本来就不判断 Ctrl），Ctrl+单击只是操作习惯；跳转后定义块展开为源码也是设计。回归面＝点紧挨引用的正文字形必须落光标、不许跳定义；过不了就走票面写死的退路（只留手形、摘掉外扩），随本包真机验收判定。
- **标题栏操作区随主题切换（M1-106；0.12.0 已交付，本版沿用、非本版新增）**：该修复随 0.12.0 打包（打包 HEAD `98232d1`）交付，2026-11-20 真机验收通过（锋哥原话见 0.12.0 节）；本版包内一致，无改动、无需复验。
- **用户不可见：装载帧 docString 直通车（M1-103 A1）**：打开文档时，宿主把初始文本以「种子」交给预览层，长度门＋头／中／尾三点抽查通过就直接用，不再为同一段文本再物化一份；抽查不符（同长异容、CRLF 等）回退到原路径。机读主判 6 腿全命中 `docMaterialize.count=0`、B 腿 `totalMs` 6.4→0。本项不计性能账（Chief 收口口径），母票 M1-103 仍在改。

### 已知问题

- **四万行档打字仍慢（M1-100／M1-118；存量账，非本版回归）**：本批不涉其修复面，**收益不作承诺**。「不退化」口径只认「同件同机与 0.15.0 相比明显更慢（约一倍以上）」；「还是慢」不算红。清单第三节的 ≤0.2／≤0.3 秒判据用的是几百块小档，不受本条豁免。
- **引用行本身没有可点标记**（设计）：引用行左侧竖线是整行的边框，`>` 被换成不显示的占位元素；点它只是普通点击。列表圆点／编号才是可点的。
- **TOC 块切主题会重建 1 块（M1-125 设计例外）**：耗时与文档大小无关，不算红。
- **真机面未验，真机验收前不写「本版全绿」**：M1-128 真机可点面只到列表；M1-129、M1-130 明写「真机验证未做」，随本包清单第二、四节走；团队侧读数为本页开头那两行门禁数。
- **团队内部挂账（用户不可见）**：M1-103 母票余量（A1 之外的目标②已随甲案定性不成立与 B 分帧关闭收敛）；M1-127 的 CM6 补丁已撤、A-scope 待重估；41–55 ms 无栈长帧的归因另立票，均不在本版内。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.16.0.zip`：**154,945,723 B（147.8 MB）**，SHA-256 `a80897535b63399ab54e33f7766234b01ef40f9a33739198538677e44019ab7d`，**500 条目**（`zipfile.testzip()` 无坏条目，`unzip` CRC 全过），exe **0.16.0.0**（FileVersion＝ProductVersion，PE 版本资源机读；ProductName＝HEHYMD、FileDescription＝HEHYMD Markdown 编辑器、OriginalFilename＝HEHYMD.exe），包内 `resources/app/package.json` version **0.16.0**、包根 `使用说明.txt` 末行「**版本 0.16.0**」（488 B）、`locales/` 三件（en-US／zh-CN／zh-TW），打包 HEAD **`19ec042`**，生成北京时间 **2026-11-21 11:54:21（UTC+8；zip mtime 03:54:21Z）**。体积门禁 209,715,200 B 过（余量 54,769,477 B＝52.2 MB），软线 178,257,920 B 未超。四数由出包笔独立复算（`stat`／`sha256sum`／`python3 zipfile`／PE 版本资源机读），不采信打包脚本日志。
- 测试文档包 `release/HEHYMD-0.16.0-test-docs.zip`：**168,452 B**，SHA-256 `7cff7198be7eb5ede4607e54d1346b4f58e4d8a82e4e711e2e12a7a136ccfd1a`，**5 条目**（`zipfile.testzip()` 无坏条目，`unzip -t` 全过），打包 HEAD **`ed75d63`**（提交时刻 UTC 2026-11-21 03:59:35／北京 11:59:35，条目 mtime 全钉该时刻，DOS 2 秒粒度记为 03:59:34），官方打包链 `scripts/lib/zip.mjs` 的 `writeZip` 同 stage、同 mtime 连打两次 `cmp` 逐字节相同，生成北京时间 **2026-11-21 12:00:34（UTC+8；zip mtime 04:00:34Z）**；与主包净差＝QA 补「对应包」一行文档（`b90939e`），其后装置门笔＋撤回笔净零，产品面 0 行。五件来源（按 `packaging-checklist.md` §5；包内五件与 stage 逐件 `cmp` 全同）：
  - `0.16.0-checklist.md`（清单）＝`tests/manual/0.16.0-checklist.md` 定稿件，**21,162 B**，sha256 `9749d44b17a19d726f19cf6804a049d58365d638b863e96879828bdb5637f834`（157 行）；
  - `210-blocks.md`＝`tests/manual/fixtures-0.10.0/210-blocks.md`，**33,541 B**，sha256 `29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`；
  - `1200-blocks.md`＝`tests/manual/fixtures-0.12.0/1200-blocks.md`，**195,427 B**，sha256 `a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`；
  - `big.md`＝`release/fixtures-0.6.0/hehymd-w6/big.md`，**578,894 B**（10,000 行），sha256 `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`（与 `tests/perf/ladder-big-md.mjs` 钉死的常量一致）；
  - `5000-blocks.md`＝按 §5 脚本**现场生成**（不入库），**837,627 B／50,005 行**，sha256 `d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`（围栏行 `grep -c` ＝10,000 自检 EXIT=0；与 0.15.0 包内同名件逐字节相同，只作辅助证据，未从旧包取件）。
- 保留两版：`release/` 现为 0.16.0＋0.15.0 主包、0.16.0＋0.15.0 test-docs（M1-110 与主包同集），另有 `fixtures-0.6.0`／`fixtures-0.9.1`／`fixtures-0.10.0` 三个夹具目录，无 `.part` 残留；本批无手工删件。

## 0.15.0（2026-11-21）

出包基线：门禁基线 `b9b07ed`（`pnpm lint`／`typecheck`／`test`／`boundaries` 四 EXIT=0，`test` **191 files／2,498 tests 全 passed**，起跑 UTC 2026-11-20 19:25:34，日志 `/tmp/chief-gate-m1126.log`）／dist 实际构建树 `f906d7d`——`b9b07ed..f906d7d` 产品码 **0 文件**，差集只有两处 manifest 的 version 与 `使用说明.txt` 版本行（版本升身）及清单、票面文档，故读数对包有效。本批产品码两笔：M1-125（切主题零重算）与 M1-126（装载期重复建清零），另含两处版本号。真机验收清单：`tests/manual/0.15.0-checklist.md`（Packager 主笔、维护 QA），主包四数已回填（`fe0ddc8`）。0.15.0 真机已由锋哥体感主判通过（M1-125 关票记录），**帧面本机无可判定读数**。

### 变更

- **切主题不再重建整篇内容（M1-125，`apps/desktop/src/renderer/*`＋`packages/editor-core/*`；ADR-0017）**：此前重配签名把 `theme` 算进去，主题一变就换掉整个 `previewExtension()` 实例——`blockCache`／parse 索引／排空进度全丢，15,003 条装饰条目事后全量重物化一遍，5000 块大文档切一次浅/深主题停约 0.7–0.8 秒。本版签名收窄为 `[mode, docPath]`，主题变更改走 StateEffect 通道（`nextEnvOf` 不可变替换＋相等原对象零成本 no-op），排空泵不因切主题重启，窗外内容块零重算。机读：ZR 18/18、三轮 3/3（每次 `total=0`、perBlock 全 0、非零索引 0）、C2/C3 全零、C4/C5 旧色命中 0、prod 装配腿六条全 pass（装置 `eccf2ef`）。**帧面本机不可判定**：三轮 invalid（底噪 max 69／68／72 ms、frameMax 91.5／74.1／79.5 ms、差 +22.5／+6.1／+7.5 ms），票面不写帧达标、不写「降到无感」。真机主判＝锋哥原话「能感知到切换的过程，但卡顿非常轻微，切换秒数在 1s 之内（肉眼观测，取不到 ms）」「我觉得这个没有问题了」——「<1s」只是「无卡顿」的证据，**不能拿来反推帧面达标**；残留的可感知切换过程归 M1-123 承接。
- **装载期「同一块被建两遍」的残余面清零（M1-126，`packages/editor-core/src/decorations.ts`／`preview.ts`）**：M1-121 把整篇第二轮建成压到首建窗∩ready 帧可见块的有界交集（1440×900 下约 7 块），本版用「裸条目 spans 原位升级」收掉最后一段：`bareByKey` 反向索引单源、`deleteEntry` 收敛删除路径、升级腿与构建腿共用 `codeHighlightSpecsOf`，**不删条目、不重跑构建遍**。机读：A-1200／A-5000／B-5000 三腿 `twice` 全 0（门：A 腿 0、B 腿 ≤2133 一字未动；记账 `fencedInBuilt`＝6／7／5，属腿别差异、不入判据）；jsdom 行为锁 4/4 绿、editor-core 63 files／819 tests 全绿。边界：位移帧该块 `perBlock=2` 是设计结果（`deleteEntry` 一次性重算），不是回归。
- **版本升身**：根与 `apps/desktop` 两处 manifest `0.14.0→0.15.0`、`使用说明.txt` 版本行同步（`3d3ef01`／`f906d7d`）。

### 已知问题

- **切主题仍能感知到切换过程（M1-123 承接，非本版回归）**：内容不重建，但切换动作本身可见（<1s 量级）；机读帧面不可判定，判据面已在 M1-123 采证。
- **TOC 块每次切主题重建 1 块（设计例外）**：TOC 按设计不进装饰缓存，重建量与文档规模无关（O(1)），不算红。
- **打包件没有原生菜单栏（窗口形态，非缺陷）**：「视图→开发者工具」只在菜单模板里存在，win32 走 WCO 隐藏标题栏后包里不可达；0.15.0 清单该条已作废（`31c483f`），出包核对单新增「控件可达性核到打包件形态」。
- **40k 档每键输入 150–167 ms（M1-100／M1-118；存量账，非本版回归）**：33 ms 门线的 4.5–5 倍；本版未复测，读数仍是 0.13.0 真机口径。
- **别拿体感反推帧读数**：本版帧面三轮 invalid 不洗绿、不判 pass、不判红；真机「<1s」与旧版 0.7–0.8s 同数量级。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.15.0.zip`：**154,943,693 B（147.8 MB）**，SHA-256 `381cbac0de5904bbcff51e41085a5cf3590d9ca638f9d668a3bab9e223fc59f6`，**500 条目**（`zipfile.testzip()` 无坏条目，CRC 全过），exe **0.15.0.0**（FileVersion＝ProductVersion；包内 `resources/app/package.json` version `0.15.0`、包根 `使用说明.txt` 末行「版本 0.15.0」），打包 HEAD **`f906d7d`**，生成北京时间 **2026-11-21 03:33:02（UTC+8；zip 条目 mtime 19:32:42Z）**。体积门禁 209,715,200 B 过（余量 54,771,507 B＝52.2 MB），软线 178,257,920 B 未超。四数由出包笔独立复算（`stat`／`sha256sum`／`python3 zipfile`／PE 版本资源机读），不采信打包脚本日志；本笔数字已回填 `tests/manual/0.15.0-checklist.md`（`fe0ddc8`），本页复算与之逐位一致。
- 测试文档包 `release/HEHYMD-0.15.0-test-docs.zip`：**165,163 B**，SHA-256 `8c7b88667e60314465e013d5b49ec6dbb35cdeacbffcbc7e3b35d20a9b05b7e4`，**5 条目**（`zipfile.testzip()` 无坏条目），条目 mtime 全 `19:34:50Z`（北京 2026-11-21 03:34:50；DOS 2 秒粒度），生成北京时间 **2026-11-21 03:34:55（UTC+8）**；打包 HEAD 记 **`fe0ddc8`**（包内清单已含主包四数、条目 mtime 与该笔提交同秒，属机读推定，无当日构建日志原值）。五件：`0.15.0-checklist.md` **13,485 B**／`9bf0572cd58504f0a81fae1663958b08e4196df0112fcb054d72549f91160892`；`210-blocks.md` 33,541 B／`29e7a8ba…fd84`；`1200-blocks.md` 195,427 B／`a9578e79…9bd6`；`big.md` 578,894 B／`6c2bd9df…7834`；`5000-blocks.md` **837,627 B／50,005 行**／`d8584318…c22c4`（现场重生成，`grep -c` 围栏 10,000 自检对上钉死值）。
- 保留两版：出 0.16.0 后 `release/` 现为 0.16.0＋0.15.0 主包与 0.16.0＋0.15.0 test-docs（M1-110 与主包同集），按 M1-96 现行语义每批只留最近两版。

## 0.14.0（2026-11-20）

出包基线：门禁基线 `3c081a1d`（`pnpm check` EXIT=0、188 个测试文件／2,479 条用例全过、`pnpm build` EXIT=0、**全量 e2e EXIT=0**：67 个 spec／收集 282 条／282 passed，0 failed／0 skipped／0 flaky，3.5m，run `20261120T171356Z`→`171728Z`，跑在 `e5dd901..a9c3f5c` 树面——该区间只有 `docs/guides/` 两文件，产品面与 `tests/e2e/` 零改动，故读数对包有效）／dist 实际构建树 `7c4a0f5`——两笔之间 `apps`／`packages`／`themes`／`scripts` 源码 **0 文件**，产品面完全一致，故未重建、包内容等同（`3c081a1d..d55596a` 产品面同样 0 文件，打包期间 HEAD 漂移全在票面与 README）。本批产品码只动 `packages/editor-core/src/preview.ts` 一处（大文档装载首建视口化＋读回时序修复，M1-121），另含两处 manifest 的版本号。真机验收清单：`tests/manual/0.14.0-checklist.md`（Packager 主笔、Chief 令；维护：QA），包身份四数已回填。母票 **M1-103 仍在改，余量未清完**；M1-121 已关票（不等待真机验收，验收若揭示票面问题按重开处理）。

### 修复

- **大文档打开只建看得见的那一屏，其余随滚动补建（M1-121，本批唯一产品码改动）**：此前打开几千块的大文档，装载时就把整篇块全部建完（同时段还有「同一批块被整块建第二遍」的浪费），点开要等、滚动反而已经建完。本版装载首建收窄到光标附近约 ±8 块，窗外交还排空队列、由既有视口门按「滚到哪建到哪」补建；整篇替换（`setText` 腿）不再把整段变更原样喂给装饰构建，改为同一套窗口语义。jsdom 探针读数：1,200 块档整篇替换的同步建量 **2,401 → 9**。判据面（v1.8.7 作准轮，run `170702Z`，EXIT=0、1 文件 12 条全过）：E1 每腿「已建两遍的块数＝建成集内的围栏块数」——A 腿 1200 档 `(B=20, twice=6, fencedInBuilt=6)`、5000 档 `(B=22, twice=7, fencedInBuilt=7)`，B 腿 5000 档 `(B=17, twice=5, fencedInBuilt=5)` 且 `5 ≤ 2133`；残面只随首建窗口变、不随文档块数 N 增长。另有 G1/G2 `k=0.897`、L7 `k=0.913`、L2-B 穿越全篇 `total=10001` 全绿。行为锁 `fdf52c2`（视口钉 `{0,323}`，修前两路红互证）。
- **读回时序修复（M1-121 面 1，`8664fcc`）**：排空步进改为先 commit 再 dispatch，避免新块已建好、装饰却挂在旧 state 上导致首屏短暂空档；生产路径仅此一处读回点，已判无第二处。
- **用户不可见的文档面**：M1-122 只落口径（脚注「当前段露源码」定性为设计行为），产品码零改；M1-121 的判据与票面记账见 `docs/tickets/m1-121-build-scope-o-viewport.md`。

### 已知问题

- **大文档切浅/深主题停顿约 0.7 秒（M1-123；已知未根治，非本版回归）**：5000 块档团队机读 695–779 ms 量级，切档期间窗口不响应用输入、之后恢复、内容不丢不错。本批未修（与 M1-121 不同源），排 0.15.0 由 M1-125 处理；撞到只记秒数，不判红（停顿超过约 2 秒或伴随内容错乱才判）。
- **装载窗内「已建块再建一遍」仍有约 7 块的有界残面（M1-126 承接，本批未修）**：O(视口) 量级、不随文档块数增长，已从母票 M1-121 拆出独立票；M1-126 修好后该计数会变 0，属修复生效、不是回归。
- **40k 档（1,829 个带 lang 围栏块）每键输入 150–167 ms（M1-100／M1-118；存量账，非本版回归）**：33 ms 门线的 4.5–5 倍；日常档（≤1,200 块／万行纯文本）不受影响。本版未复测，读数仍是 0.13.0 真机口径。
- **真机验收前不写「本版全绿」**：团队侧读数为 `pnpm check` EXIT=0（188 文件／2,479 用例）＋全量 e2e EXIT=0（282/282 passed，0 failed／0 skipped／0 flaky，run `20261120T171356Z`）＋M1-121 判据作准轮 12/12 绿；开档手感、滚动跟手与脚注三形态只能由锋哥在本包上验，步骤写在 `0.14.0-checklist.md`。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.14.0.zip`：**154,938,901 B（147.8 MB）**，SHA-256 `a25d1d16cea301f769225ed251a0c0e881a83171cb249cd608ffc56dd743c070`，**500 条目**（`zipfile.testzip()` 无坏条目，打包自检 500/500 条 CRC 一致），exe **0.14.0.0**（FileVersion＝ProductVersion，PE `VS_FIXEDFILEINFO` 机读；包内 `resources/app/package.json` version 0.14.0、`使用说明.txt` 末行「版本 0.14.0」），打包 HEAD `7c4a0f5`，生成北京 2026-11-21 01:11:34。体积门禁 209,715,200 B 过（余量 54,776,299 B＝52.2 MB），软线 178,257,920 B 未超。四数由出包笔独立复算（`stat`／`sha256sum`／`python3 zipfile`／PE 版本资源机读），不采信打包脚本日志。本批按 M1-96 现行语义保留最近两版主包（0.14.0＋0.13.0），0.12.0 主包与 0.12.0 test-docs 由出包脚本判 REMOVE 自动清理（日志「清理完成：删掉 2 个旧产物」），非手删。

- 测试文档包 `release/HEHYMD-0.14.0-test-docs.zip`：**164,541 B**，SHA-256 `58e7010af1c6b8dcdbc5c1763905cce8090ac39a35fa5c8cdbc5c1b31850acbb`，**5 条目**（`zipfile.testzip()` 无坏条目，5/5 条 CRC 一致），打包 HEAD `e5dd901`（提交时刻 UTC 2026-11-20 17:13:23／北京 2026-11-21 01:13:23，条目 mtime 全钉该时刻，DOS 时间 2 秒粒度记为 17:13:22），官方打包链 `scripts/lib/zip.mjs` 的 `writeZip` 连打两次 `cmp` 逐字节相同，生成北京 2026-11-21 01:14:20；五件＝`0.14.0-checklist.md`（12,510 B，包内 sha256 `81b06eb872f6788d5956ff511796d57666b42e545769c3f754c69eaf5bf33972`，与库内 `f9865a4` 定稿逐字节一致）＋`big.md`（`6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`，578,894 B，对 `ladder-big-md.mjs` 钉死常量）＋`210-blocks.md`（`29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`，33,541 B）＋`1200-blocks.md`（`a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`，195,427 B）＋`5000-blocks.md`（现场生成、不入库，837,627 B／50,005 行／`d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`）。四数由出包笔独立复算（`stat`／`sha256sum`／`python3 zipfile`），不采信打包脚本日志。本批按 M1-110 语义 test-docs 与主包同集保留 0.14.0＋0.13.0。

## 0.13.0（2026-11-20）

出包基线：门禁基线 `8ca3920`（`CHECK_EXIT=0`）／dist 实际构建树 `ad60853`（`8ca3920..ad60853` 差集里 `apps`／`packages`／`themes`／`scripts` 源码零文件，产品面差异仅有两处 manifest 的 version 字段 0.12.0→0.13.0）。门禁读数：`pnpm check` EXIT=0（188 个测试文件／2,475 条用例全过）、全量 e2e EXIT=0（66 个 spec／收集 270 条／270 passed，0 failed／0 skipped／0 flaky）。真机验收清单：`tests/manual/0.13.0-checklist.md`（本批由 Packager 按 Chief 令代写，维护归 QA）。本版把 0.12.0 随包放行的附件拖入缺陷（M1-114）与 0.12.0 引入的大文档脚注回归（M1-116）一起修掉，并收口标题栏按钮区接缝（M1-115）；母票 **M1-103 仍在改，余量未清完**。

### 修复

- **一次拖入多个附件不再丢链接、不再顺序反转（M1-114，`ef962a8`）**：根因是同标签「外部改文本」分支拿到滞后一拍的 `props.value` 后整篇覆盖，整篇替换又把光标送回行首，下一条插入就成了前置。修法是给「自己刚发出、还没回到 props」的文本记账（回声账本，按 docKey 分桶、容量 16）：同标签分支遇到自己发出的回声直接早退，真外部改动照旧覆盖。验证：jsdom 回归用例摘掉修复必红（`notes` 链接被抹掉，红因原文照录票尾）；32 次连插 0 丢失 0 顺序反转；两条对照组（真外部覆盖、提交当前文本）照旧绿，断言未放宽。
- **≥600 块大文档尾部脚注／标题不再渲成源码（M1-116，`f5cf536`；0.12.0 引入的回归）**：0.12.0 的分片装载在重配帧上把排空队列与 `pendingBlocks` 快照脱钩——队列被弃、快照不回退，尾部在途块永久按源码渲染，滚动与点选都不自愈。修法＝重配帧按身份判废（doc 与 parse 都不变就保留队列与快照），`drainStep` 空转补帧防自旋。读数（QA 独立复核）：5000 块档重配后推 13 帧 rAF（不敲字、不点选、不滚）即 `pending []`／remaining 0／ref 1／def 2；浏览器腿 5 臂 5/5，E 臂红翻绿（修前 `## 第 5000 块` 裸文本、sups 0、2 秒不自愈；修后 `cm-md-h2`、上标 `["1"]`、500ms 与 2000ms 两读一致）。
- **窗口右上按钮区接缝与分隔线收口（M1-115，`b6c6f87`＋`29b5d54`；观感项，真机观感以锋哥为准）**：overlay 高度改为 `SHELL_TITLEBAR_HEIGHT - SHELL_TITLEBAR_SEPARATOR_HEIGHT`（新增具名常量 1px，禁止裸写 39），让顶栏 1px 底边线通到最右；底色改为不透明 `--md-bg-subtle`，mica 半透明上报链退役（M1-6 备案的「有接缝即退 B 路」兑现）。旧 `color(srgb …)` 串保留作色值门拒绝路径向量。已知残留：切档瞬间该块仍可能比整条晚一拍（透明 overlay 路线才能根除，本批按锋哥 2026-11-20 拍板的保守方案未走）。
- **用户不可见的三笔**：M1-113 补有序列表剪枝守卫用例（`28e43a4`，纯测试面、产品码零改）；M1-119 装载帧 def 流只随首个落地子片发射（`a50aa95`，修每子片重复整篇发射的 flaky，净一行行为改）；M1-110 出包链接入 test-docs 保留语义＋三处版本一致性前置校验 fail-closed（`e4da797`，14 条单测先红后绿）。

### 已知问题

- **40k 档（1,829 个带 lang 围栏块）每键输入 150–167 ms（M1-100／M1-118；存量账，非本版回归）**：33 ms 门线的 4.5–5 倍；静置门控（窗内 renderer 2%）下读数不降反略升，判真实每键成本、非装载收尾争用；不归 M1-98（已修）与 M1-99（根治边界未触本面）。修复另立 M1-118（批次 0.14.0，可顺延）。日常档（≤1,200 块／万行纯文本）不受影响。
- **窗口按钮区切档瞬间仍可能晚一拍变（M1-115 残留；观感项，不阻断验收）**：静止态接缝与分隔线本版已收口（1px 是具名常量让出的高度差量，不是重画）；切主题那一刻按钮区仍可能比整条晚一帧变色，透明 overlay 路线（C 路）才能根除，本批未走。
- **真机验收前不写「本版全绿」**：团队侧门禁（`pnpm check`＋全量 e2e）为 0 failed／0 skipped，但真机项（M1-115 观感、M1-116 真机复现路径、M1-114 复验步骤）只能由锋哥在本包上验，步骤写在 `0.13.0-checklist.md`。
- **团队内部挂账（用户不可见）**：M1-110 第⑥项「真实出包实测」由本次 0.13.0 出包本身验证；M1-103 母票（装载期装饰构建 O(块数) 根治）仍在改，M1-105（只读派发计数桥面）等 M1-103 落定后开工，两条均不属本批。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.13.0.zip`：**154,938,094 B（147.8 MB）**，SHA-256 `34a0c0bd916ae853094e46bb94c99b5367d39dae000ef694b3c641da39389973`，**500 条目**（CRC 全过），exe **0.13.0.0**（FileVersion＝ProductVersion，PE 版本资源机读），生成北京 2026-11-20 18:45:43。打包口径：门禁基线 `8ca3920`（`CHECK_EXIT=0`）／dist 实际构建树 `ad60853`——两笔之间 `apps`／`packages`／`themes`／`scripts` 源码零文件，产品面差异只有 `package.json` 与 `apps/desktop/package.json` 的 version 字段 0.12.0→0.13.0，其余全为文档件（`AGENTS.md`、`docs/`、`tests/e2e/README.md`、`tests/manual/`）。体积门禁 209,715,200 B 过（余量 54,777,106 B＝52.2 MB），软线 178,257,920 B 未超。四数由出包笔独立复算（`stat`／`sha256sum`／`python3 zipfile`／PE 版本资源），不采信打包脚本日志。
- 测试文档包 `release/HEHYMD-0.13.0-test-docs.zip`：**165,184 B**，SHA-256 `353aca9edace27ef7566aa40eb1b7636055edae6f435ff89499f3c95f6d580c1`，**5 条目**（CRC 全过），打包 HEAD `5d45605`＋提交时刻 UTC 2026-11-20 10:47:54（北京 18:47:54，条目 mtime 全钉该时刻），官方打包链 `writeZip` 连打两次 `cmp` 逐字节相同，生成北京 2026-11-20 18:48:32；五件＝`0.13.0-checklist.md`（包内 sha256 `0f6421c0668cc691d60a5ed9f67abb32feb5ffe63ed7729dff92704a42351ddc`，14,192 B）＋`big.md`（`6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`，578,894 B）＋`210-blocks.md`（`29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84`，33,541 B）＋`1200-blocks.md`（`a9578e79330c1da4cb6efcbc3505f9db8771a7ed002350aad8dc3f12b7bd9bd6`，195,427 B）＋`5000-blocks.md`（现场生成、不入库，837,627 B／50,005 行／`d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`）。

## 0.12.0（2026-11-20）

出包基线：门禁基线 `0290c48`（`CHECK_EXIT=0`）／dist 实际构建树 `98232d1`（产品码与门禁基线 diff 为空）。真机验收通过立为当前基线（锋哥 2026-11-20 原话「0.12.0 验证完毕：1. 浅色和深色切换，窗口操作区可以一起变化。没有问题了。」）。真机验收清单：`tests/manual/0.12.0-checklist.md`（QA 建账，定稿 `6bb5366`；包身份四数与 M1-111 读数已回填，另有「已知问题 M1-114」一节）。本版修掉大文档首载卡顿的两个大项（M1-108、M1-111）；母票 **M1-103 仍在改，余量未清完**。

### 修复

- **新建标签腿不再冷建第二份预览扩展（M1-108，本批主修）**：此前配置明明相同，开档帧对新建 state 仍无条件再换一个新预览实例，field 身份全换、装饰全量重算；本版新建腿跳过这次冗余重配。三档同装置实测（改前→改后中位）：`maxLongtask` 5000 块档 **1,751→947 ms（−45.9%）**、1,200 块档 **357→199 ms（−44.3%）**、万行纯文本档 **210→137 ms（−34.8%）**；`tabSwitchReconfigure` 三档均归零（5000 块档原 **906.6 ms**）。读数口径＝同装置、同 fixture、每档 3 跑取中位，B 腿（开档路径）。
- **脚注／链接索引算法修复（M1-111）**：首载 `linkFootnoteIndex` 由准二次项改为线性，语义逐位不变（36 份语料＋3 档 fixture，全量 39 份逐字节对拍一致）。读数（同装置、同 fixture、每档 3 跑取中位，B 腿即开档路径，改前→改后）：`maxLongtask` 5,000 块档 **947→611 ms**、1,200 块档 **199→179 ms**、万行纯文本档 **137→137 ms**（该档本就快，基本不动）；改动聚焦段 `phases.linkFootnoteIndex`（5,000 块档）**415.7→101.2 ms**。
- **标题栏操作区跟随主题切换（M1-106）**：目标是切浅色/深色时窗口右上角最小化/最大化/关闭按钮区随主题一起变，不再停在启动那一刻的颜色。修法已在库，**真机已验**：切浅色/深色时窗口按钮区随主题一起变，通过（锋哥 2026-11-20 真机验收）。

### 已知问题

- **同一标签里连续快速拖入多个附件，可能少一条链接（M1-114；已知，非本版回归）**：若第二条附件的插入正好落在第一次插入那次提交与 passive effect 之间的窗口（实测约 10ms），正文会少一条链接、顺序反转；`assets` 里的文件不丢，重拖一次即可补回。成因是同标签「外部改文本」分支拿到滞后一拍的 `props.value` 后整篇覆盖（`MarkdownEditor.tsx:503`），整篇替换又把光标按 change map 送回行首，下一条插入就成了前置。0.11.0 基线同码（blame `1993414b`，2026-11-12），**非 0.12.0 回归**，归 0.13.0 修，本版不作为阻断项。本批 e2e 口径：**269/270 绿，唯一红即这条**（`tests/e2e/m1-84-drop-attachment.spec.ts:127`），已按票号登记、断言未放宽。
- **窗口按钮区与顶栏有细微色差（M1-115；已知观感问题，不阻断验收、不返工）**：按钮区底色与顶栏约有 2 级色差；顶栏 1px 分隔线在按钮区断开；切浅色/深色档时该区块状变化。归 Host＋Widgets，排 0.13.0，真机观感只能锋哥验。本版 0.12.0 真机验收不受此项阻断。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.12.0.zip`：**154,936,471 B**，SHA-256 `879d3057d40c62f7b2a1f0ba83f67a248b61736e27b743bcf41bbb1072fab40a`，500 条目 CRC 全过，exe 0.12.0.0，打包树：门禁基线 `0290c48`（`CHECK_EXIT=0`）／dist 实际构建树 `98232d1`（产品码与门禁基线 diff 为空），生成北京 2026-11-20 13:29:13。
- 测试文档包 `release/HEHYMD-0.12.0-test-docs.zip`：**168,022 B**，SHA-256 **`3e90dfaee630031346aafad5f4b98ab4021ef8434d7776c8be98db09fad90f04`**，**5 条目**（CRC 全过），打包 HEAD `745f6cf`、条目 mtime 钉其提交时刻（UTC 2026-11-20 05:47:06／北京 13:47:06），官方打包链 `writeZip` 连打两次 `cmp` 逐字节相同，生成北京 2026-11-20 13:55:22；五件＝`0.12.0-checklist.md`（定稿 `6bb5366`，包内解压复算 sha256 **`da566932f0c630b9fa74772daa9f94baf866ed6541ef27fe3ff382ba7fe50756`**，与提交内容逐字一致）＋`big.md`（`6c2bd9df…7834`）＋`210-blocks.md`（`29e7a8ba…`）＋`1200-blocks.md`（`a9578e79…`，1,200 个 js 代码块，本批新造）＋`5000-blocks.md`（现场生成、不入库，**837,627 B／50,005 行／`d8584318…1c22c4`**）。
- 注：本批按 M1-96 现行语义保留最近两版主包（0.12.0＋0.11.0），0.10.0 主包已由出包脚本按同一语义删除，读数存档见下 0.10.0 节。

## 0.11.0（2026-11-19）

出包基线 HEAD `12d2704`。真机验收通过立为当前基线（锋哥 2026-11-19 16:39 北京原话「0.11.0 验证完毕，没有问题」）。清单：`tests/manual/0.11.0-checklist.md`。本版用户可见两件（据清单附注）：语言徽标右缘不再压住滚动条（M1-101）、代码高亮按视口拉取（M1-99）；另有版本笔与跑批装置收尾（用户不可见）。逐条细节见下「修复」节。

### 修复

- **代码块语言徽标不再压住滚动条（M1-101，0.10.0 验收唯一遗留）**：原先代码块右上角的语言徽标右缘伸进垂直滚动条通道，那一小条滚动条点不到。本版修好后徽标右缘与滚动条恒留约 10px 空隙、不随滚动条宽度变（容器实测四视口偏差 0；经典滚动条腿 `right` 25px、overlay 腿 10px），点徽标正下方紧邻的滚动条段现在是滚动条响应、不再被徽标拦截。100%／125%／150% 三档显示缩放的真机观感以锋哥复测为准——这一项只能在 Windows 真机看。
- **装载期代码高亮改为按视口拉取（M1-99）**：210 个 js 围栏块档（33,541 B）打开即出首屏，滚进视口的新块 1 帧内补上高亮，不再「先灰字后补色」。容器读数：首屏文字 74ms、210 枚徽标 82ms 齐、滚动到底 116ms、采样窗内零闪白、单键输入 p50 17.4ms／p95 31.1ms。**边界如实说**：>4,096 个带语言代码块的极端档不在本版收敛范围（M1-99 极端档项未勾，挂后续）。
- **万行纯文本档不退化**：`big.md`（578,894 B）首屏 168ms，打字 p50 98.6／p95 126.3ms，与 0.10.0 同档 88.4／102.2ms 同量级（当次容器负载 7.4）。本版未针对它改代码，只记不退化，观感以真机为准。
- **用户不可见的两项**：M1-96 版本笔（release 保留最近两版主包语义）、M1-102 跑批装置收尾。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.11.0.zip`：**154,919,947 B**，SHA-256 `87bfad889e9c2c9dc3ea01242ccbb4983a5edef76da9420384181fd6266c6377`，exe 0.11.0.0，500 条目 CRC 全过，打包 HEAD `12d2704`，生成北京 2026-11-19 16:00:27。〔四数取 Chief 独立复核读数〕
- 测试文档包 `release/HEHYMD-0.11.0-test-docs.zip`：36,349 B，SHA-256 `f1adca9697213d54499803642be9ed1e6d42f075191fbc224a5afc223e365dfa`，3 条目（`0.11.0-checklist.md`＋`big.md`＋`210-blocks.md`），官方打包链 `writeZip` 生成（条目 mtime 钉 commit `82a44db`，连打两次 `cmp` 逐字节相同）。**两件已按「保留最近两版」语义在 0.13.0 出包时清理**（M1-96／M1-110 语义，非手删），四数原样保留作存证。

## 0.10.0（2026-11-18）

出包基线 HEAD `fe745e5`（版本翻 0.10.0 那笔，3 文件：两处 `package.json`＋包根 `使用说明.txt` :9 代写，产品码零变化）。清单：`tests/manual/0.10.0-checklist.md`；容器侧验证全绿（QA 第②段四腿，读数 `cdf4411`），**真机验收已通过**（锋哥 2026-11-19 原话「V0.10.0 验证完毕，没有问题」，13 条全过），0.12.0 出包后按 M1-96 保留最近两版语义退出 `release/`（四数存档见下）。

### 修复

- **大文档打开挂死修复（M1-88／M1-98，本包主修）**：带语言代码块 201 个起、文档打开即挂死（高亮缓存写满整表清空＋通知重算活锁，renderer 主线程烧满）。修复＝缓存换单条 FIFO 淘汰＋上限 200→4096：边界实测从「200 活／201 死」抬到 50k 行档（2,255 块）三发全活。**如实声明：机理未根治，>4,096 个带语言代码块仍同型不收敛**（根治挂后续票 M1-99）；40k 档装载后打字偏慢挂账 M1-100 静置复测，均不入本批。
- **210 块验收场景**：手册含真机条「打开含 210 个 js 代码块的 md，几秒内正常打开、可滚动可输入、不白屏不卡死」（容器侧同档 load 116 ms 全绿，fixture `210-blocks.md` 随 test-docs 包带上）。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.10.0.zip`：**154,914,959 B（147.7 MB）**，SHA-256 `1979ecd94c4e2c5b3ca8ec899aabba5107789093996f2d35bdfed9cf2a78ec19`，exe 0.10.0.0（verifyVersionInfo 机读 FileVersion＝ProductVersion 一致、ok:true），500 条目 CRC 全过，生成北京 2026-11-18 20:30:32。
- 测试文档包：`HEHYMD-0.10.0-test-docs.zip` **35,520 B**，SHA-256 `d5f64497e631d5b13dd14a015e54864e4b3b83fc616a7a40cfad54f9eb604972`，3 条目（`0.10.0-checklist.md` 9,057 B＋`big.md`＋`210-blocks.md`）；官方打包链 `writeZip` 生成（条目 mtime 钉 commit `9c94cf6`，连打两次 `cmp` 逐字节相同）。〔订正，Host 2026-11-18：初版 `python3 zipfile` 手打 34,851 B／SHA `3761da5c…448633b` 违反打包链规矩，作废〕
- 注：本批起 `release/` 按 M1-96 新清理语义保留最近两版主包——本次实跑 `0.10.0`＋`0.9.1`＝2 个，0.9.1 字节与 SHA 逐字未动。

## 0.9.1（2026-11-18）

出包基线 HEAD `1c8f874`（版本笔 `35e0d61` 恢复 bump 0.9.0→0.9.1）。**真机验收通过，立为当前基线**（锋哥 2026-11-18 原话「0.9.1已经验证，我这边没有问题。」，Chief 关票令北京时间 11:00）。

### 修复

- 视图菜单缺命令栏（CommandBar）下拉入口（M1-94，本批唯一票）。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.9.1.zip`：**154,909,545 B**，SHA-256 `aff305662a23878750af8f05f9ded0c32112030fa41a4d2f0c1ca7a9e78f32a7`，exe 0.9.1.0，500 条目，生成北京 2026-11-18 10:20:35。0.10.0 出包后按 M1-96 新清理语义保留，字节与 SHA 未动。
- 测试文档包：`HEHYMD-0.9.1-test-docs.zip` 29,666 B，SHA-256 `eda42a85…`（Host 2026-11-18 群报）。〔记账，Chief 2026-11-18 20:40 裁定：0.9.1 test-docs 打包方式无留证，按已交付基线**不回溯重打**；此后 test-docs 一律走 `writeZip`＋固定 mtime＋连打两次 `cmp` 逐字节比对。〕

## 0.9.0（2026-11-18）

出包基线 HEAD `1caff6e`。本条为换代缺失补记（与 portable-guide「0.9.0 换代缺失备案」同源），只记可证事实。

### 随包与包信息

- 主包（已清理，存证）：**154,908,326 B**，SHA-256 `0d9b9615bd4ecd5ff296bf9af651ddcaca1c30b73943b068825b69868d80c25e`，exe 0.9.0.0，生成北京 2026-11-18 00:49:22。被「release 只留当前版」脚本语义删除，锋哥手里为唯一副本，**不重打**（重打不是同一字节，2026-11-18 Chief 裁定）；该语义自 0.10.0 起已改「保留最近两版」（M1-96）。
- 随包票面：出包前提含「五票 done」（`cecd10b`）；`4304f10` 收尾清点列 M1-85/81/90/91/92、其中 90/91/92 记随 0.9.0 进包，M1-82 断言订正（`81ffa90`）亦在包前。可证细节：M1-90 坏图 src 落 unresolved 占位、M1-92 图片 error 降级，其余面查各票。
- 真机验收：拖图回归通过立基线（保留记录）。

## 0.8.1（2026-11-17）

出包基线 HEAD `7be7304`（版本翻 0.8.1 那笔，恰 2 文件 2 行、lockfile 零变化）。真机验收清单：`tests/manual/0.8.1-checklist.md`；验收进行中（深色档截图、窄窗最小宽两项待回填）。

### 修复

- **深色档窗口底色不再有浅色带（M1-78，本包主修）**：原生窗口底色随主题设置同步写入（建窗回调时序内生效），深色档窗口不再露出浅色底；浅色档观感不变是本版回归风险面（真机截图待回）。
- **窄窗可用性（M1-79）**：窗口最小宽收口，拖到最小宽时「⋯ 更多」菜单入口必须可达（定稿读数随真机回填）。

### 交付形态（M1-80）

- 交付形态维持免安装 zip 不变（2026-11-17 拍板）；包根新增 **`使用说明.txt`**（zip 条目 499→500 的那一件）。
- 用法口径：`HEHYMD.exe` 与同目录 `resources`／DLL／locales 是一套，**整个文件夹一起搬**；桌面用「发送到 → 桌面快捷方式」，不拷 exe 本体；换版本后旧快捷方式重指新目录。

### 已知未修

- **Windows 上 Ctrl+Shift+Z 重做无效（M1-81）**：既存缺口、非本版回归，判据＝按了没反应；按拍板（2026-11-17）随下个版本修、不单独出包。期间重做用 **Ctrl+Y**。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.8.1.zip`：**154,865,797 B（147.7 MB）**，SHA-256 `c5c789e5376a7b169350a40404e278c30aecb6f6a90bfc91a274e67430850ad6`，exe 0.8.1.0，500 条目 CRC 全过，包根含 `使用说明.txt`。
- 测试文档包（封版）：`HEHYMD-0.8.1-test-docs.zip` **42,005 B**，SHA-256 `4b02ef2708c1f7470c123c64a21d19f38867bdf0bdd5ba1770b8dad5c7309484`，4 条目（内嵌手册 10,941 B＝`70bdebe` 终版，生成北京 17:32；官方打包链 `writeZip` 重打，字节可复现）。

## 0.8.0（2026-11-17）

出包基线 HEAD `6f47dec`（版本翻 0.8.0 那笔，lockfile 零变化）；批末全量 e2e 225/225 绿（54 spec，最终树 `3ad451d`）。**真机验收通过**（2026-11-17）。清单：`tests/manual/0.8.0-checklist.md`。

### 变更

- **顶栏三层重构（M1-51，本包主修）**：标题行拖动区／命令栏／标签行分层；窄窗时低频功能收进「⋯ 更多」菜单——打开／保存／设置／侧栏开关永远直显，可收序＝选择文件夹→导出 HTML→导出 PDF。
- **万行大文档打字不回退（M1-76）**：键入路径上的装饰重建收口，万行档打字开销不回升。
- 真机专验两条（自动化测不到，真机清单已过）：窄窗导出 PDF 走「更多」、真实 Tab 键走到「更多」。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.8.0.zip`：**154,864,823 B（147.7 MB）**，SHA-256 `988cc4b0175dd8a8be952460f89294eafaf1a13ce0f207ed8b4c2a874d39bc85`，exe 0.8.0.0，CRC 499 条全过。
- 测试文档包：`HEHYMD-0.8.0-test-docs.zip` 40,387 B，SHA-256 `6652b6d7ef59dc0239bbcd2f1616068bf1175a3008c31761bfa29e79e57e87a0`。
- 注：本包 zip 已按出包规则被 0.8.1 出包清理，不再留在 `release/`；要复现按 `6f47dec` 重出，认包以 SHA-256 为准。

## 0.7.0（2026-11-17 凌晨）

出包令 2026-11-16（批末三票 M1-58／M1-64／M1-75 全 done，批末全量 e2e 220/220 绿 @ `6028d73`）；打包 HEAD `91c71ec`（UTC 11-16 17:33＝北京 17 日 01:33，App 码面与批末树零差）。清单：`tests/manual/0.7.0-checklist.md`。

### 修复

- **万行大文档打字不顿＋大纲跟手（M1-64，本包主修）**：大纲全量重解析移出键入路径，并修复大纲 worker 腿 prod 即死导致每键静默落同步兜底的缺陷——容器 10k 行档每键长任务峰值 **3,182 → 117 ms**（机读，构建 `4e23279`）。
- **表格／脚注／图表打字更顺（M1-58）**：预览同步装饰管线每帧常量成本收敛（三疑点收口）。
- **导出两件**：远程图片进导出件（M1-72，主进程代取图，ADR-0014）；块状图片导出间距与编辑器对齐（M1-73）。

### 包信息

- 主包 `release/HEHYMD-win-x64-0.7.0.zip`：**154,860,624 B（147.7 MB）**，SHA-256 `5926b3e550b0efd68b5306238c7e7617dd1a7218766994b2de06ef8e13783509`，CRC 499 条全过。
- 注：本包 zip 已被后续出包按同规则清理，不再留在 `release/`；要复现按打包 HEAD `91c71ec` 重出，认包以 SHA-256 为准。

## 0.6.0（2026-11-15）

出包基线 HEAD `a2be7f2`（上一包 0.5.2 出自 `0f7408a`）。门禁 `7b7275e`：lint / typecheck / test / boundaries 四轴全 EXIT=0（126 文件 1827 用例、444 模块 1317 依赖零违规）。真机验收清单：`tests/manual/0.6.0-checklist.md`——其中第 9 节「双崩溃兜底」须本包才可执行。用户真机验收通过前，0.5.2 仍是基线包。

### 修复

- **强杀/崩溃后恢复横幅不再被抹掉（M1-44，`fc3ee6b`）**：恢复横幅挂着期间，自动保存防抖（1s）与退出落盘（M1-20 pagehide 同步写）两条写路径都不会再用不含待恢复条目的投影覆写日志——旧版横幅挂着等过 1 秒再崩，重开后横幅消失、未保存内容丢失；现版横幅与内容都保得住，横幅期新打的字会并入同一条目（守卫②），下次启动一并恢复。空白草稿照常不落条（M1-40 语义不变），正常「恢复/丢弃」路径不变（M1-25）。
- **相邻数学块渲染修正（M1-28）**：两个数学块之间没有空行时，现版拆成多个独立数学块渲染（与解析裁判对齐），不再连成一块。

### 性能

- **长文档打字更跟手（M1-45，`eb832ff`）**：撤除「每键入帧全量解析」主载体——代码语言徽章此前每键对整篇文档做一次全量解析（万行文档约 +14.5ms/键），现改为消费既有增量解析产物。容器 10k 行文档每键入帧中位 **123.0 → 47.0 ms**（达标线 ≤110，参照树 108.5）。
- **大文档预览按视口构建（M1-15）**：预览块按可视区按需构建、滚出窗口退建，长文档打开与滚动的构建成本下降。
- **混合语言文档高亮就绪更快（M1-29）**：语法就绪通知合批＋失效面收窄到代码块＋脏窗增量（实测样本 55/55/165 → 2/1/6）。

### 变更

- **Ctrl/Cmd+点击加选开启（M1-37 静态面，`3b25466`）**：装配层开启 `allowMultipleSelections`，纯文本与表格 cell 都可 Ctrl+点击加选多段（表格语义按 M1-27 回归⑥：首段保留＋追加新段）。
- **渲染层 CSP 收紧（M1-18）**：`connect-src` 收 self、继承面显式 none；预期无功能变化。

### 诚实边界

- **打字延迟仍有 ~15ms 未归因**：参照树对比中 `7b2c471..4f1c2b1` 段存在 ~15ms 未归因增量，挂 `0825d55` 评估，**不在本包门内**。47.0 低于参照 108.5 的机理是 m0-25 老债随修法一并消除，性能账未全部结清。
- **加选 e2e 定性收口（测试面装置问题，facet 不撤）**：本容器 `mouse.click` 的 modifiers 参数丢失（`ctrlKey` 没进事件），spec 改 `keyboard.down` 包裹后重跑 2 passed EXIT=0；产品装配无缺陷。
- **已知限制（非本包引入，维持现状）**：文本起手拖选进表格，选区停在表格块边界（ADR-0013 已知限制）；表格 cell 内 inline widget 点击被吞（M1-38，P3，口径待用户定）。

### 包信息

- 产物：`release/HEHYMD-win-x64-0.6.0.zip`，**154,536,717 B（147.4 MB）**，495 条目解压 CRC 自检通过；硬上限 200 MiB／软线 170 MiB 均未触发（0.5.2 实测 154,531,045 B）。
- SHA-256：`0d25f43ef558029c0998804c4897a091005b06b77b6eadd64e3ade531667658e`（Chief 自核与 Host 报数一字不差）。
- exe FileVersion **0.6.0.0**（ProductName=HEHYMD）；设置面板内外版本同源——面板走 `app.getVersion()` 运行时读 exe 元数据，无构建期内联版本。
- 出包链：版本 bump `587f941`（根＋apps/desktop，lockfile 零变化）→ build → `dist:win:zip`，出包 HEAD `587f941`。
