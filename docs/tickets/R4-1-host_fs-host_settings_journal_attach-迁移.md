# R4-1 host/fs-host/settings/journal/attach 迁移

**Status:** done
**Blocked by:** —
**写区:** crates/host/**
**Owner:** Rust Host/Platform
**里程碑:** M4

## 目标

host/fs-host/settings/journal/attach 迁移

## 验收标准

- [x] 原子写/mtime/CRLF/长路径（r9 全对 + 回归；R4-1a/b/c 真壳编译与真机回填）
- [x] 设置/最近文件/journal（r9 全对；R4-1a）
- [x] 附件/剪贴板图片（r9 全对；R4-1b；剪贴板图片读取平台腿限制已记）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-23 开始 M4：Lead 裁定 ① 同步首帧用 **A（init script 注入只读启动对象）**；按 readiness 顺序：**R4-1a（设置/journal/首帧注入）** 先做 → R4-1b（附件/剪贴板图片/工作区/assets）→ R4-1c（关窗确认/菜单/窗口/外壳/诊断/启动/剪贴板/appMenu）→ R4-1d（剩余/多窗口不判）。拆子票先在 `docs/tickets/R4-1-a-*.md`/`R4-1-b-*.md`/`R4-1-c-*.md` 记（或票面 Notes 内分节）；52 command/18 event 不变，不新增；旧 `md-studio` 迁移与 `%APPDATA%\HEHYMD` 路径归 1a。
- 2026-12-23 R4-1a 落码：Rust `4f9e340`+`6665a48`（settings 完整语义 v1/v2→v3/归一/夹取/partial/corrupt/旧 md-studio 迁移；journal 新模块；注册 7 条 9→16；boot 注入 `window.__FEIYE_BOOT__`；fye-host 45 / feiye-app 45 / workspace 全绿；fmt/clippy 绿）；TS `28f858a`（boot 消费 + settings/journal 桥；typecheck + 定向 48 + 回归 85 + build:web 绿）；**待 run 21 真壳编译 + 真机首帧/真盘验证**；R4-1a 不单独关票，随 R4-1 批次继续（1b/1c）。
- 2026-12-23 R4-1b 第一批 Rust：`af49cf6`（attachment 规则/写盘假盘、asset_url/asset_roots、4 命令 16→20：`host_attachment_save/import/read_clipboard_image`、`host_assets_sync`；新增 chrono 依赖；fye-host 69 / feiye-app 50；clippy/fmt 绿）；TS 桥（attachment/assets）待 Frontend；`md-asset://` 协议归 R4-2；`read_clipboard_image` 平台腿先 Err；真壳二进制/真盘留 runner/真机。
- 2026-12-23 R4-1a 真壳验证：run 21（head c677bfb）rust/Windows/heavy 39 绿；frontend 4026/4027（1 红：`readBoot` 在 node 环境无 window → 已修 `064084c`+`d2da9d5`，boot.node 46 passed）；browser smoke 427/430（3 红：m1-152 L2-3 Esc、m1-283 Shift+Enter ×2；待 run 22 复跑定性 flake vs 回归）；macOS 排队；**R4-1b Rust `af49cf6` + TS `2c88324` 待 run 22 编译**。
- 2026-12-23 run 22（head d69918f）：rust/Windows/macOS/frontend/tickets/heavy 39 全绿（R4-1a readBoot 回归修复生效；R4-1b 4 命令真壳编译通过）；browser smoke **429/430**，唯一红 `m1-37` 表格 cell ctrl 加选（run 20/21 均绿；疑似时序/几何 flake；run 21 的 m1-152 L2-3、m1-283×2 在 run 22 已绿）；**Lead 裁定：对齐旧仓 `retries: CI?1:0`**（仅 CI 1 次重试，真实回归两次都红；本地 0），待 run 23 复跑 430 条；QA 若后续能稳定 m1-37/m1-152/m1-283 更好。
- 2026-12-23 R4-1a/1b 真壳验证结果：**run 22（head d69918f）全部 job 绿**（rust/Windows/macOS/frontend/tickets/heavy 39 绿；browser smoke 429/430 唯一 m1-37 时序 flake；run 23 起 CI retries=1 对齐旧仓）。R4-1a（settings/journal/boot）与 R4-1b（附件/asset 白名单 4 命令）在 Windows/macOS 真壳编译通过；**真机首帧/真盘读写/贴图拖图 留下一版真机验证（R4-4）**。R4-1c（关窗/菜单/窗口/外壳/诊断/启动/剪贴板/appMenu）待做。
- 2026-12-23 第 23 次 run（51283436504，head f60a309，含 CI retries=1）：**browser smoke 430 passed（6.8m）+ heavy 39 passed = 469 条全绿**（无 flaky 重试记录）；Windows 真壳编译出包 success、frontend（4027 tests）success、rust/tickets success；macOS 排队中；**R4-1a（settings/journal/boot）+ R4-1b 第一批（附件/asset 4 命令）真壳编译 + 前端全绿**；真机首帧/真盘/贴图拖图留 R4-4；R4-1c/R4-1b workspace 待续。
- 2026-12-23 R4-1b2 Rust：`f4f4ec3`（workspace 9 命令 22→31：choose/scan/read/set_root/create_file/create_folder/rename/trash/delete_hard；workspace_scan/mutation/limits、七态、回收站 Win/mac 自实现；fye-host 126 / feiye-app 60；clippy/fmt 绿；改 search.rs/asset_url.rs 复用 helper 去重，search 27 绿）；R4-1c TS：`ebaf943`（close prompt/answer、appMenu invoke/3 事件/isFullScreen、contextMenu 6 条、diag、startup、app_version、open_external、clipboard 异步；`closeConfirm.available=true`；定向 52 passed；typecheck/build 绿）；**待 Rust R4-1c 命令/事件（关窗 prompt/answer、menu 6、appmenu、diag/startup/shell/clipboard 等）**；Tauri 右键菜单/关窗双确认两行 App 切换待 Rust 落；workspace TS 桥待 Frontend。
- 2026-12-23 run 25（51293149951，head 756ba2c）：**browser smoke 430 + heavy 39 全绿**；Windows 真壳编译出包 success（**R4-1b2 workspace 9 命令 31 条编译通过**）；frontend/rust/tickets success；macOS 排队；R4-1c Rust WIP（close_confirm/clipboard/diag/open_target/startup 等，Rust Host 2 在跑）；R4-3 CI test-docs/verify 绿、identity 选错旧 setup 已修（run 26 复验）。
- 2026-12-23 R4-1c Rust：`802a995`（关窗 `CloseRequested`/`host_close_answer`、appmenu invoke/事件、shell report_titlebar、menu 6（popup/copy_image 明确 Err）、diag 4、startup 3、app_version、open_external、window_is_fullscreen、clipboard_read_text；31→49 条；fye-host 145 / feiye-app 66；clippy/fmt 绿）；裁定记 `r4-decisions.md`；**待 run 26 真壳编译**；两行 App 切换 Lead 落。
- 2026-12-23 R4-1b2 TS：`2c781a1`（workspace 9 命令桥 + services/index Tauri workspace 切 host（root 可用 → 搜索 root）；`hasNativeFiles()` Tauri=true（关窗走 Rust CloseRequested 单一路径，不再 beforeunload）；`menuHost` 暂不切（host_menu_popup 明确 Err，等自绘/插件）；定向 64 + 回归 55 passed；typecheck/build 绿）；**待 run 26 真壳编译 + 真机关窗/workspace**。
- run 26（e0a38d5）：Windows 真壳编译出包 success（**R4-1c 49 条命令 + R4-1b2 workspace TS 编译通过**）；rust/frontend/tickets/heavy 39 success；browser smoke 进行中；macOS 进行中。
- run 26（e0a38d5）**全部 job 绿**：browser smoke 430 + heavy 39 全绿；Windows/macOS 真壳出包 success；frontend/rust/tickets success；49 命令编译通过；R4-3 identity/test-docs 绿。
- 2026-12-24 run 27（982ceaa）：**Windows 真壳编译出包 success**（**reqwest/aws-lc 在 Windows 编译通过！** setup 8,435,580 B sha `01c0b5a5…767a`，构建 205.3s；51 条命令编译通过）；rust/frontend/tickets/heavy 39 success；browser smoke 427/430（m1-283 ④ flake 重试两次失败、m1-37/table-cell-inline-format 重试过；待 run 28 复跑）；macOS 排队；R4-3 test-docs 2 条目 2288 B `TESTDOCS_GATE=OK`；identity beta.1（版本升 beta.2 前）；版本升 `38fe1e8`。
- 2026-12-26 收口（qa-2 审计）：r9 全对（R9-1..R9-7）与 r5/r6 回填：host/fs-host/settings/journal/attach 迁移在 Tauri 真机可用（打开/保存/最近/设置/恢复/附件）；关票。
