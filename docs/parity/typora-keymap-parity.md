# Typora 键位对照表（HEHYMD parity）

**一句话**：我们的快捷键以对标 Typora 为准；凡 Typora 有、我们能照的，逐字照；照不了的写明为什么。

- **维护规矩**：改任何键位必须同步本表与本表所指的票号，只改代码不改表＝违约。键位唯一真相仍是 `packages/editor-core/src/commands.ts`；本表是「为什么是这样」的解释件，不是取值来源。
- **取值来源**：Typora 官方 Shortcut Keys 页（Windows 列），Chief 2026-12-04 北京逐条核对。
- **原则出处**：锋哥 2026-12-04 北京原话「我的观点也是：typora 有的，我们直接参照。这样能保证咱们软件对 typora 用户的友好。」

---

## 一、完全一致（逐字照 Typora）

| 功能 | 命令 name | Typora（Windows） | 我们 | 备注 |
|---|---|---|---|---|
| 加粗 | `format.bold` | Ctrl+B | Ctrl-b | — |
| 斜体 | `format.italic` | Ctrl+I | Ctrl-i | — |
| 行内代码 | `format.inlineCode` | Ctrl+Shift+` | Ctrl-Shift-` | — |
| 下划线 | `format.underline` | Ctrl+U | Ctrl-u | 与 Typora 同款：Ctrl+U。Markdown 无下划线语法，源码写 `<u>文字</u>`，Typora 也是行内 HTML（m1-286 已落库） |
| 链接 | `format.link` | Ctrl+K | Ctrl-k | — |
| 选中当前格式文本 | `format.selectFormatText` | Ctrl+E | Ctrl-e | m1-289 已落库；高亮已让出 Ctrl-e、现为**零键**（见第六节） |
| 标题 1 | `block.heading1` | Ctrl+1 | Ctrl-1 | — |
| 标题 2 | `block.heading2` | Ctrl+2 | Ctrl-2 | — |
| 标题 3 | `block.heading3` | Ctrl+3 | Ctrl-3 | — |
| 标题 4 | `block.heading4` | Ctrl+4 | Ctrl-4 | — |
| 标题 5 | `block.heading5` | Ctrl+5 | Ctrl-5 | — |
| 标题 6 | `block.heading6` | Ctrl+6 | Ctrl-6 | — |
| 正文（取消标题） | `block.body` | Ctrl+0 | Ctrl+0 | m1-282 起回归 Typora 原键 |
| 代码块 | `block.codeBlock` | Ctrl+Shift+K | Ctrl-Shift-k | 键位已定、实现待 m1-281 修：现被 CM `defaultKeymap` 的 `Shift-Mod-k → deleteLine` 影子覆盖，按下会删整行 |
| 引用 | `block.quote` | Ctrl+Shift+Q | Ctrl-Shift-q | — |
| 有序列表 | `block.orderedList` | Ctrl+Shift+[ | Ctrl-Shift-[ | — |
| 无序列表 | `block.bulletList` | Ctrl+Shift+] | Ctrl-Shift-] | — |
| 查找 | —（面板动作） | Ctrl+F | Ctrl-f | — |

## 二、补平的六组（1.7.0，m1-279）

功能本来就有，当初没给键。Typora 有值，全仓核过无冲突，照补。

| 功能 | 命令 name | Typora（Windows） | 我们 | 备注 |
|---|---|---|---|---|
| 删除线 | `format.strike` | Alt+Shift+5 | Alt-Shift-5 | 真机需特别验 Alt 组合是否被菜单栏吃掉 |
| 任务列表 | `block.taskList` | Ctrl+Shift+X | Ctrl-Shift-x | — |
| 插入表格 | `insert.table` | Ctrl+T | Ctrl-t | — |
| 插入图片 | `insert.image` | Ctrl+Shift+I | Ctrl-Shift-i | 命令由 m1-278 新建 |
| 公式块 | `insert.mathBlock` | Ctrl+Shift+M | Ctrl-Shift-m | 行内公式 Typora 亦无默认键 |
| 替换 | —（面板动作） | Ctrl+H | Ctrl-h | 与 Ctrl-f 同一面板，焦点直接落替换格 |

## 三、撞键改道（一项，**不许改回**；正文一项已解撞，见末行）

Typora 的原值在我们的软件里已被别的东西占用。硬抢回来，Typora 用户按下去得到的会是另一件事，比改键更别扭。

