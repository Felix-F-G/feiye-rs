import { expect, test, type Page } from '@playwright/test'

import { assertNoPageError, getViewport, openApp, requireBridge } from './bridge'

/**
 * M1-103 子票 M1-121：装载期装饰构建范围 **O(块数) → O(可见区)**（QA 写区）。
 *
 * 判据唯一真相：`docs/parity/m1-103-build-scope-criteria.md`（v1.8.7）。
 * 本文件是它的可执行面，断言口径一律回指判据节号，**不在这里另立判法**。
 *
 * ## 本文件落的是「判据测试面」，不是读数探针
 * - 读数探针（`m1-103-ab-readout.mjs`、`m1-103-load-frame-readout.spec.ts`）只记不判；
 *   本文件是**硬门/反例锁**，进 `pnpm e2e` 就得绿。
 * - 装置错（invalid）与产品红（judge=fail）分开：装置自证失败一律 throw，读作 invalid，
 *   不许当产品红写进票尾（`test-strategy.md` §5.3）。
 *
 * ## 采样协议（判据 §3.3，改协议＝改读数，红绿两跑必须同协议）
 * 1. 每档新页：`openApp(?e2e=1)` → 视口 1440×900（`playwright.config.ts` 已固定，这里再断言）；
 * 2. 静置 800ms（预热不进判据）；
 * 3. `resetDecorationBuildStats()` → 立即读（`total===0`、`perBlock.length===0`）＝`resetVerified`；
 * 4. 下发**裸桥** `loadMarkdown(text)`（不用 `bridge.loadMarkdown` 助手：尾部 getMarkdown 轮询会污染时间）；
 * 5. 装载完成自证 `getMarkdown().length === text.length`；
 * 6. 沉淀点：装载返回 → 2 rAF → 500ms 尾窗 → **同一帧**读 stats 与 viewport。
 *    E1 的 A 腿重复发生在 `loadMarkdown` 返回**之后**（Core 表 `twiceAtReturn=0`），
 *    沉淀点必须等满，否则 `twice` 恒读 0 假绿；
 * 7. 同轮取证：`pageErrors` 0 ＋ `getBuildPhaseStats()` 一份（供 E2 与归因）。
 *
 * ## fixture（判据 §3.2）
 * 每单元＝`## 第 i 块` 标题行＋`这一块的编号是 i。` 段落行；**文档标题本身也算一块**，
 * 所以 plain `blockStarts.length = 2 × units + 1`。**E1 用 fenced**（每单元再带 1 个 ```js 围栏，
 * `3 × units + 1`）：plain 装置没有 bare→colored 那条重复轮，`twice` 恒 0，量不到缺陷。
 * G1/G2/L2/L7 **刻意不含围栏/表格/图片**：本判据量「块范围」，高亮成本归 M1-99／M1-116。
 * `blockStarts` 由生成器自持（＝`V` 的分母来源，不要求新桥面）。
 *
 * ## 红绿壳语义（2cd4 / M1-21 教训）
 * `test.fail()` 壳**只装待实现面**，**本文件现已清零**：G1／G2／L7 于 `a1b2e9b` 出壳，E1-A 于
 * 2026-11-20 摘壳（M1-126 落地后实跑 `Expected to fail, but passed`、`twice` 1200／5000 档均 0）。
 * **E1-B（B 腿 ≤2133 对照）自始在壳外**——对照组进壳会报「expected to fail, but passed」把整跑染红。
 * 今后若再加壳：只装「修前必红」的待实现面、必须带未完成票号，摘壳先实跑见 `Expected to fail, but
 * passed` 再改真断言，顺序不许反。
 *
 * ## M1-121 面1 之后：新契约腿 L2-B（判据 v1.7 §5.1，Chief 2026-11-20 令）
 * 视口化（Core `9a94875`）把旧契约「装载帧整篇建齐、pending 全清零」作废；替代它的是
 * 「逐屏滚到底，每块最终都建过、装饰齐」。这条腿是 0.14.0 的**门**，不是补充：写不出来
 * 或写虚了＝没有「整篇被覆盖」的证据。装置＝B 腿真开档 5000 单元（`N=2×5000+1=10001`），
 * 三步：① **防虚**——装载沉淀点后 `perBlock` 非零项 ≤`LOAD_WINDOW_MAX_BLOCKS`，先证视口化
 * 生效（否则「滚完全建齐」是空判据）；② 逐屏穿越——`.cm-scroller` 每次 0.8×视口高、2 rAF、
 * `scrollTop` 只增不回，每屏除 `.cm-activeLine` 外不得出现 `## ` 开头的源码标题行，违规再等
 * 6 帧复核、仍红记 `{step, blockIndex}`；③ 触底 2 rAF＋500ms 后**每个 distinct 内容都建过**
 * （v1.8 分母改 distinct，见下）。**步数预算现量**（`scrollHeight/clientHeight` → 理论步数 ×1.5，
 * 不写死；`scrollHeight` 随滚动修正时同步抬高上限），真守卫是 **timeout 900s ＋ 触底断言**；
 * 真撞上限报「超步数 N 步」、不许静默截断。进批次总门禁、不进每票快跑。
 *
 * ## v1.8（Chief 2026-11-20 解令裁定）：分母改 distinct ＋ 新开 L2-C dup 腿
 * 47k 真开档实测「滚到底 1233/1244」缺 11 块，Runner 四问定性 **(c) 零建但已装饰**（装饰缓存按
 * 内容 key 命中，`hit.specs` 直接参与 assemble ⇒ 命中即已装饰，`perBlock` 只在 miss 真建时 +1）。
 * 所以「`perBlock` 全非零」不能当终判。v1.8 四条：
 * ① **保留绝对 distinct 判齐、不砍 99%**——滚到底后每个 distinct 内容都建过；
 * ② 某屏可见的 dup 块，除 `.cm-activeLine` 外不得露出 `## ` 源码标题行（6 帧复核）；
 * ③ 同文块装饰与首块逐项一致（`cm-md-*` 类集相同）；
 * ④ **硬边界**：每屏必须证明「本屏真的包含目标块」——逐屏算视口块索引集 `[i0,i1]` 并落可核字段；
 * 给不出区间（`getViewport()` 为 null 或交集为空）即装置红，**不许在该屏下断言**，否则②退化成
 * 99% 放宽的变形。
 *
 * **为什么单开 L2-C**：L2-B 的 plain fixture 每块内容唯一（dup＝0），②③ 在它上面是**空判据**——
 * 一条永不失败的断言不能当门。所以 dup 面必须由重复内容的装置行使。
 *
 * ## v1.8.1（QA 2026-11-20，旧树红跑暴露的**装置／期望写错**订正，不是实现放宽）
 * v1.8 首跑 L2-C 的 ③ 拿「首个已渲染标题块」当「首块」全体比：dup 装置里 doc 首块是
 * `# M1-103 同文块装置`（h1）、同文块是 `## 重复块`（h2），类集天生 `cm-md-h1` ≠ `cm-md-h2`
 * ⇒ **构造性假红**（红的是装置，不是产品；绿树上同样必红）。订正：`headingShapes` 连内容键
 * 一起取，「首块」＝**该内容的首现行**，按内容键分组、组内逐行比，与标题层级无关。另补一条
 * 包含性前提：首屏必须真的渲染出 **≥2 个同文块**，否则 ③ 无对象可判＝空判据（装置红）。
 * 门槛一条未放宽：仍是「同文块类集逐项相同」。
 *
 * **一条装置事实（v1.8 订正，勿再写「每块建过」）**：`perBlock` 表长只到**最高已建块序号＋1**
 * （`decorations.ts:3172` 按块序号记、命中不占位）。所以「`perBlock.length === N`」**只在全 distinct
 * 装置上成立**（L2／L2-B：distinct=N ⇒ 每块最终都得真建）；dup 装置表长恒小于 N，其判齐一律走
 * `perBlock[i] ?? 0`（缺位＝未建，不是 0 次构建的证据）。
 */

const VIEWPORT = { width: 1440, height: 900 } as const

/** 判据 §4 门槛（写死在此处只为可读，改动必须回判据改，不许单边改）。 */
const K_MAX = 4
const RHO_MAX = 2
/**
 * 判据 §3.4：同视口互证容差（**壳外 S1 判**，invalid 类不许被 test.fail 壳吞掉）。
 * 实测依据＝两轮红跑 ΔV=3（25→28、26→29）：V 是 visibleRanges 交集计数，随 CM 视口 overscan
 * 与行高取整有稳定 3 块偏差，容差取实测＋1。**不是放宽产品门**（k/ρ 门槛一字未动）。
 */
const V_DRIFT_MAX = 4
/**
 * 判据 v1.6 §4.1 E1：B 腿对照上限（超了才红，＝不恶化）。**2133＝本文件围栏装置两轮红跑实测上界**：
 * `20261120T131918Z`（A 腿 `twice=5000`、B 腿 `1877`）与 `20261120T132500Z`（A `5000`、B `2133`），
 * 均 5000 单元 fenced、`N=15001`；B 腿本身有 ~14% 轮间波动，故取两轮上界。Core 表的 84 是另一
 * 装置（块数 3×单元＋3）读数，只作量级参考、不作基线。语义＝「不许把重复从 A 腿挪到 B 腿」；
 * 修后 B 腿应显著低于此值。
 */
const B_LEG_TWICE_BASELINE = 2133
/** 判据 §3.3 第 8 步：每档 3 跑取中位。 */
const RUNS = 3
/**
 * 判据 v1.7 §5.1（M1-121 面1 新契约腿）：装载沉淀点后 `perBlock` 非零项上限。
 * **语义是「先证视口化生效」**，不是产品门槛：修前形态＝全篇建齐（5000 档 `N=10001`），
 * 修后＝首建窗（±8 块）∪ 视口量级（1200 档实测 `V≈29` 块），50 是量级上限、留一倍余量。
 * 这条断言红＝防虚失败，后面「滚到底每块建过」不成立为证据（空判据）。
 */
