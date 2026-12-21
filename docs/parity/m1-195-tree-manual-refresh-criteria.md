# M1-195 判据：文件树手动刷新入口

**相位：** 判据先定（本文件落于产品码之前）。Host 的入口＋`refreshTree` 接线**在途未提交**
（`App.tsx` 工作树 `+64`、`styles.css` `+37`，见 2026-11-28 `git status` 2 行）。
**票：** `docs/tickets/m1-195-tree-manual-refresh.md`
**落档：** 判据＝本文件（QA 写区 `docs/parity/**`）；可执行静态门＝
`tests/unit/m1-195-tree-refresh.test.ts`；行为用例（App 级 jsdom）在
`apps/desktop/src/renderer/src/`——**Host 写区，Host 写、QA 定名＋review**。
**引令：** Chief 2026-11-24 #28671／#29258／#29262 群令（票面已抄）；Chief 2026-11-28 群令（判据先定）。

## 事实底数（判据不能凭空写）

1. rescan 链**早就存在**：`App.tsx:1900` `rescanWorkspace` = `services.workspace.scan(root)` →
   `setWorkspace` → 祖先链定点展开 → `requestTreeFocus`。刷新入口只需**接上去**。
2. `host:workspace:*` 通道全集＝`choose / scan / read / create-file / create-folder / rename / trash /
   delete-hard / root`，**没有** `refresh`／`watch` 通道。ADR-0025 §7 的「手动刷新语义」在
   Electron 侧无 fs watcher 兜底，所以这个入口是**唯一**可见通道。
3. `workspaceScanning` 只是 UI 态，没有单飞护栏；Host 在途已补 `refreshInFlightRef`（ref，不是 state）。
4. **关键机理（这条决定所有假绿的形状）：** `App.tsx:1826` 起的虚拟工作区效果——`services.search.virtual`
   存在时 `virtual.subscribe(rescan)`，而 `setFiles`（及所有 mutation）会 `notify()` → `rescan()` →
   `setWorkspace(...)` ＋ **`setExpanded(new Set())`**。也就是说：**测试里用 `setFiles` 造「外部变化」，
   树会自己同步、展开态还会被清空**——刷新钮按不按都是一个样。见「假绿点」第 1 条。
5. **入口形态已定稿**（Designer 稿 `docs/design/m1-195-tree-manual-refresh-entry.md`，`993c57e`）：
   **两处**——①侧栏「文件」头的 32×32 钮（`data-testid="files-refresh"`，新建钮左侧）；②树右键菜单
   末项「刷新文件树」（`data-testid="tree-menu-refresh"`）。刷新中**树保持可见**（独立在飞标志，
   **不复用** `workspaceScanning`，不出现 `files-loading`、根名不闪字）——见 R4；这条和「刷新期间树
   不假死」的票面语义是同一件事。

## 判据总表

| 编号 | 判据名 | 一句话判法 | 相位 |
|---|---|---|---|
| R1 | `ENTRY-USES-EXISTING-RESCAN` | 点入口 → `services.workspace.scan` 被调**恰好 1 次**且参数＝当前 root；通道清单不许多一项 | 静态门可先加；行为等码落 |
| R2 | `STATE-PRESERVED` | 展开两层＋选中深层文件 → 刷新 → 可见行集／`aria-expanded` 集／`tabIndex=0` 行的 `data-path`／活动标签 id **全不变** | 等码落（Host 写） |
| R3 | `SINGLE-FLIGHT` | 让 scan 挂住，**同一拍连点两次** → scan 计数＝1；钮 `disabled`＋`aria-busy="true"`；resolve 后钮恢复、再点 → 计数＝2（不假死） | 等码落（Host 写） |
| R4 | `BUSY-VISIBLE` | 在飞期间只有钮进 `aria-busy`＋禁用，**树行不换、根名不闪、不出现 `files-loading`**；落地复原，失败时树保持旧内容＋状态栏报错 | 等码落（Host 写） |
| R5 | `REAL-MACHINE-DRILL` | 真机：外建/外删 `.md` → 刷新 → 树同步；先展开两层并选中，刷新后保持；在飞有可见态 | 真机（锋哥） |
| R6 | `NO-WATCHER-SHORTCUT` | 本轮 diff 不含 `fs.watch`／`chokidar`／新 IPC 通道——不许拿自动刷新冒充手动入口 | 提交时取证 |