| 功能 | Typora（Windows） | 我们 | 为什么不一样 |
|---|---|---|---|
| 清除格式 | `Ctrl+\` | **Ctrl-Shift-\\** | `Ctrl+\` 已是「收起／叫回侧栏」（M1-192，`App.tsx` window keydown；CM6 命中后 window 监听照样收到，无法只让一边生效） |
| 正文（取消标题） | `Ctrl+0` | **`Ctrl+0`**（m1-282 起回归 Typora 原键，已入第一节「完全一致」） | 已解撞、不再是例外：曾为躲菜单 role 加速键改道 `Ctrl-Shift-0`，真机连红两版——**不许改回**；现菜单「实际大小」让出加速键，`Ctrl+0` 由主进程 `before-input-event` 送达，`Ctrl-Shift-0` 仅主进程兼容别名、不写入用户表，「实际大小」＝无键走菜单 |

## 四、我们暂不做（Typora 有、我们没有这个能力）

补这些是**新增功能**，不是补键位。要做需单独立票。

| 功能 | Typora（Windows） | 我们的状态 |
|---|---|---|
| 上标 | 无默认键 | 暂不做（属新增命令） |
| 下标 | 无默认键 | 暂不做（属新增命令） |
| 注释 `<!-- -->` | 无默认键 | 暂不做（识别已在，属新增命令） |
| 提升标题级别 | Ctrl+= | 不做：原键被 M1-247 缩放放大补道占用，且无此命令 |
| 降低标题级别 | Ctrl+- | 不做：原键被缩放缩小占用，且无此命令 |
| 粘贴为纯文本 | Ctrl+Shift+V | 暂不做（当前粘贴自动转 Markdown） |
| 复制为 Markdown | Ctrl+Shift+C | **建议不做**：编辑面即 Markdown 源码，Ctrl+C 拷出已是 Markdown；Typora 那条是给渲染视图用的，我们无独立阅读视图 |

## 五、Typora 本身没有默认键、我们也没配的

| 功能 | 命令 name | 我们 |
|---|---|---|
| 分割线 | `insert.thematicBreak` | 无键（走菜单／命令栏） |
| 行内公式 | `format.inlineMath` | 无键（走菜单／命令栏） |
| Mermaid | `insert.mermaid` | 无键（走菜单／命令栏） |

## 六、我们新加、Typora 没有的一条

| 功能 | 命令 name | 我们 | 说明 |
|---|---|---|---|
| 高亮 | `format.highlight` | **零键** | Typora 默认没给高亮配键（它的 Ctrl+E 是「选中当前格式文本」）。我方自定过 Ctrl-e，1.8.0 起让回「选中当前格式文本」（m1-289），**现为零键、未给任何替代键**——锋哥 2026-12-05 定「一个功能只绑 Typora 那一个键、空键也不加备用键」，只留命令栏／菜单入口 |

---

**变更记录**

- 2026-12-04 北京：首版。依锋哥「Typora 有的直接参照」原则建立；含 m1-279 六组补键、两项撞键例外、九项暂不做。
- 2026-12-04 北京：代码块行备注改为「实现待 m1-281 修」——实测发现 Ctrl+Shift+K 被 CM `defaultKeymap` 的 deleteLine 影子覆盖（按了删整行、围栏从未插出），修法见 m1-281（产品键 keymap 加 `Prec.high`，键位值不改）。
- 2026-12-05 北京：1.8.0 五项已立票（m1-285 注释／m1-286 下划线／m1-287 上标＋下标／m1-288 粘贴为纯文本／m1-289 选中当前格式文本），第四节各条现状由「暂不做」改为「1.8.0 立票」的票号指向。**本表取值仍未改**：m1-289 要把 `Ctrl-e` 从高亮让回「选中当前格式文本」，须等 Chief 拍板后才在第五节/第六节改值；在那之前本表仍是键位解释单源。
- 2026-12-05 北京：1.8.0 文档同步（Chief #W541）。下划线与「选中当前格式文本」两条已落库，从第四节「暂不做」移入第一节已落地行（m1-286 `Ctrl-u` 写 `<u>…</u>`；m1-289 `Ctrl-e`），取值与 `packages/editor-core/src/commands.ts:669`／`:674` 一致；第六节高亮由 Ctrl-e 改为**零键**——m1-289 让出 Ctrl-e，未给任何替代键（锋哥 2026-12-05 铁律「一个功能只绑 Typora 那一个键、空键也不加备用键」）。第一节标题原写「十项」而实有十五行，本次一并去掉该数字，不再报错数。上标／下标／注释／粘贴为纯文本四行按令未动。
- 2026-12-05 北京：正文键回归 Typora 原键 `Ctrl+0`（m1-282 换代，Chief #W544 拍板；锋哥 2026-12-05 22:50 CST 反馈该键仍红后）。第三节正文行改写为「不再改道」：原生菜单「实际大小」让出加速键（Host 自实现、无 accelerator），Ctrl+0 由主进程 `before-input-event` 送达；`Ctrl-Shift-0` 降为主进程兼容别名、不写入用户表（一个功能只写一个键）；「实际大小」＝无键、走菜单。第三节标题「两项」随事实改「一项」；「清除格式」行一字未动。
- 2026-12-05 北京：正文（取消标题）入第一节「完全一致」表（`block.body`｜Ctrl+0｜Ctrl+0，m1-282 起回归 Typora 原键，Chief #W546）；第三节正文行缩为指向第一节的一句话，「不许改回」记录保留，「清除格式」行未动。同笔订正 m1-273 差异节第 2／4 条与 m1-157「实际大小」行。
