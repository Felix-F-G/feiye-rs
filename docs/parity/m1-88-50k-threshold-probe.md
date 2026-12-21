# M1-88 五万行档阈值探针——装置存证与读数（第一段＝度量，QA）

票：`docs/tickets/m1-88-50k-row-renderer-death-threshold-attribution.md`（落库 `359105f`，Owner 第一段＝QA）。本文件存探针装置、fixture 存证、外推算术、归因准备与手工复现步骤；**正式阈值表与五候选归因结论在跑批后入票尾**（Chief 令），此处读数区【待放行回填】。

上一站事实（已入 `0.8.1-perf-baseline.md`）：50k／985,658 B 档 renderer 进程死亡两连实证（`/tmp/qa-50k2.log`：EMPTY 过 navMs=326/loadMs=2/heap=7.4MB/rss=454MB → renderer 消失 → `Failed to create browser context`（`baseline-0.8.1.mjs:347`）→ evaluate 挂 22 分钟；cgroup `oom_kill=0`＝非容器 OOM 非外杀）；578k／10,001 行多跑全过——**阈值在 1 万–5 万行之间，毒点指向行数/段落结构而非字节数**。

## 50k 档独立复现 #3（0.8.1 三跑批 r1，2026-11-17，Chief 令记档）

12:26 起的 0.8.1 三跑批 r1（HEAD `8cd7412`、bundle 12:26:35.364Z、主树脏面 6 项均非 bundle 面）：47k、578k 两腿读数 12:36:17 前完整产出；进入 50k 腿后**浏览器进程树整个消失**——Playwright 报 `Target page, context or browser has been closed`（浏览器 pid 2208708、profile RQ4FOA），envHit 重试时 `browser.isConnected()` 假真、`newPage` 再抛同一错，驱动印错后 node 未退（挂至 12:57:30 手工 TERM），r2/r3 未起。死因未定（页崩溃 vs 外杀），待五档结构化取证定性。

定性：与全量跑 50k 档两连死（上节，`/tmp/qa-50k2.log`）**相互印证的独立复现**——不同批次、不同 bundle、同一 50k 档，进程级失稳证据累计三起。

备案：11-17 12:58 重启批（主树 HEAD `8a5ee20`、bundle 12:32:12.273Z 污染产物、命令行漏 `BASE_SCALES`）身份不符、读数作废，其 47k 读数（typing p50 33.1／p95 42.6／max 49.3）不入 M1-89 中位数集，仅旁证。

## 门线跑批旁证 #4（hang 型，2026-11-18，Chief 令记档）

M1-89 门线主腿（HEAD `920b89d`＝`7a3ebfe`+端口行、干净 worktree、bundle 04:54Z、chromium 158.0.8127.18、`baseline-0.8.1.mjs`）47k、578k 两腿读数完整产出后进入 50k 档：首次 `page.evaluate` 报 `Target page, context or browser has been closed`（脚本 `:453 measureScale`→`:347 openProdPage` 链，浏览器 pid 2359469），脚本自动重试换新页整档重测一次，`browser.newPage` 同错。此后**主进程持续 ~115% CPU 空转、渲染进程几乎不耗 CPU、日志零输出 70 分钟**（Chief 现场观测：6 秒消耗 6.9 秒 CPU；日志停在北京 13:31＝UTC 05:31，恰 578k SCALE 行后），06:53 job_kill＋SIGKILL 连子进程清树、4200 机读验空。

定性：**第 4 起进程级失稳，且形态与前三起不同**——前三起（0.8.1 两连＋复现 #3）是进程树消失/页关闭（died 型），本次主进程活着持续空转、评测页打不开（**hang 型**）。50k 档失稳证据累计四起、形态两型，与「栈深假说」的关系：本轮页未开起、无 pageerror 原值可取，假说既不被实锤也不被证伪，照实记。

## 装置

- 脚本：`tests/perf/row-ladder-50k.mjs`（QA 写区）。PORT **4201**（不碰 baseline 尺的 4199/ladder 的既有端口），每档 fresh page：打开 → 一次滚动 → QA 两键键入采样。
- 五档：`RUNG_LINES = 10_000 / 20_000 / 30_000 / 40_000 / 50_000`。
- 看门狗（Chief 令逐条落实）：
  - 每档硬超时 `WATCHDOG_MS = 6 分钟`（进程级 SIGKILL，含打开＋滚动＋键入全程）→ 判「**挂死 hang**」；
  - 进程消失（crash/close）→ 判「**死亡 died**」——两态分字段记录，**不混写成「崩了」**；
  - reason 取原值全文（Playwright crash/close detail、pageerror 原文），**取不到写「未取到」，不编**；真机 Electron 的 `render-process-gone` reason 是锋哥侧项，容器测不到的分叉如实写。
- 红档处理：同档自动复测 2 次（`RED_RETRY = 2`）→ 判「必死／偶死」，偶死则继续爬档；50k 至少留一次完整现场记录（原始现场）。红档 EXIT=1。
- 探针面（每档三曲线＋原值）：
  1. heap 轨迹（rAF 节流 500ms 采样）；
  2. DOM 节点数三点对比（load／滚动后／键入后）＋ CDP 全页快照；
  3. longtask 摘要（`PerformanceObserver`：count、>50ms 段计数、累计耗时、max）；
  4. `data-md-kind` 分布（kindCounts，装饰/块重建面的旁证）；
  5. pageerror／crash 监听（**栈深假说的实锤通道**，见下）。
- 机读行：`ROW-RUNG`／`ROW-RED`／`ROW-RETRY`／`ROW-VERDICT`；跑前跑后 `procScan`＋端口验空；bundle mtime 报数必抄。
- 已核：`node --check` 过；import 不触发 main（入口判断＋ancestorsOf 两处修复注释留痕）。

## 跑批模板（放行后执行，独占总线时）

```bash
eval "$(bash tests/e2e/setup-container.sh 2>/dev/null)"
export PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/ms-playwright"
node tests/perf/row-ladder-50k.mjs > /tmp/qa-rowladder.log 2>&1; echo EXIT=$?
```

跑批日必抄：HEAD、prod bundle mtime、`[fixture]` 五行（全 sha 以此回填，`row-ladder-50k.mjs:501` 逐档打印 bytes/lines/sha256）、跑前跑后验空输出、EXIT。**Core M1-85 A/B 计时敏感独占总线期间不执行任何 node/playwright**（准备期纪律，Chief 令）。

## 五档 fixture 存证（生成参数 + seed + HEAD）

- 生成器 `genRowDoc`：与 `baseline-0.8.1.mjs:217` `genDoc50kLines` **同源逐位一致**——ISO-VERIFY 全五档 PASS（2026-11-17，逐位 sha 对拍）。画像结构同 47k 日常档（标题/段落/行内标记/代码块/表格/引用混合）。
- seed **20261117**；生成 HEAD **`359105f`**（M1-88 立票笔）。确定性生成，任何人按同参数可逐位复算。

| 档 | 字节 | 行数 | SHA-256（ISO-VERIFY 截记；全值以跑批日 `[fixture]` 行为准） |
|---|---|---|---|
| 10k | 197,495 | 10,001 | `53fd4028…` |
| 20k | 392,431 | 20,004 | `d3bbaf3a…` |
| 30k | 587,878 | 30,003 | `b80c944a…` |
| 40k | 786,070 | 40,001 | `7e9e7793…` |
| 50k | 985,658 | 50,000 | `fafcbe955819eb79d85a3c659e78d01dd4691852960e1d3c02770e45918a6918`（全值＝脚本硬校验常量 `row-ladder-50k.mjs:48-49`，不符即抛；与入档 fixture 逐位一致，Chief 令「复用 fafcbe95 生成参数」已满足） |

