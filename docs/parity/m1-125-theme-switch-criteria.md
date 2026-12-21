# M1-125 切主题耗时判据（v1.7 定稿；2026-11-20 QA 起草，v0.1 → v1 → v1.1 → v1.2 → v1.3 → v1.4 → v1.5 → v1.6 → v1.7）

> 一票一类判据，定稿后即「一处真相」（`docs/parity/test-strategy.md` §5.3）：判据文本归 QA，跑批执行与读数归 Runner（`tests/perf/**`），e2e 审计腿归 QA（`tests/e2e/**`）。**判据定稿后不随读数改**——读数不达标就报不达标，不许把门槛往读数上挪。
>
> **v1 定稿状态**：第 10 节三个待拍板点已由 Chief 2026-11-20 群令拍定（原文要点见 §10.0），本文即作准版；Runner 可落 gated 探针（`tests/perf/m1-125-*.mjs`），QA 可落 C4／C5 e2e 腿。v1 只增不改：§1 装置口径、§2.1 测量对象、§3／§4 判据式与 v0.1 逐字一致，M1-123 探针仍原样留档（`judge:'report'` 语义不漂移）。
>
> **v1.1 补记（不判据式）**：只补 Runner 落码时机读到的两条装置口径（§1 末两条：块表自持＋扫描自证、`resetVerified` 前置），判据式与阈值一字未动。
>
> **v1.4 补记（装置门改形，Chief 2026-11-20 群令批准）**：M1-121 面1（`9a94875`）把装载首建集收成光标邻域 ±8 块、`nextSliceRange` 无视口交叠即「本帧不建」，**旧门 `perBlock.length ≥ 5000` 与「排空到 15003」在修后装置上结构性不可达**（设计态，非抖动）。§1 装置门改形为四条（Chief 硬内容 ①：装载窗已建＋静置稳定＋已建集 ⊆ 块表＋**在途面覆盖闭合**）；headnote 加**第四项**（修前那轮装置形态也不同，`drain 743ms`／`builtBlocks=15003` 不作修后量级参照）；§3 C2 加 **`S_view ⊆ 已建集` 前置**（Chief 硬内容 ③，否则视口首帧补建冒充「切主题重算」）。**C1／C2／C3 判据式、阈值 `<50ms`／`<16ms`、3/3 全过、骑线带 [45,50) 补第 4 轮、C4／C5、invalid 三态口径全部未动。**
>
> **v1.5 补记（零重算读数 ZR 预注册，Chief 2026-11-20 群令）**：失牙警戒不能等看到数再挑判法——Chief 令把「零重算」升为 **C1 的并列预注册条件**：**C1 pass ＝ 帧门 3/3 达标 ∧ ZR 成立**（§2.1 ZR 条／§2.3 判据式）。ZR＝同组 `resetVerified` 后切主题、静置 2000ms 读 `total===0` 且 `perBlock` 全 0，**取数与 §3 C2 共用同一份 S1，不另开观测窗**。判定树（成立／第 2 类红／第 3 类 invalid／第 4 类 invalid）**跑前写死**，读数出来只许照判，不许事后换判法。定性原话进正文：**「不修也 <50ms 就不计入修复证据」**。阈值 `<50ms`／`<16ms`、3/3 全过、骑线带 4 轮判、C2／C3／C4／C5、invalid 三态口径未动。
>
> **v1.6 补记（底噪不可测规则预注册，Chief 2026-11-20 群令；阈值一字未动）**：v1.5 换机跑批（HEAD `2adaf28`／dist `793c49c6…`／builtAt `17:52:01.956Z`）判 invalid，红因之一是**静置底噪自己就有 58／62／62ms 单条 longtask**（≥50ms 帧门），而切帧比底噪只高 **5–15ms**——**帧腿在这台机器上不可测，不是未通过**。Chief 令预注册一条并跑前写死：**底噪 max ≥50ms 时帧腿记 invalid·不可测，不判 fail、不判 pass；帧主张按既有挂账转 0.15.0 真机项**（§2.5）。口诀：**把「测不出」和「没通过」分开，但不许把「测不出」写成「通过」**。本规则**只能把帧腿降成 invalid，永不把 fail 洗成 pass**；底噪 <50ms 的安静轮次帧门照旧按 §2.3 判、按 §2.4 触发骑线补跑，**不可测结论不许跨轮继承**。另按 Chief 令把底噪静置窗由 1500ms 延到 **3000ms**、窗内 longtask 逐条记录（检测加严）。ZR／C2／C3／C4／C5、阈值 `<50ms`／`<16ms`、3/3 全过、骑线带、invalid 三态口径**全部未动**。
>
> **v1.7 补记（TOC 有界残量计入，Chief 2026-11-20 群令；阈值与判据式一字未动）**：Runner prod 腿（探针 `eccf2ef`）实证——含 `[TOC]` 的文档切主题必重建**恰好 1 块** TOC。机理：`packages/editor-core/src/decorations.ts` 的 `buildBlockParts` 只在 `!part.specs.some(spec => spec.type === 'toc')` 时 `store.put`（TOC 是文档级产物，块缓存的键只覆盖本块文本），切主题走 `preview.ts` 的整仓重建帧（`rebuild({ fullRebuild: true })`），必命中它。定量：**每次切换恰 1 块、与文档规模无关、O(1) 非 O(V)**，`pendingBlocks` 全程 0（不是排空泵推进），是**已定量的有界残量**，不是 O(V) 残面、不判产品红（§2.6）。据此把 ZR 主判据的「零重算」收窄并写死为「**内容块零重算（TOC 块除外）**」：含 TOC 块时允许 `total ∈ {0,1}` 且非零索引集 ⊆ TOC 块集；不含 TOC 块时仍须 `total === 0`；**非零块不是 TOC 块、或非零块 ≥2、或无 TOC 块却 `total≠0` → 一律按第 2 类产品红（C1 fail），不许用本例外洗绿**。C2／C3 判据式、阈值 `<50ms`／`<16ms`、3/3 全过、骑线带 [45,50)、C4／C5、invalid 三态口径**全部未动**。

## 0. 票面给定 vs 本判据的落点

| 票面（`docs/tickets/m1-125-theme-switch-zero-recompute.md` :21-:24） | 本判据落点 | 谁执行 |
|---|---|---|
| ① 切主题帧无 >50ms longtask（理想 <16ms；5000 块档、perBlock 条目 15003 条） | §2 判据 C1（帧门 **＋ v1.5 零重算读数 ZR**，并列；**v1.6 底噪 ≥50ms 时帧腿记 invalid·不可测、转真机，见 §2.5**；**v1.7 零重算收窄为「内容块零重算（TOC 块除外）」，见 §2.6**） | Runner（perf 跑批）；帧主张 → 0.15.0 真机项 |
| ② 窗外块零重算；滚动到时按 M1-121 面1 语义物化 | §3 判据 C2 | Runner（perf 跑批） |
| ③ 排空泵不因切主题重启 | §4 判据 C3 | Runner（perf 跑批，复用 C2 快照） |
| ④ widget 主题正确性审计：Shiki 走 token、KaTeX 继承 currentColor、Mermaid 走 themeId，含内联硬色排查 | §5 判据 C4（**两遍法**：grep 面＋真机形态面） | QA（e2e＋静态扫描） |
| （Chief 2026-11-20 令：休眠 tab 回切是硬要求，不许只凭读码推断放过） | §6 判据 C5（真腿；构造不出先报 Chief，不许降级） | QA（e2e）＋Core（机制单测） |

**票面没写、但本判据必须带的**：装置身份（§1）、invalid 清单（§7）、报告格式（§8）。阈值一条不许放宽——`<50ms` 是硬门，`<16ms` 是理想线（不阻断，见 §2.4）。

## 1. 装置与 fixture 身份（逐字继承 M1-123 复测口径）

装置形状不改，只把「只报读数」升级成 gated 判据；M1-123 探针**原样留档不删不改**（v1 只增不改，历史 `judge:'report'` 语义不许漂移）。

