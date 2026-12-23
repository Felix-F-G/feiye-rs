/**
 * R4-5（移植旧 `HEHY/src/scripts/lib/test-docs-gate.mjs`；判据四条继承自旧 M1-223/#W391）：
 * test-docs 包的静态门——① 同版唯一（低版本清单可作夹具，须被同包清单引用；高版本一律红）；
 * ② 其余每条（含夹具）在同包清单正文按 basename 引用 ≥1；③ 白名单件（`使用说明.txt`/`README*`）
 * 末行「版本 x.y.z」= 包版本；④ 非 `--test-docs` 模式不调用本模块（verify-package 保持原行为）。
 *
 * 新仓适配（R4-5）：清单名/包版本支持预发布与 rN 修订后缀
 * （`2.0.0-beta.1-r3-acceptance.md`、`2.0.0-alpha.0-r2-acceptance.md`、`0.21.0-checklist.md` 等），
 * 版本比较按「数字核心 + 预发布/修订标识」逐段（`alpha.0 < alpha.1 < beta.1 < beta.1-r2 < beta.1-r3`）。
 *
 * 旧头注（保留作判据来源）：
 * #W391／#W392（Chief 2026-12-02 令）放宽一处：包内允许带**低版本清单当夹具**——1.5.1-acceptance.md
 * 中间那张六列表是锋哥唯一会卡死的触发素材，必须原样入包。原实现把「包内唯一清单」写死，
 * 出现两份命中即 `multiple` 直红，且版本取第一份，三件定案在旧门下不可能绿。
 *
 * 病：0.31.0 的 test-docs 包里塞了四份测试夹具，包内清单正文一字未提，出包链全绿放行——
 * 交付说明与包内容各走各的，用户按说明翻不到东西，谁也没核对过。
 *
 * 判据（①④ 为 #W391 改后口径，②③ 与既有字段一字不放宽）：
 *   ① 豁免仍只有两类：说明件白名单＝精确名 `使用说明.txt` ＋ 前缀 `README*`；以及
 *      **夹具豁免**——其余命中清单名的件里，版本**低于**包版本的算夹具，不参与「唯一」与
 *      「同版」两条，但必须被本包清单正文按 basename 引用（②）。版本**高于**包版本的
 *      清单件一律红（`TESTDOCS_CHECKLIST_FUTURE=`）。
 *      「本包清单」＝与**包版本**同版的那一份；包版本从 `使用说明.txt` 末行「版本 x.y.z」取，
 *      包内没有说明件时退回唯一清单版本。恰好一份同版 → 它即本包清单；0 份 → 红
 *      （`TESTDOCS_CHECKLIST=MISSING`）；≥2 份同版 → 红（`TESTDOCS_CHECKLIST=AMBIGUOUS count=<n>`）。
 *   ② 其余每条（含夹具）在同包清单正文里按 **basename** 出现 ≥1 次；0 引用即红，逐条打
 *      `TESTDOCS_UNREFERENCED=<条目名>`。夹具走同一机制，不另立字段。
 *   ③ 白名单件另核**末行**「版本 x.y.z」等于包版本；绿时打
 *      `TESTDOCS_WHITELISTED=<条目名> version=OK`，不符即红。
 *   ④ 不传 `--test-docs` 时行为与今天完全一致（本模块只在那个模式里被调用）。
 *
 * 纯函数面：只吃「包内相对路径＋文本内容」，不碰 fs／zip／进程——退出码与机读行由
 * `scripts/verify-package.mjs` 的 `--test-docs` 模式负责。这样单测能直接喂条目，
 * 不必为了造一个坏包去拼 zip。
 */

/**
 * 判据①：清单文件名形态。版本从这里取，不从别处猜。
 * 0.32.0 起 QA 的清单名改为 `<版本>-acceptance.md`（0.32.0／1.3.1／1.3.2／1.4.0 均是），
 * 旧名 `<版本>-checklist.md` 继续认——只放宽名字，不放宽「同版恰好一份」，两份同版照样红。
 */
const VERSION_BODY = '\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z]+(?:\\.[0-9A-Za-z]+)*)?(?:-r\\d+)?'
const CHECKLIST_PATTERN = new RegExp(`^(${VERSION_BODY})-(?:checklist|acceptance)\\.md$`)
/** 判据①：包版本唯一来源——`使用说明.txt` 的末行。 */
const VERSION_LINE_PATTERN = new RegExp(`^版本\\s*(${VERSION_BODY})$`)
/** 判据①：说明件白名单——精确名一条。 */
export const WHITELIST_EXACT = ['使用说明.txt']
/** 判据①：说明件白名单——前缀一条（`README` 本身也算，否则 `README` 裸名会漏）。 */
export const WHITELIST_PREFIX = 'README'
/** 判据①：包版本取自这一件的末行（包内没有它才退回唯一清单版本）。 */
export const VERSION_SOURCE = '使用说明.txt'

