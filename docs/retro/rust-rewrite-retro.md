# 扉页 Rust 重构项目全面复盘（2026-12-21 → 2026-12-30；2.0.0 → 2.0.9）

> 范围：本次「Electron + TS → Tauri 2 + Rust 壳（保留 React/TS/CM6 前端）」重构全周期——M0 开工 → M1–M4 → 2.0.0 发布 → 2.0.1..2.0.9 真机回填驱动热修 → 2.0.9 最终版验收闭环。
> 口径：真机结论以锋哥回填/截图/附件为准；不判/未验照实记（§八）；M4 及之前的细节见 `docs/retro/2.0.0-retro.md`（本文不重复其全部条目，只做全周期归纳 + 2.0.1 之后新增教训）。
> 数据源：`docs/guides/release-notes.md`（2.0.0–2.0.9）、`docs/status/*`、`docs/tickets/*`（74 张）、`tests/manual/2.0.*-acceptance.md`、`docs/status/2.0.0-release.md`、`docs/retro/2.0.0-retro.md`、CI run 日志（run 48–67）。

## 一、交付结果（先看数字）

| 项 | 结果 |
|---|---|
| 周期 | 2026-12-21（M0 开工）→ 2026-12-30（2.0.9 验收闭环）＝ **10 天**；其中 2.0.1–2.0.9 九个补丁集中在 12-28～12-30 三天 |
| 版本 | **2.0.0 正式版**（12-28）+ **2.0.1–2.0.9 九个补丁版**（12-28～12-30）；最终版 **2.0.9** |
| 票 | **74 / 74 done**（2.0.0 时 72 张；2.0.1–2.0.9 新增 R7-1 自绘右键菜单、R7-2 标签重命名 + 打印/PDF；`check-tickets` 欠账 0） |
| 功能面 | 对齐旧 1.12.2 行为；**52 条 host 命令 / 18 条事件契约不变**（`host_files_export_pdf` 仍不注册，打印/PDF 走渲染层 A 路线）；不加依赖（自绘菜单/标签重命名/打印均零新依赖） |
| 包体 | Windows setup **8.44 MB**、macOS dmg **11.11 MB**（旧 Electron 1.12.x setup ≈120 MB / mac zip ≈127 MB） |
| 门禁 | browser smoke **430** + heavy **39** 全绿（run 67）；rust fmt/clippy/test、frontend typecheck/build、tickets 全绿；每次出包带 Windows + macOS 双包 + test-docs + 双 identity + SHA256SUMS |
| 真机验收 | 2.0.0：R1..R10 对、M-1..M-4 对（其余 mac E 组按指示假设通过）；2.0.1 C、2.0.2 F、2.0.3 G、2.0.4 H、2.0.5 I、2.0.6 J、2.0.7 K、2.0.8 T、2.0.9 U 全部闭环（见各清单回填） |

### 版本链（2.0.1 → 2.0.9，全部由真机回填驱动）