- **fixture 生成链**：母本 `tests/manual/fixtures-0.12.0/1200-blocks.md`（195,427 B／12,005 行／sha256 `a9578e79…`）＋ `build5000` 追加第 1201–5000 块，**现场生成、不入库**。
- **硬核三数（缺一即 invalid）**：bytes **837,627**／lines **50,005**／sha256 **`d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4`**；围栏行 10,000。
- **视口与设备**：1440×900、dpr 1.25、Chromium 版本进 `device.browser`；`device.viewport-matches` 现有断言照留。
- **切前装置门（v1.4 改形；旧门 `perBlock.length ≥ 5000`／`drainedStable` 作废）**：M1-121 面1（`9a94875`，2026-11-20 14:47 落库、已是 HEAD 祖先）把整篇替换的首建集收成光标邻域 **±8 块**（`SLICE_CURSOR_MARGIN_BLOCKS`，`packages/editor-core/src/preview.ts:2202`／`loadFirstWindowOf` `:2405`），并把 `nextSliceRange` 的「无视口交叠取最靠前剩余段」回退删掉、改成**本帧不建**（`:1859-1888`；无交叠段留在队列等滚动帧视口请求唤醒）。**后果是设计态而非抖动：装载后 `perBlock` 只覆盖视口＋邻域量级（≈18 条），`perBlock.length ≥ 5000` 与「排空到 15003」在修后构建上结构性不可达**，照旧门跑＝每轮必然 device 红、3 轮全 invalid。新门**四条全过**才算「切前装置就绪」：
  1. **装载窗已建**：`perBlock` 非空，且 `已建集 ⊇ S_view`（视口块已建齐；`S_view` 口径见 §3）。报 `builtBlocks` 实测值，**不设下限门槛**；
  2. **静置稳定（`quietFrames`）**：连续 **3 次采样、间隔 ≥300ms（总窗 ≥900ms）**，`getDecorationBuildStats().total` 与 `perBlock.length` 增量**均 0**（替代旧 `drainedStable` 的「排空完成」语义，测的是「已停手」不是「已建完」）；
  3. **已建集 ⊆ 块表**：`∀ i ∈ perBlock 索引: 0 ≤ i < blockStarts.length`（已建块序号不得越出自持块表）；
  4. **在途面覆盖闭合（Chief 2026-11-20 硬内容 ①）**：`pendingBlocks` 区间并集与已建块集**互不相交**，且 **并集 == `[0, blockStarts.length)`**（块表全长，仍由装置自建扫描钉 15003，不写死）。只验「已建集稳定」不算闭合——那分不出「排队在等」与「队列丢了段」。
  - **第 4 条的读口前提（必须写进报告）**：`pendingBlocks` 现仅经 `PreviewOptions.testHooks` 暴露（`preview.ts:97-101` 接口注释／`:1635` 装配），**apps 侧未接**（`rg pendingBlocksOf` 只命中 `packages/editor-core/src/*.test.ts`）；桥面 `getViewport`／`getDecorationBuildStats` 都不含在途面。**桥面缺 `getPendingBlocks()` 读口时，该轮记 invalid（装置缺读口，§7 第 6 条）**；不许用第 2 条替代第 4 条、不许把「pending 非空的直觉」写成机读结论。落读口归 Host（`MarkdownEditor` 传 `testHooks` ＋ `test-bridge.ts` 一行透传，`?e2e=1` 才挂、产品路径零引用）。
  - **适用范围（v1.3 沿用）**：本条只约束 **C1／C2／C3 主腿**；§3.1 的「未排空滚动腿」是独立 gated 腿，按 3.1 自己的「只等装载窗」前置，**不受本条约束**（它测的就是未排空态，混用两条门会把该腿判死）。
- **门与实测分写（v1.4 重写）**：`blockStarts.length`＝**15003**（装置自建扫描钉死，§1 末条），这是**块表全长**，不是「已建块数」。修后实测 `builtBlocks` 是装载窗量级（与视口/邻域同阶），**不再有 15003 这个已建实测值**。票面 :21「perBlock 条目 15003 条」的出处是**修前旧装置**（面1 之前全量排空，证据 `tests/perf/evidence/m1-123-theme-switch-20261120.jsonl`：`builtBlocks=15003`／`buildsTotal=20003`）——修后报告里该数只能作为**旧装置历史读数**出现，不得改写成修后已建量。
- **修前基线以证据文件实读为准**（`tests/perf/evidence/m1-123-theme-switch-20261120.jsonl`，HEAD **`85c5140`**／dist index **`0c74cab…`**／builtAt **`10:44:28.552Z`**、loadavg 4.9–5.1）：L2D `[688.4, 650.4, 655.2]`、D2L `[699.6, 671.5, 693.5]`（ms，中位 655.2／693.5、max 688.4／699.6），`baselineQuiet` 1500.2ms 内 longtask 0 条、drain 743.1ms／built 15003／builds 20003。**不要跨 HEAD 引 751ms 那组数**（出自 15:20 那轮 HEAD `e6ce30d`／dist `88a37d33…`，只有 /tmp 日志、未入 evidence，另一轮另一 bundle）。
  - **v1.2 引证订正**：v1 把上面这组 688ms 读数误挂在 `e6ce30d` 轮上（那是 751 那轮）。688 那组的真身是 `85c5140`／`0c74cab…`／`10:44:28.552Z`，以 Runner 机读 evidence 为准。
