# R7-3 macOS 标签条与窗口三按钮（红黄绿灯）重叠（2.0.10）

**Status:** done
**Blocked by:** —（2.0.10 mac 真机）
**写区:** apps/desktop/src/styles.css、apps/desktop/src/App.tsx、apps/desktop/src/App.mac-shell.test.tsx
**Owner:** Lead
**里程碑:** 2.0.10

## 现象（锋哥 2026-12-30 macOS 真机截图）

- 标签页与窗口操作的三个按钮（红黄绿灯）重叠：第一个标签「未命名.md」压在红黄绿灯上。
- 根因：Tauri mac 窗口 `hiddenInset`（灯组画在窗口最上沿、与 `.tabs` 同一行）；Tauri 下 `.app__bar` 整行不渲染（R4-18 撤回后 mac 保持系统菜单栏设计，R4-8 起 Tauri 不渲染 `.app__bar`）；`.tabs` 从 x=0 起排 → 首个标签压到灯组。浏览器/Electron 腿有 `.app__bar`（其 `padding-left: 48+32=80` 已让位），不命中。

## 修法

- `App.tsx`：`.tabs` 在 `tauriShell && macShell` 时加 `tabs--mac-tauri` 类（Windows/浏览器/Electron 不加）。
- `styles.css`：`.tabs--mac-tauri { padding-left: calc(var(--shell-space-7) + var(--shell-space-6)); }`（80px，与 m1-306 `.app__bar` 灯组位同源；只加左内衬，不藏标签/不加包裹）；`.tabs` 仍带 `data-tauri-drag-region`，左侧空区可拖窗。
- 测试：`App.mac-shell.test.tsx` 补 2 条——Tauri+mac 有 `tabs--mac-tauri` 且 `.app__bar` 不在；mac 浏览器腿无该类（`.app__bar` 已让位，不双倍）；mock `tauri-drag-drop` 使 jsdom 能模拟 Tauri 判据。5 passed；typecheck 0。

## 验收

- [ ] **V-1** macOS 真机：红黄绿灯不被标签遮挡（第一个标签在灯组右边，间距正常）
- [ ] **V-2** 标签可点/切换/关闭/重命名正常；左侧空区可拖窗；窗口宽度变化不回归
- [ ] **V-3** Windows 不回归（无 `tabs--mac-tauri`、标签条位置不变）；mac 浏览器腿不双倍让位
- 2026-12-30 **2.0.11 已发**（Release id 503814941；run 71 `52722317032` 全绿；Win 8,447,750 B `06e42776…82c6`；mac dmg 11,115,026 B `80b6f4bc…e5aa` + zip 10,402,344 B `f2213d77…18c3`；test-docs 2,201 B `e166fd78…eaf9`）；2.0.10 未单独发版（其修复并入 2.0.11）；待锋哥 2.0.11 真机验（X-1..X-4）。
- 2026-12-31 锋哥 2.0.11 真机回填：**X-3 对**（mac 红黄绿灯不被标签遮挡；V-1/V-2/V-3 通过）→ 本票 done。