const LOAD_WINDOW_MAX_BLOCKS = 50
/**
 * 判据 v1.7 §5.1：穿越步数预算＝**装载沉淀点现量** `scrollHeight / clientHeight` 算出的理论步数
 * × 本因子（Chief 2026-11-20 复核口径）。步数随块数线性涨，**写死常数必在触底前撞停**，那种
 * 「超步数」假红会被读成产品缺陷，不能留。1.5＝给「CM 高度估算随滚动修正」留一半余量。
 */
const SWEEP_BUDGET_FACTOR = 1.5
/** 判据 v1.7 §5.1：每屏源码标题行违规的复核帧数（放行 1–2 帧合法补色，L3 同款）。 */
const SWEEP_RECHECK_FRAMES = 6

interface Doc {
  readonly text: string
  /**
   * 每块起始 offset。**长度必须等于 scanBlocks 的块数**：文档标题本身也算一块，所以第 0 项是 0
   * （标题块区间＝[0, 第一个 `## ` 起点)）。首跑少了这一项，L2「表长 < 全文块数」与 E2
   * 「coveredBlocks ≠ N」因此假红——那两条是**期望写错，不是实现让步**（红线一字未动）。
   */
  readonly blockStarts: readonly number[]
  /**
   * 每块的原始文本（与 `blockStarts` 等长、逐位对应；第 0 项＝文档标题行块）。
   * v1.8 的 distinct／dup 面由它派生：**内容 key 就是块文本**（产品侧 key 含内容，见
   * `decorations.ts:3129`），两条完全相同的块在这里必然同 key——这正是要量的形态。
   */
  readonly keys: readonly string[]
}

/**
 * 生成器＋块起始表（判据 §3.2）。表正确性由 L2 收口：全长对上才说明表与 scanBlocks 对齐。
 *
 * `form`：`plain`＝标题＋段落（范围判据 G1/G2/L2/L7 用）；`fenced`＝每单元再带一个 ```js 围栏
 * （E1 用）。**E1 必须走 fenced**：判据 v1.6 §4.1 的 `twice→0` 指的是「bare 建一遍、syntax ready
 * 后再建一遍」那条重复轮，无围栏文档压根没有这个轮——首跑 fence-free 装置实测 `twice=0`，
 * E1 因此「expected to fail, but passed」，这不是修好了，是**装置形状量不到该缺陷**。
 */
function docOf(units: number, form: 'plain' | 'fenced' = 'plain'): Doc {
  const title = '# M1-103 装载期装饰构建范围'
  const parts: string[] = [title, '']
  // 标题块也进表（见 Doc.blockStarts 注释）。
  const blockStarts: number[] = [0]
  const keys: string[] = [title]
  const body: string[] = []
  let offset = parts.join('\n').length + 1
  for (let i = 0; i < units; i += 1) {
    const head = `## 第 ${i + 1} 块`
    blockStarts.push(offset)
    keys.push(head)
    body.push(head, '')
    offset += head.length + 1
    const para = `这一块的编号是 ${i + 1}。`
    blockStarts.push(offset)
    keys.push(para)
    body.push(para, '')
    offset += para.length + 1
    if (form === 'fenced') {
      const fence = ['```js', `const qaBlock${i + 1} = ${i + 1}`, '```'].join('\n')
      blockStarts.push(offset)
      keys.push(fence)
      body.push(fence, '')
      offset += fence.length + 1
    }
  }
  return { text: parts.concat(body).join('\n'), blockStarts, keys }
}

/**
 * 判据 v1.8 §5.2：**同文块（dup）装置**——每个单元的内容完全相同。
 *
 * 为什么要专门造它：`docOf` 每块内容唯一，`dup＝0`，于是判据 ②③（dup 块可见不得露源码行、
 * 同文块装饰与首块一致）在它上面是**空判据**。dup 面必须有能行使它的装置，否则那两条等于没写。
 *
 * 形状：`## 重复块` ＋ `这一块内容完全相同。` 重复 `units` 轮，加文档标题块 ⇒ `2×units+1` 块、
 * **distinct＝3**（标题／标题行／段落各一条）、dup＝`2×units−2`。标题行文本对所有块一致，
 * 所以页内 `blockIndexOf()` 解析出的序号恒为 −1——dup 装置的块定位**只走视口区间**（判据 ④），
 * 不靠文本锚点，这也是 ④ 必须落在装置里的原因之一。
 */
function dupDocOf(units: number): Doc {
  const title = '# M1-103 同文块装置'
  const head = '## 重复块'
  const para = '这一块内容完全相同。'
  const parts: string[] = [title, '']
  const blockStarts: number[] = [0]
  const keys: string[] = [title]
  const body: string[] = []
  let offset = parts.join('\n').length + 1
  for (let i = 0; i < units; i += 1) {
    blockStarts.push(offset)
    keys.push(head)
    body.push(head, '')
    offset += head.length + 1
    blockStarts.push(offset)
    keys.push(para)
    body.push(para, '')
    offset += para.length + 1
  }
  return { text: parts.concat(body).join('\n'), blockStarts, keys }
}

/** 判据 v1.8 §5.1：每个 distinct 内容**首现**的块序号（升序）＝判齐的分母。 */
function distinctFirstIndices(keys: readonly string[]): number[] {
  const seen = new Set<string>()
  const out: number[] = []
  keys.forEach((key, index) => {
    if (seen.has(key)) return
    seen.add(key)
    out.push(index)
  })
  return out
}

/** 判据 v1.8 §5.1：非首现的块序号（dup 块；同内容已在更早的块上出现过）。 */
function dupIndices(keys: readonly string[]): number[] {
  const seen = new Set<string>()
  const out: number[] = []
  keys.forEach((key, index) => {
    if (seen.has(key)) out.push(index)
    else seen.add(key)
  })
  return out
}

interface Longtask {
  readonly count: number
  readonly max: number
  readonly sum: number
}

interface Sample {
  readonly units: number
  readonly leg: 'A-setText' | 'B-openDocument'
  /** 装置形状：`plain`（无围栏）／`fenced`（每单元 1 个 ```js 围栏，E1 专用）。 */
  readonly form: 'plain' | 'fenced'
  readonly N: number
  readonly textLength: number
  /** 判据 §3.1：装载窗内被构建的块数＝`perBlock` 中 `>0` 的条目数（沉淀点读）。 */
  readonly B: number
  /** 判据 §3.1：视口覆盖的块数（现场按 `visibleRanges` 算，禁死数）。 */
  readonly V: number
  readonly k: number
  /** 判据 §4.1 E1：同一块被建第二遍及以上的块数＝`perBlock` 中 `>=2` 的条目数。 */
  readonly twice: number
  readonly total: number
  readonly maxPerBlock: number
  readonly perBlock: readonly number[]
  readonly decorateTotalMs: number
  readonly decorateCount: number
  readonly loadMs: number
  readonly longtask: Longtask
  readonly resetVerified: boolean
  readonly blockStarts: readonly number[]
  /** 判据 v1.8 §5.1：distinct 内容数（判齐分母）／dup 块数（非首现块数）。 */
  readonly distinct: number
  readonly dup: number
  /** 每块文本（distinct／dup 派生源，见 `Doc.keys`）。 */
  readonly keys: readonly string[]
}

/**
 * 判据 v1.8.7 §4.1 E1：**装载帧建成集合里的围栏块数**——由装置自己的两份数据算，**不许写死**。
 *
 * 输入全是腿上现成的读数：`perBlock`（`>0`＝该块在沉淀点之前被建过）与生成器自持的块文本表
 * `keys`（fenced 装置里围栏块的文本以 ``` 开头）。逐位求交即得，**不假定「建成集是前缀」**，
 * 也不复写 `3k` 节奏——装置改形状（块数节奏、装载窗大小）时这个值自动跟随，断言不会漂
 * （Core 2026-11-20 口径：「用生成器自己的循环边界推，常数别复写」）。fence-free 装置没有这个节奏，
 * 本函数不外借。
 */
function fencedInBuilt(s: Sample): number {
  let n = 0
  s.perBlock.forEach((count, index) => {
    if (count > 0 && (s.keys[index] ?? '').startsWith('```')) n += 1
  })
  return n
}

/** 中位（偶数长度取中间两值均值再四舍五入到整数，够判门用；极差另记）。 */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : Math.round(((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2)
}

/** 判据 §3.1 `V`：块区间与 `visibleRanges` 并集有非空交集的块数。 */
function blocksInViewport(
  blockStarts: readonly number[],
  docLength: number,
  ranges: readonly { from: number; to: number }[],
): number {
  if (ranges.length === 0) return 0
  let count = 0
  for (let i = 0; i < blockStarts.length; i += 1) {
    const from = blockStarts[i] as number
    const to = i + 1 < blockStarts.length ? (blockStarts[i + 1] as number) : docLength
    if (ranges.some((r) => r.from < to && from < r.to)) count += 1
  }
  return count
}

/** 装置自证：桥缺 `getDecorationBuildStats`／`getViewport` 属接线缺失，硬红不 skip。 */
async function requireStatsBridge(page: Page): Promise<void> {
  const missing = await page.evaluate(() => {
    const bridge = window.__mdstudioTest
    const out: string[] = []
    if (bridge === undefined) return ['__mdstudioTest']
    if (typeof bridge.getDecorationBuildStats !== 'function') out.push('getDecorationBuildStats')
    if (typeof bridge.resetDecorationBuildStats !== 'function') out.push('resetDecorationBuildStats')
    if (typeof bridge.getViewport !== 'function') out.push('getViewport')
    if (typeof bridge.getBuildPhaseStats !== 'function') out.push('getBuildPhaseStats')
    return out
  })
  if (missing.length > 0) {
    throw new Error(
      `M1-103 测试桥缺入口：${missing.join('、')}——接线缺失按硬红处理（M1-5/M1-21 先例，不设 skip 门）`,
    )
  }
}

/** 页内长帧观察器：装一次、每次观测窗前清零。 */
async function installLongtask(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __qaScope?: { lt: number[] } }
    w.__qaScope = { lt: [] }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) w.__qaScope?.lt.push(entry.duration)
    }).observe({ type: 'longtask' })
  })
}

async function resetLongtask(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __qaScope?: { lt: number[] } }
    if (w.__qaScope !== undefined) w.__qaScope.lt.length = 0
  })
}

