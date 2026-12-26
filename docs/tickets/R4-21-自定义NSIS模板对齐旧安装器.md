# R4-21 自定义 NSIS 模板对齐旧安装器（A3/A5/A6/A7）

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src-tauri/installer/installer.nsi（新）、installer/hooks.nsh、tauri.conf.json（nsis.template）
**Owner:** Lead
**里程碑:** M4

## 目标（R4-3 剩余；beta.2 回填 A3/A5/A6/A7 差距）

- **默认安装目录**：`%LOCALAPPDATA%\Programs\Feiye`（旧 1.12.2 口径；原 Tauri `%LOCALAPPDATA%\扉页`）；
- **卸载器名**：`uninstall-HEHYMD.exe`（原 `uninstall.exe`）；`UninstallString`/`QuietUninstallString`/开始菜单「卸载 扉页.lnk」/卸载自删/GetSize 同步；
- **Uninstall 注册键**：`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\HEHYMD`（原 `…\扉页`）；升级读取旧 UninstallString/InstallDir；
- **卸载「删除应用数据」勾选**：勾选后删 `%APPDATA%\HEHYMD` + `%LOCALAPPDATA%\HEHYMD`（+ 保留 Tauri bundle id 目录删除）；不勾选保留数据（A4 对）；
- **旧名清理**：hooks 继续清 `HEHYMD.exe`/旧快捷方式/旧开始菜单；**不再删 `uninstall-HEHYMD.exe`**（与旧名同名，原 hooks 会删掉刚写的新卸载器）；
- **开始菜单卸载快捷方式**：`卸载 扉页.lnk` → `uninstall-HEHYMD.exe`。

## 实现

- `installer/installer.nsi`：从 Tauri 2.11.1 模板复制 + 最小定制（`UNINSTKEY`→HEHYMD、currentUser 默认目录 `$LOCALAPPDATA\Programs\Feiye`、`uninstall.exe`→`uninstall-HEHYMD.exe` 全局、删数据加 HEHYMD 目录）；
- `hooks.nsh`：去 `Delete "$INSTDIR\uninstall-HEHYMD.exe"`；QuietUninstallString/卸载快捷方式指向新卸载器；
- `tauri.conf.json`：`bundle.windows.nsis.template = "installer/installer.nsi"`；`installerHooks` 保留。

## 验收

- [ ] Windows CI 出包（makensis 编译模板）通过；run 42/r8
- [ ] 真机：A3 旧名清理、A5 勾选删除数据删 `%APPDATA%\HEHYMD`、A6 默认目录 `%LOCALAPPDATA%\Programs\Feiye`、A7 Uninstall 键 HEHYMD/卸载器名 `uninstall-HEHYMD.exe`、A1 1.12.2 覆盖升级、A4 不勾选保留数据
- [ ] 不破坏现有：安装/卸载/开始菜单/文件关联/升级

## Notes

- 2026-12-25 r7 回填（R7-1/3/4 对；R7-2 留空稍后）；下一步 R4-3 剩余（本票）；R1-5 mac open-file 另票；r8 含 NSIS 模板 + mac 包（每包带 mac）。
- 2026-12-26 run 42：2.11.1 模板 makensis 报 `Target expects 1 parameters`（CLI 2.11.5 实际依赖 tauri-bundler 2.9.4，模板变量不兼容）；换 **2.9.4 模板**（`5a1981c`）→ run 43 Windows 出包 success（makensis 通过）；**r8 已发**（id 498029620）；待 A3/A5/A6/A7/A1/A4 真机。
- 2026-12-26 r8 回填：**R8-1 A6 不对**（`RestorePreviousInstallLocation` 无条件用旧注册表目录 → 改「旧目录存在才沿用」）；**R8-3 A5 不对**（钩子兜底再删）；**R8-4/A4、R8-5/A3、R8-6/A1 对**；A7 待步骤验证；r9 修。
- 2026-12-26 锋哥 r9 回填：**R9-1..R9-7 全部 对**（A6 默认目录、A1 沿用旧目录、A5 删数据、A4 保留、A7 回归、宽表横向不跳、回归）；本票关（done）。