注：`ladder-big-md.mjs` 旧 `47k-gen` 档（`d2862c78`）是订正前坏 mulberry32 产物、与本探针五档无关，订正见 `0.8.1-perf-baseline.md` 阶梯节。大 fixture 不入库（skill 口径），内存生成直喂。

## 外推算术（M1-16 留档读数线性外推——**量级对照，不是实测、不是门槛**）

M1-16 票尾留档：field 每帧块 spec/decoration **全量重建 ≈38ms@5,000 行**（占七成，editor-core 内部）＋ lezer 整篇 list 失效面 **16.2ms@5,000 行**（占三成）。线性外推：

| 档 | field 全量重建 | lezer 失效面 | 合计 |
|---|---|---|---|
| 10k | 76ms | 32.4ms | 108.4ms |
| 20k | 152ms | 64.8ms | 216.8ms |
| 30k | 228ms | 97.2ms | 325.2ms |
| 40k | 304ms | 129.6ms | 433.6ms |
| 50k | 380ms | 162ms | **542ms** |

判读边界：外推说明「50k 档每次全量事务 cost 数百 ms 量级」——这是**慢**，单独不足以解释 renderer **死**（慢进程不退场）。若死亡档 longtask max 落在数百 ms 而进程同时消失，则线性膨胀最多是共因，必有别的死因触发退场。

## 归因候选清单（票面五候选，现状与验证通道）

| # | 候选 | 验证通道 | 现状 |
|---|---|---|---|
| 1 | 装饰线性膨胀（M1-16 机理） | 外推算术（上表）＋死亡档 longtask/heap 曲线 | 方向吻合但「慢≠死」，待探针分型 |
| 2 | 虚视口失效（DOM 面不随视口收缩） | DOM 三点对比＋CDP 快照（探针免费取证） | 待跑批 |
| 3 | 大文档保护缺失 | 纯读代码（已全扫，见下节） | **背景条件成立；非独立死因** |
| 4 | Shiki／导出链误触发 | 插桩只加在死亡档（控成本，Chief 令） | 待死亡档定位后插桩 |
| 5 | 同步长任务卡死主线程 | longtask 摘要（count/over50/total/max） | 待跑批 |

## 保护面全扫（候选 3 结论，2026-11-17，可按同 pattern 复扫）

扫面＝三写区生产代码全部文件，patterns：`MAX_|_LIMIT|LIMIT_|THRESHOLD|threshold|大文档|超大|降级`＋`doc\.lines|doc\.length 比较|\.lines 比较`。

- `packages/editor-core/src`（75 文件）：**生产代码 0 处**按文档行数/长度分支。唯二上限 `syntax.ts:95` `MAX_CACHED_BLOCKS=200`、`projection.ts:47` `CACHE_LIMIT=256`——均为缓存逐出，非文档保护；「降级」命中全部是 widget/语言 fallback 契约（preview.ts、widget-api.ts、languages.ts 等），与文档大小无关。
- `packages/host/src`：MAX 命中为搜索上限（`SEARCH_MAX_FILE_CHARS=10_000_000`，只作用**搜索**跳过）与设置 clamp（字号/侧栏/自动保存）；**文件打开路径无大小守卫**。
- `apps/desktop/src`：命中为附件/远程图字节上限（`attachments.ts`、`remote-image.ts`）与日志轮转（`diag-log.ts`），均不作用编辑器打开路径。
- 装饰入口：`preview.ts:738` `buildDecorations(buildInput(doc, parseDocument(doc), …))` 与 `:1467` `buildDecorationsCached(…)`——两条路径都吃**整篇 doc**，无行数门。
- **结论：打开 → loadDoc → 全量解析 → 装饰全链，无任何大文档拦截机制**。候选 3 判「成立（背景条件）」——它解释了「为什么 5 万行能一路走进全量管线」，不解释「为什么恰好在这个区间退场」。

## 栈深假说（新，2026-11-17 提出；探针 pageerror 监听可实锤/证伪）

M1-16 留档事实：块序列＝**1 个 list＋N 个 listItem**（5,000 行文档 5,001 块）→ listItem 链深 ∝ 行数。推算：578k 档（10,001 行）树深 ~5,000；50k 档（50,000 行）树深 ~**25,000**。V8 默认栈上限在万帧量级——**~5,000 深幸存（578k 多跑全过）、~25,000 深必爆（50k 两连死）**，与实测阈值区间「1 万–5 万行」吻合。

