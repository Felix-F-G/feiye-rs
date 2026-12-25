# R4-18 macOS 操作栏 / 应用菜单与 Windows 对齐

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src/App.tsx、apps/desktop/src/App.mac-shell.test.tsx、docs/tickets
**Owner:** Lead
**里程碑:** M4

## 现象（锋哥 2026-12-25 mac 真机截图）

macOS 版：原生标题栏（红黄绿+图标）→ 标签条 → 侧栏/正文 → 状态栏；**没有操作栏（命令栏）、没有应用菜单入口**（只靠系统菜单栏，但真机上等于缺失）；与 Windows 不一致。截图 `0cfa5a4a…png`。状态栏还显示「Tauri」（r7 已改「扉页」）。

## 修法（r7）

- 去掉 mac 平台对命令栏的整排摘除（`macShell ? null` 不再包 `.app__commandbar`）：**mac 也渲染操作栏**（打开/选择文件夹/保存/格式/查找替换/导出 HTML/视图/设置）；
- 应用菜单入口与 Windows 对齐：Tauri（win + mac）工具栏最右 **「⋯ 菜单」**（`hasTauriHost()` 门控；mac 不再只靠系统菜单栏）；
- 标题行 `.app__bar` 在 Tauri（win + mac）都不渲染（`tauriShell = hasTauriHost()`）；浏览器/Electron 保留旧标题行；mac 系统菜单栏仍保留（`menu.rs`），作为附加；
- 状态栏首段「Tauri」→「扉页」（R4-17）；`App.mac-shell.test.tsx` 更新为 mac 有命令栏/量测行、无 `.app__title/.app__dirty`。

## 验收

- [ ] mac 真机：原生标题栏 → 标签条 → 操作栏（最右「⋯ 菜单」）→ 内容 → 状态栏；操作栏按钮可用；「⋯ 菜单」/Alt 弹应用菜单；无多余标题行
- [ ] mac 系统菜单栏仍可用（Cmd+Shift+P 等）；E 组复验
- [ ] 单测/typecheck/build 绿；r7 真机

## Notes

- 2026-12-25 锋哥 mac 真机截图：操作栏/应用菜单缺失；R3-1 m1-306 原设计「mac 命令栏整排不渲染、入口在系统菜单栏」在真机不可用 → 按 Windows 对齐（R4-18）；r7 复验。
- 2026-12-25 锋哥确认：**macOS 版就是这样设计的（系统菜单栏），不用和 Windows 对齐，保持原样**（截图：mac 菜单栏 文件/编辑/格式/段落/插入/视图/窗口/帮助 正常）→ **R4-18 撤回**：`App.tsx` 恢复 `macShell ? null`（mac 不渲染命令栏、无工具栏「⋯」；应用菜单在系统菜单栏）；`App.mac-shell.test.tsx` 恢复 m1-306 断言；R4-18 关票（不适用/撤回）。