- **修前腿不可复跑：并排允许，但必须标跨构建＋跨装置形态（Chief 2026-11-20 拍定）**：盘上现 dist 是 `cf0f536a…`／mtime `2026-11-20 17:10:14Z`，**基线 bundle `0c74cab…` 已不在盘上**，修前腿复跑不出来。所以并排只能引 evidence，且 headnote **四项并排写明**：① 修前 HEAD `85c5140`；② dist `0c74cab…`；③ builtAt `10:44:28.552Z`（evidence 那笔）；④ **装置形态不同**——修前那轮在面1 `9a94875`（2026-11-20 14:47）**之前**，是「全量排空到 15003 再切」的旧装置；修后是「装载窗已建即切」的新装置（§1 新门）。因此修前的 **`drain 743.1ms`／`builtBlocks=15003`／`buildsTotal=20003` 一律不作修后装置的量级参照**（它们量的是旧装置的排空完成态，新装置上不存在该态），只在「当时确实慢」这个方向上引用。并排另写「修前腿非同装置复跑，仅引 evidence」。**阈值判定只认修后**；修前只作方向量级，**不许拿跨构建的 655ms 算改善率当门**。
- **走真实 UI**：设置面板 `theme-dark`／`theme-light` 按钮；先 `theme-light` 钉起点；禁直改 `dataset.theme`（会绕过产品路径，读数不作数）。
- **构建身份**：prod-bundle、`index.html` sha256、`dist` mtime、HEAD、builtAt；页面实际加载 URL 必须是本通道 origin 的 `/?e2e=1`。
- **底噪对照（我加的硬门，理由见 §7；v1.6 改窗长，门槛不变）**：切主题前先静置 **3000ms**（Chief 2026-11-20 令，原 1500ms）不切换采 longtask（`baselineQuiet`），**窗内每条 longtask 的时长逐条记录**（不只记 max）。门槛仍是绝对数 **`<50ms`**：窗内出现 ≥50ms longtask ＝ 环境不干净 → 该轮**帧腿记 invalid·不可测**（§2.5：不判 fail／不判 pass，ZR／C2／C3 照判，帧主张转 0.15.0 真机项）。环境自己就抖 60ms 时帧读数无法归因给产品；**但「不可测」不等于「达标」，一律不许写成 pass**。
- **块表自持、不来自桥面（v1.1，Runner 实证）**：桥面 `getViewport()` 只给 `{visibleRanges, docLength}`，没有块起始表；`S_view` 由探针按同一份 `build5000()` 文本自持扫描（ATX 标题无条件起块／空行起段／围栏起块，先例 `tests/e2e/m1-103-build-scope.spec.ts:144-168`）。**形状坑已实证**：`1200-blocks.md` 末行单 `\n`、`build5000` 直接接 `## 第 1201 块`（两行间无空行），按空行切只 15002 块、按标题起块得 15003 块，与 `perBlock` 条目逐一对应（拼接点块序号 3603、offset 144817）。**生成器不许改**（改了 sha 即断基线），此条只作装置口径。
- **块表自证两条（缺一即 invalid；①v1.4 改形）**：① 块表自身自证——`blockStarts.length === 15003`（装置自建扫描钉，**独立于 `perBlock`**），且 `∀ i ∈ perBlock 索引: 0 ≤ i < blockStarts.length`（已建块序号界内，与 §1 门第 3 条同条）；**旧口径「`blockStarts.length === 排空后 perBlock 条目数`只在已排空态成立**（旧装置，或本票滚遍全篇后的全覆盖腿），修后装载窗态下 `perBlock` 只是视口＋邻域量级、与块表不等属正常——**禁拿该等式判装载窗轮次红**（照旧判会把 3 轮全判 invalid）；② 每块 slice 头必须命中已知**五类**模板之一——`# `（1 处）／`## 第 N 块`／`这一块的编号是`／```` ```js ````／**头部前言段（2 段，只许 `i<3`）**；Runner 实测逐型计数＝numbered-heading 5000／block-body 5000／js-fence 5000／atx-heading 1／preamble-paragraph 2＝15003，未命中 0、漂移 0。**前言段出现在 `i≥3` 即 invalid**（防「不中就算过」的松口）。
- **`resetVerified` 前置（v1.1，Runner 实证）**：`test-bridge.ts` 的 `createDecorationBuildStatsBridge()` 挂载即 `enableDecorationBuildStats()`（幂等、开启即清零，`test-bridge.ts:476`），浏览器腿**不用自己 enable**；但每次切前必须做 `resetVerified`——reset 后立刻读 `total===0` 且 `perBlock` 空，`getDecorationBuildStats()` 返 `null` 一律判 invalid（同 `m1-103-build-scope.spec.ts:429-432`：装置错，不许读成 0 次构建）。

## 2. C1：切主题帧（票面 ①）

### 2.1 测量对象（与 M1-123 逐字同义）

- `frameMs`＝**LoAF long-animation-frame 覆盖 `data-theme` 翻转点的条目 duration**；无 LoAF 退 rAF 帧差。`frameSource` 必须报 `loaf`／`raf`，缺失 invalid。
- `frameLongtasks`＝落在该帧区间的 longtask 条目＋LoAF 该帧 scripts 中 duration ≥50ms 者。
- 二级读数（不单独当判据，fail 时供归因）：切换窗 `blockingTotalMs`（Σ longtask）、`tbtMs`（Σ max(0,dur−50)）、`loafBlockingTotalMs`、`flipMs`。
- **红因构成（v1.4 补，面1 之后）**：切主题若仍走 compartment 重配，CM6 两段式会跑 preview field 的 `create` → `blockFieldOf` 整篇替换分支：**全量 `parse`（5000 块／837,627 B）＋光标邻域 ±8 块装饰构建**（`preview.ts:2660-2710`）。故修后 C1 的红因预期是**全量 parse 重跑**，不再是「装饰全量重建」——量级仍是 ≥50ms，门有牙；但判定必须写明红因，**不许把「装饰只建 17 块」误读成「重算已消除」**。
- **零重算读数 ZR（v1.5 预注册，Chief 2026-11-20 群令；与帧门并列、跑前写死；v1.7 收窄为「内容块零重算（TOC 块除外）」）**：
  - **取数（与 §3 C2 共用同一组 reset 与同一份 S1，不另开观测窗、不重复 reset）**：切前 `resetVerified`（`total===0`、`perBlock` 空）→ 点 UI 按钮切主题 → 静置 2000ms → 读 `getDecorationBuildStats()`。**ZR 成立 ＝「内容块零重算（TOC 块除外）」（v1.7 收窄，机理与实证见 §2.6）**，分两种装置形态：
    - **装置块表无 toc 块**（本判据 fixture `build5000()` 即此，`[TOC]` 行 0）：**`total === 0` 且 `perBlock` 全 0**（无任何块序号被计数）——与 v1.5 逐字一致。
    - **装置块表含 toc 块**：**非零索引集 ⊆ TOC 块索引集**，且 `total` ＝ 该集合大小——实测**恰 1**（每次切换恰好重建 1 块 TOC，§2.6 四组对照），故 `total ∈ {0,1}`、唯一非零块号必须逐一对上块表扫出的 TOC 块号；`total=0` 表示将来把 TOC 也缓存住（更强，不判红）。
    - **不成立**：非零索引集里有非 TOC 块、或非零块 ≥2、或无 toc 块却 `total≠0` → 按 §2.1 判定树第 2 类**产品红（C1 fail）**，不许记 invalid、不许用 TOC 例外洗绿。
  - **为什么 ZR=0 是正确修法能满足的条件（不是拿门槛压读数）**：计数器只在**块装饰缓存 miss → `buildBlockParts`** 处 +1（`decoration-build-stats.ts:60-66`，缓存命中不计）；修后主题帧走 `recover`／drainAware 路径——specs 主题无关、blockCache 照常命中，widget 按 env 判等换 DOM（`preview.ts:1520-1540`／`:1603-1615`），**不产生计数**；修前（reconfigure）走 `create` 整篇替换分支，邻域 ±8 块装饰真建 → 计数 >0。故 ZR 有牙，且正好补「计时测不出重算」这个洞。机读佐证：Core 红腿 T1 在 jsdom 上断言 `statsTotal()===0`（`packages/editor-core/src/preview-theme-switch.test.ts:129`）——**该条修复前是 vacuous 绿（守卫语义，不计修复证据）**，但同时证明正确实现在机制层面满足 ZR=0。
  - **预注册判定树（跑前写死；读数出来只许照判，不许事后挑）**：
    1. `ZR` 成立 → 该轮 ZR 过。
    2. `ZR` 不成立（v1.7：**非零块全为 TOC 块者按 §2.6 算成立、不进本类**；进本类的必须含非 TOC 块），且**非零索引集 ∩ 在途面（`getPendingBlocks()` 区间）＝ ∅** → 新增构建落在**已建块**上（含 `S_view` 内外）＝切主题触发重算 → **C1 fail（产品红）**，报 `perBlock` 非零索引与对应块号，不许改写成 invalid。
    3. `ZR` 不成立，且非零索引集 **⊆ 在途面**（切后排空泵推进，不是重算）→ **该轮 invalid（装置态推进）**，按 §2.3 作废整轮重跑；连续 invalid 报 Chief，**不许当绿**。
    4. 混合（既有在 pending 又有不在 pending 非零索引）→ **invalid**（装置不干净），报 Chief 复核。
  - **两个条件不互相顶替**：帧门绿而 ZR 红 → C1 fail（失牙照红，不许「帧门绿就算过」）；帧门红而 ZR 绿 → C1 fail（产品红照实报）。**两者都绿才 pass**。
- **失牙警戒（v1.5 起由 ZR 兜底，仍保留）**：若同装置上实测显示「不修也 <50ms」（连全量 parse 重跑都测不出来），说明帧门在此装置上已失去区分力——**「不修也 <50ms 就不计入修复证据」**：该绿不得计入修复证据；v1.5 已把这种情况写进预注册判定树第 2 类（ZR 红即 fail），若要重构判据本身仍须报 Chief、由 QA 改形，开跑前不许执行方私下换门。

### 2.2 采样

**3 轮独立跑批**（各自起 server、各自核身份、同 HEAD 同 bundle）× **每轮 6 次切换**（`L2D#1..3`、`D2L#1..3`，同一页同一发，间隔 `GAP_MS` 1200ms）＝ **18 次切换**。

理由：§5.3「性能红线单跑不定生死，同树 ≥3 跑取中位＋极差」。切主题是**事件型卡顿**（一次 700ms 就会毁掉手感），不能只跑一轮碰运气。

**轮间必须重来，不许同页连跑**：每轮＝新进程新通道 → `page.goto` → 重新满足 **§1 新装置门四条**（v1.4 起不再是「drain 到 `drainedStable`」）→ 再切。同一页面连切 18 次不等价（第二轮起 blockCache／widget 已热、首次装载成本被摊掉，读数偏乐观）；同一页连跑出来的第二轮不许当「第二轮独立跑批」。

