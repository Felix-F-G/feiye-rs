# tests/perf 移交清单（QA → Runner，2026-11-19）

Chief 2026-11-19 分工令（锋哥拍板扩容）：`tests/perf/**` 写区与跑批执行移交 **Runner**，QA 收窄为验收判据、手册、`tests/manual/**`、`tests/e2e/**` 与判定口径/存证规范。本文件是移交清单，给 Runner 起步用；**自本文件入库起 QA 不再改 `tests/perf/**`**（判据文本仍由 QA 在票面/手册定，见 `docs/parity/test-strategy.md` §5.3 读数接口）。

## 0. 起步须知（比逐个文件更先看）

- **跑批环境三件套**（缺一出假红）：`eval "$(bash tests/e2e/setup-container.sh 2>/dev/null)"` 必须与跑批**同 shell**；`export PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/ms-playwright"`；输出**禁接管道**，落日志文件后单独取 `EXIT=`。
- **性能跑批三通道新规（Lead 2026-11-19）**：独立端口 ＋ 独立 worktree ＋ 独立进程树所有权；只杀自己通道；**严禁按进程名/PID 差集全盘杀**；被别的通道误杀即作废重跑。现有探针里有几处**固定端口**与**按名杀链**（下表中标 ⚠），移交后的第一批活应是把端口参数化、杀链改成进程树作用域（Host 设施在途）。
- **身份必须报**：任何读数带构建身份（HEAD／bundle sha／fixture sha／端口）。README/票尾引用读数时，构建口径不可省。
- **两种跑法别混**：`pnpm test`（根 vitest）**会收** `tests/perf/**/*.test.ts`（只跑结构断言，计时在 `PERF=1`）；`pnpm test:perf`（`tests/vitest.perf.config.ts`）只收 perf 单测，供单独观察。探针 `.mjs` 一律 `node` 直跑，**不进** `pnpm e2e` / vitest 计数。
- **命名/输出约定**：每个探针收尾打一条机读行 `TAG {json}`（现有 TAG：`PERF-BASELINE-0.8.1` / `M1-56-RESULT` / `M1-89-RESULT` / `M1-89-PHASE-RESULT` / `ROW-VERDICT` / `LADDER-VERDICT` / `SUMMARY` / `PROD-ALL`），退出码与判据分离（EXIT 只表示装置是否跑完/断言是否成立，过线看 readout 的 judge）。

## 1. 探针 driver（node 直跑）