| 版本 | 起因（锋哥回填） | 修了什么 | 结果 |
|---|---|---|---|
| 2.0.1 | 右键菜单/格式对齐 TS 版（新增 A 方案） | Tauri 渲染层自绘右键菜单（复用 `buildContextMenu` 模型；格式/段落/插入、表格手术、链接/图片、复制为 MD/HTML、格内档 12 条） | C-1/C-5/C-7/C-8 对；C-2/3/4 子菜单弹不出、C-6 复制链接失败 → 2.0.2 |
| 2.0.2 | C-2/3/4、C-5、C-6 + 表格最后一行左键下跳 | `.context-menu` 父容器 overflow 裁子菜单 → `overflow: visible`；菜单点击后焦点回编辑器（Ctrl+Z 可撤销）；`copyText` 失败回落 `navigator.clipboard.writeText`（PowerShell 组策略 os error 786）；`focusTableCellEditor` select 后同步还 `scrollTop` | F-2..F-7 对；F-1 不对（格式子菜单只有 6 条、表格档无格式）→ 2.0.3 |
| 2.0.3 | F-1 | 右键「格式」子菜单补齐 11 条（下划线/上标/下标/选中当前格式文本/注释）；表格档带格式子菜单 + 手术九项 | G-1/G-3/G-4/G-5 对；G-2 不对（表格档格式不生效）→ 2.0.4 |
| 2.0.4 | G-2 | 表格档点格式命令自动进该格编辑态 + `applyInlineFormatToCell` | H-1/H-4 对；H-2 加到下一行、H-3 正文上标打到残留格编辑面 → 2.0.5 |
| 2.0.5 | H-2/H-3 | 源码行→渲染行换算（0→0，其余 −1）；仅表格档路由格编辑面（正文走正文命令） | I-2/I-5 对；I-1/I-3/I-4 仍整格 → 2.0.6 |
| 2.0.6 | I-1/I-3/I-4 + 文档底部菜单无法滚动/遮挡 | 菜单根/子菜单带 `data-cell-edit-keep`（格编辑面不再被写回退出 → 只作用选中文字）；根菜单限高可滚 + 子菜单 `position: fixed` 按锚点定位（贴右翻左/贴底上收） | **J-1..J-5 全对**（表格右键闭环） |
| 2.0.7 | 录入跳动 + 安装包图标 + 桌面快捷方式勾选 | `.cm-scroller`/`.app__body` 钉 `scrollbar-gutter: stable`；`nsis.installerIcon/uninstallerIcon = icons/icon.ico`；hooks 不再无条件建桌面快捷方式 | K-1..K-9 全对 |
| 2.0.8 | 新增：标签重命名（A+B）+ 打印/PDF（R1-4，A 路线） | 双击标签名/F2/右键「重命名」就地输入；`workspace.rename` 同通道、tab id 不动；打印：隐藏 iframe 打印版 HTML → `window.print()` 系统打印对话框（可选 PDF 打印机另存）；Electron 仍直存 `.pdf` | T-1/T-2/T-3/T-4a/T-4c/T-5 对；T-4b 不对（PDF 图片不显示）→ 2.0.9 |
| 2.0.9 | T-4b | 附件 PDF `/Subtype /Image = 0`：导出 HTML `img loading="lazy"` + 打印 iframe 原在视口外 → 懒加载不触发；改视口内透明层 + 全部 `loading="eager"` + 等图片/字体就绪再 `print()` | **U-1..U-4 全对** → 交付 |

## 二、做对了什么（保留、写进规范）