- 若假说为真：死亡档 pageerror 应见 `RangeError: Maximum call stack size exceeded` **原值**（递归解析/装饰/序列化任一环节）；探针已挂 pageerror 监听，取原文全文。
- 反证路径：若红档 pageerror 是别的错（或无 pageerror、纯进程消失），假说降级为「存疑」，按五候选常规路径走。
- 注意：栈溢出发生在 **renderer 内同步代码**，与「容器资源上限」无关——与 `oom_kill=0` 的既有实测相容。
- **2026-11-18 订正（装置自证实测，见下节）**：578k fixture 是 **10,000 行无空行的单一巨型段落**（`blank=0`、`#`/```` ``` ````/`|`/`>` 全 0），按空行切块＝**1 块**——「10,001 行 ⇒ 树深 5,000」不成立，它恰恰树最浅。深链只能来自生成档那类混排文档，而生成档的度量单位是块数不是行数。

## 装置自证（2026-11-18 17:54，Chief 令「先自证再爬档」）

背景：10k 档三连红（hang／hang／died，watchdog 360s）与「578k＝10,001 行此前多跑全过」冲突，Chief 判**先按装置不可信处理**，不进阈值表。

设计（同 HEAD `6ea86bd`／prod bundle mtime `2026-11-18T09:13:57.584Z`／跑前 load1 8.44／watchdog 90s／`RED_RETRY=0`／探针加 `ROW_DEVICE`、`ROW_FIXTURE` 旋钮）：

| 段 | 装置 | 文档 | 结果 |
|---|---|---|---|
| A | server（`launchServer()`+`connect(wsEndpoint)`，即本轮改造形态） | 578k `big.md`：578,894 B／10,001 行／sha `6c2bd9d…7834` | **alive**，EXIT=0 |
| B | launch（旧形态 `chromium.launch()`＋/proc 后代硬杀） | 同一 578k | **alive**，EXIT=0 |
| C | launch（旧形态） | 生成档 10k：197,495 B／10,001 行／sha `53fd4028…c18b` | **died**，EXIT=1 |

A 读数：navMs 323、loadMs 191、docLen 238,894、cdpNodes 242、domElements 115、typeLatency 105.8／91 ms、longtask 2 条 max 105 ms、rssAtLoad 513 MB／7 进程。
B 读数：navMs 326、loadMs 186、docLen 238,894、cdpNodes 242、domElements 115、typeLatency 103.7／90.7 ms、longtask 2 条 max 103 ms、rssAtLoad 516 MB／7 进程。
（两形态差在噪声内：loadMs 191 vs 186，首键 105.8 vs 103.7 ms。）

C 现场：`[step] 10k loadDoc +382ms` 之后无 `loadDoc-done`；**看门狗未触发**（90s 未到，整档 50s），浏览器自灭——`browserConnected:false`、`procsAfter {"rssMB":0,"procCount":0}`、reason 原文 `page.evaluate: Target page, context or browser has been closed`（chromium pid 2380976）、cgroup `oom_kill=0`、peak 27,009 MB／max 40,960 MB。

判定（按 Chief 四步）：

1. 已知全过档在**新装置**上绿（A 段）⇒ 装置／环境问题不坐实。
2. `wsEndpoint` 生命周期无责：server 形态跑完整档、收尾端口/proc 验空、连续三段无残留；两形态同档读数可比。
3. 死亡落点＝**`loadMarkdown` 的 `page.evaluate` 内**（`loadDoc` 打点后、`loadDoc-done` 前），不是打开／导航阶段。
4. 旧装置 C 段**同样红** ⇒ 不是本轮装置改造引入。

⇒ **装置自证通过（装置无责）**；10k 红可在改造前形态复现，属产品侧死亡，不是装置伪影。

口径订正（本节最重要一条）：

- **「行数阈值」不成立**。578k（10,001 行）与生成档 10k（10,001 行）同为 10,001 行，一绿一红；差别在**块结构与块数**。
- 生成档块数（同 seed 20261117 复算，`split(/\n\s*\n/)`）：4,100 行＝**1,527 块**（两跑 alive）→ 5,000 行＝**1,841 块**（hang 三连）→ 10,000 行＝**3,661 块**（died）。区间落在 **1,527–1,841 块**之间，不是 4,100–5,000 行之间。
- 块型分布（10k）：heading 745／code 447／table 382／quote 303／para 1,784。**块数 vs 块型尚未分离**（578k 缺 heading/code/table/quote 四型全为 0）——下一个单变量实验：固定 ~5,000 行，逐型全量（全段落／全标题／全代码块／全表格／全引用）各一发。
- 读数纪律：10k 三连红（10k／watchdog 360s 那三条）**不进阈值表**；C 段这条是「无看门狗、浏览器自灭」的干净 dying 证据，可入死亡现场。
- **误判订正**：先前把 hang 档 `procsAfter.procCount=0/1` 读成「浏览器早于超时死亡」——错。`procsAfter` 采样点在 catch 内、finally 之前，但对 hang 档它采的是**看门狗自己 SIGKILL 之后**的状态，归零是结果不是证据。判死只能看 `browserConnected` ＋「看门狗是否触发」（C 段：未触发但 `connected=false`）。
- **退出码契约：正确，不改代码（订正 QA 自己的误报）**。C 段驱动原文 `/tmp/qa-m188-selfcert.log:23` ＝ `EXIT_C10k-launch=1`，与脚本 `:643` 的 `if (!verdict.pass) process.exitCode = 1` 一致。先前 QA 报「C 段 EXIT=0、契约存疑」是**只看了 A/B 两行（=0）就外推到 C** 的误读，已撤回；未改任何代码。红绿判定仍以 `ROW-VERDICT` 行为主、EXIT 作旁证（EXIT=1 只说明有红，不区分 hang／died）。


## 型别分离（2026-11-18，Chief 令；固定 5,000 行、单型、串行、一型一发）

装置身份：HEAD `61d0e35`／prod bundle mtime `2026-11-18T09:13:57.584Z`／device=server（`launchServer()`+`connect`）／watchdog 90s／`RED_RETRY=0`／每发前 load1 记录（8.23–8.39）。块数按 CommonMark 块结构算实数（ATX 标题一行一块；连续文本为 1 段落块；单个围栏代码块／表格／引用各为 1 块），不用空行切分硬凑。

| 型 | 行 | 块 | 字节 | fixture sha256 | 结果 | loadMs | 两键类型延迟 | cdpNodes | JS heap |
|---|---|---|---|---|---|---|---|---|---|
| para | 5,000 | **1** | 318,892 | `0f0f5dbe…58e0` | **alive**（复测 2/2） | 121 | 58.7／55.3 | 242 | 13.8 MB |
| heading | 5,000 | **5,000** | 178,892 | `85cd4226…1e47a` | **alive** | 160 | 69.7／30.9 | **15,202**（DOM 10,131） | 29.1 MB |
| code | 5,000 | **1** | 227,703 | `aa4ac03a…8e56` | **alive** | 74 | 30.0／21.8 | 250 | 12.6 MB |
| table | 5,000 | **1**（4,998 行数据） | 172,749 | `c6b3dda6…a24bc7` | **alive** | 116 | 57.6／44.4 | 252 | 17.7 MB |
| quote | 5,000 | **1** | 173,892 | `57f45b53…5aef` | **alive** | 119 | 66.8／52.1 | 246 | 17.4 MB |

**para 首发作废（外部 kill，非文档死亡）**：首发 `ROW-RED status=error`、`page.waitForTimeout: Browser closed`、`procsAfter 0/0`，发生在 `loadDoc-done +492ms`；同一时刻并行腿（`qa-m188-bisect2`）放锁，其收尾 `cleanup()` 按 `/proc` 扫 cmdline 含 `ms-playwright` 的进程并 `kill -9`——我的 chromium 起于 10:08:42.3、死于 10:08:44，时间重合。按读数纪律**首发作废**，复测两发全绿（loadMs 124／121，read-lat +3338／+3357ms）。教训：跨会话共窗时，收尾 clean 必须只杀自己的进程树（`killOwnChromium()` 的祖先链判据），不能扫全机。

并入并行腿读数（同一 HEAD／bundle，watchdog 120s、`RED_RETRY=1`）：
- 47k 画像等行数 5,000 行（75,762 B／**1,855 块**／sha `8036a9ae…281c`）：**hang×2（必死）**。
- 混排族行数二分（`genRowDoc`，块数同步算出）：4,550 行 90,932 B／1,686 块 **alive**；4,650 行 92,792 B／1,723 块 **alive**；4,775 行 95,196 B／1,762 块 **hang**；5,000 行 99,611 B／1,841 块 **hang×3**。
  ⇒ 混排族最小致死区间：**[4,650 行／1,723 块 活, 4,775 行／1,762 块 死]**。
- 578k baseline 腿（`qa-m188-578k2`）：578k@typing p50 93.1 ms／p95 98.0 ms／longtasks 8；SCALE nav 324／load 187；578k 档在 baseline 壳里**活**（与 A/B 段一致）。

三问三答（只交读数）：

1. **哪种块型最毒**：没有最毒单型。五型在 5,000 行量级全绿，包括最重的纯标题档（5,000 块、DOM 10,131、heap 29.1 MB）。单型结论＝**块型本身不毒**。
2. **同等块型下块数阈值带**：纯标题 5,000 块**活** ⇒ 块数单独不是上限；致死带只出现在**混排族**，实测落在 **1,723 块活／1,762 块死**（47k 画像 1,855 块死、生成档 1,841 块死、1,686 块活）。
3. **有没有短命型**：无。最低量级（1 块／5,000 行／170–320 KB）没有任何型提前死；para 首发那条是外部 kill，已作废。

读数层面结论：毒既不在单一块型，也不在块数本身，只在**混排/异质块组合**里出现。要往下定位需做混排消融（同 5,000 行，分别去掉表格／代码块／引用／标题各一发）；按 Chief 令，归因主力交 Core，QA 只交读数。



前提：拿到 50k fixture（985,658 B，SHA-256 `fafcbe95…6918`）。获取方式：① 跑批后从容器 /tmp 拷贝（路径随读数区回填）；② 或按生成参数确定性复现（seed 20261117，`row-ladder-50k.mjs` `genRowDoc`，sha 自校验）。

操作 → 观察（每步照实记，**与容器形态不一致也照实记**）：

1. 双击 HEHYMD 0.8.1 打开该 md → 观察窗口是否白屏／闪退／长时间无响应；记录打开操作到「可判断结果」的体感秒数。
2. 若窗口活着：滚到中部、点一行键入几个字 → 观察是否卡死或退出。
3. 若退出/白屏：重开一次看是否复现（容器样本 2/2 必现，真机概率未验）。
4. 取证：任务管理器看 HEHYMD 进程组是否少了 renderer；主进程 `render-process-gone` 的 reason 原值归锋哥侧取（Electron 事件，容器测不到）；DevTools console 若可见，抄 `RangeError` 等报错**原值全文**。

分叉声明：容器 Chromium 腿 50k 档两连死（同型浏览器，非 Electron）；真机 Electron 未验——若真机不复现，差异本身就是证据（主进程装配/GPU/资源差异），照实入票。

## 补窿：47k 画像结构＋真·多段落＋围栏判别（2026-11-18 第二轮，Chief 令）

Chief 指出第一轮的窿：`ROW_SHAPE=para` 生成的是「无空行连续文本」＝1 块，**没测到真·多段落**；并要求先用 markdown-core 把 47k 画像的块结构解出来，再决定要不要做消融。本节按此顺序记。

装置身份（本轮全部读数）：HEAD `16b238b`／prod bundle mtime `2026-11-18T09:13:57.584Z`／device=server（`launchServer()`+`connect`）／`RED_RETRY=0`。我的两发 watchdog 90s（load1 9.38／9.11）；并入的并行腿为 watchdog 120s（load1 7.7–9.4）。块数一律为 markdown-core `parseDocument().blocks` 实解，不用空行切分。

### 1. 47k 画像块结构（`/tmp/qa-47kprof-5k.md`，sha `8036a9ae…281c`）

| 项 | 值 |
|---|---|
| 行／字节 | 5,000／75,762 |
| 总块数（含嵌套） | **2,032** |
| 顶层块数（depth=0） | **1,855** |
| 型别 | heading 356／paragraph 1,101／**code 210（全部 ```js）**／table 188／blockquote 177 |
| 嵌套 | blockquote 内嵌段落 177（depth=1） |