/** 包内相对路径取 basename（zip 条目一律正斜杠，这里不认盘符）。 */
export function entryBasename(relPath) {
  const normalized = String(relPath).replace(/\\/g, '/')
  const cut = normalized.lastIndexOf('/')
  return cut === -1 ? normalized : normalized.slice(cut + 1)
}

/** 判据①：说明件白名单判定。 */
export function isInstructionFile(entryName) {
  return WHITELIST_EXACT.includes(entryName) || entryName.startsWith(WHITELIST_PREFIX)
}

/**
 * 判据③：末行版本。取最后一个非空行、去首尾空白与行尾 `\r`，与 `版本 <版本>` 全等。
 * 不做「包含」匹配：`使用说明.txt` 正文里提一句「适用于版本 0.32.1」不能顶替末行。
 */
export function lastVersionLine(content) {
  const lines = String(content).split('\n')
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].replace(/\r$/, '').trim()
    if (line !== '') return line
  }
  return ''
}

/** 末行「版本 x.y.z」→ `x.y.z`；不是这个形态返回 null（不改判据③的「末行全等」口径）。 */
export function versionFromLine(line) {
  const matched = VERSION_LINE_PATTERN.exec(String(line).trim())
  return matched ? matched[1] : null
}

/**
 * 版本比较：`-1`／`0`／`1`。数字核心（x.y.z）逐段比；核心相同时比后缀
 * （预发布/修订：`alpha.0 < alpha.1 < beta.1 < beta.1-r2 < beta.1-r3`；无后缀的正式版 > 带后缀）。
 * 后缀按 `[A-Za-z]+|\d+` 切段：数字按数值、字母按字典序、短前缀更旧（semver 口径；`-rN` 修订号自然排在 beta 之后）。
 */
export function compareVersions(left, right) {
  const parse = (value) => {
    const matched = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(String(value))
    if (!matched) return { core: [Number(value) || 0, 0, 0], suffix: [] }
    return {
      core: [Number(matched[1]), Number(matched[2]), Number(matched[3])],
      suffix: (matched[4] ?? '').match(/[A-Za-z]+|\d+/g) ?? [],
    }
  }
  const a = parse(left)
  const b = parse(right)
  for (let index = 0; index < 3; index += 1) {
    const delta = (a.core[index] ?? 0) - (b.core[index] ?? 0)
    if (delta !== 0) return delta < 0 ? -1 : 1
  }
  // 数字核心相同：无后缀（正式版）比带后缀新；都带后缀逐段比
  if (a.suffix.length === 0 && b.suffix.length === 0) return 0
  if (a.suffix.length === 0) return 1
  if (b.suffix.length === 0) return -1
  const length = Math.max(a.suffix.length, b.suffix.length)
  for (let index = 0; index < length; index += 1) {
    const x = a.suffix[index]
    const y = b.suffix[index]
    if (x === undefined && y === undefined) break
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    const xNum = /^\d+$/.test(x)
    const yNum = /^\d+$/.test(y)
    if (xNum && yNum) return Number(x) < Number(y) ? -1 : 1
    if (xNum !== yNum) return xNum ? -1 : 1
    return x < y ? -1 : 1
  }
  return 0
}

/**
 * 判据①②③的主判定。`files`＝`[{ path, content }]`，`path` 是包内相对路径、`content` 是文本。
 *
 * 返回：
 *   version──包版本（`使用说明.txt` 末行优先，其次唯一清单版本，推不出时 null）；
 *   versionSource──`'instructions'` / `'checklist'` / `null`，供回执区分来源；
 *   checklistPath──本包清单路径（凑不出恰好一份同版时 null）；
 *   checklistProblem──`null` / `'missing'`（0 份同版）/ `'ambiguous'`（≥2 份同版，
 *     或包版本推不出而包内不止一份清单——都已无法确定引用基准）；
 *   fixtures──低版本清单夹具名（降序不需要，按包内顺序）；
 *   future──高于包版本的清单件名（一律红）；
 *   whitelisted──`[{ name, versionLine, ok }]`，ok＝判据③过没过；
 *   unreferenced──判据②的 0 引用条目名（basename，去重保序，夹具同走这条）；
 *   ok──总判（任意一条红即 false）。
 */