### 2.3 判据式（Chief 2026-11-20 拍定：3/3 全过，不投票）

```
单次：   frameMs < 50                              // ＝「无 >50ms longtask」（LoAF 阈即 50ms）
轮级：   该轮 max(frameMs) < 50  →  该轮帧门达标
        该轮内容块零重算（TOC 块除外）成立（§2.1／§2.6）  →  该轮零重算达标
票级：   3 轮帧门全达标  ∧  3 轮内容块零重算（TOC 块除外）全达标  →  C1 pass
        任一轮 max ≥50                                    →  C1 fail
        任一轮 ZR 不成立且属预注册第 2 类（非 pending）      →  C1 fail（产品红）
        任一轮 ZR 不成立且属第 3／4 类（装置态）            →  该轮 invalid，整轮重跑
底噪：   该轮静置底噪 max ≥50ms（v1.6，§2.5）                 →  帧腿 invalid·不可测
                                                             （不判 fail／不判 pass；ZR 照判；转真机）
理想线： 18 次全部 <16ms  →  记「理想线达标」（加分项，不阻断；未达不写 fail）
```

- **ZR 是并列条件、不是备选**（v1.5，Chief 2026-11-20 令）：**C1 pass 必须帧门与 ZR 同时成立**，缺一即 fail 或 invalid（按 §2.1 判定树分类）。理由写死：帧门只量时间，测不出「重算还在但没超 50ms」的失牙情形；ZR 只量构建，测不出「重算已消但帧仍卡」的另一种红。**跑前预注册，不许等读数出来再挑「哪条算过」**。

- **不给多数票**：性能门不靠投票，2/3 轮过不算达标。任一轮 max ≥50ms 即整票 C1 fail（该轮照报，其余轮读数一并列出）。
- **装置原因才作废整轮**：身份不符／`visibleRanges` 漂移／窗被别人 reload／底噪不干净 → 该轮 invalid，**整轮重跑**；**不许只补单次取好数**（挑好读数等于自造绿）。
- **产品红按实报**：真实 max ≥50ms 是产品红，不许改写成 invalid 或补跑覆盖。
- **判定不用中位**，因为中位会把偶发的一次 700ms 抹成绿；中位与每轮 max 照报（行情用）。
- `frameSource=raf` 的轮次必须同时满足「该帧 longtask 条数＝0」佐证；两者打架（rAF 帧差 <50 但该帧有 longtask）→ **invalid**（说明 LoAF 缺失、帧差失真）。
- **底噪不可测（v1.6，预注册，见 §2.5）**：该轮静置底噪出现 ≥50ms longtask → **帧腿记 invalid·不可测**，不判 fail、不判 pass，**也不触发 §2.4 骑线补跑**（同环境补跑同样不可测）；此时 ZR／C2／C3 照判，帧主张转 0.15.0 真机项。**不可测 ≠ 达标**，C1 不得因此写 pass。
- fail 报差值：写清哪一轮哪一次、`frameMs` 多少、超线多少，不写「还是有点卡」。

### 2.4 骑线带 [45, 50)（Chief 2026-11-20 拍定：补第 4 轮，不抽到过为止）

- **触发**：任一轮的轮级 max ∈ **[45, 50)** → 该轮记「临界带」，必须同树补跑**第 4 轮**（同 §2.2 纪律：新进程新通道、重新满足 §1 新装置门、不接上一页）。
- **判据（补跑后按 4 轮判）**：**任一轮 max ≥50ms 即 C1 fail；4 轮 max 全 <50ms 且 4 轮 ZR 全成立（§2.1／§2.3）才 pass**。补跑后不再要求「<45ms 才算过」——Chief 未采纳 v0 那条，写死不用。补跑轮同样要做 `resetVerified`＋ZR 读数，**不许只补帧门**。
- **反挑选**：第 4 轮只补一次，**不许再补第 5 轮**；四轮读数**一起报**，不许丢掉最差那轮。补跑出来的数更差也照报、照判。
- 四轮全 <45ms 的常态轮次不触发补跑，直接按 §2.3 判。
- **底噪 ≥50ms 的轮次不触发补跑（v1.6，§2.5）**：帧读数不可归因产品，补跑同环境同样不可测，直接记 invalid·不可测；骑线带只在**可判定轮次**（底噪 <50ms）触发。

### 2.5 底噪不可测规则（v1.6 预注册；Chief 2026-11-20 群令，跑前写死）

**事实前提（v1.5 轮的机读，只作依据、不作判定）**：HEAD `2adaf28`／dist `793c49c635526d73de18228312c0b3ca429904e56f526cd23abe9c236029fe54`／builtAt `2026-11-20T17:52:01.956Z`／loadavg 9.66–10.45（80 核）下，切前静置 1500ms 三轮各命中 1 条 longtask **58／62／62ms**（≥50ms 帧门）；同窗切帧轮级 max `[77, 72.5, 94.5]`，**切帧只比底噪高 5–15ms**。该轮已按 §7 第 11 条判 invalid。

**规则（跑前写死）**：

```
该轮底噪窗出现 max ≥50ms 的 longtask
  → 帧腿（§2.3 帧门部分）记 invalid·不可测
     · 不判 fail（帧读数不可归因产品）
     · 不判 pass（更禁止：不可测 ≠ 达标）
     · 不触发 §2.4 骑线补跑（补跑在同环境同样不可测）
  → ZR／C2／C3 照判（不受底噪影响）：ZR 成立即「内容块零重算（TOC 块除外）」证据成立（v1.7／§2.6）
  → 帧主张挂 0.15.0 真机项（既有条目已覆盖：613KB 文档滚到中段/末尾各切一次主题看可感知卡顿）
```

**五条护栏（防这条规则被当成洗绿通道）**：

1. **方向唯一**：本规则只能产出 invalid·不可测，**永不产出 pass**。C1 的 pass 仍须 §2.3 的「3 轮帧门达标 ∧ 3 轮内容块零重算（TOC 块除外）达标」；不可测时 C1 只能结论「ZR 过、帧腿不可测」，**不许写成 C1 pass**。
2. **不可测不继承**：每轮各自重判。底噪 <50ms 的安静轮必须照 §2.3 跑出可判定帧读数并据此判 fail／pass；不许拿「本环境不可测」当永久豁免或跨轮引用。
3. **必须并列原值**：报告同时给 `frameMax` 与 `baselineMax`；若 **`frameMax > baselineMax`**（切主题帧比静置更贵），必须写「**疑产品红，挂真机**」并群报——不许只写一句 invalid 了事。本票 `[77, 72.5, 94.5]` vs 底噪 62 即属此列，故帧主张必须进真机项，而不是「无信号」。
4. **检测加严、归属按 Chief 口径**：静置窗按令由 1500ms 延到 **3000ms**、窗内 longtask **逐条记录**（检测面更宽＝加严）；「≥50ms → invalid·不可测」是 Chief 定的归属口径。两者不许混着说成「放宽了」。
5. **票面写法**：本票须写「帧门未在本环境取得可判定读数（底噪 ≥50ms，invalid·不可测）」，**不得写「帧达标」，也不得写「帧未达标」**；0.15.0 真机结果才是帧主张的唯一裁定。

### 2.6 TOC 有界残量（v1.7；Chief 2026-11-20 群令；定量后计入，**不写成「顺手排除的例外」**）

**定性**：TOC 块按设计不进块装饰缓存，所以整仓重建帧必命中它；这是**已定量的有界残量**，不是 O(V) 残面，也不是产品红。

