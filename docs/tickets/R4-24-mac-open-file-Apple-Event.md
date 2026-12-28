# R4-24 macOS open-file / Apple Event（R1-5 残项）

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src-tauri/src/lib.rs
**Owner:** Lead
**里程碑:** M4

## 现象（已知缺口 R1-5）

macOS 双击 `.md`/文件关联：Info.plist `CFBundleDocumentTypes` 已在（R3-8），但运行期 `RunEvent::Opened` 未接 → 系统把文件交给 app 后没有打开。

## 修法（r10）

- `tauri_shell::run` 改 `.build(...).run(|app, event| ...)`；mac 下 `RunEvent::Opened { urls }` → `handle_open_urls`；
- `handle_open_urls`：`url.to_file_path()`（file:// 百分号编码由 URL 解析）→ 逐条：
  - `host_files_initial` 未消费（冷启动）→ 放进 `InitialDocument` 槽（首读带走）；
  - 已消费（热启动）→ 聚焦主窗 + `files_read` + 推 `host://files/open-requested`（前端 `files.onOpenRequested` 已订阅）；
  - `InitialConsumed(AtomicBool)` 区分冷/热；`host_files_initial` 消费后置 true；启动时 manage false。
- Info.plist 已有 `CFBundleDocumentTypes`（md/markdown）；LaunchServices 注册由系统完成；未签名/未公证 app 的关联需右键打开一次/`lsregister` 后生效。

## 验收

- [x] mac 冷启动：Finder 双击 `.md` → 扉页启动并打开该文件（首读 `host_files_initial`）；
- [x] mac 热启动：已开扉页 → 双击另一个 `.md` → 聚焦已有窗口并打开该文件（`open-requested`）；
- [x] Windows 不受影响（`RunEvent::Opened` 仅 mac；argv/单实例原逻辑不变）；
- [x] r10 mac 真机 E9。

## Notes

- 2026-12-26 锋哥 r9 全对后开工；R1-5 残项；r10 验。
- 2026-12-27 r10 已发（id 499089768；run 47 全绿，head 9394235）；含评审加固（监听先于 initialFile、冷启动 last-wins+聚焦、open-urls 日志、注释）；待 mac E9/E9b 真机。
- 2026-12-28 锋哥指示：不等 mac 回填、假设 mac 无问题；R4-24（mac open-file 冷/热）按通过处理；如有问题锋哥另发；关票。
- 2026-12-28 **2.0.0 RC mac 抽样 M-1..M-4 全部「对」**（锋哥回填：dmg 安装启动、状态栏「扉页」/图标 B/标签条拖动/系统菜单栏/Cmd+Shift+P/原设计、导出 HTML/本地图/拖图/宽表、**双击 .md 冷/热 open-file**）；R4-24/R4-20/R1-5/R4-4 的 mac 项由「假设通过」升级为「已对（抽样）」。