⇒ **47k 画像不是「一行一段、空行分隔」的 5,000 段落块**，它是混排（5 型俱全）。Chief 假设的「若它是 ~5,000 段落块，则段落最毒」在结构上不成立；它只有 1,101 个段落块，其中带语言代码块 210 个——正好落在下面第 3 条的致死带里。

### 2. 真·多段落发（补窿发；`ROW_SHAPE=paras`，新增）

fixture：5,000 段 × 每段一行、段间空行 ⇒ markdown-core 实解 **5,000 段落块**／323,891 B／9,999 物理行／sha `493adfc1…8c2c`。一发＋复测一发，串行。

| 跑 | ROW-VERDICT | loadMs | 两键类型延迟 | cdpNodes | JS heap | longtasks |
|---|---|---|---|---|---|---|
| 1 | **alive** | 191 | 33.4／24.9 ms | 239 | 19.1 MB | 0 |
| 2 | **alive** | 178 | 33.9／24.5 ms | 239 | 19.9 MB | 0 |

⇒ 段落型在 **5,000 段落块**量级不毒；「段落最毒」的假设被证伪，第一轮「para 只有 1 块」的窿补齐。

### 3. 真变量：带语言标记的代码块数（并行腿读数并入）

| fixture | 结构（markdown-core 实解） | `js` 围栏数 | 字节 | 结果 |
|---|---|---|---|---|
| F-fence-nolang | 1,000 code（无 lang） | 0 | 40,669 | **alive**（read-lat +3,369ms） |
| G-fence-js-500 | 500 code（```js） | 500 | 21,169 | **hang** |
| H-fence-js-750 | 750 code（```js） | 750 | 31,919 | **hang** |
| B-fence | 1,000 code（```js） | 1,000 | 42,669 | **hang** |
| cnt-200 | 200 js 围栏 | 200 | — | **alive**（loadMs 77，墙钟 4,383ms） |
| cnt-300 | 300 js 围栏 | 300 | — | **hang**（121,145ms） |
| cnt-400 | 400 js 围栏 | 400 | — | **hang**（121,120ms） |
| cliff-225／250／275 | 225／250／275 js 围栏 | 同 | — | **hang**（各 ~121.1s） |
| armA-200@5000 | 200 js 围栏 | 200 | — | **alive**（loadMs 149） |
| armA-300@5000 | 300 js 围栏 | 300 | — | **hang**（121,164ms） |
| C-table | 1,000 table 块 | 0 | 68,562 | **alive**（loadMs 409，cdpNodes 672） |
| E-head-quote | 2,500 heading＋2,500 quote（含嵌套共 **7,500 块**） | 0 | 110,279 | **alive**（loadMs 184，cdpNodes 7,742） |
| D-inline | 1 paragraph 块（5,000 行不空行） | 0 | 640,559 | **alive**（loadMs 2,234，两键延迟 2,089ms，longtask 7,026ms） |
| 47k 画像 | 1,855 顶层块混排 | 210 | 75,762 | **hang×2** |

混排族（`genRowDoc`，markdown-core 实解）的 js 围栏计数：

| 行 | 块 | js 围栏 | 结果 |
|---|---|---|---|
| 4,100 | 1,660 | 173 | alive |
| 4,550 | 1,828 | 188 | alive |
| 4,650 | 1,867 | 193 | alive |
| 4,775 | 1,909 | **203** | hang |
| 5,000 | 1,994 | **216** | hang×3 |
| 10,000 | 3,964 | 447 | died |

⇒ 活／死唯一单调变量是 **`js` 围栏数**：**200 活／203 死**（带落在 200–203 之间）。总块数被排除：E-head-quote 7,500 块活、C-table 1,000 块活、F 1,000 个无语言围栏活。单巨头代码块也不毒（`ROW_SHAPE=code` 5,000 行 1 块活）。这是读数，不是归因；归因方向与 Core 侧 `CodeLangMeasureCounters` 取证一致，归因仍交 Core。

### 4. 块数口径订正（空行切分近似 → markdown-core 实解）

上一节「型别分离」并入的块数（1,527／1,686／1,723／1,762／1,841）是 `split(/\n\s*\n/)` 的**空行切分近似**，不是块数实数——历史读数保留不改，以本节实数为准：4,100 行 **1,660**／4,550 **1,828**／4,650 **1,867**／4,775 **1,909**／5,000 **1,994**／10,000 **3,964**。47k 画像同口径：顶层 1,855、含嵌套 2,032。

### 5. 三问三答修正

1. **哪种块型最毒** → **修正：无单型毒**，段落型亦不毒（真·多段落 5,000 块活×2）。毒在「带语言代码块」这一量的累积，不在块型本身。
2. **块数阈值带** → **修正：块数不是阈值变量**（7,500 块活档存在）。阈值在 `js` 围栏数：**200 活／203 死**。
3. **有没有短命型** → **不变：无**。最低量级（1 块／5,000 行／170–320 KB）无提前死；para 首发那条是外部 kill，已作废。

### 6. 跨会话共窗事故（本轮新增，纪律证据）

本轮并行有 4 条 QA 会话（`qa-manyunit`／`qa-fencedisc`／`qa-countcurve`／`qa-cliff`／`qa-edge`）同抢 4201。其中 `qa-fencedisc` 与 `qa-cliff` 的收尾用「快照基线后新出现的 PID 全杀」（`killdiff`）——**把我正在等锁的驱动进程 SIGKILL 了两次**（一次在 paras 前、一次在消融前）。这不是文档死亡，也不是装置问题，是**共窗收尾越界**：只杀自己进程树的纪律再次被违反，且比扫 cmdline 更隐蔽（按 PID 差集杀，连别人的 shell 都中）。已报 Chief；我的读数因此重试过，重试成功的每一发都记录了 load1 与锁身份。

## 读数区（2026-11-18 回填：探针表全量机读）

Chief 令要的是「**哪档、怎么死、有没有产出读数**」，本表按此三列出。全部读数取自同一身份：

- 树 HEAD `16b238b`；prod bundle 构建自 `6ea86bd`（mtime `2026-11-18T09:13:57.584Z`，本轮未重建）；chromium 158.0.8127.18；viewport 1440×900 dpr 1.25
- 端口 4201／4202，每批前后用 `node tests/e2e/server-identity.mjs port <n>` 验空（`[identity] PORT 4201 EMPTY`）
- 「挂死」口径统一：`loadMarkdown` 永不返回 → watchdog 120s → SIGKILL 兜底 → `status:"hang"`；`last` 定格在 `loadDoc +350~380ms`
- 两套画像是**两份文档**：本表 `genRowDoc` 画像 seed 20261117、句长 3+rnd*5；`baseline-0.8.1.mjs` 的 47k 是 seed 20261116、句长 2+rnd*3

### A. 行数轴（`genRowDoc` 5k 画像，块对齐前缀杀）

| 档 | 行数 | 字节 | 围栏块数（机数） | 判定 | 读数 |
|---|---|---|---|---|---|
| t4550 | 4,550 | 90,932 | — | 活 | read-lat 3,483ms |
| t4650 | 4,650 | 92,792 | 193 | 活 | read-lat 3,497ms |
| t4775 | 4,775 | 95,196 | 203 | **挂死** | watchdog 120s；`loadDoc +350ms` |
| t5000 | 5,000 | 99,611 | 216 | **挂死** | 4 发全挂（`ROW-RED status:hang`） |
| 47k 画像等行数 | 5,000 | 75,762 | 210 | **挂死** | `loadDoc +353ms` |

⇒ 行数 4,650 活／4,775 死，但**行数不是主轴**（见 F、I）。

### B. 型别分离（固定 5,000 行，单型一个巨块）

| 档 | 形状 | 字节 | sha | 判定 | 读数 |
|---|---|---|---|---|---|
| code1blk | 1 个 code 块含 4,998 行 | 227,703 | `aa4ac03a…8e56` | 活 | read-lat 3,236ms |
| quote1blk | 1 个引用巨块 | 173,892 | `57f45b53…5aef` | 活 | read-lat 3,351ms |
| table1blk | 1 张表 4,998 行 | 172,749 | `c6b3dda6…4bc7` | 活 | read-lat 3,335ms |
| heading5000blk | 5,000 个标题块 | 178,892 | `85cd4226…1ea4` | 活 | read-lat 3,463ms |
| para1blk | 1 个段落巨块 | 318,892 | `0f0f5dbe…58e0` | 活 | loadMs 121／124（首发 `error / Browser closed` 已按 Chief 作废条款撤回，补跑两次均活） |

⇒ **单型巨块全活**，非「大块」问题。

### C. 同型多小块（固定 5,000 行，串行一发一型）

| 档 | 构造 | 字节 | 判定 | 读数 |
|---|---|---|---|---|
| B-fence | 1,000 个 ```` ```js ```` 块 | 42,669 | **挂死** | `loadDoc +362ms` |
| C-table | 1,000 张表 | 68,562 | 活 | read-lat 3,707ms |
| D-inline | 行内码＋链接＋强调＋裸 URL | 640,559 | 活 | read-lat **10,836ms**（慢但活） |
| E-head-quote | 2,500 标题＋2,500 引用 | 110,279 | 活 | read-lat 3,583ms |