- **机理（机读，非推测）**：`packages/editor-core/src/decorations.ts` 的 `buildBlockParts` 只在 `!part.specs.some(spec => spec.type === 'toc')` 时 `store.put`——TOC 是文档级产物（标题全集的函数），块缓存的键 `kind:nth:source` 只覆盖本块文本，装不下它；切主题走 `packages/editor-core/src/preview.ts` 的 `rebuild({ fullRebuild: true })`，整仓重建帧必命中该块。`pendingBlocks` 全程 0，说明这是**同一帧内的重建**，不是排空泵推进、不是跨帧补建。
- **定量**：每次切换**恰好重建 1 块** TOC，**与文档规模无关**，复杂度 **O(1) 非 O(V)**；`total` 因此由 0 变 1、非零块号恒为该 TOC 块号。
- **实证（Runner 2026-11-20 prod 腿，探针 `eccf2ef`；四组对照同一装置，读数原文）**：
  - all-syntax 原样（含 `[TOC]`）：`total` 0→1、非零块 `[28]`、`.md-toc`=1、docLen=748；
  - 同档去掉 `[TOC]` 行：`total` 0→0；
  - 只含 TOC 的三块小档：`total` 0→1、非零块 `[1]`；
  - 无 TOC 的同形小档：`total` 0→0。
  - 旁证（report 腿）：同一 page 装回含 `[TOC]` 原文、切 dark→light，`total` 0→1、非零块 `[28]`；40ms 采样器核「构建在点击后 60ms 内、面板关闭后无新增」，`pendingBlocks` 全程 0。
- **判据落点（写死，与 §2.1 取数条一致）**：含 toc 块时 ZR 允许 `total ∈ {0,1}` 且非零索引集 ⊆ TOC 块索引集（唯一非零块号须对上块表扫出的 TOC 块号）；不含 toc 块时仍须 `total === 0`。**非零块不是 TOC 块、或非零块 ≥2、或无 toc 块却 `total≠0` → 第 2 类产品红（C1 fail）**，不许拿本例外洗绿、也不许把这类红改记 invalid。
- **不许扩面**：本例外**只覆盖 TOC 块一块**。将来若发现第二类「按设计不进缓存」的块，须先报 Chief、由 QA 升版判据并补四组对照读数，**不许跑批时自行放宽**。
- **票面／ADR 同步（Chief 2026-11-20 裁定）**：票面标题、判据引证、结论三处均写「内容块零重算（TOC 块除外）」；`docs/adr/0017-…`「验收口径」第 2 条同文，不许各说一套。

## 3. C2：窗外块零重算（票面 ②）

- **快照时序（每次切换一组，六次各一组）**：
  1. 切换前 editor 停在文档顶部（装置本来不滚；滚动位置变了该次 invalid）→ `getViewport()` 取 `visibleRanges`＋`docLength`，按生成器自持的 `blockStarts` 求交集 → **视口块索引集 `S_view`**（同 `tests/e2e/m1-103-build-scope.spec.ts:290` 的 `blocksInViewport`，不写死数；块表口径见 §1 末两条）；同时核 **`S_view ⊆ 已建集`**（已建集＝`perBlock` 索引集）——**不满足该次 invalid**（v1.4／Chief 硬内容 ③）；
  2. `resetDecorationBuildStats()`（`tests/e2e/bridge.ts:144`，切前清零，S0 应全零）；
  3. 点 UI 按钮切主题 → 静置 2000ms → 取 S1；
  4. 再静置 2000ms → 取 S2（给 C3 用）。
- **桥面前置（已解，不用新字段）**：`getViewport()` 现成——`tests/e2e/bridge.ts:127`（类型）／`apps/desktop/src/renderer/src/testing/test-bridge.ts:441-455`（只读 `view.visibleRanges`＋`state.doc.length`）。`getViewport` 缺失或 `S_view` 为空＝**装置红 invalid**，不许跳过该屏下结论。
- **切前前置（v1.4 新增，Chief 硬内容 ③）**：`S_view ⊆ 已建集`。视口内尚未建的块会在切换后**首帧被视口驱动补建**（面1 语义），那笔 `delta=1` 是「补建」不是「切主题重算」——不加这条前置，读数直接脏。不满足时该次 invalid；按 §2.3 口径**装置原因作废整轮重跑**，不许只补该次挑好数。
- **与 C1 的 ZR 共用读数（v1.5）**：本时序的 S1（第 3 步静置 2000ms）**同时**是 §2.1 ZR 的取数点——**一次切换只做一次 reset、只取一份 S1**，不许为 ZR 另开观测窗（双 reset 会让 C2／ZR 两份读数互相污染）。C2 内窗允许 `delta=1`、ZR 要求 `total===0`（v1.7：本 fixture 无 toc 块，故仍逐字要求全 0；含 TOC 档见 §2.6），两者不矛盾：C2 判「窗外不许重建」，ZR 判「切主题后任何内容块都不许重建」；ZR 不成立时按 §2.1 预注册判定树分类，**不许拿 C2 的 `delta∈{0,1}` 替 ZR 洗绿**。
- **判据式**：

```
切前 S_view ⊆ 已建集                               // 前置门（v1.4／Chief 硬内容 ③）；不满足该次 invalid
delta = S1                                         // reset 后 S0 全零，增量＝S1
∀i: delta[i] == 0 or 1                             // 每块最多重建一次
delta[i] > 0  →  i ∈ S_view                        // 只允许视口内重建
Σ delta ≤ |S_view|                                 // 配额＝视口块数（现场算，不写死）
∀i ∉ S_view: delta[i] == 0                         // 窗外零重算（核心）
切前后 visibleRanges 一致                           // 变了即该次 invalid（视图漂移会把窗外算成窗内）
```

- **TOC 例外不触及 C2（v1.7 补）**：本判据 C2 的装置 fixture（`build5000()`）**无 `[TOC]` 行、块表无 toc 块**，故上面「窗外零重算」逐字适用、一字不松。若将来换含 TOC 的档跑 C2，须先报 Chief、由 QA 升版把「TOC 块除外」写进 §3 判据式——**不许跑批时自行豁免**。

### 3.1 滚动腿（v1.3 重设计：未排空腿作主判据＋已排空腿降记账）

> **不采用**「视口内增量 ≤1」这种没定义集合的写法——集合必须由 `S_view` 给出，否则判不了。

