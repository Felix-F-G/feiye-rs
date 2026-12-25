# R4-19 mac 菜单栏应用名「Feiye」→「扉页」

**Status:** in-progress
**Blocked by:** —（r7 真机）
**写区:** .github/workflows/ci.yml（mac 打包步骤）
**Owner:** Lead
**里程碑:** M4

## 现象（锋哥 2026-12-25 mac 截图）

mac 菜单栏显示「**Feiye** 文件 编辑 格式 段落 插入 视图 窗口 帮助」——应用名是 **Feiye**（`CFBundleName`），不是「扉页」（`CFBundleDisplayName` 已是 扉页，Finder 显示名对，菜单栏取的是 CFBundleName）。

## 修法（r7）

CI mac job 在 ad-hoc 签名**之前**用 `plutil -replace CFBundleName -string "扉页"` + `CFBundleDisplayName` 改 `.app/Contents/Info.plist`；再 `codesign --force --deep --sign -`（签名覆盖 Info.plist）；输出 `MAC_BUNDLE_NAME=扉页` 验证。`tauri.conf.json` 的 `productName` 仍「扉页」（bundle 名改它会影响 .app 目录名/路径，不冒险）；不改 `identifier`（`com.hehymd.app` 保持）。

## 验收

- [ ] mac 菜单栏显示「扉页 文件 编辑 …」而非「Feiye …」；Finder/关于/Dock 仍「扉页」；签名有效
- [ ] r7 真机复验

## Notes

- 2026-12-25 锋哥 mac 截图；R4-19；r7 验证。
- 同轮：**R4-18 撤回**（锋哥确认 mac 系统菜单栏正常、保持原设计——mac 命令栏整排不渲染、应用菜单在系统菜单栏）；`App.mac-shell.test.tsx` 恢复 m1-306 原断言。