| # | 做对了什么 | 证据 | 价值 |
|---|---|---|---|
| 1 | **架构路线守住**：Tauri 2 + Rust workspace + 保留 React/TS/CM6；52 命令/18 事件契约不变 | M0–M4 完成 md-core/export/host/ipc 替换；2.0.1 自绘菜单、2.0.8 标签重命名/打印均**零新命令/零新依赖**；`docs/adr/`、`docs/architecture/ipc-contract.md` | 不重写编辑器完成换壳；包体从 ~120 MB 降到 8.4 MB；后续热修不破契约 |
| 2 | **真机回填 → 台账 → 修 → 下一版 → 复验**闭环 | 2.0.1→2.0.9 九个补丁全部由锋哥回填驱动；每版验收清单回填「对/不对/留空」；不对必跟到「对」 | 问题不丢、不虚报；2.0.9 最终 U 全对 |
| 3 | **证据优先**（截图/附件/日志/PDF 结构） | C-6 截图 `os error 786` 定位 PowerShell 策略；T-4b 附件 PDF `/Subtype /Image = 0` 定位懒加载；F6 `md-asset-404`/`assets-sync` 日志；H-3 现象定位焦点/路由 | 避免盲猜；2.0.9 一次命中 |
| 4 | **方案对比 + 锋哥拍板**：右键 A 方案、标签重命名 A+B、打印/PDF A/B、2.0.0 外壳 A/C/P3′、R4-18/19 撤回 | 每次给 A/B/C + 推荐；锋哥确认后落码；打印/PDF 如实说 Tauri 无 `printToPDF`，A 路线保交付 | 不返工、不替用户做取舍；预期管理清楚 |
| 5 | **双包 + 发布纪律**：每次 Windows + macOS（dmg+zip）+ 双 identity + test-docs + SHA256SUMS；`TESTDOCS_GATE=OK`；Release notes/验收清单/四数 | 2.0.1–2.0.9 每次资产齐全；run 48–67；`check-tickets` 74 done | 每次出包可机读核版本/四数/清单；mac 用户每次有包 |
| 6 | **诚实边界**：不判/延后/已知缺口照实写；「复制图片置灰」「notify 未做」「未签名/未公证」「打印 A 路线（B 未做）」不伪装 | Release notes 每版「已知缺口」；验收清单「不判」；2.0.8/2.0.9 打印说明 | 交付口径干净，不把未验写成绿 |
| 7 | **热修速度**：2.0.8→2.0.9 当天出包；2.0.6 表格右键闭环；2.0.7 录入跳动/安装器当天闭环 | 12-28～12-30 九个补丁；每次 run + 下载 + 上传 + 回填当天完成 | 锋哥回填后最快当天拿到修复包 |
| 8 | **升级/迁移兼容**：NSIS 旧口径（默认目录/Uninstall 键/卸载器名/删数据/旧名清理/文件关联）；r9 A1/A4/A5/A6/A7 全对 | `installer/installer.nsi` + `hooks.nsh`；`docs/status/m4-beta2-r8-issues.md`/r9 回填 | 1.12.2→2.0 升级兼容硬约束真机闭环 |
| 9 | **测试与回归**：e2e 430+39 保持全绿；每修补单测（ContextMenu 2、tab-rename 4、print sink 3、exportPdf 更新）；`about-release` 动态读数据表 | run 49–67；`App.tab-rename.test.tsx`、`export-pdf.test.ts` | 修一个不坏一个；关键行为有回归面 |
| 10 | **协作**：Lead 唯一对锋哥接口；frontend 负责升版/release-notes/测试；QA 负责清单/回填/审计；Architect 评审；R7-2 票收口 | 74 张票、验收清单、release notes、release 记录 | 分工清楚、证据链可追溯 |
| 11 | **文档/证据链**：每版 Release notes + 验收清单 + 四数 + SHA；迁移指南/旧仓维护/复盘；`docs/retro/2.0.0-retro.md` + 本文 | `docs/guides/release-notes.md`（2.0.0–2.0.9）、`tests/manual/2.0.*-acceptance.md` | 交付可复查、可维护 |

## 三、踩了什么坑（根因 → 代价 → 教训）