## 逐条

### R1 `ENTRY-USES-EXISTING-RESCAN`（走既有链，不另起通道）

**断言什么（行为面）：** 点击刷新入口后，`services.workspace.scan` 调用次数 +1，实参＝
`workspace.root`（当前工作区根），**且** `services.workspace` 上没有任何新方法参与（新通道必走新方法）。
**怎么判（行为）：** App 级 jsdom 用例 `App.tree-refresh.test.tsx` → `R1 入口走既有 rescan 链`。
计数手法（测试侧，不改产品码）：`vi.mock('@renderer/services', …)` 包一层 `createServices`，
对返回对象的 `workspace.scan` 打 `vi.spyOn` 计数（App 是 `useState(() => createServices(setStatus))`，
每挂载一次造一份服务，spy 必须包在工厂里才吃得到）。
**怎么判（静态，常驻）：** `tests/unit/m1-195-tree-refresh.test.ts` → `R1 通道清单`：解析
`apps/desktop/src/main/index.ts`＋`preload/index.ts` 里全部 `host:workspace:*` 字面量，排序后
**必须等于**上面 9 项基线；多一项（典型 `host:workspace:refresh`）即红。门文件带注入自证：
把合成源码里塞一条 `ipcMain.handle('host:workspace:watch')`，提取器必须能看见它（否则门是空转）。
**红绿：** scan 未被调（或参数不是 root）＝红；通道清单变动＝红。
**假绿点：** 只断「钮存在」不断「走了 scan」；只断「树变了」——`setFiles` 那条自同步会让它绿（见假绿点 1）。

### R2 `STATE-PRESERVED`（展开态／选区不丢）

**断言什么：** 造一棵有 ≥2 层目录的合成树 → 展开两层 → 选中一个深层文件（roving `tabIndex=0` 落在它上面、
标签打开）→ 点刷新（scan 正常 resolve）→ 断言四组读数**逐一不变**：
1. 可见行集＝`.tree [role="treeitem"]` 的 `data-path` 序列；
2. 目录行的 `aria-expanded` 集合（展开的仍是那两个）；
3. `tabIndex === 0` 的那一行 `data-path`（焦点锚点没退回根）；
4. 活动标签的 id／`data-path`（当前文档没被换掉）。
**怎么写：** `App.tree-refresh.test.tsx` 复用 `App.tree-crud.test.tsx` 的 helper（`flush()`／`rows()`／
`rowByPath()`／`openWorkspace()`）；断言用「刷新前快照 vs 刷新后快照」逐项 `toEqual`，不写死期望行数。
**红绿：** 任一组变化＝红。**注意**：这里**不许**用 `setFiles` 制造变化（会自同步＋清展开态），
刷新前后 DOM 应当**完全一致**——这正好是「刷新不清态」的干净判法。
**假绿点：** 树只有一层目录（展开态本来就没有）→ fixture 必须 ≥2 层；只断「行还在」不断
`tabIndex=0` 与活动标签（退回根也算绿）。

### R3 `SINGLE-FLIGHT`（不重入、不假死）

**断言什么：** scan 被替换成**deferred**（返回不 resolve 的 Promise）→ 同一拍连点两次入口 →
1. `scanCalls === 1`（关键：**不是**靠 `disabled`，见假绿点 2）；
2. 在飞期间钮 `disabled === true` 且 `aria-busy === "true"`；入口②菜单项同样 `disabled`；
3. `resolve()` ＋ `await flush()` 后钮恢复可用（`disabled === false`、`aria-busy` 撤掉）；
4. 再点一次 → `scanCalls === 2`（证明闸只挡并发、不把入口锁死＝不假死）。
**两处入口同一条闸：** 入口①和入口②（右键菜单「刷新文件树」）都必须走同一个 `refreshTree`；
依次点①→（在飞）菜单②、以及②→（在飞）钮①，两个方向都断 `scanCalls` 仍＝1。
**怎么写：** 同 `App.tree-refresh.test.tsx` → `R3 单飞`；两次点击放在同一个 `act()` 里（「同一拍」＝
state 还没落到 DOM，只有 ref 闸能挡）。
**红绿：** `scanCalls === 2`（没有闸）＝红；恢复后点不动（假死）＝红。
**假绿点：** jsdom 里对 `disabled` 的钮 `dispatchEvent(new MouseEvent('click'))` **仍会进监听器**，
所以「第二次点击没触发」不能作为单飞证据——必须计 scan 次数。反过来，如果测试用
`userEvent.click`（会检查 disabled 并静默吞掉），也会把「没有闸」测成绿。