async function readLongtask(page: Page): Promise<Longtask> {
  return page.evaluate(() => {
    const w = window as unknown as { __qaScope?: { lt: number[] } }
    const lt = w.__qaScope?.lt ?? []
    return {
      count: lt.length,
      max: lt.length === 0 ? 0 : Math.max(...lt),
      sum: lt.reduce((a, b) => a + b, 0),
    }
  })
}

/** 判据 §3.3 第 6 步：2 rAF ＋ 500ms 尾窗。 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }),
  )
  await page.waitForTimeout(500)
}

/** 单次采样（判据 §3.3 全协议）。`leg` 决定下发哪条装载入口（§3.3 腿间注）。 */
async function sample(
  page: Page,
  units: number,
  leg: Sample['leg'],
  form: 'plain' | 'fenced' = 'plain',
  /** 判据 v1.8 §5.2：指定装置（dup 腿用；缺省走 `docOf`）。协议不变，只换文档形状。 */
  docOverride?: Doc,
): Promise<Sample> {
  await openApp(page)
  await requireBridge(page)
  await requireStatsBridge(page)

  const actual = page.viewportSize()
  expect(actual, '判据 §3.3 第 1 步：视口必须是 1440×900，漂了读数作废').toEqual(VIEWPORT)

  await installLongtask(page)
  await page.waitForTimeout(800) // 第 2 步：静置

  await page.evaluate(() => {
    window.__mdstudioTest?.resetDecorationBuildStats?.()
    window.__mdstudioTest?.resetBuildPhaseStats?.()
  })
  const resetVerified = await page.evaluate(() => {
    const stats = window.__mdstudioTest?.getDecorationBuildStats?.()
    return stats !== undefined && stats !== null && stats.total === 0 && stats.perBlock.length === 0
  })
  if (!resetVerified) {
    throw new Error('resetVerified 不成立（reset 后 total≠0 或 perBlock 非空）——装置错，本列作废')
  }

  const doc = docOverride ?? docOf(units, form)
  await resetLongtask(page)
  const t0 = Date.now()
  if (leg === 'A-setText') {
    // 第 4 步：裸桥 loadMarkdown（不带助手轮询）
    await page.evaluate(
      ([text, name]) => window.__mdstudioTest?.loadMarkdown(text, name),
      [doc.text, `qa-scope-${units}.md`] as const,
    )
  } else {
    // B 腿：真开档腿（Host `5cc5e36`），桥只转发 open 动作，不持 view 句柄
    const hasOpenDocument = await page.evaluate(
      () => typeof window.__mdstudioTest?.openDocument === 'function',
    )
    if (!hasOpenDocument) {
      throw new Error('M1-103 B 腿：桥缺 openDocument()——接线缺失按硬红处理（不测不猜）')
    }
    await page.evaluate(
      ([name, text]) => window.__mdstudioTest?.openDocument?.({ name, text }),
      [`qa-scope-b-${units}.md`, doc.text] as const,
    )
  }
  const loadMs = Date.now() - t0

  // 第 5 步：装载完成自证（不等＝装置错，不是产品红）
  await expect
    .poll(() => page.evaluate(() => window.__mdstudioTest?.getMarkdown()?.length ?? -1), {
      message: `装载自证失败：doc 长度未达到输入长度（units=${units}／leg=${leg}）`,
      timeout: 30_000,
    })
    .toBe(doc.text.length)

  await settle(page) // 第 6 步：沉淀点

  const stats = await page.evaluate(() => window.__mdstudioTest?.getDecorationBuildStats?.() ?? null)
  if (stats === null) {
    throw new Error('getDecorationBuildStats() 返回 null——计数器未 enable，装置错（不许读成 0 次构建）')
  }
  const viewport = await getViewport(page)
  const phases = await page.evaluate(() => window.__mdstudioTest?.getBuildPhaseStats?.() ?? null)
  if (phases === null) {
    throw new Error("getBuildPhaseStats() 返回 null——阶段计时未开启，装置错（不许读成 'na' 或 0ms）")
  }
  const longtask = await readLongtask(page)

  // 第 7 步：同信证据同轮取
  await assertNoPageError(page, `采样 units=${units}／leg=${leg}`)

  const built = stats.perBlock.filter((n) => n > 0).length
  const twice = stats.perBlock.filter((n) => n >= 2).length
  const V = blocksInViewport(doc.blockStarts, viewport.docLength, viewport.visibleRanges)
  if (V === 0) {
    throw new Error('现场 V＝0（visibleRanges 与块起始表无交集）——装置错，读数作废')
  }
  const firsts = distinctFirstIndices(doc.keys)
  const dups = dupIndices(doc.keys)

  return {
    units,
    leg,
    form,
    N: doc.blockStarts.length,
    textLength: doc.text.length,
    B: built,
    V,
    k: Math.round((built / V) * 100) / 100,
    twice,
    total: stats.total,
    maxPerBlock: stats.maxPerBlockSinceReset,
    perBlock: stats.perBlock,
    decorateTotalMs: phases.phases.decorateBuild.totalMs,
    decorateCount: phases.phases.decorateBuild.count,
    loadMs,
    longtask,
    resetVerified,
    blockStarts: doc.blockStarts,
    distinct: firsts.length,
    dup: dups.length,
    keys: doc.keys,
  }
}

/**
 * `sampleMedian` 的中位结果：除 B／V 中位外，回传本跑实际用的腿与装饰中位耗时
 * （L7 要在同一行日志里带 `leg`／`decorateTotalMs`）。A/B 两腿共用 `Sample`，
 * 用泛型 `L` 把调用处的具体腿字面量保留到返回值上，tsc 自己收窄，不需要 as。
 */
interface MedianSample<L extends Sample['leg']> {
  readonly samples: readonly Sample[]
  readonly leg: L
  readonly B: number
  readonly V: number
  readonly decorateTotalMs: number
}

/** 三跑取中位（判据 §3.3 第 8 步）；`k/ρ/σ` 由中位派生。极差照实记。 */
async function sampleMedian<L extends Sample['leg']>(
  page: Page,
  units: number,
  leg: L,
  runs = RUNS,
): Promise<MedianSample<L>> {
  const samples: Sample[] = []
  for (let i = 0; i < runs; i += 1) samples.push(await sample(page, units, leg))
  const B = median(samples.map((s) => s.B))
  const V = median(samples.map((s) => s.V))
  const decorateTotalMs = median(samples.map((s) => s.decorateTotalMs))
  console.log(
    `QA-SCOPE ${JSON.stringify({
      units,
      leg,
      runs: samples.map((s) => ({ B: s.B, V: s.V, k: s.k, twice: s.twice, loadMs: s.loadMs })),
      medianB: B,
      medianV: V,
      medianDecorateTotalMs: decorateTotalMs,
      rangeHint: 'T6/Q4 改为原值表；本行只作中位与极差的机读来源',
    })}`,
  )
  return { samples, leg, B, V, decorateTotalMs }
}

/** 页内渲染面读数：视口里已渲染的标题块与「仍是源码形态」的标题行（判据 §5 L1）。 */
async function headingReadout(page: Page): Promise<{
  readonly rendered: number
  readonly raw: readonly string[]
  readonly firstClass: string
  readonly classSet: readonly string[]
}> {
  return page.evaluate(() => {
    const isHeading = (el: Element): boolean =>
      Array.from(el.classList).some((c) => /^cm-md-h[1-6]$/.test(c))
    const mdClasses = (el: Element): string[] =>
      Array.from(el.classList).filter((c) => c.startsWith('cm-md-'))
    const lines = Array.from(document.querySelectorAll('.cm-line'))
    const renderedLines = lines.filter(isHeading)
    // 「源码形态」＝标题行还带着 `## ` 字面量且不是活动行（活动行按设计露源码）
    const raw = lines
      .filter((el) => !el.classList.contains('cm-activeLine'))
      .map((el) => el.textContent ?? '')
      .filter((text) => text.startsWith('## '))
    const first = renderedLines[0]
    return {
      rendered: renderedLines.length,
      raw: raw.slice(0, 3),
      firstClass: first?.className ?? '',
      classSet: first === undefined ? [] : mdClasses(first),
    }
  })
}

/**
 * 全篇穿越（判据 §5 L2／§4.1 E2 的穿越窗）＝**逐屏扫**，不是 `Ctrl+End` 一跳。
 *
 * 为什么不是 `Ctrl+End`（2026-11-20 订正，Core 提醒、QA 采纳）：修法把构建挂到视口
 * commit 上之后，一跳直达会让中间所有块**从未进过任何视口快照**，那些块按设计就不该
 * 被建——拿「每块必建」去判它，红的是协议不是实现（判据 §1 的甲案教训同型）。
 * 所以穿越定义为：`.cm-scroller` 每次滚 **0.8×视口高** → 等 2 rAF → 直到触底；
 * 全程只滚不输入、无 doc 变更（`perBlock` 序号不漂）。
 */
async function sweepToEnd(page: Page): Promise<{ readonly steps: number; readonly reachedBottom: boolean }> {
  const result = await page.evaluate(async () => {
    const scroller = document.querySelector('.cm-scroller')
    if (scroller === null) throw new Error('找不到 .cm-scroller——装置错（页面没挂编辑器）')
    const tick = (): Promise<void> =>
      new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const maxSteps = 2000
    let steps = 0
    for (;;) {
      const step = Math.max(1, Math.floor(scroller.clientHeight * 0.8))
      const before = scroller.scrollTop
      scroller.scrollTop = Math.min(scroller.scrollHeight, before + step)
      await tick()
      steps += 1
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
      if (atBottom || scroller.scrollTop === before) {
        return { steps, reachedBottom: atBottom }
      }
      if (steps >= maxSteps) {
        return { steps, reachedBottom: false }
      }
    }
  })
  await settle(page)
  return result
}

/**
 * 判据 v1.8 §5.2 ③：视口内每个**已渲染**标题块的 `cm-md-*` 类集（非活动行），
 * 连同它的**内容键**（行文本去掉前导 `#` 与空白）。
 *
 * v1.8.1 订正：原版只回类集列表，③ 拿「首个已渲染标题块」当「首块」全体比——dup 装置里
 * doc 首块是 `# M1-103 同文块装置`（h1）、同文块是 `## 重复块`（h2），类集天生不同，
 * 那是**构造性假红**（装置错，不是产品红）。改为按内容键分组：同文块的「首块」＝该内容
 * **首现行**，逐行比即比较对象自洽，且与标题层级无关。
 */