| # | 坑 | 事实/代价 | 根因 | 教训 |
|---|---|---|---|---|
| 1 | **表格右键格式 6 个版本（2.0.1→2.0.6）** | C-2/3/4 子菜单被裁 → C-5 焦点 → C-6 剪贴板 → G-2 整格/不生效 → H-2 下一行、H-3 正文打错 → I 整格 → J 全对；6 轮真机往返 | ① 子菜单 `left:100%` 被父容器 `overflow:auto` 裁；② 菜单按钮点击把焦点从 textarea 拿走，`tableCellEditGuard`（document mousedown）与 `flushOnFocusOut` 把格编辑态写回退出；③ 自动进格内编辑时 `hit.row` 是源码行、`enterTableCellEdit` 要渲染行（差 1）；④ `executeMenuItem` 无条件优先 `activeCellEditor`，正文命令打到残留格编辑面；⑤ 菜单根无 `data-cell-edit-keep`（命令栏有）；⑥ 自绘菜单根 `overflow:visible` 不可滚（底部遮挡） | 表格右键有三条路径（正文档/表格档/格内档）+ 两套坐标系（源码行/渲染行）+ 焦点归属（document mousedown/focusout/keep 标记）+ 菜单布局（裁切/滚动/子菜单定位）——**没有一张路径×坐标×焦点的矩阵**，每轮只补一个洞。**教训**：UI 交互类修复先画「档位 × 事件 × 坐标 × 焦点」矩阵；用真实事件链测试（document mousedown/focusout/keep 标记）；坐标语义单源（`sourceRowOf`/渲染行换算集中一处）；菜单布局同时验「子菜单可弹 + 根可滚 + 贴边翻转」 |
| 2 | **打印/PDF 留到最后 + 两轮（2.0.8→2.0.9）** | R1-4 在 2.0.0 记「不判/延后」；2.0.8 才做 A 路线；T-4b 图片不显示 → 2.0.9 才修 | ① 平台能力探针（WebView2 `PrintToPdf`/WKWebView `createPDF`）在 M1 未做，R1-4 直接延后；② 用户可见 parity 缺口（旧有、新无）被留到最后；③ 打印 iframe 图片未验（懒加载 + 视口外） | **用户可见 parity 缺口不能留到最后**；平台能力探针（打印/剪贴板/菜单）在对应里程碑前置；打印验收必须含**图片（本地/远程）+ 多页 + 取消**；能力矩阵（Electron vs Tauri）显式维护 |
| 3 | **Tauri 平台差异**：无 `printToPDF`、`host_menu_popup`/`copy_image` Err、Windows 组策略禁 PowerShell | 打印/PDF 只能 A 路线（系统打印对话框，另存 PDF）；右键原生菜单不可用 → 自绘；`write_clipboard_text` PowerShell 被禁（os error 786）→ `navigator.clipboard.writeText` 回落 | 把 Electron 能力默认成 Tauri 也有；Windows 企业策略环境不可假设 | 平台能力逐项列「Electron 有/Tauri 无/替代」；**不依赖 PowerShell**（剪贴板等用平台 API/Web API + 回落）；新增能力先做最小探针 |
| 4 | **录入跳动（2.0.7）** | 回车/退格跨一屏时行宽/折行变化、跳几行；`scrollbar-gutter: stable` 修后 `m1-229` 15px 对称红、`both-edges` 又让 `m1-97` 漂 25.89px | 平台滚动条出现/消失占布局宽 → 全文重排；测试几何判据把滚动条槽位算进「余量」；`both-edges` 改窄窗重排几何 | 布局类 CSS 改动要**对照几何类 e2e**（`m1-229`/`m1-97`）；`scrollbar-gutter` 用 `stable` 只钉右侧；测试判据按 client 区（排除滚动条 chrome）量；用户症状（行宽/折行）直接指向根因 |
| 5 | **release-notes 历史文案子串误判（2.0.4 两次、2.0.5/2.0.8/2.0.9 需逐版改字面）** | `about-release` e2e「主区不该出现历史版本条目」用 `toContain(note)`：2.0.4 的当前条含 2.0.3 原文 → 红；2.0.4 的已知缺口条与 2.0.3 逐字相同 → 红；之后每版缺口条必须与历史不同字面 | 测试按**子串**判历史文案；当前条与历史条容易复用同一句（尤其「已知缺口」） | 测试改为**整行相等**（`items` 已按行渲染）或先跑「当前条不得包含任何历史条」脚本；release notes 当前条**不带版本前缀**、已知缺口措辞逐版区分；发布前本地跑 `release-notes.test` + 预检脚本 |
| 6 | **CI macOS 排队/取消 + 同 head 重跑** | run 50/54/57/64 等 mac job 排队 10+ 分钟被 GitHub 取消；补 run 51/55/65/66；发布取同 head 的 Windows + macOS 包 | macOS runner 队列拥塞；把「取消」当失败/当绿；同 head 多次 run 的 artifact 混用 | **取消 ≠ 失败 ≠ 绿**；同 head 重跑（`workflow_dispatch`）；发布时记录 Win/mac 各自 run id 与同 head；mac 包可来自补跑 run；取消后不要重复下载旧 artifact |
| 7 | **推送慢/限流/临时空响应/下载损坏** | `m7a`–`m7e` 等推送 10–20 分钟（336 commits / ~2,393 blobs，`--history` 每次重写全历史）；`ensureBlob`/`updateTree` 返回 201 空体导致 `res.body.sha` TypeError；artifact 因 bundle 目录累积旧版到 55–144 MB，`curl -C -` 续传偶发 zip 损坏（`testzip`/`BadZipFile`） | 推送脚本全量重写 + GitHub 限速；无响应体校验/退避；CI artifact 未清理旧 bundle；续传与服务器 Range 不一致 | 推送**小批/增量**、失败**退避重试 + 校验响应体**；推前推后核对远端 head；**不要边推边 kill/重启**；CI 上传前**清 `target/release/bundle` 旧版**（或只传当前版本）；下载后 `testzip`/大小核对，损坏重下（不要盲信 `-C -`） |
| 8 | **版本/发布链路过重** | 每版：11 个版本文件 + release-notes/test + 11 项 artifact + 文档/票 + 推送 + run + 下载 + 上传；2.0.1–2.0.9 三天九版；「最后版本」喊了 2.0.7/2.0.8/2.0.9 三次 | 无脚本化 runbook；每版都人工重复；「最终版」在真机验前就宣布 | **发布 runbook 脚本化/清单化**（bump → notes → tests → push → remote head → run → 等全绿 → 下载校验 → 清单四数 → test-docs → release → 上传 → 文档/票 → push）；「最终版」在真机回填前只叫「候选」；**真机验前冻结范围**；能合批的修一起出 |
| 9 | **静默等待**（锋哥：「为什么每次我问才反馈」） | 推送/CI/下载/发布期间长时间不发声；DSH UI 进度显示坏，用户看不到后台 | 把「多步工具调用」当成了自动汇报；没有里程碑/超时提醒 | **方案 3**：关键节点必报 + 等待超时定时简报（20 分钟）；长等待先报「在做什么/等什么/预计」；后台 job 用 `job_output`/`job_kill` 收口；失败/取消/重试也报 |
| 10 | **NSIS 图标/桌面快捷方式** | 安装包图标是 NSIS 原生（未配 `installerIcon`）；不勾选「桌面创建快捷方式」照样建（hooks POSTINSTALL 无条件 `CreateShortCut`） | 自定义 hooks 覆盖了模板的完成页开关；`installerIcon` 未配置 | hooks 里**不要做与用户开关冲突的无条件动作**（桌面快捷方式/关联）；勾选/不勾选两向真机验；`installerIcon`/`uninstallerIcon` 显式配置；模板/hooks 同名旧名清理冲突检查 |
| 11 | **e2e/测试与数据耦合** | `about-release` 子串；`services-tauri.test` 断言 `exportPdf=null`（2.0.8 接打印后需改）；`m1-229` 余量公式把滚动条槽位算进「右余量」 | 测试断言了易变文案/旧能力；几何判据没排除滚动条 chrome | 测试**读数据表**（已做）+ 判据按**语义**（整行/ client 区）；测试更新要写理由；改能力矩阵（exportPdf 等）同步改断言 |
| 12 | **真机回填「对」不等于全对** | C-5 对但 Ctrl+Z 不能撤销；C-6 对但复制链接不生效；H-2/H-3 下一行/正文错；I 整格；T-4a 对但 T-4b 图片不显示 | 验收格只验主路径；用户「对」= 主路径通过；边界（撤销/剪贴板/图片/整格/正文）未覆盖 | 回填「对」也要追问**边界/关联动作**（撤销、剪贴板、图片、选区、下一行、正文）；清单每格写清**含/不含**；修复后补**边界回归**；不把「对」当「全部完成」 |
| 13 | **PowerShell/系统策略** | `write_clipboard_text` PowerShell `Set-Clipboard` 被组策略禁（os error 786）；复制链接/复制为 MD 失败 | 企业 Windows 可能禁 PowerShell；剪贴板用外部进程 | Windows 剪贴板优先平台 API（Win32）或 WebView `navigator.clipboard` 回落；**不依赖 PowerShell**；错误原文进截图/日志 |
| 14 | **平台原设计误判**（2.0.0 前，M4） | mac 操作栏/应用名被当缺失 → R4-18/R4-19 立票 → r7 锋哥确认原设计 → 撤回；R4-20 标签条拖动 | 把「原设计」当缺陷；未先问/看旧票 | 平台差异改动前先问「原设计是什么」；先给 A/B/C 原型再落码；撤回记档（R4-18/19） |