### R4 `BUSY-VISIBLE`（在飞有可见态，且树不许闪空）

**断言什么（按 Designer 稿 §5 定死）：** 在飞期间
1. 入口①钮 `aria-busy="true"` ＋ `disabled`，图标进在飞态（`.app__spinner` 同盒，盒不变不跳位）；
2. 入口②菜单项 `disabled`；
3. **树行不换**（在飞期间 `.tree [role="treeitem"]` 的 `data-path` 序列与刷新前一致）、
   **根名不闪**（`.app__sidebar-root` 文本不变）、**不出现 `files-loading`**；
4. resolve 后三态复原；失败时树保持刷新前内容（不空、不回根）＋状态栏
   `读取文件夹失败：${describeError}`，钮可重试。
**怎么判：** 同 R3 的 deferred 场景里加断言（`App.tree-refresh.test.tsx` → `R4 在飞不闪空`）。
**红绿：** 在飞期间出现 `files-loading`／树被整块替换／根名变「读取中…」＝红（这是「假死」的真实形态：
不是卡住，是整块闪空）；在飞期间界面上没有任何可见变化＝也红（用户看到「点了没反应」）。
**为什么这条与「复用既有状态机」相反：** 我起初按「复用 `workspaceScanning`」写，读 Designer 稿 §5
后改判——`rescanWorkspace` 会 `setWorkspaceScanning(true)`，而渲染层在该态下把**整棵树**换成
`files-loading`（`App.tsx:4113-4117`）、根名也变字（`:4040-4046`）。「复用」等于把这个闪空带进手动刷新，
树越大闪得越久。所以：**独立在飞标志**，`aria-busy` 只挂在钮上。
**假绿点：** 把「`files-loading` 在场」断言成在飞证据——那是在给闪空背书（Designer 稿点名
`App.tree-refresh.test.tsx:272` 现在正是这么断的，**review 时必须反过来**）；只断 `aria-busy`
不断「树行没换」，闪空照样绿。

### R5 `REAL-MACHINE-DRILL`（真机一句话落点，可判）

**票面那条现在能不能判：能判，不必改字。** 理由：Electron 侧**没有** fs watcher，外部改动只能靠这个
入口进树（第 2 条事实），所以「资源管理器新增/删除 → 刷新 → 树同步」是唯一路径，不存在「自动同步顶替」。
票面已写「入口具体控件形式按 Designer 稿回填本票后，本腿判据字面不改（判据写行为，不写控件样式）」——
这条我复核同意，判据不动。

**入口位置已定（不再需要追问）：** Designer 稿 `docs/design/m1-195-tree-manual-refresh-entry.md`（`993c57e`）
定了**两处**入口——①侧栏「文件」头 32×32 钮（`files-refresh`，新建钮左侧）；②树右键菜单末项
「刷新文件树」（`tree-menu-refresh`，`kind:'new'` 与 `kind:'node'` 都加）。所以 R5 的真机清单要
**两处各走一遍**（钮一遍、菜单一遍），不是只验一处；判据字面不改（判据写行为，不写控件样式）。
**追加一条防「没反应当通过」：** 刷新期间钮有可见在飞态（`aria-busy`＋禁用＋图标转，盒不变不跳位），
落地后恢复；树同步的结果必须在**不做任何其它操作**的前提下出现（不许靠切标签／重开窗把树「刷」出来）。
**失败腿也要走一遍：** 把文件夹改名／删掉后刷新 → 树保持旧内容、状态栏 `读取文件夹失败：…`、钮可再点
（不许静默、不许把树清空）。

### R6 `NO-WATCHER-SHORTCUT`（不许拿自动刷新冒充）

**断言什么：** 本轮提交的 diff 里不含 `fs.watch`／`watchFile`／`chokidar`／`host:workspace:watch` 一类
新增；没有新的 IPC 通道（与 R1 静态门重叠，这里只作提交级取证）。
**怎么判（提交时）：**

```bash
git diff --name-only <base>..<land>
git diff <base>..<land> | rg -n "fs\.watch|watchFile|chokidar|workspace:watch" || echo 0 命中（绿）
```