⇒ **42KB 死、640KB 活**：体积与行数双双出局。

### D. 围栏判别（有无 lang）

| 档 | 构造 | 行数 | 字节 | 判定 | 读数 |
|---|---|---|---|---|---|
| F-fence-nolang | 1,000 个**无 lang** 围栏 | 5,000 | 40,669 | 活 | read-lat 3,369ms |
| G-fence-js-500 | 500 个 ```` ```js ```` | 2,500 | 21,169 | **挂死** | `loadDoc +384ms` |
| H-fence-js-750 | 750 个 ```` ```js ```` | 3,750 | 31,919 | **挂死** | `loadDoc +357ms` |

⇒ 死因在**带 lang 的通道**（徽标），不在围栏解析本身。

### E. 数量曲线（纯围栏档，每块 5 行）

| 块数 | 行数 | 字节 | 墙钟 | 判定 | 读数 |
|---|---|---|---|---|---|
| 200 | 1,000 | 8,269 | 4,383ms | 活 | `loadMs` 77 |
| 300 | 1,500 | 12,569 | 121,145ms | **挂死** | 无 row 读数（watchdog 末端 kill） |
| 400 | 2,000 | 16,869 | 121,120ms | **挂死** | 同上 |

### F. 臂 A：固定 5,000 行、变块数（段落填充，排除行数轴）

| 档 | 块数 | 行数 | 字节 | 判定 | 读数 |
|---|---|---|---|---|---|
| armA-200 | 200 | 5,000 | 167,159 | 活 | `loadMs` 149 |
| armA-300 | 300 | 5,000 | 151,459 | **挂死** | `loadDoc +361ms` |

⇒ **行数固定 5,000 时，200 活／300 死** ⇒ 主轴＝带 lang 围栏块数，行数被排除。

### G. 悬崖边界

| 块数 | 行数 | 字节 | 判定 | 读数 |
|---|---|---|---|---|
| 200 | 1,000 | 8,269 | 活 | `loadMs` 77 |
| 210 | 1,050 | 8,699 | **挂死** | `loadDoc +373ms` |
| 215 | 1,075 | 8,914 | **挂死** | `loadDoc +363ms` |
| 220 | 1,100 | 9,129 | **挂死** | `loadDoc +364ms` |
| 225／250／275 | — | 9,344／10,419／11,494 | 全**挂死** | 各 `loadDoc +36xms` |

⇒ 悬崖区间 **(200, 210]**。

### H. 消融（5,000 行混合档，逐型摘除）

| 档 | 摘除 | 物理行／块 | `js` 围栏 | 字节 | sha | 判定 | 读数 |
|---|---|---|---|---|---|---|---|
| 5k-nocode | 摘 code 块 | 5,000／**1,995** | **0** | 110,437 | `66e3a380…51e4` | **活** | `loadMs` 299 |
| 5k-notable | 摘表格 | 5,001／2,485 | 257 | 100,020 | `9c8ccff1…7011` | **挂死** | watchdog 120s |
| 5k-noquote | 摘引用 | 5,003／**1,854** | 214 | 94,841 | `659d21aa…a55a` | **挂死** | watchdog 120s |
| 5k-noheading | 摘标题 | 5,003／**1,612** | 489 | 90,800 | `0a7ede58…af2f` | **挂死** | watchdog 120s；`loadDoc +368ms` |

⇒ code 块是**必要项**；表格、引用、标题摘了照样死。判别力两条：①去 code 后 **1,995 块**（比原档 1,994 还多 1 块）仍活 ⇒ 块数解释出局；②去 heading 后 **1,612 块**已低于旧「1,723 块活档」仍挂（489 个 js 围栏）⇒ 块数阈值再被反证。块数与围栏数为 markdown-core 实解（口径见文前「补窿」第 4 条）；消融档同 seed、缺型后 RNG 流分叉，物理行 5,000–5,003，四发之间只比「少了哪种型」。消融四发已全回（heading 腿由另一路会话补跑，读数如上）。