## 四、下次怎么改（流程/工程/测试/发布/协作）

| # | 改什么 | 具体做法 | 落点 |
|---|---|---|---|
| 1 | **发布 runbook 脚本化** | 写 `scripts/release-runbook.sh`（或分步脚本）：bump（版本 11 文件）→ release-notes 测试 → `about-release` 文案预检 → typecheck/build → push → **核对远端 head** → dispatch run → 等全绿（取消/失败重跑）→ 下载 artifact（校验大小/testzip）→ 填清单四数 → 重建 test-docs → 建 tag/release → 上传资产 → 更新文档/票 → 收口 push | `scripts/**`、`docs/guides/release-runbook.md` |
| 2 | **release-notes 文案预检** | 当前版本文案**不得包含任何历史版本条目**（整行/子串）；已知缺口条逐版区分；`about-release` e2e 改整行比较或加预检脚本；当前条不带版本前缀 | `apps/desktop/src/shared/release-notes.test.ts` + `scripts/**` |
| 3 | **CI/artifact 清理** | 上传 artifact 前清 `target/release/bundle` 旧版本（或只收当前版本）；下载后 `testzip`/大小核对；`curl -C -` 续传损坏时重下；mac job 取消 → 同 head 重跑；记录 Win/mac 各自 run id | `.github/workflows/ci.yml`、`scripts/**` |
| 4 | **推送脚本加固** | `--history` 改增量/小批；对 `ensureBlob`/`updateTree` 响应体校验 + 退避重试；推前/推后核对远端 head；不边推边 kill；失败只重试未完成部分 | `scripts/github-push-api.mjs` |
| 5 | **平台能力探针前置** | 维护 Electron vs Tauri 能力矩阵（打印/剪贴板/菜单/协议/图片/监听）；用户可见 parity 缺口（旧有/新无）**不得留到最后**；R1-4 类探针在对应里程碑做 | `docs/status/*`、`docs/architecture/*` |
| 6 | **真机验收清单模板** | 每格「怎么验/预期/证据/边界」；边界动作（撤销、剪贴板、图片、下一行、正文、多页、取消）单列；示例文档/夹具随清单；回填只写对/不对/留空；「对」后追问边界 | `tests/manual/*`、QA |
| 7 | **UI 交互修复矩阵** | 右键/菜单/焦点类：列「档位 × 事件 × 坐标 × 焦点」矩阵；真实事件链测试（document mousedown/focusout/keep 标记）；坐标语义单源；子菜单/滚动/贴边一次验全 | `packages/editor-core/**`、`apps/desktop/src/**` |
| 8 | **布局类 CSS 改动对照几何 e2e** | `scrollbar-gutter`/宽度/居中类改动跑 `m1-229`/`m1-97` 等几何用例；测试判据按语义（client 区/整行）写；改动说明写清取舍 | 前端/QA |
| 9 | **版本节奏/最终版定义** | 每轮真机回填只发**一个**补丁版（能合批就合批，不拆版）；「最终版」在真机回填前只叫「候选」；真机全对才宣布最终；能合批的修一起出；避免 2.0.7/2.0.8/2.0.9 连续「最终版」 | Lead + 锋哥 |
| 10 | **进度汇报方案 3** | 关键节点必报（push 完成/CI 起/绿/失败/下载完成/Release/回填处理）；等待超时（20 分钟）定时简报；长等待先报再进行；后台 job 收口；失败/取消/重试也报 | 全局约定 + 定时任务 |
| 11 | **Windows 策略/平台 API** | 剪贴板等不用 PowerShell；优先 Win32/WebView API + 回落；错误原文（如 os error 786）直接入台账/截图 | Rust Host + 前端 |
| 12 | **团队与写区** | Lead 唯一对锋哥接口；热修由 Lead 直接改核心（避免多 writer 冲突）；frontend 只做升版/release-notes/测试；QA 做清单/回填/审计；每次热修后 `check-tickets` + 回归；不并发改同文件 | `AGENTS.md` 写区表 |
| 13 | **复盘** | 每版当天小复盘（回填台账+票尾）；里程碑/最终版大复盘（本文）；教训进 AGENTS.md 前**经锋哥确认** | `docs/retro/*`、`AGENTS.md` |

