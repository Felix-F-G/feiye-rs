# R7-1 Tauri 渲染层自绘右键菜单（A 方案，对齐 TS 版格式菜单等）

**Status:** done
**Blocked by:** —（2.0.1 真机）
**写区:** packages/editor-core/src/context-menu.ts、apps/desktop/src/services/menu-host.ts、apps/desktop/src/ContextMenu.tsx、apps/desktop/src/App.tsx、apps/desktop/src/styles.css
**Owner:** Lead
**里程碑:** 2.0.1

## 现象

Tauri 2.0.0 右键走原生 WebView 菜单（`host_menu_popup`/`copy_image` 明确 Err），**没有旧 TS 版 1.12.2 的自绘右键菜单**（格式/段落/插入子菜单、表格手术、链接/图片动作、复制为图片等）——锋哥：「功能要对齐TS版本。包括『格式』菜单中的所有功能」。

## 修法（A 方案：渲染层自绘，复用 TS 菜单模型；不改 52 命令/18 事件、不加依赖）

- `editor-core/context-menu.ts`：`MenuRuntime` 加 `'tauri'`；`contextMenuExtension` 对 `tauri` 也接管（preventDefault + buildContextMenu + popupMenu(items, {x,y})）；`buildContextMenu` 模型零改（格式/段落/插入子菜单 31 条模型原样）；图片档「复制图片」仍按 `runtime==='electron'` 置灰（`host_menu_copy_image` 仍 Err）。
- `services/menu-host.ts`：`MenuHostOptions` 加 `runtime?: 'electron'|'tauri'|'browser'` 与 `popupMenu?(items, position)`；`createMenuHost` 传 runtime/自绘 popup。
- `apps/desktop/src/ContextMenu.tsx`：按 `MenuSpec[]` 自绘（item/separator/submenu；点项回 id、禁用不触发、Esc/点外关、fixed 定位右键点、子菜单悬停展开）；`styles.css` `.context-menu*`（token 色/圆角/阴影）。
- `App.tsx`：`tauriPopupMenu`（Promise 等待点选/关闭）→ `createMenuHost({ runtime:'tauri', popupMenu: tauriPopupMenu })`；Tauri 也装配 `menuHost`（原来仅 electron）；根挂 `<ContextMenu>`。

## 验收

- [x] Tauri 编辑器右键：出现自绘菜单（撤销/重做/剪切/复制/粘贴/全选/复制为 Markdown/HTML + 格式/段落/插入子菜单），格式子菜单 11 条、段落 12 条、插入 7 条（与 TS 版同模型）
- [x] 点菜单项执行（加粗/斜体/…/上标/下标；表格格内档 12 条行内命令；链接/图片档）
- [x] Esc/点外面关；子菜单可展开；禁用项不可点
- [x] Electron 仍走原生 Menu.popup（零回归）；浏览器仍原生右键菜单
- [x] 真机 2.0.1 清单（C-1/C-5/C-7/C-8 对；C-2/C-3/C-4/C-6 修→2.0.2）→ 2.0.2 F-2/F-3/F-4/F-5/F-6/F-7 对、F-1 修→2.0.3 → 2.0.3 G-1/G-3/G-4/G-5 对、G-2 修→2.0.4 → 2.0.4 H-1/H-4 对、H-2/H-3 修→2.0.5 → 2.0.5 I-2/I-5 对、I-1/I-3/I-4 修→2.0.6 → 2.0.6 **J-1..J-5 全对**（2026-12-29 锋哥回填）

## Notes