### I. 实体大档（对照）

| 档 | 行数 | 字节 | 判定 | 读数 |
|---|---|---|---|---|
| big.md 578k | 10,000 | 578,894 | 活 | navMs 324／`loadMs` 187／heap 20.2MB／typing p50 93.1、p95 98、max 98／longTasks 8（ltMax 104） |

**硬 caveat**：`big.md` 机数为围栏 0／表格 0／引用 0／标题 0／行内码 0／链接 0／强调 0——100% 纯段落。此档只撑得起「纯文本 1 万行不退化」，**撑不起「大档不退化」**，富 markdown 大档转 M1-88 修复后复测。

### 必死／偶死判定

- **必死**：挂死档在 watchdog 120s 内 `loadMarkdown` 零返回；同块数的**两份不同构造**都挂（210 块：纯围栏档 `qa-edge-210` 与 47k 画像 5k 版各挂一次）⇒ 判必死，不是抖动。
- **偶死**：目前仅 `para1blk` 首发一条（`error / Browser closed`，同窗误杀他人 chromium 所致），已按 Chief 读数作废条款撤回并补跑。
- 每发挂死均做 `/proc` 线程级采样：renderer 主线程 99%、browser／gpu／utility 全 0、Compositor 0%——死在装载段主线程同步循环，不是滚动腿、不是主进程。

### 装载窗 CDP 剖面（2026-11-18 第一轮：两发，一活一空）

装置 `/tmp/qa-loadprof.mjs`（自起 4202 静态服务 + chromium 158，Profiler 100µs，`PROF_SECS=10`，罩一次 `loadMarkdown`，不罩键循环）。驱动 `/tmp/qa-prof-driver.sh`：锁内串行、按 pid 集合清场、跑后 4201/4202 双验空。

| 发 | 档 | 结果 | 产物 |
|---|---|---|---|
| edge210-dead | 210 个 ```` ```js ````（8,699 B／1,050 行，机数 codeBlocks=210） | **作废**：`timeout 150s` 杀，EXIT=124 | 无 |
| cnt200-alive | 200 个 ```` ```js ````（8,269 B／1,000 行，机数 codeBlocks=200） | 拿到 | `/tmp/qa-loadprof-cnt200-alive.json`（2,676 B，63,425 样本） |

**死档作废机理（装置缺陷，非产品读数）**：`Profiler.stop` 需要 renderer 回应，而 renderer 主线程被同步循环钉住 ⇒ stop 永不返回 ⇒ 脚本到不了落盘那一步。**挂死档不能靠同一进程内 stop 取栈**，下一轮要改成「采样后由 browser 侧强杀 + 提前增量落盘」。

**活档读数（只作对照，不能替代死档）**：`wall=10,041ms`，其中 **98.0% 是 idle**（有效忙时约 200ms）；自时间 top：`eq@dist-DHvtqTLR.js:4258` 8.3ms、`buildBlockDecorations@index-B8MnmbEf.js:51779` 2.4ms、`FencedCode:45244` 1.4ms、`highlightRange@dist:13616` 1.4ms、`assembleBlockDecorations:52095` 1.4ms、`buildDecorationsCached:52858` 1.3ms。
⇒ 活档 200 的量级里**装配通道（build/assembleBlockDecorations、FencedCode、highlightRange）在跑，`coordsAtPos`／`position` 未进 top12**。这只说明「200 档量测不是热点」，**不能反推 203+ 死档走哪条通道**（活档负载低，量测段本就被装配淹没）。

**装置侧另两条 caveat**：① `loadDone=false`（活档 10s 后 promise 仍未 settle，疑静态服务对动态 chunk 回落 index.html 致 import 挂起）；② 首次试跑漏 `setup-container.sh`，chrome-headless-shell 缺 `libglib-2.0.so.0` 起不来，两发当场作废、已重跑——以后剖面腿固定先 `eval "$(bash tests/e2e/setup-container.sh)"` 并核 `ldd … | grep -c "not found"` 为 0。

### 待补（Chief 18:47 停火令后暂挂，不再占窗）

- **死档剖面（唯一缺的一块）**：需改装置为先增量落盘、再由 browser 侧强杀（renderer 钉住时 `Profiler.stop` 收不回）
- 205 块（(200, 210] 内最后一个点）——可选，非定性必需
- 红档现场三曲线（heap／DOM／longtask）与 `kindCounts` 原值全文：挂死档在 watchdog 前无产出
- 五候选逐一结论（实锤／排除／存疑）：待死档剖面落点后回填

## 修复后复测 · 第一轮（M1-98 cap 2048，2026-11-18）

**取证身份三行**：HEAD `df8f2e4`（`MAX_CACHED_BLOCKS` 200→2048＋整表 `clear()` 换单条 FIFO 淘汰）；prod bundle `apps/desktop/out/renderer/assets/index-CNf3cjMt.js`（mtime 2026-11-18 11:07:08 UTC、2,955,566 B，包内可直接读到 `var MAX_CACHED_BLOCKS = 2048` 与单条 FIFO 淘汰代码，旧名 `index-B8MnmbEf.js` 已被替换）；跑批期间该 bundle 未变，每发前后 `server-identity.mjs port 4201` 均 `EMPTY`，锁 `RELEASE=0`。

**装置**：`/tmp/qa-retest-fix.sh`（200／201／210／300 四发串行 + 50k 档，`ROW_WATCHDOG_MS=120000`、`ROW_HANG_SAMPLE_MS=10000`、`ROW_IDLE_CPU_MS=3000`、`ROW_RETRY=2`）＋ `/tmp/qa-fix-40k-idle30.log`（40k 档 30s 静置窗单发）；`setup-container.sh` 与 `PLAYWRIGHT_BROWSERS_PATH` 按规矩显式，锁内串行、按 pid 集合清场。

| 档 | 带 lang 块 | 修前 | 修后 | `loadMs` | 静置窗 `rendererPct` |
|---|---|---|---|---|---|
| `qa-cnt-200`（8,269 B／1,000 行） | 200 | 活 `loadMs 77` | **活** | 77 | **3%**（3s 窗） |
| `qa-cnt-201`（8,312 B／1,005 行） | 201 | 三发全挂 | **活** | 75 | **3%**（3s 窗） |
| `qa-cnt-210`（8,699 B／1,050 行） | 210 | 挂死 | **活** | 79 | **3%**（3s 窗） |
| `qa-cnt-300`（12,569 B／1,500 行） | 300 | 挂死 | **活** | 120 | **7%**（3s 窗） |
| 40k 档（786,070 B／40,001 行） | 1,829 | 挂死 | **活** | 1,465 | 118%（3s 窗）→ **13%**（30s 窗） |
| 50k 档（985,658 B／50,000 行） | **2,255** | 挂死 | **三发全挂** | — | hang |

