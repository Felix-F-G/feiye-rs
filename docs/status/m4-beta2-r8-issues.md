# M4 beta.2-r8 真机复验：问题台账（锋哥 2026-12-26 回填）

> r8 Release `v2.0.0-beta.2-r8`（run 43，head `0802908`）；清单 `tests/manual/2.0.0-beta.2-r8-retest.md`。
> 回填（Windows）：**对 5 格**（R8-4 A4 不勾选保留、R8-5 A3 旧名清理、R8-6 A1 覆盖升级、R8-7 回归、R8-2 不会测）；**不对 2 格**（R8-1 A6 默认目录仍 `...\Local\扉页`；R8-3 A5 勾选删数据后 `%APPDATA%\HEHYMD` 还在）；**新发现**：宽表点击后面格子横向跳回最左列。

| 格 | 结果 | 现象 | 根因 | 处置 |
|---|---|---|---|---|
| R8-1 A6 默认安装目录 | **不对** | 卸载旧版后不改目录装 r8 → `C:\Users\guofengbj\AppData\Local\扉页` | `RestorePreviousInstallLocation` 无条件用 `Software\HEHYMD\扉页` 注册表值（旧 1.12.2 残留旧目录）覆盖默认 `Programs\Feiye` | 改为**旧目录仍存在（`${FileExists} "$4\*.*"`）才沿用**，否则用默认 `%LOCALAPPDATA%\Programs\Feiye`（真升级=旧文件还在→沿用；已卸载/目录删→默认） |
| R8-2 A7 Uninstall 键/卸载器 | 不会测 | 请给操作步骤 | — | 给出 A7 手工验证步骤（设置→应用→「扉页」→卸载；看 `HKCU\...\Uninstall\HEHYMD`；`uninstall-HEHYMD.exe`；开始菜单「卸载 扉页」） |
| R8-3 A5 勾选删除应用数据 | **不对** | 勾选后 `%APPDATA%\HEHYMD` 还在 | 模板删数据在 `Section Uninstall`（`$DeleteAppDataCheckboxState` 读自确认页），但 POSTUNINSTALL 钩子在后方；勾选状态/升级判据（`$UpdateMode`）可能未命中；另 `RmDir /r` 遇占用文件会静默失败 | ① 模板删数据逻辑保留；② `NSIS_HOOK_POSTUNINSTALL` **兜底再删一次**（同判据 `$DeleteAppDataCheckboxState=1` 且 `$UpdateMode<>1`）；③ 若仍失败，下一步改用确认页「确定」时直接记标志/删数据（`un.ConfirmLeave` 快照）或显式报错 |
| R8-4 A4 不勾选保留 | **对** | — | — | — |
| R8-5 A3 旧名清理+开始菜单卸载 | **对** | — | — | — |
| R8-6 A1 覆盖升级 | **对** | — | — | — |
| R8-7 回归 | **对** | — | — | — |
| 新发现（表格） | 不对 | 宽表（有左右滚动条）点后面的格子 → 表格横向跳回最左列 | `restoreTableScroll` 在 `dispatch` 后**同步**设置旧 DOM 的 `scrollLeft`；CM6 table tile 在**下一帧**重建 → 新 `.md-table--scroll` 的 scrollLeft 从 0 开始（R4-12 纵向用 rAF 双帧解决，横向没做） | `enterTableCellEdit`/`clearTableCellEdit`/`commitTableEditCore` 的 `restoreTableScroll` 之后**加 rAF 再还一次**（R4-22；`table-edit.ts`） |

## A7 手工验证步骤（给锋哥）

1. **看卸载条目/键**：Win+R → `regedit` → `HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Uninstall\HEHYMD`（应存在；其 `DisplayName`=扉页、`UninstallString`=`"...\uninstall-HEHYMD.exe"`、`InstallLocation` 为安装目录）；打开「设置 → 应用 → 已安装的应用」应看到「扉页」。
2. **看卸载器文件名**：打开安装目录（如 `%LOCALAPPDATA%\Programs\Feiye` 或旧目录）→ 应看到 `uninstall-HEHYMD.exe`（不是 `uninstall.exe`）。
3. **卸载能跑**：设置里点「扉页」→ 卸载（或开始菜单「扉页」→「卸载 扉页」或运行 `uninstall-HEHYMD.exe`）→ 确认页出现 → 下一步 → 卸载完成；安装目录/快捷方式/注册表键清理。
4. **勾选「删除应用数据」**：卸载确认页勾选它 → 完成后看 `%APPDATA%\HEHYMD`（Win+R 输入 `%APPDATA%` 回车）应不存在；不勾选则保留。
5. **升级**：装旧 1.12.2 后直接跑 r8 setup（不改目录）→ 装到原目录、旧设置/最近保留（A1 已对）；卸掉旧版再装 r8 → 默认 `%LOCALAPPDATA%\Programs\Feiye`（r9 验）。

## r9 计划（已落码待 run 44）

- R4-22：宽表横向滚动 rAF 保护（`table-edit.ts`；vitest 3 文件过）。
- R4-23：NSIS `RestorePreviousInstallLocation` 仅旧目录存在才沿用；`hooks` POSTUNINSTALL 删数据兜底。
- r9 含 macOS dmg/zip（每次打包带 mac）；mac 仍 ad-hoc 签名。