- 2026-12-28 锋哥定 A 方案（渲染层自绘，复用 TS 模型；不新增命令/事件/依赖）；typecheck + menu-host(30)/context-menu/App.format-menu 测试 124 passed + ContextMenu.test 2 passed + build:web 绿；待 run/2.0.1 真机。
- 2026-12-28 **2.0.1 已发**（Release id 500304019；run 49 `52215648106` 全绿；Win 8,451,208 B `401302ee…8ef4`；mac dmg 11,083,741 B `42e2f541…c9cc` + zip 10,397,407 B `443bc9eb…1928`；test-docs 2,811 B `3b368126…f3f9`）；待锋哥 Windows 真机验 C-1..C-8（右键自绘菜单/格式 11 条/段落插入/格内档/表格手术/链接图片/Esc 点外/回归）+ mac 抽样。
- 2026-12-28 **2.0.2 已发**（Release id 500543783；run 52 `52248265360` 全绿；Win 8,453,999 B `dc4b6c29…2906`；mac dmg 11,083,404 B `f187630a…d929` + zip 10,398,221 B `b29b90a3…68c8`；test-docs 2,262 B `6f832d24…a6fc`）；含 C-2/3/4 子菜单 overflow 修、C-5 焦点/撤销、C-6 剪贴板回落、表格下跳 focusTableCellEditor scrollTop 修；待锋哥 2.0.2 真机一次验（F-1..F-7）。
- 2026-12-29 **2.0.3 已发**（Release id 501661970；run 56 `52414222207` 全绿；Win 8,449,302 B `fb4112af…9f61`；mac dmg 11,083,277 B `1b166a6f…6653` + zip 10,398,142 B `d182a92b…0722`；test-docs 2,018 B `6f3a2921…a45e`）；含 F-1 修（右键格式 11 条 + 表格档格式子菜单）；待锋哥 2.0.3 真机验（G-1..G-5）。
- 2026-12-29 **2.0.4 已发**（Release id 501856052；run 59 `52442597162` 全绿；Win 8,450,252 B `6dfc46ee…f9bb`；mac dmg 11,082,610 B `8a70d497…0d0a` + zip 10,396,646 B `f63d0a5a…fb12`；test-docs 1,846 B `e74760bf…bd4a`）；含 G-2 修（表格档格式命令自动进格内编辑态并作用到格内文字）；待锋哥 2.0.4 真机验（H-1..H-4）。
- 2026-12-29 **2.0.5 已发**（Release id 501992326；run 60 `52461304629` 全绿；Win 8,451,881 B `83859a64…9ea3`；mac dmg 11,084,510 B `ef99e87b…a908` + zip 10,398,673 B `1155b3cf…9abc`；test-docs 2,058 B `be64880f…d87a`）；含 H-2/H-3 修（表格档自动进格内编辑 row 换算 + 仅表格档路由格编辑面）；待锋哥 2.0.5 真机验（I-1..I-5）。
- 2026-12-29 **2.0.6 已发**（Release id 502161605；run 61 `52480490846` 全绿；Win 8,450,791 B `f5b7b871…637d`；mac dmg 11,083,564 B `8a241eb1…b7c0` + zip 10,399,081 B `44bb7c60…0dcd`；test-docs 2,049 B `638eb368…5220`）；含 keep 标记修（右键格式只作用选中文字）+ 根菜单可滚/子菜单 fixed（文档底部不遮挡）；待锋哥 2.0.6 真机验（J-1..J-5）。
- 2026-12-29 **2.0.6 J-1..J-5 全对**（锋哥回填）：格内选中部分加粗只改选中部分 / 表格档选中上标只作用选中 / 上标渲染正常 / 文档底部菜单可滚不遮挡 / 回归一致 → R7-1 真机验收闭环，票转 done。另：2.0.7 修「纯文本录入跳动」（scrollbar-gutter: stable），与右键菜单无关。
- 2026-12-29 **2.0.7 已发**（Release id 502339525；Windows 包 run 64 `52512456626`、macOS 包 run 65 `52515313003`，head 8a0620d；Win 8,439,368 B `c004875a…0553`；mac dmg 11,086,255 B `883c74be…8c33` + zip 10,399,176 B `07ecc7ca…66d3`；test-docs 2,639 B `2666f2e1…1266`）；含录入跳动修（scrollbar-gutter: stable）、安装包/卸载器图标改扉页 icon.ico、hooks 不再无条件建桌面快捷方式；待锋哥 2.0.7 真机验（K-1..K-9）。
- 2026-12-30 **2.0.7 K-1..K-9 全对**（锋哥回填）：录入跳动修（scrollbar-gutter: stable）对、滚动条槽位对、安装包/卸载器图标扉页对、不勾选桌面快捷方式不建对、2.0.6 回归全对 → 2.0.7 真机验收闭环。