## 五、AGENTS.md 更新建议（待锋哥确认后落盘）

> 本次复盘建议更新**三层**：全局（跨项目）→ 项目（feiye-rs）→ 子系统（模块级）；**未经锋哥确认不改 AGENTS.md / 全局记忆**。
> **2026-12-30 锋哥确认 ①②③ 全部落盘**：L1 全局 `~/.dsh/AGENTS.md` + `~/.dsh/memory/{lessons,conventions,work-context,preferences}.md`；L2 `feiye-rs/AGENTS.md`；L3 新增 `apps/desktop/src-tauri/AGENTS.md`、`packages/editor-core/AGENTS.md`、`docs/guides/release-runbook.md`。

### L1 全局（`~/.dsh/AGENTS.md` + `~/.dsh/memory/*`，跨项目通用）

- `memory/lessons.md` 顶部追加（时间倒序，现象→原因→以后怎么做）：
  1. **进度静默**：多步长任务不发声 → 锋哥问「为什么每次我问才反馈」→ 以后**关键节点必报 + 等待超时定时简报**（方案 3）；长等待先报再进行。
  2. **「对」不等于全对**：真机回填「对」只覆盖主路径 → 撤销/剪贴板/图片/下一行/正文等边界仍可能坏 → 回填后追问边界；修复后补边界回归。
  3. **平台能力探针不能留到最后**：Electron 有/Tauri 无的能力（打印/剪贴板/菜单）要在里程碑前置探针；用户可见 parity 缺口不得延后到最后。
  4. **发布链要脚本化/校验**：push 慢/限流/空响应、CI 取消、artifact 累积/续传损坏 → runbook + 校验 + 小批推送 + 远端 head 核对。
  5. **「最终版」在真机回填前只叫候选**：不提前宣布最终；能合批就合批；真机验前冻结范围。
  6. **证据优先**：截图/错误原文/附件（PDF 结构/日志）先于猜；一次把同族路径列全（档位×事件×坐标×焦点）。