export function auditTestDocs(files) {
  const entries = files.map((file) => ({
    path: String(file.path),
    name: entryBasename(file.path),
    content: String(file.content),
  }))

  // 清单条目一律保留 entry 本体（判据②③按引用等同判断「是不是本包清单」，复制一份会断身份）。
  const checklistVersion = new Map()
  for (const entry of entries) {
    const matched = CHECKLIST_PATTERN.exec(entry.name)
    if (matched) checklistVersion.set(entry, matched[1])
  }
  const checklists = entries.filter((entry) => checklistVersion.has(entry))

  const instructionEntry = entries.find((entry) => entry.name === VERSION_SOURCE)
  const fromInstructions = instructionEntry
    ? versionFromLine(lastVersionLine(instructionEntry.content))
    : null
  const distinctVersions = [...new Set(checklists.map((entry) => checklistVersion.get(entry)))]
  const version =
    fromInstructions ?? (distinctVersions.length === 1 ? distinctVersions[0] : null)

  const sameVersion =
    version === null
      ? []
      : checklists.filter((entry) => checklistVersion.get(entry) === version)
  let checklist = null
  let checklistProblem = null
  if (version === null) {
    // 包版本推不出（没有说明件、清单版本又不止一个）：谈不上「同版」，无法定引用基准。
    checklistProblem = checklists.length === 0 ? 'missing' : 'ambiguous'
  } else if (sameVersion.length === 0) checklistProblem = 'missing'
  else if (sameVersion.length > 1) checklistProblem = 'ambiguous'
  else checklist = sameVersion[0]

  // 判据①的夹具／未来版分类（包版本不可判定时两条都不成立，清单落到判据②里判红）。
  const fixtures = []
  const future = []
  for (const item of checklists) {
    if (item === checklist || version === null) continue
    const order = compareVersions(checklistVersion.get(item), version)
    if (order < 0) fixtures.push(item)
    else if (order > 0) future.push(item)
  }

  const whitelisted = []
  const unreferenced = []
  for (const entry of entries) {
    if (entry === checklist) continue
    if (isInstructionFile(entry.name)) {
      const versionLine = lastVersionLine(entry.content)
      whitelisted.push({
        name: entry.name,
        versionLine,
        ok: version !== null && versionLine === `版本 ${version}`,
      })
      continue
    }
    // 判据②：清单正文按 basename 出现 ≥1 次（夹具与普通件同一机制）。没有清单时清单正文
    // 视为空——全部算 0 引用（宁红不绿：判据要求「同包清单正文引用」，缺清单本身说明包不成形）。
    const referenced = checklist !== null && checklist.content.includes(entry.name)
    if (!referenced && !unreferenced.includes(entry.name)) unreferenced.push(entry.name)
  }

  const ok =
    checklistProblem === null &&
    future.length === 0 &&
    unreferenced.length === 0 &&
    whitelisted.every((item) => item.ok)

  return {
    version,
    versionSource:
      fromInstructions !== null
        ? 'instructions'
        : version !== null
          ? 'checklist'
          : null,
    checklistPath: checklist ? checklist.path : null,
    checklistProblem,
    checklistNames: checklists.map((item) => item.name),
    ambiguousCount: version === null ? checklists.length : sameVersion.length,
    fixtures: fixtures.map((item) => item.name),
    future: future.map((item) => item.name),
    whitelisted,
    unreferenced,
    ok,
    entries: entries.length,
  }
}

/**
 * 判据②④的机读行。绿红都照同一套打，红腿逐条出 `TESTDOCS_UNREFERENCED=`——
 * 少打一条就等于没查到（票面验收：四条逐一打出）。`TESTDOCS_CHECKLIST` 改单值：
 * 只在凑不出本包清单时打 `MISSING`／`AMBIGUOUS count=`，不再有 `MULTIPLE`。
 */
export function testDocsReportLines(report) {
  const lines = []
  lines.push(`TESTDOCS_ENTRIES=${report.entries}`)
  if (report.checklistProblem === 'missing') lines.push('TESTDOCS_CHECKLIST=MISSING')
  else if (report.checklistProblem === 'ambiguous')
    lines.push(`TESTDOCS_CHECKLIST=AMBIGUOUS count=${report.ambiguousCount}`)
  else lines.push(`TESTDOCS_CHECKLIST=${entryBasename(report.checklistPath)}`)
  lines.push(
    `TESTDOCS_FIXTURES=${report.fixtures.length === 0 ? '-' : report.fixtures.join(',')}`,
  )
  if (report.version) lines.push(`TESTDOCS_VERSION=${report.version}`)
  for (const item of report.whitelisted) {
    if (item.ok) lines.push(`TESTDOCS_WHITELISTED=${item.name} version=OK`)
    else
      lines.push(
        `TESTDOCS_VERSION_MISMATCH=${item.name} ` +
          `expected=${report.version === null ? '版本 （包版本不可判定）' : `版本 ${report.version}`} ` +
          `actual=${item.versionLine === '' ? '（末行空）' : item.versionLine}`,
      )
  }
  for (const name of report.future) lines.push(`TESTDOCS_CHECKLIST_FUTURE=${name}`)
  for (const name of report.unreferenced) lines.push(`TESTDOCS_UNREFERENCED=${name}`)
  lines.push(`TESTDOCS_GATE=${report.ok ? 'OK' : 'RED'}`)
  return lines
}
