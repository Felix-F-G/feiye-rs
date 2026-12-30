# feiye-rs / packages/editor-core — CM6 编辑器/交互（子系统规范）

> 上级：`../../AGENTS.md`（项目规范，优先）；本文只记编辑器交互的坑与契约。写区：`packages/editor-core/**`、`apps/desktop/src/**`（Frontend/Editor-UI）。

## 表格右键/格式（2.0.1–2.0.6 六版教训）

- **三条路径**：正文档（generic/link/image）→ 通用菜单（格式 11 条 + 段落/插入 + 剪贴板 + 复制为 MD/HTML）；**表格档**（`hit.tier==='table'` 且未进格内编辑）→ 格式 11 条 + 表格手术九项；**格内档**（`cellEditorOpen`）→ 撤销/重做 + 剪贴板 + 格内格式 10/12 条 + 表格九项。
- **两套坐标**：`hit.row` 是**源码行**（含 `|---|` 分隔行；表头 0、体部从 2 起）；`enterTableCellEdit` 的 `row` 是**渲染行**（表头 0、体部从 1 起、跳过分隔行）→ 自动进格内编辑必须换算 `hit.row === 0 ? 0 : hit.row - 1`（2.0.5 H-2 根因）。`sourceRowOf` 是写回/取值单源。
- **焦点归属**：自绘菜单根/子菜单必须带 `data-cell-edit-keep="1"`（与命令栏格式面板同款）；否则点菜单按钮时 `tableCellEditGuard`（document 级 mousedown）与 `flushOnFocusOut` 把格编辑态写回退出 → `executeMenuItem` 找不到编辑面 → 重新进格 + `select()` 全选 → 整格格式/下一行/正文打错（2.0.6 I 根因）。
- **路由**：`executeMenuItem` 只有 `hit?.tier === 'table'` 才把行内格式命令路由到 `activeCellEditor`；命中正文（generic/link/image）即使格编辑面还开着也走正文命令（2.0.5 H-3 根因）。
- **菜单布局**：根菜单限高可滚（`max-height + overflow-y:auto`）；子菜单 `position: fixed` 按锚点矩形定位（贴右翻左、贴底上收、自身限高可滚）——父容器 `overflow:auto` 会裁 `left:100%` 子菜单（C-2/3/4 根因）；根 `overflow:visible` 不可滚会在文档底部遮挡（2.0.6 修）。
- **测试**：真实事件链（document mousedown/focusout/keep 标记）而不只调 `executeMenuItem`；`context-menu.test.ts` 钉模型（格式 11/段落 12/插入 7、表格档格式+手术九项、格内档 12）；`ContextMenu.test.tsx` 钉 `data-cell-edit-keep`/子菜单/禁用/Esc/点外。

## 表格滚动/焦点（R4-10/12/22、2.0.2）

- CM6 布局/测量异步：`enterTableCellEdit`/`clearTableCellEdit`/`commitTableEditCore` 的 `scrollTop`/`scrollLeft` 用 rAF 双帧还（只在差值出现时）；宽表点后面格子横向跳（R4-22）同样 rAF。
- 左键点格后 `focusTableCellEditor`：`focus({preventScroll:true})` + `select()` 后同步还 `scrollTop`（WebView2 下 select 可能滚容器；点最后一行必跳，2.0.2 修）；不破坏 m1-259 ⑦ 长表逐格点零位移契约（不加 rAF top 快照）。
- `tableScrollGuard`（m1-266）：表格内 `select.pointer` 事务附加 `scrollIntoView` 并 `scrollHandler` 吞掉，防 CM6 锚块补偿跳页；只覆盖表格块 + 指针选区。

## 滚动条槽位（2.0.7 录入跳动）

- 现象：回车/退格让内容跨过一屏时平台滚动条出现/消失占正文宽 → 全文重排跳几行。
- 修：`.cm-scroller`/`.app__body` 钉 `scrollbar-gutter: stable`（只右侧；`both-edges` 改窄窗重排几何 → `m1-97` 徽标漂移 25.89px，别用）；`m1-229` 7.3 左右余量按 **client 区**（排除滚动条槽位）量；改布局类 CSS 跑 `m1-229`/`m1-97`。

## 标签重命名（2.0.8 A+B）

- 双击标签名 / 标签聚焦 F2 / 右键标签小菜单「重命名/关闭」；就地 input（`data-testid="tab-rename-input"`，初值=当前名、选中主干、扩展名保留）；Enter/失焦提交、Esc 取消；进行中 readOnly。
- 提交 `workspace.rename`（与文件树同通道）；成功 `retarget`（tab id 不动、name/pathHint 跟）、树重扫、状态栏「已重命名为「x.md」」；失败留输入框（`aria-invalid`）+ 状态栏「重命名失败：…」；未保存新文档（无 pathHint）提示先保存、菜单项置灰；虚拟工作区与文件树同口径可用（浏览器无 workspace 不提供）。
- 右键标签复用自绘 `ContextMenu`（`tab.rename`/`tab.close`），不新增命令/事件；`App.tab-rename.test.tsx` 钉双击/F2/右键/Esc/重名/未保存。