- `memory/conventions.md` 追加「长任务/发布类任务」约定：关键节点必报；20 分钟定时简报；后台 job 用 job 管理并收口；发布 runbook（bump→notes→测试→push→远端 head→run→下载校验→Release→文档→票→push）；`check-tickets` 收口。
- `memory/work-context.md` 追加：个人项目「扉页（feiye-rs，Tauri 2 + Rust 壳 + React/TS/CM6）」；旧仓 `HEHY` 只读参考；GitHub `Felix-F-G/feiye-rs`；CI GitHub Actions；发布资产在 Release（Win exe + mac dmg/zip + test-docs + identity + SHA256SUMS）；`releases/latest` 为最新稳定版。
- `memory/preferences.md`：交付偏好——**能合批不拆版**；**真机验前不宣布最终**；方案对比+推荐；已知缺口照实说。

### L2 项目（`feiye-rs/AGENTS.md`）

- 新增「发布/热修 runbook」：版本 11 文件 + release-notes/测试；`about-release` 文案预检（当前条不得含历史条整行/子串）；`release-notes.test` + typecheck/build；push → 核对远端 head → dispatch run → 等全绿（mac 取消 → 同 head 重跑）→ 下载 artifact（校验大小/testzip；损坏重下）→ 填清单四数 → 重建 test-docs → tag/release → 上传 11 项 → 更新 `docs/guides/release-notes.md`/票/回填 → 收口 push；Win/mac 各自 run id 记录。
- 新增「Tauri 平台差异与坑」：无 `printToPDF`（A 路线：打印版 HTML → 隐藏 iframe → 系统打印对话框；图片需 eager + 等加载/字体就绪；Electron 仍 `files.exportPdf`）；`host_menu_popup`/`copy_image` Err（自绘菜单 A）；`host_menu_copy_text` 失败回落 `navigator.clipboard.writeText`（Windows 组策略禁 PowerShell）；自绘菜单根/子菜单 `data-cell-edit-keep`；`scrollbar-gutter: stable`（`both-edges` 会动窄窗重排）；NSIS `installerIcon`/`uninstallerIcon` + hooks 不做与用户开关冲突的无条件动作；导出 HTML `img loading="lazy"` 与打印 iframe 视口内透明层。
- 新增「真机验收/回填」：结果只写对/不对/留空；「对」后追问边界；不判/延后/已知缺口照实；「假设通过」不写成绿；最终版定义（真机全对才最终）；不拆版。
- 新增「测试契约」：`about-release` 整行/子串规则；`m1-229` client 区余量；`services-tauri.test` 能力矩阵（`exportPdf` 等）；测试改动写理由；每修补单测/回归。
- 新增「CI/推送/下载」：push 小批/增量、失败退避+响应校验、不边推边 kill、核对远端 head；mac 取消≠失败≠绿、同 head 重跑；artifact 清理旧 bundle、下载校验；`check-tickets`/`release-notes` 预检。
- 更新「工作流」：热修版（小改）也要：立票/回填/清单/Release notes/回归；不跳过 `about-release`/能力断言；「最终版」候选制。