| 文件 | 干什么 | 判据式（票面口径） | 装置坑 |
|---|---|---|---|
| `baseline-0.8.1.mjs` | 0.8.1 性能与体量基线 driver：打开/滚动/输入三类读数（日常档 47k、万行档、5 万行档）＋M3 内存三态、M5 冷启动 | 日常档 typing p50≤33 / p95≤50、cursor p50≤16 / p95≤33；万行/5 万行档只做**不退化对照**、无绝对线 | ⚠ 默认端口 4199（`BASE_PORT` 可覆盖）；三档扫描由 `BASE_SCALES` 控；大档要读 cgroup 才能分离容器上限 |
| `ladder-big-md.mjs` | 578k 崩溃定性阶梯：47k→200k→400k→578k 逐档打开+PageDown，记 navMs/loadMs/heap/rss 与崩溃阈值 | `crash === null` 即阶梯全过（过 → 产品面 vs 容器上限分清） | ⚠ `PORT_PROD = 4199` **写死且无 env 覆盖**（`ladder-big-md.mjs:37`），与 `baseline-0.8.1` 默认、`prod-latency` 三处同号（Runner 2026-11-19 核出，本清单初版只记了两处）；每档后读 cgroup `memory.current/peak/events`；dmesg 容器不可读；`BASE_BIG_MD` 指大档路径 |
| `row-ladder-50k.mjs` | M1-88 五万行 renderer 死亡行数阶梯：10k→50k 五档嵌套前缀，看门狗硬杀 | `ROW-VERDICT.pass`（全档复活＝通过；必死/偶死见 verdict 字段） | 旋钮最多（`ROW_LINES/ROW_RUNGS/ROW_SHAPE/ROW_ABLATE/ROW_WATCHDOG_MS/ROW_IDLE_GATE_MS…`）；50k 档 sha 硬校验 `fafcbe95…`；死档会真杀 renderer，跑前先取通道锁 |
| `m1-56-input-latency.mjs` | M1-56 万行输入延迟 12 格：真页腿(a)＋三变体腿(b/c/a-dev)，打字帧/光标帧分开 | 报告型：逐格 p50/p95/max（对照 0.6.2 基线 12 格） | ⚠ 固定双端口 4197（真页）/4198（变体 dev）；变体腿经 `tests/perf/m1-56/` harness；改采样协议要与 `baseline-0.8.1.mjs` 两边同步 |
| `m1-89-attribution.mjs` | M1-89 归因：帧预算分解＋候选①②③验证（只跑 typing 腿，可 dump 原始样本） | 报告型；`A89_INPUT=compose` 腿按日常档门线（p50≤33/p95≤50） | ⚠ 端口默认 **4211**（`A89_PORT`），Runner 2026-11-19 报其落在 Host 划的 4200–4213 保留段——参数化时一并避开，段位以 Host 口径为准；47k 生成器 seed 20261116 与 big.md **双 sha 硬校验**，对不上即拦；`A89_RAW` 样本体积大，落 /tmp |
| `m1-89-phase-profile.mjs` | M1-89 C 案逐相分解：CDP Profiler 100µs 采样罩键循环，三变体消融 | 报告型：每桶毫秒＝代码路径证据，延迟 p50 只作旁证 | 复用 `tests/perf/m1-56/` harness（dev 直服源码，函数名不被压缩）；依赖 `PLAYWRIGHT_BROWSERS_PATH`；⚠ 端口 `A89_PORT` 默认 4198 与 m1-56 变体腿同号 |
| `m1-89-bucket-agg.mjs` | 上一条的离线聚合器：cpuprofile samples+timeDeltas → 按键窗口 → 函数自时间分桶 | 无判据（分析工具）；输入 raw 显式点名 | 「keys>0」是**采样命中**的键数（100µs 粒度），不是调用次数；缺锚的旧 raw 显式拒绝 |
| `prod-latency.mjs` | M0-36 红线③ **prod 判线尺**：静态服务 `apps/desktop/out/renderer`，`?e2e=1` 桥，测打开/文末敲键 | 判线只看 prod（如 M0-36 首帧 ≤100ms）；与 field 尺同 fixture（10,000 行/2,500 标题） | ⚠ 端口写死 **4199**（与 baseline 默认同号）、**必须先 `pnpm build`**；报数必须带 provenance（out/renderer 是哪个 HEAD 构建的） |
| `lang-badge-overflow.mjs` | M1-101 徽标盒边界：徽标右缘 vs 滚动条左界/内容右界；`BADGE_TARGET=shipped`＝0.10.0 出货 bundle（三 hash 钉），`fixed`＝当前源码 dev 腿（`FIX_MARKER` 身份断言） | 修前：重叠＝`badgeRight−(scroller.left+clientWidth)`；修后：`|（scrollerRect.right−sbWidth）−badgeRight−10| ≤ 1` 且滚动条带落点不得命中徽标 | **最大坑**：Playwright 无头默认 `--hide-scrollbars`，滚动条宽 0、只会量到 −10px「看着没溢」，必须 `BADGE_KEEP_SCROLLBARS=1`（经典滚动条腿）；DPR 1.25 下是亚像素值；`--disable-features=OverlayScrollbar` 无效（试过） |

## 2. 单测型性能尺（进 vitest）