**问题前提（Runner 2026-11-20 实测）**：drain 后 `builtBlocks=15003`＝块表全长（全量已建），此时滚动一屏不会触发任何物化，原判据「新增 ∈ (0,|S_view'|]」在已排空态恒不成立。**裁定口径（Chief 两道底线）**：① 不许把「全量已建 → delta 全 0」当原文判据的过；② 不许这条腿静默报废——它是防「缓存冻死、滚入不再触发构建」的守卫。

**主判据：未排空滚动腿（必过，同窗加测，代价约 +5s）**

1. 新页 `goto` → 打开 5000 档 → **只等装载窗**（不要求满足 §1 新门四条的全部门；`perBlock.length` 允许远小于 15003，`perBlock` 非空即可）→ 记视口块集 `A = S_view`、`resetVerified()`。**注意**：若装载窗补齐太快使 `A` 已全建，该轮仍可测（本条腿不依赖「未建」前提），但 §3.1 第 3 步的 `|N|>0` 必须成立。
2. 切主题（UI 按钮）→ 静置 2000ms → **滚一屏** → 静置 → 取增量 `delta` 与 `S_view'`，令新进入块集 `N = S_view' \ A`。
3. 判据式：

```
∀i: delta[i] ∈ {0,1}                       // 每块最多一次
delta>0 ⊆ (A ∪ S_view')                    // 只允许切前视口内＋滚入窗
|{ i ∈ N : delta[i] > 0 }| ∈ (0, |N|]      // 滚入必须真触发物化（核心守卫，不许 0）
∀i ∈ N: delta[i] == 1                      // 滚入块恰建一次到新主题
∀i ∉ (A ∪ S_view'): delta[i] == 0          // 窗与滚入窗外零重算
```

- `N` 为空（滚动一屏没有新块）＝该轮 invalid，重跑（不许当 0 过）。
- 排空跑得太快导致切前已全建 → 该轮 invalid，重跑；**连续两轮不可达才转记账**（见下）。

**已排空态滚动腿（降为记账项，不判过也不判产品红）**

- 已排空装置上跑同形滚动：全量已建 → 记 `device` 红，**显式挂账「本票在已排空态未覆盖『滚入物化』守卫，该守卫由未排空滚动腿在装载窗态覆盖同一机理」**，并写进报告与票面 Notes；**不许写成「delta 全 0 算过」**。
- 若「连续两轮未排空腿不可达」→ 报告显式挂账「本票未覆盖该守卫」，请 Architect 立一张后续票（票面写明未覆盖与原因），不许一句话带过。

## 4. C3：排空泵不因切主题重启（票面 ③）

- **与 C2 复用同一次切换的 S0／S1／S2 快照**，不各测一次（两次测量互相污染，且 `perBlock` 不是幂等计数）。
- **判据式**：

```
已建块集不回退                      // S1 中 built 的块集 ⊇ 切前已建块集（S0 前那一份），排空进度没被清零
∀i ∉ S_view: S1[i] == 0             // 窗外零重算（与 C2 同一条读数）
∀i ∉ S_view: S2[i] == 0             // 切后静置 2000ms，窗外不再增长（视口内按 C2 配额）
```

- 语义边界：视口内因换主题而重建**不算**排空泵重启（那是 C2 允许的配额）；C3 只钉「窗外排空队列/进度没被重置」。

## 5. C4：widget 主题正确性（票面 ④）——两遍法（Chief 2026-11-20 令补入）

**第一遍：grep 面（静态，机读，不靠人眼）**

- 扫 widget 渲染路径的内联硬色：`#rrggbb`／`rgb(`／`hsl(` 字面量落在 KaTeX／Mermaid／Shiki 的产物或注入样式里 → fail，列文件:行。
- 三条契约各钉一句：KaTeX **继承 currentColor**（不许自带色）；Mermaid 走 **themeId**（不许塞死色）；Shiki 走 **token 变量**（不许固定色板）。
- 落点：QA 在 `tests/e2e/**` 加一条静态扫描用例（不新增脚本面，避免 Host 脚本写区跨界）。

**第二遍：真机形态面（e2e）**

- 切主题后，视口内**所有已建** widget 的最终色值 ∈ 当前主题 token 集；**旧主题独有色出现 0 次**（取旧主题 token 集做差，不用肉眼）。
- KaTeX 额外断言：`getComputedStyle(katexEl).color === getComputedStyle(宿主).color`（= currentColor 真继承，不是恰好同色）。
- 断言对象：KaTeX 公式、Mermaid SVG、Shiki 代码块、行内 HTML widget 各至少一个（fixture 用小档，别用 5000 档跑 e2e）。
- **perf 侧只做交叉复现、不参与判定**：Runner 提议在 perf 读数里加一条「视口内已建 widget 数＋旧主题色命中数」，同意，但必须 `criterion.threshold:null` ＋ `judge:"report"`；C4 的 pass/fail 只由 e2e 两遍法出。

## 6. C5：多标签休眠回切主题一致性（Chief 2026-11-20 硬要求；v1 升级为真腿）

- **真腿已可构造**（Core 2026-11-20 报的配方，v1 采纳为主判据）：开文档 A（state 进多档缓存）→ 开文档 B（A 转入休眠）→ **在 B 上点 `theme-dark`** → 切回 A 标签。断言 A：
  1. 视口内已建 widget（KaTeX／Mermaid／Shiki 至少各一）最终色值 ∈ **当前**（dark）token 集，旧主题独有色出现 **0 次**；
  2. A 的装饰主题与当前 `<html data-theme>` 一致（取围栏块背景/边框等主题派生色，不靠肉眼）。
- **语义标注（必写进票面与 spec 注释）**：这条腿在**现契约**下就该绿——「缓存命中一律重配」会用当前 options 重建，故它是**守卫腿，不计入本票修复证据**（按群 memory 4be4：修复前就绿的断言只能标守卫语义）。它守的是**将来收紧命中腿不破主题**，不是「本次修好了」。
- **机制面单测（Chief 硬条件）**：Core 出，必须钉**行为**不是钉调用——休眠 state 的 `env.theme` 与当前 theme 判等／补发 `setPreviewTheme` StateEffect 后渲染色正确；**不许只断言「effect 被 dispatch」或「函数被调用」**。
- **不许自行降级（Chief 2026-11-20 群令）**：真腿若实测构造不出来，**先报 Chief 定**，QA 不得自行退回简化腿；「单测＋简化腿」降级方案已作废。真腿构造失败当轮记 **invalid**（装置原因），不许标绿、不许把限制写成已验证真形态。
- **装配前提（Architect 2026-11-20 补，c 条）**：`StateEffect` 无 handler 是**静默 no-op**——editor-core 装配腿必须真挂 `setPreviewTheme` handler，且按 M1-64 口径带 **prod 装配证据**。handler 未挂时该 e2e 腿的失败按**装置红／invalid**收（查装配），不当产品红；装配确已挂而色不对才是产品红。
- **接口形状前提**（Core 2026-11-20 报）：theme 走 `setPreviewTheme` StateEffect，`PreviewOptions.theme/themeId` 降级为「仅初装值」；restore 后无条件补发一次 effect（eq 相等即零成本 no-op）。该形状属跨包接口变更，须过 ADR-0017 复核与 Chief 拍板后 Host 才动 `renderer/**`；**Host 的 tab 激活／restore dispatch 点未落地前 C5 腿不开写**（读了键是否存在再写真断言，不写空壳）。

## 7. invalid 清单（读数作废：不算绿也不算红，修好装置/身份后重跑）

按 §5.3三态口径，`invalid` 一律单列并写红因。**产品红（judge=fail、EXIT=0）与装置红（EXIT≠0）分开报**。

**身份类**
1. `build.sha256`／HEAD 与当轮树不符，或跑批中树变了（`run.finish({requireHeadStable:true})` 已内置）。
2. server 身份对不上：端口非本通道起、pid 非本次、页面实际加载 URL 不是本通道 origin。
3. fixture 三数不符（837,627 B／50,005 行／`d8584318…`）。

**装置类**

4. 探针 `exitCode ≠ 0`（装置/身份断言失败）→ 整轮 invalid。
5. `frameSource` 缺失；或 `raf` 与该帧 longtask 条数自相矛盾。
6. **装置门不过（v1.4 改形）**：§1 新门四条任一不过——装载窗未建（`perBlock` 空，或 `S_view ⊄ 已建集`）／`quietFrames` 三次采样出现增量／已建集越出块表索引界／**在途面覆盖未闭合**（`pending` 与已建集相交，或并集 ≠ `[0, blockStarts.length)`，或**桥面缺 `getPendingBlocks()` 读口**）；块表自证不过（`blockStarts.length ≠ 15003`，或 slice 头不中五类模板、或头部前言段出现在 `i≥3`）；`resetVerified` 后 `total≠0`／`perBlock` 非空／stats 返 `null`。**另**：C2 某次切换前 `S_view ⊄ 已建集` → 该次 invalid，按 §2.3 口径作废整轮重跑（不许只补该次）。
7. **ZR 装置态推进（v1.5 新增，预注册判定树第 3／4 类）**：切主题后 `total≠0` 或 `perBlock` 有非零索引，且非零索引集 **⊆ 在途面**（排空泵推进）或属**混合**（部分在 pending、部分不在）→ 该轮 invalid，按 §2.3 作废整轮重跑并报 Chief。**非零索引集与在途面不相交者不在此条——那是产品红（C1 fail）**，见 §2.1 第 2 类。**（v1.7：非零索引集 ⊆ TOC 块集且非零块 ≤1 者按 §2.6 算成立、不进本条；含 TOC 以外块的读数仍照本条与第 2 类分账，不许拿 TOC 挡。）**
8. 翻转未观测：`flipValue !== spec.to`。
9. 切换走直改 `dataset.theme` 而非 UI 按钮（`themeUIPath` 断言假）。
10. 缺 §5.3 必填字段任一；缺 loadavg；缺判据式复算结果；缺 ZR 读数（`total`／`perBlock` 非零索引集）；换过构建/fixture/协议却没写差异说明。

**环境类**

11. **底噪不干净（v1.6 改归属）**：底噪窗（`baselineQuiet`，v1.6 起窗长 **3000ms**、longtask 逐条记录）出现 ≥50ms longtask → **帧腿记 invalid·不可测**（§2.5：不判 fail／不判 pass、不触发骑线补跑），ZR／C2／C3 照判；帧主张转 0.15.0 真机项。**不许把本条当永久豁免**（§2.5 护栏 2：不可测不继承），也不许把该轮写成帧达标。
12. 通道收尾端口非空、本通道进程树存活；读数被其他通道误杀（`load.other-perf-processes` 非空且已干扰）。
13. 跑批期间有人触发 vite 整页 reload（占窗纪律，群规）。

**页错类（按 §5.3 pageerror 归类，Chief 2026-11-19 令）**

14. 异常栈含探针注入标识（`__m123`／`__m125` 等）→ 装置红、EXIT≠0、invalid。
15. 其余 pageerror → **产品红**：`judge=fail`、`EXIT=0`，理由写进 `judgeReason`——不许塞进「读数作废」把真缺陷藏起来。

## 8. 报告格式（缺一项本轮不作准）

一轮报批必须带：① 起跑/结束 UTC；② 每轮 HEAD＋`index.html` sha256＋loadavg(1m)/nproc；③ fixture 三数；④ 每轮**装置门四读数**（装载窗 `builtBlocks` 实测／`quietFrames` 三次采样增量／已建集是否 ⊆ 块表／在途面覆盖闭合：`pending` 区间个数＋并集是否 `[0,15003)`＋`getPendingBlocks` 读口在否）＋块表全长 `blockStarts.length=15003`；⑤ **3 轮（骑线补跑则为 4 轮）× 6 次原值表**（`frameMs`／`frameSource`／`frameLongtasks`／`blockingTotalMs`／`tbtMs`／`flipMs`／loadavg），补跑轮单独列出、最差轮不删；⑥ 每轮 max、每次切换的 p50；⑦ C2／C3 的 `|S_view|`、`outsideWindowBuiltDelta`、`insideWindowBuiltDelta`、`quietFrames`、切后静置增量、**切前 `S_view ⊆ 已建集` 是否成立**，外加滚动腿两组读数：未排空腿（`|A|`／`|S_view'|`／`|N|`／`N` 内 delta>0 块数）与已排空腿记账状态（guard 挂账语原样）＋**ZR 零重算读数**（6 次切换各自的 S1 `total`、`perBlock` 非零索引集与对应块号、按 §2.1 预注册判定树的分类「成立／第 2 类红／第 3 类 invalid／第 4 类 invalid」，并按轮给一句 ZR 小结；**含 toc 块的轮另报该轮 `total` 与非零块号是否为 TOC 块（v1.7／§2.6）**）；⑧ C4／C5 判定（两遍法各一句，C5 写明「守卫腿／修复证据」语义）；⑨ invalid 条数＋每条的 invalidReason；⑩ 锁 release／端口与进程树收尾；⑪ 探针 EXIT 单独取（禁接管道）；⑫ **底噪画像与帧腿归属（v1.6）**：静置 3000ms 内**每条 longtask 时长逐条列出**、`baselineMax`、每轮 `frameMax` 与 `baselineMax` 之差、帧腿归属（可判定／invalid·不可测），`frameMax > baselineMax` 时单列一句「疑产品红·挂 0.15.0 真机」。⑬ **TOC 记账（v1.7）**：装置块表有无 toc 块、四组对照读数（若同批跑）、ZR 结论按「内容块零重算（TOC 块除外）」写，非零块若为 TOC 块须点名并注「§2.6 有界残量、O(1)」。

判定结论只写三种：**通过／打回（列必改项）／作废（列 invalid 条数）**。

## 9. 执行面归属与落笔顺序（不跨区）

- **C1／C2／C3（perf gated 探针）→ Runner 写区**：`tests/perf/m1-125-*.mjs`。装置组织（复制 vs 抽公共 helper）归 Runner 定，只要求读数语义与 §1／§2 逐字一致、并注明继承自 `m1-123-theme-switch.mjs` 的源 sha。**M1-123 探针不动**。
- **Core 的 jsdom 红测不能替代 C1 关门读数**（M1-64 先例：dev／jsdom 腿绿不算数）。jsdom 侧钉「field 不被重建／装饰条目不重物化」的**机理**红腿是红测纪律要求，必须做；但 `<50ms` 这条硬门的唯一作准读数只能是浏览器 prod-bundle 的 perf 腿。两者都要有，分工写清，别拿 jsdom 的 `rebuiltTotal=0` 当票面 ① 的证据。
- **C4／C5（e2e 审计）→ QA 写区**：`tests/e2e/**` 一条 spec 组；写前需 Core／Host 的 widget 与桥面就位，读到「键是否存在」再写真断言，不提前写空壳。
- **顺序**：Chief 已拍定三点（§10.0）→ v1 定稿（本文，票面引版）→ Runner 落 gated 探针跑读数 → Core 补「构造期吃 theme 消费者清单」、Host 落 `renderer/**` 调用面（含 restore 补发点）→ QA 落 C4／C5 e2e 腿 → 全绿后 @Chief 报数、双轴 review 交票面。

## 10. 拍板结论（Chief 2026-11-20 群令，v1 据此收口）

### 10.0 三点拍定（原文要点，落进 §2.3／§2.4／§6）

1. **采样与票级判定**：「3 轮全过，不给 2/3 多数票——性能门不靠投票。每轮取 `max`（等价轮内 6 次全 ≤50ms），3/3 轮过才判达标；装置原因（身份不符／`visibleRanges` 漂移／窗被别人 reload）按 invalid 作废**整轮重跑**，不许只补单次取好数；产品红照实报。」→ §2.3
2. **骑线带 [45,50)**：「认补跑第 4 轮，但不是『再抽一次直到过』：4 轮里任一轮 max ≥50 即判未达标，4 轮全 <50 才达标，且四轮读数一起报、不许丢掉最差那轮。」→ §2.4
3. **C5 装置**：先批「单测＋简化腿双绿」，Core 报出可构造配方后**改判真腿**——「Core 给了可构造路径，就不许退到简化腿；真腿若实测构造不出来，先报我，不准自己降级。」→ §6（降级方案作废）

### 10.1 已由机读答案撤回的两点（原 3／4）

- **`perBlock` 口径**：`perBlock` 索引＝块序号、值＝该块构建次数（`packages/editor-core/src/decoration-build-stats.ts:12`）；本 perf fixture 实测 `builtBlocks=15003`／`buildsTotal=20003`（证据 `tests/perf/evidence/m1-123-theme-switch-20261120.jsonl`），与票面 :21 的 15003 同值。Core 诊断那份 613,482 字符文档也是 15003——两份不同 fixture 撞了同一个数，结论不变但引证要分家。门仍写 `≥5000`，15003 只作实测值（§1）。
- **C2 视口块索引**：`getViewport()` 现成（`tests/e2e/bridge.ts:127`／`apps/desktop/src/renderer/src/testing/test-bridge.ts:441-455`，只读 `visibleRanges`＋`docLength`），视口块集由生成器 `blockStarts` 与 `visibleRanges` 求交集现场算（同 `tests/e2e/m1-103-build-scope.spec.ts:290`）——**不需要新桥字段、不需要退化判法**。

## 11. 版本记录

| 版本 | 时间 | 变更 | 依据 |
|---|---|---|---|
| v0（`8bd776d`） | 2026-11-20 | 五判据＋invalid＋报告格式首稿，5 点待拍板 | QA 起草 |
| v0.1（`df52dd3`／`3934f1e`） | 2026-11-20 | C2 改 `S_view` 现场算（零新桥字段）；门 ≥5000 与实测 15003 分写；基线改引证据文件实读；拍板点 5→3；补「轮间必须 reload＋重新 drain」采样纪律 | Runner 接法意见＋机读答案 |
| v1（`392e7d3`） | 2026-11-20 | Chief 三点拍定：C1 改 3/3 全过（不给多数票，装置才作废整轮）、骑线带补第 4 轮按 4 轮全 <50 判、C5 升级真腿（降级方案作废，构造不出先报 Chief）；C5 加装配前提（handler 真挂／prod 证据）与守卫语义标注；报告格式补补跑轮与 C5 语义 | Chief 2026-11-20 群令；Core 休眠 tab 配方；Architect c 条 |
| v1.1（`5985cfd`） | 2026-11-20 | 只补装置口径、不动判据式：块表自持＋扫描自证两条（`1200-blocks.md` 末行无空行 → 按空行切 15002／按标题起块 15003，拼接点块序号 3603／offset 144817）、`resetVerified` 前置（挂载即 enable、reset 后 `total===0`、`null` 判 invalid）；invalid 第 6 条相应扩容 | Runner 2026-11-20 落码机读实证 |
| v1.2（`6cf0987`） | 2026-11-20 | ①**引证订正**：688ms 那组读数真身是 `85c5140`／`0c74cab…`／`10:44:28.552Z`（v1 误挂 `e6ce30d`，那是 751 那轮）；②补「修前腿不可复跑」并排口径：headnote 三项并排标跨构建、阈值只认修后、不许拿 655ms 算改善率当门 | Chief 2026-11-20 群令＋Runner 机读 dist/evidence 实证 |
| v1.3 | 2026-11-20 | ①**滚动腿重设计**：已排空态全量已建（15003＝块表全长）使原判据恒不成立 → 同窗加**未排空滚动腿**作主判据（装载窗态切主题后滚一屏，判 `delta>0` 于新进入块集 `N` ∈ (0,|N|]、每块恰 1、窗外全 0），守卫「缓存冻死不再触发构建」；已排空态腿降记账（device 红＋显式挂账，**不许 delta 全 0 算过**）；两轮不可达才转挂后续票。②块表自证由四型扩为五类（Runner 实测头部前言 2 段只许 i<3，逐型计数 15003）。**核心判据（窗外零重算）与阈值均未放宽** | Runner 2026-11-20 落码实测；Chief 两道底线 |
| v1.4 | 2026-11-20 | ①**§1 装置门改形**（面1 `9a94875` 后 `perBlock ≥ 5000`／排空到 15003 结构性不可达）：四条＝装载窗已建（`已建集 ⊇ S_view`，不设下限）／`quietFrames` 三次采样无增量／已建集 ⊆ 块表／**在途面覆盖闭合**（`pending ∪ 已建 == [0,15003)` 且不相交；桥面缺 `getPendingBlocks()` 即 invalid，落读口归 Host）。②headnote 加**第四项装置形态**：修前 `drain 743.1ms`／`builtBlocks=15003` 只在「当时确实慢」方向上引用，不作修后量级参照。③**C2 加 `S_view ⊆ 已建集` 前置**（不满足该次 invalid、作废整轮），防视口首帧补建冒充切主题重算。④块表自证①改形（`blockStarts.length === 15003` 独立自证；旧「= 排空后 perBlock 条目数」只在已排空态成立）。⑤C1 补红因构成（面1 后红因＝全量 parse 重跑）与**失牙警戒**（不修也 <50ms 则报 Chief 改判据）。⑥§2.2／§2.4／§8／invalid 第 6 条同步。**判据式、阈值、3/3 全过、骑线带、C4／C5 一字未动** | Chief 2026-11-20 群令三条硬内容＋QA 机读 `9a94875`／`preview.ts:1859-1888`／`preview.ts:2660-2710`／`rg pendingBlocksOf` 实证 |
| v1.5 | 2026-11-20 | ①**零重算读数 ZR 预注册为 C1 并列条件**（§2.1／§2.3）：同组 `resetVerified`→切→静置 2000ms 读 `total===0` 且 `perBlock` 全 0（与 §3 C2 **共用同一份 S1**，不另开观测窗、不双 reset）；**C1 pass ＝ 帧门 3/3 达标 ∧ ZR 成立**，帧门绿但 ZR 红即 fail（失牙照红），不许「帧门绿就算过」。②**判定树跑前写死四类**：成立／非零索引集与在途面不相交（＝切主题重算，产品红 fail）／⊆ 在途面（排空泵推进，invalid 整轮重跑）／混合（invalid 报 Chief）。③机读证明 ZR=0 是正确修法可满足的条件（计数器只在缓存 miss→`buildBlockParts` +1；主题帧走 recover/drainAware 缓存命中不计数；Core 红腿 `preview-theme-switch.test.ts:129` 机读 `statsTotal()===0`，该条修复前为 vacuous 绿、不计修复证据）。④原话进正文：「不修也 <50ms 就不计入修复证据」。⑤§2.4 补跑轮同样要 ZR；§7 新增第 7 条（装置态推进 invalid）并顺延重编号至 15；§8 ⑦ 补 ZR 读数。**阈值、3/3 全过、骑线带 4 轮判、C2／C3／C4／C5、invalid 三态口径未动** | Chief 2026-11-20 群令（fallback 判法必须跑前预注册）；QA 机读 `decoration-build-stats.ts:60-66`／`preview.ts:1520-1615`／Core 红腿 :129 |
| v1.6 | 2026-11-20 | ①**新增 §2.5 底噪不可测规则（预注册，跑前写死）**：该轮静置底噪 max ≥50ms → **帧腿记 invalid·不可测**，不判 fail／不判 pass、不触发骑线补跑；ZR／C2／C3 照判；帧主张挂 0.15.0 真机项（既有条目已覆盖）。②**五条护栏**防洗绿：方向唯一（只降 invalid、永不产 pass，C1 不得因此写 pass）／不可测不继承（安静轮照 §2.3 判）／必须并列 `frameMax` 与 `baselineMax` 且 `frameMax > baselineMax` 记「疑产品红·挂真机」／检测加严（底噪窗 1500ms→**3000ms**、longtask 逐条记录）与归属口径分开说／票面只许写「未取得可判定读数」，不许写帧达标或未达标。③§2.3 判据式加底噪行；§2.4 补「底噪 ≥50ms 不触发补跑」；§7 第 11 条改归属（invalid·不可测）；§8 新增 ⑫ 底噪画像与帧腿归属。**阈值 `<50ms`／`<16ms`、ZR、3/3 全过、骑线带、C2／C3／C4／C5、invalid 三态口径全部未动** | Chief 2026-11-20 群令（不判 fail、不判 pass，转真机）；v1.5 轮机读底噪 58／62／62ms vs 切帧 max `[77, 72.5, 94.5]` |
| v1.7 | 2026-11-20 | ①**TOC 有界残量定量后计入**（新增 §2.6）：`decorations.ts` 的 `buildBlockParts` 对含 `toc` 的 specs 不 `store.put`，切主题走整仓重建帧必命中它——每次切换**恰好重建 1 块**、与文档规模无关、**O(1) 非 O(V)**、`pendingBlocks` 全程 0；实证＝Runner prod 腿 `eccf2ef` 四组对照（含 TOC 0→1／`[28]`；去掉 `[TOC]` 0→0；只含 TOC 三块档 0→1／`[1]`；无 TOC 同形档 0→0）。②**ZR 主判据收窄写死为「内容块零重算（TOC 块除外）」**（§2.1 取数条／§2.3 判据式）：含 toc 块允许 `total ∈ {0,1}` 且非零集 ⊆ TOC 块集；不含 toc 块仍须 `total===0`；非零块不是 TOC 块／非零块 ≥2／无 toc 块却非零 → 第 2 类产品红。③§2.1 判定树第 2 类加 carve-out；§2.5 护栏 1 与 §2.6 引证同步；§3 C2 注明本 fixture 无 toc 块故逐字适用、换档须升版；§7 第 7 条补排除语；§8 ⑦ 补「含 toc 块的轮另报 `total` 与非零块号」、新增 ⑬ TOC 记账。**阈值 `<50ms`／`<16ms`、3/3 全过、骑线带、C2／C3／C4／C5、invalid 三态口径全部未动** | Chief 2026-11-20 群令（收窄表述须落判据文件：排除理由＋定量＋四组对照原文）；Runner 2026-11-20 prod 腿装置诊断 `eccf2ef` |
