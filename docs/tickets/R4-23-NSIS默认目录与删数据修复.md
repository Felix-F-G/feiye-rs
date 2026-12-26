# R4-23 NSIS 默认目录（A6）与删除应用数据（A5）修复

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src-tauri/installer/installer.nsi、installer/hooks.nsh
**Owner:** Lead
**里程碑:** M4

## 现象（锋哥 r8 回填）

- R8-1 A6：卸载旧版 → 跑 r8 setup 不改目录 → 仍装到 `C:\Users\guofengbj\AppData\Local\扉页`（不是 `Programs\Feiye`）。
- R8-3 A5：卸载勾选「删除应用数据」→ `%APPDATA%\HEHYMD` 还在。
- R8-2 A7：锋哥不会测 → 给手工步骤（见 `m4-beta2-r8-issues.md`）。

## 根因/修法（r9）

- A6：`RestorePreviousInstallLocation` 无条件用注册表 `Software\HEHYMD\扉页`（旧 1.12.2 残留旧目录）覆盖默认 → 改为**旧目录仍存在（`${FileExists} "$4\*.*"`）才沿用**；否则默认 `%LOCALAPPDATA%\Programs\Feiye`。真升级（旧文件在）仍沿用原目录；已卸载/目录删 → 默认。
- A5：模板 `Section Uninstall` 的删数据逻辑保留；`NSIS_HOOK_POSTUNINSTALL` **兜底再删一次**（同判据 `$DeleteAppDataCheckboxState=1` 且 `$UpdateMode<>1`；`RmDir /r $APPDATA\HEHYMD`、`$LOCALAPPDATA\HEHYMD`、bundle id 目录）。若仍失败：核对确认页「勾选状态」与 `$UpdateMode`（升级会跳过删数据是模板原行为），或改在 `un.ConfirmLeave` 快照删除。

## 验收

- [ ] r9：卸载旧版后装 r9 不改目录 → `%LOCALAPPDATA%\Programs\Feiye`；真升级（旧文件在）沿用原目录
- [ ] r9：卸载勾选「删除应用数据」→ `%APPDATA%\HEHYMD` 不存在；不勾选保留
- [ ] A7 按步骤：Uninstall 键 HEHYMD、`uninstall-HEHYMD.exe`、卸载能跑

## Notes

- 2026-12-26 锋哥 r8 回填；r9 验。
- 2026-12-26 r9 已发（id 498147828）；待真机复验。
- 2026-12-26 锋哥 r9 回填：**R9-1..R9-7 全部 对**（A6 默认目录、A1 沿用旧目录、A5 删数据、A4 保留、A7 回归、宽表横向不跳、回归）；本票关（done）。