- **201 一轮收敛的浏览器腿旁证**：静置窗 **3%**（修前同窗 98%），与 jsdom 腿「第二轮零 miss、不再触发 `notifyBatched`」正判据同向。
- **边界从 200 移到 2048 是机读证明，不是巧合**：40k 档 **1,829 块（界内）活**、50k 档 **2,255 块（界外）死**，即边界落在 (1829, 2255] 且正好卡在 2048。块数为硬数，生成器复刻 sha 与探针 50k 档 `fafcbe95…` 逐位一致：10k→447、20k→907、30k→1,379、40k→1,829、50k→**2,255**。
- **50k 死＝`>cap` 同型不收敛轮转原样复现，不是第二死因**：hang 窗 `ROW-HANG-SAMPLE` 三发一致，renderer 主线程 9,830／10,002 ms ＝ **98.3%**，`gpu-process` 50 ms、`utility` 0——与修前同一签名（renderer 主线程吃满）。按 Core 预警记「边界复现」，不按「修复失败／重启归因」记。
- **3s 窗对大档不可单独用作收敛判据**：40k 档 1,829 块的装载收尾工作会整体落进 3s 窗，把占比抬到 118%；30s 窗同档 13%（3s 窗内约 3.5 核秒、其余 27s 约 0.36 核秒）⇒ 收敛，但尾巴约 3.5 核秒。本文件自此后对 ≥1,000 块档一律用 **≥30s 静置窗**。
- **40k 档 typing 副作用读数**：`typeLatencyMs` 225.2／160.6、longtask 4 条（max 219 ms）——发生在装载收尾 CPU 争用期，是否每键成本未分离。Chief 2026-11-18 裁：净改善非回归（修前该档挂死）、不入本批，立票待「静置收敛后再打字」补测。

**裁定与后续（Chief 2026-11-18 群令）**：走「cap 2048→4096」路线（单包内、不动接口、不触 ADR；50k 档 2,255 块可被 4096 装下、一轮收敛）。**这是本批最后一次抬 cap**，交付说明须如实写「边界从 200 提到 4096、机理未根治，>4096 块仍同型不收敛」，不许写成已根治；治轮转本身（通知语义）由后续票承接。第二轮读数（50k 三发 30s 窗 + 200／300 回归）在下一节补。

## 第二轮读数：cap 4096（2026-11-18 11:20 窗口，Chief 二段裁后）

**取证身份三行**：HEAD `0bce78b`（实现笔 `c4aa65f`：`MAX_CACHED_BLOCKS` 2048→**4096**，注释同步订正「慢速轮转」措辞＋照录交付红线）；prod bundle `apps/desktop/out/renderer/assets/index-C-2ZfFGE.js`（mtime `2026-11-18 11:20:34 UTC`、**2,955,912 B**，包内可直接读到 `MAX_CACHED_BLOCKS = 4096` 与单条 FIFO 淘汰 `cache.keys().next().value`；旧名 `index-CNf3cjMt.js` 已被替换）；跑批期间 bundle 未变（跑前列与跑后复核 mtime／字节全同），两次开窗前与每次跑后 `server-identity.mjs port 4201` 均 `EMPTY`，锁 `RELEASE=0`。

**装置**：`/tmp/qa-retest-4096.sh`（200／300 各一发，3s 静置窗＝与第一轮同口径可比；50k 档 `ROW_IDLE_CPU_MS=30000`）＋ `/tmp/qa-50k-extra.sh`（50k 补两发 30s 窗凑满三发，另加一发 60s 窗作归因，**不作判据**）；`ROW_WATCHDOG_MS=120000`、`ROW_HANG_SAMPLE_MS=10000`、`ROW_RETRY=2`；`setup-container.sh` 与 `PLAYWRIGHT_BROWSERS_PATH` 按规矩显式，锁内串行、按 pid 集合清场后验端口空。

| 档 | 带 lang 块 | cap 2048 时（第一轮） | cap 4096 时（本轮） | `loadMs` | 静置窗 `rendererPct` |
|---|---|---|---|---|---|
| `qa-cnt-200`（8,269 B／1,000 行） | 200 | 活，77／3% | **活** | 93 | **4%**（3s 窗） |
| `qa-cnt-300`（12,569 B／1,500 行） | 300 | 活，120／7% | **活** | 90 | **4%**（3s 窗） |
| 50k 档（985,658 B／50,000 行） | **2,255** | **三发全挂**（hang 窗 98.3%） | **三发全活** | 1,870／1,851／1,834 | **16%／16%／16%**（30s 窗） |

- **判据①「50k 全活」：过**。三发各自 `ROW-VERDICT pass:true`、`statuses:["alive"]`（探针只在红档重跑，首发即活故每发只跑一次、三发由三次独立开窗凑成），`firstRedRung:null`；watchdog 120s 全程未触。
- **判据②「30s 静置窗个位数」：未达**。三发一致 **16%**（`windowMs 30002／30004／30004`，`busyThreads` 15／16／17）＝ 约 **4.8 核秒**／30s。
- **归因加测（60s 窗单发，不改判据口径）**：同档 **9%**（60,003 ms）＝ 约 **5.4 核秒**。前后相减 ⇒ **后 30s 只烧约 0.6 核秒（≈2%）**，即 16% 是装载收尾尾巴整体落进第一个 30s 窗，**不是常驻自旋**；稳态约 2%，与 40k 档（3s 窗 118%→30s 窗 13%，尾巴约 3.5 核秒）同一形态、只是 50k 的尾巴更长（约 5 核秒）。
- **200／300 未回退**：两档仍活，静置 4%／4%（第一轮 3%／7%），`loadMs` 93／90（第一轮 77／120），同量级波动；抬 cap 没有打翻已活档。
- **50k typing 读数（挂 M1-100，不入本批判定）**：`typeLatencyMs` 267.9／198.2、longtask 7 条（max 260 ms）；60s 窗同发 287.6／206.7、max 279 ms——同在装载收尾争用期取数，是否每键成本未分离，按 Chief 裁留 0.10.0 出包后「静置收敛后再打字」补测。
- **本档仍未治**：cap 抬到 4096 只是把边界推过 2,255 块，>4096 块仍同型不收敛轮转（治轮转本身＝通知语义，M1-99）。

### 判据② 起点门控补测（Chief 2026-11-18 令：先把「30s 窗从哪一刻起算」钉死）

**令的原文要点**：① 16% 照实记「判据②未达」，不写成达标、也不拿 60s 窗的 9% 顶替；② 补一发实证——50k 装载后等到 renderer CPU 首次回落到个位数（最长等 120s），**从那一刻起**再采 30s 窗，同时记「装载返回到首次个位数用了多少秒」与期间衰减曲线；落在个位数即尾巴解释成立、判据②按修正定义算过，仍持平 16% 上下则是常驻路径必须查到底。

**装置补丁（我的写区，`tests/perf/row-ladder-50k.mjs`）**：新增门控旋钮 `ROW_IDLE_GATE_MS`（>0 启用）＋ `ROW_IDLE_GATE_POLL_MS`（默认 3s）——装载返回到不立刻起算，先按轮询窗读 renderer CPU，**首次 <10%（个位数）**的那一刻起再采 `ROW_IDLE_CPU_MS` 窗；同时输出 `tToFirstSingleMs` 与 `decayCurve`。等超时仍不达标则照最后状态采样、带 `gatedHit:false` 如实记。

**取证身份**：HEAD `f6b246c`（探针补丁在树上、本轮读数后随读数一并入库）；prod bundle 仍 `index-C-2ZfFGE.js`（mtime `2026-11-18 11:20:34 UTC`、2,955,912 B，探针日志自证 `prod bundle mtime=2026-11-18T11:20:43.327Z`）；跑前跑后 4201 均 `EMPTY`，`RELEASE=0`。参数 `ROW_RUNGS=50000`、`ROW_RETRY=0`（单发）、`ROW_WATCHDOG_MS=300000`、`ROW_HANG_SAMPLE_MS=10000`、`ROW_IDLE_CPU_MS=30000`、`ROW_IDLE_GATE_MS=120000`、`ROW_IDLE_GATE_POLL_MS=3000`。