| 文件 | 干什么 | 判据式 | 坑 |
|---|---|---|---|
| `decorations.perf.test.ts` | `buildDecorations` 单帧耗时（1 万行/2,500 标题） | 单帧 ≤16ms（`PERF=1` 才计时） | 默认只跑结构断言；计时结果不作 CI 门 |
| `field-keystroke.perf.test.ts` | 真 field 链每键/光标/冷启动帧（1 万行） | 按键中位 **50ms 硬线**；冷启动回退超一成当回归（基线 133.6/140.4） | 只在 `PERF=1` 计时；与浏览器尺口径不同，**两尺不互判** |
| `m038-footnote-html.perf.test.ts` | `scanInlineHtml` 每键增量 @1 万行 | 每键 ≤1ms（紧线；票面另有真实形态解读） | `PERF=1` 才计时；全量 `buildFootnotesFromText` 是既有成本、不是本票增量 |
| `typing-latency.test.ts` | node 护栏（事务+增量解析下限） | p95 <16ms（约 30× 余量，只拦数量级退化） | 默认 `pnpm test` 也跑，不进 `test:perf`；不是真机 P95 |

## 3. 跑批与辅助设施

| 文件 | 干什么 | 坑 |
|---|---|---|
| `playwright.perf.config.ts` | 浏览器性能基准专用配置（`testDir=tests/perf`、只收 `*.perf.ts`、端口 4174、workers 1、180s） | webServer 是 `vite.preview.config.mts`＝**dev build**，不是 prod 判线；与 `pnpm e2e` 的 4173 分开 |
| `input-latency.perf.ts` | 浏览器模式输入延迟基准（同级 4174 跑，1 万行敲 5 字符首帧） | 与上一条配套；不进 `pnpm e2e` 门禁 |
| `latency.ts` | node 侧延迟测量（事务+增量解析下限） | 无布局/无视口，数值是**下限**，别当体验数 |
| `generate-doc.ts` | 确定性大文档生成器（固定 seed，默认 2 万行/约 1MB，不切围栏） | 产物不入库；行数是「≥ lines，误差<30 行」 |
| `m1-56/index.html`、`main.js`、`vite.config.mjs` | m1-56 变体腿 harness 页＋dev 配置（b 去 preview compartment / c widgets=Map() / a-dev 全量） | 改动它会影响 m1-56 与 m1-89-phase 两条 driver；协议两边同步 |
| `qa-ab-a2-gate.sh` | A2 暂停门 v2：起跑 load1 超线或稳定窗不收敛 → 连坐杀链并留痕，不强行收尾 | ⚠ 默认 `GATE_KILL_PAT` 按**进程名**命中（`baseline-0\.8\.1\.mjs` 等）——与新三通道「只杀自己进程树」红线冲突，须改成进程树作用域再用；函数必须先于主流程定义（v1 bug） |
| `qa-ab-a2-gate.test.sh` | 上一条的自测（红绿双跑，验证杀链真生效） | 改 gate 必先跑它；Chief 令「修 bug 不许只靠肉眼」 |
| `qa-ab-evidence.md` | M1-93 ABBA 交错存证（读数与门限判定实例） | 存证格式可作 readout 范例，但**别把历史读数当现行门线** |

## 4. 归属与历史

- 按末笔提交 `[by:]` 统计：`tests/perf` 历史 24 笔中 **19 笔 QA、5 笔 Core**。Core 的 5 笔都在 M1-89（2026-11-17 UTC 12:25 Chief 令「本票期间 tests/perf 归 Core」）：`m1-89-phase-profile.mjs`／`m1-89-bucket-agg.mjs`／`m1-89-attribution.mjs` 的装置与修正是 Core 写的，QA 接力提交读数；其余全部 QA 写。
- 移交后：写区与提交权归 **Runner**（AGENTS.md 写区表 + 提交约定桶）；QA 不再直接改 `tests/perf/**`，需要改判据时走票面/手册并告知 Runner。
- 已知未收口：`tests/perf` 全目录 `prettier --check` 红（13 文件，历史如此，`format:check` 不在 `pnpm check` 内）；`lang-badge-overflow.mjs` 的 eslint 是绿的，别把它当 lint 红。