async function headingShapes(page: Page): Promise<{
  readonly shapes: readonly string[]
  readonly samples: number
  /** 每行一条：内容键（去掉前导 `#` 与行首空白）＋ `cm-md-*` 类集。 */
  readonly rows: readonly { readonly key: string; readonly shape: string }[]
}> {
  return page.evaluate(() => {
    const isHeading = (el: Element): boolean =>
      Array.from(el.classList).some((c) => /^cm-md-h[1-6]$/.test(c))
    const mdClasses = (el: Element): string[] =>
      Array.from(el.classList)
        .filter((c) => c.startsWith('cm-md-'))
        .sort()
    const contentKey = (el: Element): string =>
      (el.textContent ?? '').replace(/^#{1,6}[ \t]*/, '').trim()
    const lines = Array.from(document.querySelectorAll('.cm-line'))
    const rendered = lines.filter(
      (el) => isHeading(el) && !el.classList.contains('cm-activeLine'),
    )
    const rows = rendered.map((el) => ({
      key: contentKey(el),
      shape: mdClasses(el).join(' '),
    }))
    return {
      shapes: rendered.map((el) => mdClasses(el).join(' ')).slice(0, 40),
      samples: rendered.length,
      rows: rows.slice(0, 40),
    }
  })
}

/** 判据 v1.8 §5.1：逐屏违规（源码形态标题行，复核 6 帧仍在）。 */
interface SweepViolation {
  /** 第几步（1-based，`scrollTop += 0.8×视口高` 一次＝一步）。 */
  readonly step: number
  /** 块序号（标题行里的「第 i 块」；dup 装置标题行同文、解析不出，记 −1）。 */
  readonly blockIndex: number
  /** 行文本前 60 字（日志取证用）。 */
  readonly text: string
  /** 判据 v1.8 ④：该屏视口块索引区间的下界／上界（交集集的最小／最大值）。 */
  readonly i0: number
  readonly i1: number
  /** 该屏视口内的块数（交集集大小；0 ＝本屏给不出包含性证明）。 */
  readonly blockCount: number
  /** 判据 v1.8 ④：本屏视口内是否**真的**含 dup 块（② 的包含性前提，缺它为假即空判据）。 */
  readonly coveredDup: boolean
  /**
   * v1.8.4 读数（只记不判）：6 帧复核时刻该块在计数器里的建量。
   * `>0` ＝「建了却没装饰」（装饰应用/补色阶段的问题）；`0` ＝「根本没建」（排空泵没跟上）。
   * 这一格是 2026-11-20 判读 L2-B 用的分界线，别删。
   */
  readonly builtCount: number
}

interface SweepContractResult {
  readonly steps: number
  readonly reachedBottom: boolean
  /** `scrollTop` 全程只增不回（允许触底 clamp 后相等）。 */
  readonly monotonic: boolean
  readonly violations: readonly SweepViolation[]
  /** 出现过源码标题行的屏数（含 6 帧内自愈的瞬时态，只作读数）。 */
  readonly screensWithRaw: number
  readonly maxRawPerScreen: number
  /** 触发过 6 帧复核的屏数。 */
  readonly recheckedScreens: number
  /** v1.8.4 读数：复核后仍露源码、且计数器里建量 >0 的行数（建了却没装饰）。 */
  readonly rawWhileBuilt: number
  /** 判据 v1.8 ④：给出非空视口块区间的屏数（包含性证明的分子）。 */
  readonly screensWithRange: number
  /** 判据 v1.8 ④：视口与块表交集为空的屏数（＞0 ＝该屏无法证明包含，装置红）。 */
  readonly screensWithZeroBlocks: number
  /** 判据 v1.8 ④：`getViewport()` 返回 null 的屏数（＞0 ＝无区间可证明，装置红）。 */
  readonly viewportNullSteps: number
  /** 每屏可见块数的极值（含 0 屏不计；`screensWithRange===0` 时记 0）。 */
  readonly minVisibleBlocks: number
  readonly maxVisibleBlocks: number
  /** 判据 v1.8 ②：视口内**含 dup 块**的屏数（② 只有在它 ＞0 时才有对象可判）。 */
  readonly screensCoveringDup: number
  /** 判据 v1.8 ②：至少有一屏真的含它、并因此被 ② 覆盖的 dup 块数（去重）。 */
  readonly dupBlocksCovered: number
  /** 单步像素＝`floor(0.8 × clientHeight)`（装载沉淀点现量，不写死）。 */
  readonly stepPx: number
  /** 理论步数（按**当前** `scrollHeight/clientHeight` 现算）。 */
  readonly theorySteps: number
  /** 上限＝`ceil(theorySteps × budgetFactor)`；`scrollHeight` 增长会同步抬高。 */
  readonly maxSteps: number
  /** 穿越中 `scrollHeight` 增长过几次（CM 高度估算随滚动修正，只作读数）。 */
  readonly scrollHeightGrowth: number
  readonly scrollHeightStart: number
  readonly scrollHeightEnd: number
  /** 撞上限仍未触底＝装置/协议红（不是产品红），红因必须明写「超步数 N 步」。 */
  readonly exceededMaxSteps: boolean
}

/**
 * 判据 v1.7 §5.1 新契约腿的页内穿越器：与 `sweepToEnd` **同协议**（0.8×视口高、2 rAF），
 * 另加三件新契约要的观测：
 * - 每屏「除 `.cm-activeLine` 外不得出现 `## ` 开头的源码标题行」——违规先等 `recheckFrames`
 *   帧复核（放行 1–2 帧合法补色，L3 同款），仍在才记 `{step, blockIndex}`；
 * - `scrollTop` 单调性（只增不回，中途不滚回）；
 * - **步数预算现量**（Chief 2026-11-20 复核口径）：装载沉淀点量 `scrollHeight / clientHeight`
 *   算理论步数，上限＝理论 × `budgetFactor`（1.5）。**不写死常数**——步数随块数涨，写死必在
 *   触底前撞停，那种假红会被读成产品缺陷。`scrollHeight` 增长（CM 高度估算修正）时按新值重算
 *   上限，避免把「估算偏小」记成红；真撞上限就返回 `exceededMaxSteps`，由调用方明写
 *   「超步数 N 步」，**不许静默截断**。真守卫是 timeout（900s）＋触底断言。
 *
 * **为什么不改 `sweepToEnd`**：它是 v1.6 L2／E2 的原文协议面，红绿两跑必须可比；
 * 新契约腿另开一条，避免把已取证的旧腿一起改掉。
 */
async function sweepWithContract(
  page: Page,
  /** 判据 v1.8 ④ 的包含性证明需要块表；`dupIndices` 决定哪些屏算「含 dup 块」。 */
  device: { readonly blockStarts: readonly number[]; readonly dupIndices: readonly number[] },
): Promise<SweepContractResult> {
  return page.evaluate(
    async (cfg: {
      readonly budgetFactor: number
      readonly recheckFrames: number
      readonly blockStarts: readonly number[]
      readonly dupIndices: readonly number[]
    }) => {
      const scroller = document.querySelector('.cm-scroller')
      if (scroller === null) throw new Error('找不到 .cm-scroller——装置错（页面没挂编辑器）')
      const nextFrame = (): Promise<void> =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      const waitFrames = async (n: number): Promise<void> => {
        for (let i = 0; i < n; i += 1) await nextFrame()
      }
      const clientHeight = scroller.clientHeight
      if (clientHeight <= 0) {
        throw new Error('装置错：.cm-scroller clientHeight=0（布局没起来），步数预算无法现算')
      }
      const stepPx = Math.max(1, Math.floor(clientHeight * 0.8))
      const theoryOf = (scrollHeight: number): number =>
        Math.ceil(Math.max(0, scrollHeight - clientHeight) / stepPx) + 1
      const scrollHeightStart = scroller.scrollHeight
      let scrollHeightNow = scrollHeightStart
      let theorySteps = theoryOf(scrollHeightNow)
      let maxSteps = Math.ceil(theorySteps * cfg.budgetFactor)
      let scrollHeightGrowth = 0
      const dupSet = new Set(cfg.dupIndices)
      /** 判据 v1.8 ④：本屏视口与块表有交集的块序号集（升序；空集＝给不出包含性证明）。 */
      const visibleIndicesOf = (viewport: {
        readonly docLength: number
        readonly visibleRanges: readonly { readonly from: number; readonly to: number }[]
      }): number[] => {
        const out: number[] = []
        for (let i = 0; i < cfg.blockStarts.length; i += 1) {
          const from = cfg.blockStarts[i] as number
          const to =
            i + 1 < cfg.blockStarts.length ? (cfg.blockStarts[i + 1] as number) : viewport.docLength
          if (viewport.visibleRanges.some((r) => r.from < to && from < r.to)) out.push(i)
        }
        return out
      }
      /** 视口里「仍是源码形态」的二级标题行（活动行按设计露源码，豁免）。 */
      const rawHeadingLines = (): string[] => {
        const out: string[] = []
        for (const el of Array.from(document.querySelectorAll('.cm-line'))) {
          if (el.classList.contains('cm-activeLine')) continue
          const text = el.textContent ?? ''
          if (text.startsWith('## ')) out.push(text)
        }
        return out
      }
      const blockIndexOf = (text: string): number => {
        const match = /第 (\d+) 块/.exec(text)
        return match === null ? -1 : Number(match[1])
      }
      const violations: SweepViolation[] = []
      const dupCovered = new Set<number>()
      let steps = 0
      let monotonic = true
      let screensWithRaw = 0
      let maxRawPerScreen = 0
      let recheckedScreens = 0
      let rawWhileBuilt = 0
      let screensWithRange = 0
      let screensWithZeroBlocks = 0
      let viewportNullSteps = 0
      let minVisibleBlocks = Number.POSITIVE_INFINITY
      let maxVisibleBlocks = 0
      let screensCoveringDup = 0
      const snapshot = (
        reachedBottom: boolean,
        exceededMaxSteps: boolean,
      ): SweepContractResult => ({
        steps,
        reachedBottom,
        monotonic,
        violations,
        screensWithRaw,
        maxRawPerScreen,
        recheckedScreens,
        rawWhileBuilt,
        screensWithRange,
        screensWithZeroBlocks,
        viewportNullSteps,
        minVisibleBlocks: screensWithRange === 0 ? 0 : minVisibleBlocks,
        maxVisibleBlocks,
        screensCoveringDup,
        dupBlocksCovered: dupCovered.size,
        stepPx,
        theorySteps,
        maxSteps,
        scrollHeightGrowth,
        scrollHeightStart,
        scrollHeightEnd: scroller.scrollHeight,
        exceededMaxSteps,
      })

      for (;;) {
        const before = scroller.scrollTop
        scroller.scrollTop = Math.min(scroller.scrollHeight, before + stepPx)
        await waitFrames(2)
        steps += 1
        if (scroller.scrollTop < before) monotonic = false
        /** 判据 v1.8 ④ 的每屏读数：本屏包含性证明（缺它，②的「没露源码行」可能只是「不含该块」）。 */
        let screenI0 = -1
        let screenI1 = -1
        let screenBlocks = 0
        let screenDup = false
        const viewport = window.__mdstudioTest?.getViewport?.() ?? null
        if (viewport === null) {
          viewportNullSteps += 1
        } else {
          const indices = visibleIndicesOf(viewport)
          screenBlocks = indices.length
          if (indices.length === 0) {
            screensWithZeroBlocks += 1
          } else {
            screensWithRange += 1
            screenI0 = indices[0] as number
            screenI1 = indices[indices.length - 1] as number
            minVisibleBlocks = Math.min(minVisibleBlocks, indices.length)
            maxVisibleBlocks = Math.max(maxVisibleBlocks, indices.length)
            const dupHere = indices.filter((i) => dupSet.has(i))
            if (dupHere.length > 0) {
              screenDup = true
              screensCoveringDup += 1
              for (const i of dupHere) dupCovered.add(i)
            }
          }
        }

        // CM 的高度估算会随滚动修正（scrollHeight 变）：按新几何抬上限，别把估算偏小记成红
        if (scroller.scrollHeight !== scrollHeightNow) {
          scrollHeightGrowth += 1
          scrollHeightNow = scroller.scrollHeight
          theorySteps = theoryOf(scrollHeightNow)
          maxSteps = Math.ceil(theorySteps * cfg.budgetFactor)
        }

        const raw = rawHeadingLines()
        if (raw.length > 0) {
          screensWithRaw += 1
          maxRawPerScreen = Math.max(maxRawPerScreen, raw.length)
          await waitFrames(cfg.recheckFrames)
          recheckedScreens += 1
          const statsAtRecheck = window.__mdstudioTest?.getDecorationBuildStats?.() ?? null
          for (const text of rawHeadingLines()) {
            const bi = blockIndexOf(text)
            const builtCount =
              statsAtRecheck === null || bi < 0 ? -1 : (statsAtRecheck.perBlock[bi] ?? 0)
            // v1.8.4 读数订正：计数不受 50 条日志上限截断（上限只为日志体积），否则
            // `rawWhileBuilt` 最多等于 50、不是真实条数。只记不判。
            if (builtCount > 0) rawWhileBuilt += 1
            if (violations.length >= 50) continue // 上限只为日志体积，不改变判据
            violations.push({
              step: steps,
              blockIndex: bi,
              text: text.slice(0, 60),
              i0: screenI0,
              i1: screenI1,
              blockCount: screenBlocks,
              coveredDup: screenDup,
              builtCount,
            })
          }
        }

        const atBottom = scroller.scrollTop + clientHeight >= scroller.scrollHeight - 1
        if (atBottom) return snapshot(true, false)
        if (scroller.scrollTop === before) return snapshot(false, false) // 卡死＝装置错
        if (steps >= maxSteps) return snapshot(false, true) // 真撞上限：调用方明写「超步数」
      }
    },
    {
      budgetFactor: SWEEP_BUDGET_FACTOR,
      recheckFrames: SWEEP_RECHECK_FRAMES,
      blockStarts: device.blockStarts,
      dupIndices: device.dupIndices,
    },
  )
}

/** 采样结果单行机读（日志是唯一可引用来源；不接管道，EXIT 单落文件）。 */
function logJson(tag: string, payload: unknown): void {
  console.log(`${tag} ${JSON.stringify(payload)}`)
}

// ---------------------------------------------------------------- 壳外：不进 test.fail() 壳
//
// 大部分是「修前即绿」的装置自证与守卫（S1／L1–L5／E2）；**例外是 L2-B**（v1.7 新契约腿）：
// 视口化（`9a94875`）已入仓，L2-B 是**树上生效的现行验收项**，不再是待实现面——所以 describe
// 标题写「壳外含现行验收项」，不写「旧树必红」（否则后来人会以为壳外都表示修前即绿）。
// 它的红证据取自**父提交 `9a94875^` 的干净 worktree**（装载窗 `B=N`、防虚断言先红），
// 不拿脏树或现树冒充。它不进壳的理由同其它壳外项：`test.fail()` 会把「红」洗成
// expected to fail，而这条腿正是要当门用——红绿必须显式可见。

test.describe('M1-103 装置与守卫（壳外含现行验收项）', () => {
  test('S1 装置形状自证：resetVerified／stats 非 null／doc 长度／pageErrors 0', async ({ page }) => {
    test.setTimeout(180_000)
    const s = await sample(page, 1200, 'A-setText')
    // 这些全部是「装置没坏」的自证，不是产品判据；坏了＝invalid，不是红
    expect(s.resetVerified, 'reset 后计数器未清零——装置错').toBe(true)
    expect(s.total, 'total 为 0：链路没走到构建点，装置或链路错').toBeGreaterThan(0)
    expect(s.perBlock.length).toBeGreaterThan(0)
    // 1200 单元 × 2 块 ＋ 1 个文档标题块（判据 §3.2；首跑漏了标题块，期望写错，不是实现让步）
    expect(s.N).toBe(2401)
    logJson('QA-SCOPE-SHAPE', { N: s.N, B: s.B, V: s.V, k: s.k, total: s.total, max: s.maxPerBlock })

    // 判据 §3.4 同视口互证：invalid 类必须壳外判（进了 test.fail 壳会被读成 expected to fail）
    const small = await sample(page, 120, 'A-setText')
    logJson('QA-SCOPE-VDRIFT', { V120: small.V, V1200: s.V, delta: Math.abs(small.V - s.V) })
    expect(
      Math.abs(small.V - s.V),
      `同视口互证失败：V(120)=${small.V} vs V(1200)=${s.V}——视口漂移，ρ 不可比（invalid）`,
    ).toBeLessThanOrEqual(V_DRIFT_MAX)
  })

  test('L1 首屏可见块全有装饰标记（无源码形态标题）', async ({ page }) => {
    test.setTimeout(180_000)
    await sample(page, 1200, 'A-setText')
    const h = await headingReadout(page)
    expect(h.raw, `视口内出现源码形态的标题行（块未被装饰）：${JSON.stringify(h.raw)}`).toEqual([])
    expect(h.rendered, '视口内渲染出来的标题块过少——构建范围被砍到近乎 0').toBeGreaterThanOrEqual(3)
    expect(h.classSet.length, '首个标题块没有任何 cm-md-* 类：块级装饰没建出来').toBeGreaterThan(0)
    logJson('QA-SCOPE-L1', { rendered: h.rendered, firstClass: h.firstClass, classSet: h.classSet })
  })

  test('L2 逐屏穿越后每块均已构建（判据 v1.6 穿越协议）', async ({ page }) => {
    test.setTimeout(240_000)
    const s = await sample(page, 1200, 'A-setText')
    const sweep = await sweepToEnd(page)
    expect(sweep.reachedBottom, '逐屏穿越未触底——装置错，读数作废').toBe(true)

    const after = await page.evaluate(() => window.__mdstudioTest?.getDecorationBuildStats?.() ?? null)
    if (after === null) throw new Error('L2 装置错：穿越后计数器返回 null')
    expect(after.perBlock.length, '表长 < 全文块数：有块从未构建').toBe(s.blockStarts.length)
    const zero = after.perBlock.map((n, i) => (n > 0 ? -1 : i)).filter((i) => i >= 0)
    expect(zero, `穿越后仍有块从未构建（前 5 个序号）：${JSON.stringify(zero.slice(0, 5))}`).toEqual([])
    logJson('QA-SCOPE-L2', { steps: sweep.steps, blocks: after.perBlock.length, total: after.total })
  })

  /**
   * 判据 v1.7 §5.1（M1-121 面1 新契约腿，Chief 2026-11-20 令）：视口化之后旧契约
   * 「装载帧整篇建齐」作废，替代它的是「逐屏滚到底，每块最终都建过、装饰齐」。
   *
   * **这是门，不是补充**：写虚了就＝0.14.0 没有「整篇被覆盖」的证据。所以三步缺一不可：
   * ① 防虚——先证装载窗真的视口化了（修前形态＝全篇 `B=N`，这一步先红）；
   * ② 穿越——每屏不露源码标题行（`## ` 开头的非活动行），违规再等 6 帧复核；
   * ③ 触底——**每个 distinct 内容都建过**（v1.8 分母；本装置全 distinct ⇒ 表长＝N 且无零项）＋
   * doc 未被改动。
   *
   * 装置＝B 腿真开档（`openDocument` → 新标签 → `EditorState.create`），5000 单元 plain
   * ＝`N=10001` 块。**步数预算现量**（Chief 2026-11-20 复核）：装载后量 `scrollHeight/clientHeight`
   * 算理论步数、上限＝理论 ×1.5，不写死；真守卫是 timeout **900s** ＋ 触底断言。进批次总门禁。
   */
  test('L2-B 5000 档 B 腿（真开档）：先证视口化 → 逐屏滚到底每块建过、无源码标题行', async ({
    page,
  }) => {
    test.setTimeout(900_000)
    const s = await sample(page, 5000, 'B-openDocument')
    logJson('QA-SCOPE-L2B-LOAD', {
      leg: s.leg,
      N: s.N,
      builtAtLoad: s.B,
      V: s.V,
      total: s.total,
      loadMs: s.loadMs,
      decorateTotalMs: s.decorateTotalMs,
    })

    // 装置形状：plain 5000 单元＝2×5000+1 块（含文档标题块，判据 §3.2）
    expect(s.N, 'fixture 形状漂了：plain 5000 单元应得 N=10001').toBe(10001)
    // ① 防虚：装载沉淀点后构建块数必须远小于 N——否则「滚完全建齐」是空判据
    expect(s.B, '装载窗一块都没建：范围被砍成 0，不是视口化生效（L1 同型反例）').toBeGreaterThan(0)
    expect(
      s.B,
      `装载窗已建 ${s.B} 块 > ${LOAD_WINDOW_MAX_BLOCKS}（N=${s.N}）：视口化未生效，后面的「每块建过」是空判据`,
    ).toBeLessThanOrEqual(LOAD_WINDOW_MAX_BLOCKS)

    const firsts = distinctFirstIndices(s.keys)
    const dups = dupIndices(s.keys)
    const sweep = await sweepWithContract(page, { blockStarts: s.blockStarts, dupIndices: dups })
    await settle(page)

    const stats = await page.evaluate(
      () => window.__mdstudioTest?.getDecorationBuildStats?.() ?? null,
    )
    if (stats === null) throw new Error('L2-B 装置错：穿越后计数器返回 null（未 enable）')
    const docLength = await page.evaluate(() => window.__mdstudioTest?.getMarkdown()?.length ?? -1)
    const zero = stats.perBlock.map((n, i) => (n > 0 ? -1 : i)).filter((i) => i >= 0)
    /** 判据 v1.8 ①：判齐分母＝distinct 内容首现块，`?? 0` 表示「表里没有＝从未建过」。 */
    const unbuiltDistinct = firsts.filter((i) => (stats.perBlock[i] ?? 0) === 0)
    const tail = await headingReadout(page)

    logJson('QA-SCOPE-L2B-SWEEP', {
      steps: sweep.steps,
      reachedBottom: sweep.reachedBottom,
      exceededMaxSteps: sweep.exceededMaxSteps,
      // 步数预算（现量，不写死）：单步 px／理论步数／上限／scrollHeight 增长读数
      stepPx: sweep.stepPx,
      theorySteps: sweep.theorySteps,
      maxSteps: sweep.maxSteps,
      scrollHeightStart: sweep.scrollHeightStart,
      scrollHeightEnd: sweep.scrollHeightEnd,
      scrollHeightGrowth: sweep.scrollHeightGrowth,
      monotonic: sweep.monotonic,
      blocks: stats.perBlock.length,
      zeroCount: zero.length,
      total: stats.total,
      // 判据 v1.8：distinct／dup 分母与逐屏包含性证明读数（④ 的可核字段）
      distinct: s.distinct,
      dup: s.dup,
      unbuiltDistinct,
      screensWithRange: sweep.screensWithRange,
      screensWithZeroBlocks: sweep.screensWithZeroBlocks,
      viewportNullSteps: sweep.viewportNullSteps,
      minVisibleBlocks: sweep.minVisibleBlocks,
      maxVisibleBlocks: sweep.maxVisibleBlocks,
      screensCoveringDup: sweep.screensCoveringDup,
      dupBlocksCovered: sweep.dupBlocksCovered,
      screensWithRaw: sweep.screensWithRaw,
      recheckedScreens: sweep.recheckedScreens,
      rawWhileBuilt: sweep.rawWhileBuilt,
      maxRawPerScreen: sweep.maxRawPerScreen,
      violations: sweep.violations,
      tailRaw: tail.raw,
      docLength,
      textLength: s.textLength,
    })

    // 观测窗内不得有 doc 变更（`perBlock` 序号会串块，判据 §2）
    expect(docLength, '穿越窗内 doc 变了：perBlock 序号串块，读数作废').toBe(s.textLength)
    // 步数预算：撞上限要明写「超步数 N 步」，不许静默截断（Chief 2026-11-20 复核口径）
    expect(
      sweep.reachedBottom,
      sweep.exceededMaxSteps
        ? `超步数 ${sweep.steps} 步仍未触底（上限 ${sweep.maxSteps}＝理论 ${sweep.theorySteps} 步×1.5，` +
            `stepPx=${sweep.stepPx}、scrollHeight ${sweep.scrollHeightStart}→${sweep.scrollHeightEnd}）：` +
            '装置/协议红，不是产品红——先核 scrollHeight 是否还在长'
        : `逐屏穿越未触底（scrollTop 一次都没增长，卡死）——装置错，读数作废（步数 ${sweep.steps}）`,
    ).toBe(true)
    expect(sweep.monotonic, 'scrollTop 出现回退（只增不回被破坏）').toBe(true)
    // 判据 v1.8 ④（硬边界）：每屏都要给出包含性证明，否则 ② 的「没露源码行」可能是「不含该块」
    expect(
      sweep.viewportNullSteps,
      `④ 包含性证明缺失：有 ${sweep.viewportNullSteps} 屏 getViewport() 返回 null——该屏不许下 ② 的断言`,
    ).toBe(0)
    expect(
      sweep.screensWithZeroBlocks,
      `④ 包含性证明缺失：有 ${sweep.screensWithZeroBlocks} 屏视口与块表交集为空——该屏不许下 ② 的断言`,
    ).toBe(0)
    expect(sweep.screensWithRange, `④ 区间读数不完整：${sweep.screensWithRange} 屏有区间 / 共 ${sweep.steps} 屏`).toBe(
      sweep.steps,
    )
    // ② 每屏不露源码标题行（6 帧复核后仍在才记；违规项自带 i0/i1/coveredDup）
    expect(
      sweep.violations,
      `逐屏出现源码形态标题行（除活动行外）：${JSON.stringify(sweep.violations.slice(0, 5))}`,
    ).toEqual([])
    // ① distinct 判齐（v1.8：分母＝distinct，不砍 99%）。本装置全 distinct，所以等价于表长＝N 且无零项——
    // 先把「装置前提」显式断言出来，免得后来人把表长断言误用到 dup 装置上（表长只到最高已建序号＋1）。
    expect(s.distinct, 'v1.8 装置前提破了：plain fixture 每块内容唯一（distinct=N）').toBe(s.N)
    expect(s.dup, 'v1.8 装置前提破了：plain fixture 不该有 dup 块（dup 面由 L2-C 行使）').toBe(0)
    expect(stats.perBlock.length, '表长 < 全文块数：有块从未构建（滚动没把整篇带过视口）').toBe(s.N)
    expect(zero, `穿越后仍有块从未构建（前 5 个序号）：${JSON.stringify(zero.slice(0, 5))}`).toEqual(
      [],
    )
    expect(
      unbuiltDistinct,
      `① distinct 判齐红：${unbuiltDistinct.length}/${s.distinct} 个 distinct 内容从未建过：` +
        `${JSON.stringify(unbuiltDistinct.slice(0, 10))}（判据 v1.8 ①，不砍 99%）`,
    ).toEqual([])
    expect(
      tail.raw,
      `触底沉淀后视口内仍有源码形态标题行：${JSON.stringify(tail.raw)}`,
    ).toEqual([])
  })

  /**
   * 判据 v1.8 §5.2（新腿）：**同文块（dup）装置**——把 ②③ 从空判据变成真判据。
   *
   * 背景（Chief 2026-11-20 解令裁定，Runner 四问定性 (c)）：47k 真开档滚到底 1233/1244，缺的 11 块
   * 是**零建但已装饰**（装饰缓存按内容 key 命中，命中路径直推 specs）。所以 dup 块在 `perBlock` 里
   * **不占位**——这条腿因此不判表长，只判：distinct 代表项建过（`perBlock[i] ?? 0`）、dup 块可见时
   * 不露源码行（含包含性证明）、同文块装饰与首块同形。
   *
   * 装置：`dupDocOf(60)`＝`## 重复块`＋`这一块内容完全相同。` 重复 60 轮 ⇒ `N=121`、distinct＝3、
   * dup＝118。标题行同文 ⇒ 页内解析不出块序号，块定位**只走视口区间**（判据 ④）。
   */
  test('L2-C 同文块（dup）腿：distinct 建过、dup 可见时不露源码行、同文块与首块同形', async ({
    page,
  }) => {
    test.setTimeout(300_000)
    const units = 60
    const device = dupDocOf(units)
    const s = await sample(page, units, 'B-openDocument', 'plain', device)
    const firsts = distinctFirstIndices(s.keys)
    const dups = dupIndices(s.keys)
    logJson('QA-SCOPE-L2C-LOAD', {
      N: s.N,
      distinct: s.distinct,
      dup: s.dup,
      builtAtLoad: s.B,
      V: s.V,
      total: s.total,
      loadMs: s.loadMs,
      decorateTotalMs: s.decorateTotalMs,
    })

    // 装置形状自证（写错了＝invalid，不是产品红）
    expect(s.N, 'dup 装置形状漂了：60 单元应得 N=121').toBe(2 * units + 1)
    expect(s.distinct, 'dup 装置 distinct 应为 3（文档标题／标题行／段落各一条）').toBe(3)
    expect(s.dup, 'dup 装置 dup 应为 N−distinct＝118').toBe(s.N - 3)
    // ① 防虚：装载窗只建视口量级（与 L2-B 同口径，≤50）
    expect(s.B, '装载窗一块都没建：范围被砍成 0，不是视口化生效').toBeGreaterThan(0)
    expect(
      s.B,
      `装载窗已建 ${s.B} 块 > ${LOAD_WINDOW_MAX_BLOCKS}（N=${s.N}）：视口化未生效，后面的判齐是空判据`,
    ).toBeLessThanOrEqual(LOAD_WINDOW_MAX_BLOCKS)

    // ③ 同文块装饰与首块逐项一致（v1.8.1：按内容键分组，组内逐行比，与标题层级无关）
    const shapes = await headingShapes(page)
    expect(shapes.samples, '首屏没有任何已渲染标题块——装置错（视口没覆盖标题行）').toBeGreaterThan(0)
    const dupKey = (device.keys[1] ?? '').replace(/^#{1,6}[ \t]*/, '').trim()
    const byKey = new Map<string, string[]>()
    for (const row of shapes.rows) {
      const list = byKey.get(row.key) ?? []
      list.push(row.shape)
      byKey.set(row.key, list)
    }
    const dupShapes = byKey.get(dupKey) ?? []
    const groups = Array.from(byKey, ([key, list]) => ({
      key,
      count: list.length,
      first: list[0] ?? '',
      drift: list.filter((shape) => shape !== (list[0] ?? '')),
    }))
    const allDrift = groups.flatMap((group) => group.drift)
    logJson('QA-SCOPE-L2C-SHAPES', {
      samples: shapes.samples,
      dupKey,
      dupCount: dupShapes.length,
      dupShape: dupShapes[0] ?? '',
      groups,
      allDrift,
    })
    // ④' 包含性前提：首屏必须真的渲染出 ≥2 个同文块，否则「与首块一致」无对象可判
    expect(
      dupShapes.length,
      `③ 首屏只渲染了 ${dupShapes.length} 个同文块「${dupKey}」——比较对象不足，③ 会退化成空判据（装置/视口可疑）`,
    ).toBeGreaterThanOrEqual(2)
    expect(dupShapes[0] ?? '', '同文块没有任何 cm-md-* 类：块级装饰没建出来').not.toBe('')
    // ③ 同文块与首块（该内容首现行）逐项一致；顺带所有同键行一致
    expect(
      allDrift,
      `③ 同文块装饰与首块不一致：${JSON.stringify(groups.filter((group) => group.drift.length > 0).slice(0, 3))}`,
    ).toEqual([])

    const sweep = await sweepWithContract(page, { blockStarts: s.blockStarts, dupIndices: dups })
    await settle(page)

    const stats = await page.evaluate(
      () => window.__mdstudioTest?.getDecorationBuildStats?.() ?? null,
    )
    if (stats === null) throw new Error('L2-C 装置错：穿越后计数器返回 null（未 enable）')
    const docLength = await page.evaluate(() => window.__mdstudioTest?.getMarkdown()?.length ?? -1)
    const unbuiltDistinct = firsts.filter((i) => (stats.perBlock[i] ?? 0) === 0)
    /** 读数（不作门）：dup 块里真正被建过的数量——0 即 (c) 形态（缓存全命中），只记不判。 */
    const dupBuilt = dups.filter((i) => (stats.perBlock[i] ?? 0) > 0)

    logJson('QA-SCOPE-L2C-SWEEP', {
      steps: sweep.steps,
      reachedBottom: sweep.reachedBottom,
      exceededMaxSteps: sweep.exceededMaxSteps,
      monotonic: sweep.monotonic,
      // dup 装置**不判表长**（命中不占位）：只记实际长度作读数
      perBlockLen: stats.perBlock.length,
      blocks: s.N,
      distinct: s.distinct,
      dup: s.dup,
      unbuiltDistinct,
      dupBuiltCount: dupBuilt.length,
      total: stats.total,
      screensWithRange: sweep.screensWithRange,
      screensWithZeroBlocks: sweep.screensWithZeroBlocks,
      viewportNullSteps: sweep.viewportNullSteps,
      minVisibleBlocks: sweep.minVisibleBlocks,
      maxVisibleBlocks: sweep.maxVisibleBlocks,
      screensCoveringDup: sweep.screensCoveringDup,
      dupBlocksCovered: sweep.dupBlocksCovered,
      screensWithRaw: sweep.screensWithRaw,
      recheckedScreens: sweep.recheckedScreens,
      maxRawPerScreen: sweep.maxRawPerScreen,
      violations: sweep.violations,
      docLength,
      textLength: s.textLength,
    })

    expect(docLength, '穿越窗内 doc 变了：perBlock 序号串块，读数作废').toBe(s.textLength)
    expect(
      sweep.reachedBottom,
      sweep.exceededMaxSteps
        ? `超步数 ${sweep.steps} 步仍未触底（上限 ${sweep.maxSteps}）——装置/协议红，不是产品红`
        : `逐屏穿越未触底（卡死）——装置错，读数作废（步数 ${sweep.steps}）`,
    ).toBe(true)
    expect(sweep.monotonic, 'scrollTop 出现回退（只增不回被破坏）').toBe(true)
    // ④ 包含性证明（硬边界）：每屏都必须给出区间；且必须有屏真的含 dup 块，否则 ② 无对象可判
    expect(sweep.viewportNullSteps, `④ 有 ${sweep.viewportNullSteps} 屏 getViewport() 为 null`).toBe(0)
    expect(
      sweep.screensWithZeroBlocks,
      `④ 有 ${sweep.screensWithZeroBlocks} 屏视口与块表交集为空`,
    ).toBe(0)
    expect(
      sweep.screensCoveringDup,
      '② 空判据风险：穿越全程没有任何一屏含 dup 块——本腿失去了判 ② 的对象（装置/协议可疑）',
    ).toBeGreaterThan(0)
    // ② dup 块可见时不露源码标题行
    expect(
      sweep.violations,
      `② dup 块可见处出现源码形态标题行：${JSON.stringify(sweep.violations.slice(0, 5))}`,
    ).toEqual([])
    // ① distinct 判齐（缺位＝未建：`?? 0`）
    expect(
      unbuiltDistinct,
      `① distinct 判齐红：${unbuiltDistinct.length}/${s.distinct} 个 distinct 内容从未建过：` +
        `${JSON.stringify(unbuiltDistinct)}`,
    ).toEqual([])
  })

  test('L3 滚入远块 ≤2 帧补色、零跌（J1 同形逐帧观测）', async ({ page }) => {
    test.setTimeout(180_000)
    await sample(page, 1200, 'A-setText')

    const probe = await page.evaluate(async () => {
      const scroller = document.querySelector('.cm-scroller')
      if (scroller === null) throw new Error('找不到 .cm-scroller——装置错')
      const tick = (): Promise<void> =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      // 装置订正（v1.8.4，2026-11-20）：原装置只收「已装饰」的 `cm-md-h[1-6]` 行，
      // 滚入后仍是裸源码的块对它完全不可见，于是只能报「装置错」——同轮 L2-B 机读
      // 952/958 屏露源码，这里却是 target=null（green-20261120T161022Z.log）。改为按
      // 内容「第 N 块」收所有 `.cm-line`：行出现＝进 DOM，`cm-md-h*` 出现＝补色。
      // 这是**装置写错订正**（让它能看见裸块），不是放宽：≤2 帧门槛与四条断言一字未改。
      const blockLines = (): Element[] =>
        Array.from(document.querySelectorAll('.cm-line')).filter((el) =>
          /第 (\d+) 块/.test(el.textContent ?? ''),
        )
      const indexOf = (el: Element): number => {
        const match = /第 (\d+) 块/.exec(el.textContent ?? '')
        return match === null ? -1 : Number(match[1])
      }
      // 滚前已进 DOM 的块（不论裸/已装饰）都算「旧的」，滚入的才是新块
      const seen = new Set(blockLines().map(indexOf).filter((i) => i >= 0))
      scroller.scrollTop = scroller.scrollHeight * 0.5

      let target: number | null = null
      let appearFrame = -1
      let coloredFrame = -1
      let rawAtAppear: boolean | null = null
      const markers: number[] = []
      for (let frame = 1; frame <= 120; frame += 1) {
        await tick()
        const lines = blockLines()
        if (target === null) {
          const fresh = lines.filter((el) => {
            const i = indexOf(el)
            return i >= 0 && !seen.has(i)
          })
          if (fresh.length > 0) {
            target = indexOf(fresh[0] as Element)
            appearFrame = frame
            rawAtAppear = !Array.from((fresh[0] as Element).classList).some((c) =>
              /^cm-md-h[1-6]$/.test(c),
            )
          }
        }
        const anchor = lines.find((el) => indexOf(el) === target)
        const own = anchor === undefined ? 0 : Array.from(anchor.classList).filter((c) => c.startsWith('cm-md-')).length
        const inner = anchor === undefined ? 0 : anchor.querySelectorAll('[class*="cm-md-"]').length
        markers.push(own + inner)
        const last = markers[markers.length - 1] ?? 0
        if (coloredFrame < 0 && last > 0) coloredFrame = frame
        if (coloredFrame >= 0 && frame >= coloredFrame + 6) break
      }

      const coloredIdx = markers.findIndex((c) => c > 0)
      let dipIdx = -1
      for (let i = coloredIdx + 1; i < markers.length; i += 1) {
        if (markers[i] === 0) {
          dipIdx = i
          break
        }
      }
      const flash = dipIdx >= 0 && markers.slice(dipIdx + 1).some((c) => c > 0)
      return {
        target,
        appearFrame,
        coloredFrame,
        rawAtAppear,
        flash,
        dips: dipIdx >= 0 ? 1 : 0,
        samples: markers.length,
        markersTail: markers.slice(0, 12),
      }
    })

    // v1.8.4 读数时机订正：先落机读行再断言。原顺序断言先抛，`QA-SCOPE-L3` 永不落盘，
    // 红跑只剩 `coloredFrame=-1`，看不到 `appearFrame`／`rawAtAppear`／`markersTail`
    // （green-20261120T162644Z.log 实证）。这是**读数时机订正，只记不判**：四条断言与
    // ≤2 帧门槛一字未改。
    logJson('QA-SCOPE-L3', probe)
    expect(probe.target, '滚动后 120 帧内没有新块进入 DOM——装置错').not.toBeNull()
    expect(probe.coloredFrame, '滚入块始终没出现装饰标记（补色失败）').toBeGreaterThan(0)
    expect(probe.coloredFrame - probe.appearFrame, '滚入块补色帧差 >2（判据 §5 L3）').toBeLessThanOrEqual(2)
    expect(probe.flash, '锚点块出现「有→0→有」闪白').toBe(false)
    expect(probe.dips, '锚点块装饰标记跌到 0').toBe(0)
  })

  test('L4 稳定后 2s 静置构建增量 0', async ({ page }) => {
    test.setTimeout(180_000)
    await sample(page, 1200, 'A-setText')
    await page.evaluate(() => window.__mdstudioTest?.resetDecorationBuildStats?.())
    await page.waitForTimeout(2000)
    const idle = await page.evaluate(() => window.__mdstudioTest?.getDecorationBuildStats?.() ?? null)
    if (idle === null) throw new Error('L4 装置错：静置后计数器返回 null')
    expect(idle.total, '静置 2s 内仍有块构建（后台泵偷偷把全篇建完）').toBe(0)
    expect(idle.perBlock.filter((n) => n > 0)).toEqual([])
  })

  test('L5 计数器自洽（total＝sum(perBlock)、max 派生、null 不当绿）', async ({ page }) => {
    test.setTimeout(180_000)
    const s = await sample(page, 1200, 'A-setText')
    const sum = s.perBlock.reduce((a, b) => a + b, 0)
    const max = s.perBlock.length === 0 ? 0 : Math.max(...s.perBlock)
    expect(s.total, 'total ≠ sum(perBlock)：计数器自相矛盾').toBe(sum)
    expect(s.maxPerBlock, 'maxPerBlockSinceReset 不是 perBlock 的最大值').toBe(max)
    expect(s.perBlock.every((n) => Number.isInteger(n) && n >= 0)).toBe(true)
  })

  test('E2 装载＋穿越两窗三数同报（防只移位；无阈值，只锁「三数必须同时给」）', async ({ page }) => {
    test.setTimeout(300_000)
    const s = await sample(page, 1200, 'A-setText')
    const loadWindow = {
      decorateTotalMs: s.decorateTotalMs,
      buildsTotal: s.total,
      longtaskCount: s.longtask.count,
      longtaskMax: s.longtask.max,
      builtBlocks: s.B,
    }

    // 只重置阶段计时与长帧观察器：装饰计数器**不重置**，穿越后要看的是累计覆盖（＝N）
    await page.evaluate(() => window.__mdstudioTest?.resetBuildPhaseStats?.())
    await resetLongtask(page)
    const sweep = await sweepToEnd(page)
    expect(sweep.reachedBottom, 'E2 逐屏穿越未触底——装置错').toBe(true)

    const stats = await page.evaluate(() => window.__mdstudioTest?.getDecorationBuildStats?.() ?? null)
    const phases = await page.evaluate(() => window.__mdstudioTest?.getBuildPhaseStats?.() ?? null)
    if (stats === null || phases === null) throw new Error('E2 装置错：计数器或阶段计时返回 null')
    const lt = await readLongtask(page)

    const crossWindow = {
      decorateTotalMs: phases.phases.decorateBuild.totalMs,
      buildsTotal: stats.total - loadWindow.buildsTotal,
      longtaskCount: lt.count,
      longtaskMax: lt.max,
      coveredBlocks: stats.perBlock.filter((n) => n > 0).length,
    }

    // 三数同轮同报（判据 §4.1 E2：不许挑好看的一项；一降一升交 Chief 复判）
    logJson('QA-SCOPE-E2', { units: 1200, steps: sweep.steps, loadWindow, crossWindow })
    expect(typeof loadWindow.decorateTotalMs).toBe('number')
    expect(typeof crossWindow.decorateTotalMs).toBe('number')
    expect(crossWindow.coveredBlocks, '穿越后累计覆盖块数 ≠ N（有块从未在任何视口窗里被建）').toBe(s.N)
  })
})

// ------------------------------------------------- 按块数 vs 按可见区
//
// 2026-11-20 绿腿（`a1b2e9b`，`green-20261120T161022Z.log`）壳内四条的实况：
// - G1/G2、L7：`Expected to fail, but passed` ⇒ 产品已转绿，按 §6.2 **出壳**（断言一字未改）；
// - E1：判据 **v1.8.8**（Chief 2026-11-20 本群令）把 A 腿门定回 `twice === 0`——M1-126（裸条目
//   原位升级）落地后 `twice→0` 是**修复生效**、不是回归（v1.8.7 曾把门写成「`twice`＝该档围栏数」，
//   那条理由已被新令覆盖，见判据 §4.1／§11）。**E1-A 已于 2026-11-20 摘壳**：M1-126 落地后实跑得
//   `Expected to fail, but passed`，`twice` 1200 档 0、5000 档 0（`fencedInBuilt` 仍 6／7＝首建窗
//   未被动），断言一字未改。**E1-B ≤2133 是对照组，自始在壳外**——对照组不许进壳（2026-11-15 M1-21）。

test.describe('M1-103 装载期装饰构建范围（按块数 vs 按可见区）', () => {
  test('G1/G2 标度门：120 vs 1200，10× 块数只变 N', async ({ page }) => {
    test.setTimeout(300_000)
    const small = await sampleMedian(page, 120, 'A-setText')
    const big = await sampleMedian(page, 1200, 'A-setText')

    // 同视口互证（判据 §3.4）已挪到壳外 S1：invalid 类不许被本壳的 test.fail 吞掉；
    // 这里只判 k/ρ 两条硬门（门槛一字未动）。

    const k = big.B / big.V
    const rho = big.B / small.B
    logJson('QA-SCOPE-GATE', { B120: small.B, V120: small.V, B1200: big.B, V1200: big.V, k, rho })
    expect(k, `G1 红：k=${k.toFixed(2)} > ${K_MAX}（B=${big.B}, V=${big.V}）`).toBeLessThanOrEqual(K_MAX)
    expect(rho, `G2 红：ρ=${rho.toFixed(2)} > ${RHO_MAX}（B120=${small.B}, B1200=${big.B}）`).toBeLessThanOrEqual(RHO_MAX)
  })

  test('L7 A/B 两腿同形：B 腿（openDocument）1200 档 k ≤ 4', async ({ page }) => {
    test.setTimeout(300_000)
    const b = await sampleMedian(page, 1200, 'B-openDocument')
    const k = b.B / b.V
    logJson('QA-SCOPE-L7', { leg: b.leg, B: b.B, V: b.V, k, decorateTotalMs: b.decorateTotalMs })
    expect(k, `L7 红：B 腿 k=${k.toFixed(2)} > ${K_MAX}——修法只接到了 setText 一条入口`).toBeLessThanOrEqual(K_MAX)
  })

  // 判据 v1.8.8 §4.1（Chief 2026-11-20 本群令：「M1-126 落地后 twice→0 是修复生效……别让修复被报成回归」）：
  // A 腿门＝`twice === 0`，生效时点＝**M1-126（裸条目原位升级）合入之后**。
  // **已摘壳（2026-11-20）**：壳期依据＝修前／M1-121 修后实测 1200 档 6、5000 档 7（与 `=== 0` 矛盾）；
  // M1-126 落地后本机实跑报 `Expected to fail, but passed`、`twice` 两档均 0 ⇒ 按 §6.2 删壳转真断言。
  // `fencedInBuilt` 保留为**记账读数**：它量「该档首建窗里的围栏块数」（修后仍是 6／7），与门 0 并列
  // 落日志，用来证明「首建窗没被顺手动过」——它已不是门，门只看 twice。
  test('E1-A 两档：A 腿 twice→0（M1-126 裸条目原位升级）', async ({ page }) => {
    test.setTimeout(480_000)
    const a1200 = await sample(page, 1200, 'A-setText', 'fenced')
    const a5000 = await sample(page, 5000, 'A-setText', 'fenced')
    const f1200 = fencedInBuilt(a1200)
    const f5000 = fencedInBuilt(a5000)
    logJson('QA-SCOPE-E1', {
      aLeg1200: {
        twice: a1200.twice,
        fencedInBuilt: f1200,
        B: a1200.B,
        V: a1200.V,
        total: a1200.total,
        loadMs: a1200.loadMs,
      },
      aLeg5000: {
        twice: a5000.twice,
        fencedInBuilt: f5000,
        B: a5000.B,
        V: a5000.V,
        total: a5000.total,
        loadMs: a5000.loadMs,
      },
      gate: 0,
      note:
        'v1.8.8：A 腿门＝twice==0（生效时点＝M1-126 合入后）；fencedInBuilt 降为记账读数（修后仍 6／7，证首建窗未被动）',
      readings:
        '(N,B,twice,fencedInBuilt) 实读 2026-11-20：1200 档 (1200,20,6,6)、5000 档 (5000,22,7,7)',
    })
    expect(
      a5000.twice,
      `E1 红：A 腿 5000 档 twice=${a5000.twice} ≠ 0——M1-126 未落地时裸条目仍被删、ready 帧重建第二遍（首建窗围栏数 ${f5000}，作记账不作门）`,
    ).toBe(0)
    expect(
      a1200.twice,
      `E1 红：A 腿 1200 档 twice=${a1200.twice} ≠ 0（首建窗围栏数 ${f1200}，作记账不作门）`,
    ).toBe(0)
  })

  // 对照组，**留在壳外**（判据 §6.2／v1.8.8）：不碰待实现面的对照组进壳会被报
  // 「expected to fail, but passed」把整跑染红（2026-11-15 M1-21 踩坑）。
  // B 腿门**一字未动**（v1.8.8 定）：M1-126 只修「裸条目原位升级」，门拒条目仍走既有 M1-99
  // 复检链，B 腿归 0 不是 M1-126 能保证的——硬改成 0 会造「假红」；而修后实读 5 ≤ 2133 本就落在
  // 绿侧，不会把修复记成回归。
  test('E1-B 对照腿：B 腿 5000 档 twice ≤ 2133 不恶化（壳外）', async ({ page }) => {
    test.setTimeout(480_000)
    const b = await sample(page, 5000, 'B-openDocument', 'fenced')
    logJson('QA-SCOPE-E1-B', {
      bLeg: { twice: b.twice, B: b.B, V: b.V, total: b.total, loadMs: b.loadMs, fences: fencedInBuilt(b) },
      baseline: B_LEG_TWICE_BASELINE,
      note: 'v1.8.8：B 腿门不动（≤2133 不恶化），对照组留壳外',
      readings: '实读 2026-11-20：(5000,17,5,5)，5 ≤ 2133',
    })
    expect(
      b.twice,
      `E1 红：B 腿 5000 档 twice=${b.twice} 超过基线 ${B_LEG_TWICE_BASELINE}（对照腿恶化）`,
    ).toBeLessThanOrEqual(B_LEG_TWICE_BASELINE)
  })
})