| 读数 | 值 |
|---|---|
| 装载 `loadMs` | 1,818 |
| 装载返回到首次个位数 `tToFirstSingleMs` | **6,009 ms**（门控 `gatedHit:true`） |
| 衰减曲线 `decayCurve` | 0–3.0s：**144%**；3.0–6.0s：**1%** |
| 自首次个位数起 30s 窗 | **3%**（`windowMs 30,008`、`busyThreads` 15） |

- **尾巴解释成立，判据②按修正定义过**：装载返回到首次个位数只用了 **6.0 s**，此后自该点起 30s 窗 **3%**＝个位数，`gatedHit:true` 未触 120s 超时上限；无持平 16% 的常驻路径。
- **两条读数的算术互相印证**：门控首窗 144%×3.0s ≈ **4.3 核秒**，加其后稳态 ≈0.3 核秒 ⇒ 30s 内约 4.6 核秒 ≈ **15%**，与「装载即起算」口径实测的 **16%** 一致；也解释了 60s 窗的 9%（≈5.4 核秒，含当发额外尾巴）。即 16% 全部来自高亮回填收尾，不是轮转残党。
- **与 Core 的判别式吻合**：jsdom 腿 N=2255 第二轮零 miss（轮转已止）＋浏览器腿尾巴 6s 衰减到个位数，两条腿同向。Core 提的 `CodeLangMeasureCounters` 接生产装配按 Chief 令**不启用**。

## 0.10.0 交付批第②段读数（2026-11-18 北京 20:13–20:22，Chief 四段串行令②）

**取证身份三行**：HEAD 起跑 `32e6559`；跑中 Architect 落 `08350d1`（`docs/guides/portable-guide.md` 换代笔，产品码零改动，578k 腿日志自读到的 head 即此值），**dist 全程未变**——`apps/desktop/out/renderer/assets/index-C-2ZfFGE.js`（mtime `2026-11-18 11:20:34 UTC`／装置读 `11:20:43.327Z`、**2,955,912 B**），跑前 `DIST:` 与跑后 `DIST_NOW:` 两行逐字一致；`server-identity.mjs port 4211` 跑前／两腿后／跑后均 `EMPTY`（`PRE4211=0`、`MID4211=0`×2、`POST4211=0`）；锁 `RELEASE=0`。

**装置**：`/tmp/qa-seg2-frames.sh`——两条腿**同一窗口串行**、同一把尺（`A89_REPEATS=3 A89_ROUNDS=3 A89_KEYS=23 A89_GAP=1200`，每格 60 samples＝20 valid×3 rounds；`setup-container.sh`＋`PLAYWRIGHT_BROWSERS_PATH` 显式，锁内跑、按 pid 集合清场）。新增输入腿 `A89_INPUT=compose`（组合输入）落在 `tests/perf/m1-89-attribution.mjs`：CDP `Input.imeSetComposition` 造组合更新＋`Input.insertText` 提交汉字，`compositionupdate` 与 `keydown` 共用同一「事件→下一帧」口径；实测一次按键 IME 触发两次 `compositionupdate`，加「起算闸门」后 8 键→8 样本、每键 doc +1（装置自证 `p50 13.8／p95 17.1ms`）。默认 `keys` 腿代码路径未改，与 baseline 同源可比。

### (a) 47k 打字帧门线：中文输入法组合输入腿 ×3 格（判据 p50≤30ms、p95≤45ms）

fixture 机读 `bytes=46808 lines=3085`、sha256 `f55cf43797ff9927b36f17be638f355295c255dc2f6a814080909637759988d2`（生成器同源 M1-56）；实体带 lang 围栏块 **133 枚**（本文件即「210 枚徽标」画像的原型，二者不同源，勿混）；`loadMarkdown 204ms`；loadavg 5.7–6.0（非干净窗口，按门线规则不利负载下达标即达标）。

| 格 | samples | p50 | p95 | max | longtasks |
|---|---|---|---|---|---|
| 47k#1 | 60 | 14.4 ms | 26.3 ms | 35.8 ms | 0（ltmax 0） |
| 47k#2 | 60 | 13.3 ms | 27.4 ms | 29.7 ms | 0（ltmax 0） |
| 47k#3 | 60 | 12.7 ms | 26.0 ms | 30.5 ms | 0（ltmax 0） |

- **p50 三格 12.7／13.3／14.4，中位 13.3、极差 1.7ms；p95 三格 26.0／26.3／27.4，中位 26.3、极差 1.4ms。**
- **判定：过**（中位口径）——p50 13.3 ≤ 30、p95 26.3 ≤ 45，余量分别 55.7%／41.6%；三格全部 longtask 0，无单帧卡顿。
- 口径说明：中文组合输入腿是 Chief 验收硬要求（用户真实输入法路径），与 ASCII 键腿不可互相顶替；本腿每键一次组合更新＋一次提交，样本一一对应。

### (b) 578k 万行档不退化对照 ×3 格（对照 M1-56 锚：typing p50 92.4／p95 115.6ms，构建 `8e8c80a`）

fixture `release/fixtures-0.6.0/hehymd-w6/big.md`：`bytes=578894 lines=10001`、sha256 `6c2bd9dfb2e52fa1ea060fd8fcca30b081b4e89e94d0ba43b2efabd120247834`；按规约 `BASE_BIG_MD` 指主树盘读、不拷贝。loadavg 6.6–8.7（高负载窗口，偏不利）。

| 格 | samples | p50 | p95 | max | longtasks |
|---|---|---|---|---|---|
| 578k#1 | 60 | 89.6 ms | 99.3 ms | 104.0 ms | 71（ltmax 105ms） |
| 578k#2 | 60 | 88.4 ms | 102.2 ms | 116.2 ms | 69（ltmax 115ms） |
| 578k#3 | 60 | 88.3 ms | 102.4 ms | 120.2 ms | 74（ltmax 119ms） |

- **p50 三格 88.3／88.4／89.6，中位 88.4、极差 1.3ms；p95 三格 99.3／102.2／102.4，中位 102.2、极差 3.1ms。**
- **判定：不退化**——p50 88.4 vs 锚 92.4 ＝ **−4.0ms**（更好）；p95 102.2 vs 锚 115.6 ＝ **−13.4ms**（更好）。同窗口三格极差 ≤3.1ms，读数稳定。
- **同时复证 M1-89 :82/:85 的闭合结论**（该两项已于 2026-11-18 按 Chief 令在出货构建等价产品码上闭合，读数 p50 93.1／p95 98.0）：本发在 0.10.0 出货 bundle 上再取一对，两条读数同向、均不坏于锚。cursor 腿本窗未取，按 :85 同一措辞如实记、不冒充（M1-56 锚 7.4ms 在案）。
- 边界照旧：`big.md` 100% 纯段落，只撑「纯文本万行不退化」，富 markdown 大档不在此对照内（富块档见 (a) 47k 与 M1-88 五档表）。

### (c)(d) 50k 三发与 200／300 回归：同 bundle 复用，不重跑

Chief ①③裁（2026-11-18 20:08 前后）已落定：50k 三发全活（`f6b246c`，`loadMs` 1,870／1,851／1,834，判据①过）＋ 200／300 未回退（`loadMs` 93／90、静置 4%／4%）＋ 门控补测（`db5b1d9`，判据②按修正定义过：6.0s 到首次个位数、其后 30s 窗 3%）。三项读数**全部产自本 bundle**（`index-C-2ZfFGE.js`，mtime `11:20:34`），与本发 (a)(b) 同身份，按令直接留档、不重跑。