### L3 子系统（模块级 `AGENTS.md`，新增 2 个小文件）

- `apps/desktop/src-tauri/AGENTS.md`：Rust 壳/NSIS/平台能力（打印 A 路线、剪贴板、NSIS icon/hooks、窗口/open-urls、日志 `md-asset-404`/`assets-sync`/`open-urls`）；真机日志路径与取证步骤。
- `packages/editor-core/AGENTS.md`：CM6 焦点/事件/坐标系（源码行 vs 渲染行、`data-cell-edit-keep`、`tableCellEditGuard`/`flushOnFocusOut`、右键档位矩阵、`scrollbar-gutter` 与几何 e2e 对照）。
- （可选）`docs/guides/release-runbook.md`：把 L2 的 runbook 做成可执行清单/脚本说明（与 AGENTS 互链）。

## 六、未验 / 不判（照实，不写成绿）

- 复制图片（`host_menu_copy_image` 仍 Err，置灰）；notify（轮询未做）；Windows 未签名（SmartScreen 提示属预期）；macOS 未公证（ad-hoc；首次右键/`xattr`）；打印/PDF 直存 `.pdf` 文件（B 路线）未做（A 路线经系统打印对话框另存 PDF）；DOCX/WiX 不判；R1-3/R1-6 探针不判；mac 其余 E 组按锋哥指示假设通过（非绿）。
- 2.0.0 时的 R1-4/R1-5 等已在 2.0.8/2.0.9 闭环；旧仓 1.12.x 只修 P0 口径不变。

## 七、数据源索引

- 版本链：`docs/guides/release-notes.md`（2.0.0–2.0.9）、各版 `tests/manual/2.0.*-acceptance.md`（含回填）、`docs/status/2.0.0-release.md`。
- 复盘：`docs/retro/2.0.0-retro.md`（M4 及之前细节）、本文（全周期 + 2.0.1–2.0.9）。
- 票：`docs/tickets/*`（74 张；R7-1/R7-2 票尾含 2.0.1–2.0.9 读数）。
- 决策/设计：`docs/adr/*`、`docs/architecture/ipc-contract.md`、`docs/status/r4-decisions.md`、`docs/design/r4-appmenu/`。
- 环境/CI：`docs/status/m0-concurrency.md`、`docs/status/m3-ci-blocker.md`、`.github/workflows/ci.yml`、`scripts/github-push-api.mjs`、`scripts/build-test-docs.mjs`。
- 用户原话/附件：`tests/manual/2.0.1..2.0.9-acceptance.md` 回填列；C-6 截图（os error 786）；T-4b 附件 `远程图.md.pdf`（`/Subtype /Image = 0`）。