**为什么写这条：** 票面要的是「入口」，加 watcher 是另一张票（ADR-0025 §7 的兜底语义与 watch 覆盖是两件事）；
拿 watcher 冒充会让真机腿变成「不管点不点都同步」——正是最难查的假绿。

## 假绿点（这一版风险在哪，按危害排序）

1. **`setFiles` 自同步（最要命）。** `bridge().search.setFiles([...])` 会走
   `virtual.subscribe → rescan()`，树**自动**更新、展开态**自动**清空。用它造「外部变化」，
   刷新钮按不按都绿，R2 的「保持」也会被清空态掩盖。→ **禁**在刷新用例里用 `setFiles` 造外部变化；
   jsdom 只判「不清态、只发一次、在飞/恢复」，「外部变化 → 刷新 → 同步」只能真机判（R5）。
2. **`disabled` 当单飞证据。** jsdom 对 disabled 元素 `dispatchEvent` 仍进监听器；`userEvent` 又会
   静默吞掉。→ 必须计 scan 次数（R3）。
3. **只断「钮存在」。** DOM 里有 `files-refresh` 什么都没证明；必须断 scan 被调、参数＝root（R1）。
4. **把闪空当在飞证据。** 断「刷新期间 `files-loading` 在场」＝给「整块闪空＋根名闪字」背书
   （Designer 稿 §5 点名 `App.tree-refresh.test.tsx:272` 现在正是这么断的）。→ R4 要求树行不换、
   根名不闪、`files-loading` **不出现**；`aria-busy` 只是状态声明，必须同时断「树没换」。
5. **只验一处入口。** 两处入口若各写一份刷新逻辑，只测钮会放过菜单那条（或反之）。→ R3 要求两个方向交叉验。
6. **真机「树自己变了」。** 外部改动后若先切标签/重开窗，树可能已经同步，验收人以为是刷新刷出来的。
   → R5 要求「不做任何其它操作」。
7. **白名单式假绿（跨票）：** 本票若引入新通道，`tokens` 侧孤儿门看不见；R1 静态门是唯一机读面。

## 归谁写／落哪

| 判据 | 落点 | 写区 |
|---|---|---|
| R1 静态（通道清单＋注入自证） | `tests/unit/m1-195-tree-refresh.test.ts` | QA（已落） |
| R1/R2/R3/R4 行为 | `apps/desktop/src/renderer/src/App.tree-refresh.test.tsx` | **Host**（QA 定名＋review） |
| R5 真机 | Windows 真机清单 | QA 出清单、锋哥执行 |
| R6 提交级取证 | 票尾 Notes（Architect/owner 记） | owner |

**给 Host 的 review 提醒（现在就能用）：** `App.tree-refresh.test.tsx`（Host 写区，未跟踪）里
`刷新期间 files-loading 在场` 那条断言与 Designer 稿 §5 相反——落地前请改成 R4 的形态
（在飞期间 `files-loading` **不存在**、树行 `data-path` 序列不变、根名不变）。同文件的 R1 用例要断
`scan` 次数与实参；R3 要把 scan 换 deferred；R2 的 fixture 至少两层目录。

## 落码前／后分界

- **落码前就加：** R1 静态门（通道清单＋注入自证，现在就是绿的，且它才是「不另起通道」的机读面）。
- **等码落地：** R1 行为、R2、R3、R4（要在 Host 的 `refreshTree` 接线上跑）；R5 等两处入口都真机可见后
  执行（Designer 稿已定位置，`993c57e`）；R6 要提交面。
- **绊线：** 静态门里「HEAD 的 `App.tsx` 已有 `files-refresh` 且 `refreshTree` 体内走 `rescanWorkspace`
  而非 `services.workspace.scan`」写成 `it.fails` 读 **HEAD**（不读工作树：Host 在途未提交，读工作树会让
  绊线提前推绿 → 假绿）。落库后「expected to fail, but passed」→ 删壳。

## 维护

- 判据改动＝本文件＋门文件同批提交，`M1-195` 前缀、`[by: QA]`。
- 票面引用行（由 Architect/Chief 落，我不写票面）：
  > 判据（QA，2026-11-28，落码前定）：`docs/parity/m1-195-tree-manual-refresh-criteria.md`（R1–R6，机器门 `tests/unit/m1-195-tree-refresh.test.ts`；行为用例 `App.tree-refresh.test.tsx` 归 Host 写、QA review）
