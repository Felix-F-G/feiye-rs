#!/usr/bin/env node
/**
 * 票务门禁（feiye-rs，R0-4；适配自旧仓 `HEHY/src/scripts/check-tickets.mjs`）。
 *
 * 校验 `docs/tickets/*.md`（一票一文件，票号 `R<里程碑>-<序号>`）：
 *   规则 1：文件名以 `R<数字>-<数字>` 开头（`README.md` 不是票，跳过）；票头必备
 *           `**Status:**`（四值之一）、`**Blocked by:**`、`**写区:**`；`Blocked by` 引用的
 *           票号必须存在（通配 `R1-*` 写法认作「该里程碑任一票」，`—`/`无`/空表示无依赖，
 *           其余文字视为外部阻塞说明，不校验）。
 *   规则 2：`done` 票的验收节（标题含「验收标准／验收判据」）不许留裸未勾框 `- [ ]`；
 *           留框必须在该行写明「不做/不判/跳过/不适用/未验＋理由」。
 *
 * 与旧仓差异：旧仓有「欠账白名单冻结零行」规则 3（历史 82 张 done 票欠账），新仓票池从零起，
 * 不设白名单。
 *
 * 用法：node scripts/check-tickets.mjs [根目录]
 * 退出码：0＝通过；1＝有违规（逐条打印）。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** 票头 Status 允许的机读值（AGENTS.md 四值流）。 */
export const STATUS_VALUES = Object.freeze(['pending', 'in-progress', 'ready-for-human', 'done'])

/** 框里带这些词即「已说明」，不算欠账。 */
export const GUARD_WORDS = Object.freeze(['不做', '不判', '跳过', '不适用', '未验'])

const ACCEPTANCE_MARKERS = Object.freeze(['验收标准', '验收判据'])

const DEFAULT_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

/** 票文件名 → 票号：`R0-4-….md` → `R0-4`；认不出返回 null。 */
export function ticketIdOf(fileName) {
  const match = fileName.replace(/\.md$/, '').match(/^R\d+-\d+/)
  return match ? match[0] : null
}

/** 读票头字段（单行 `**Key:** value`）。 */
export function readField(text, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = text.match(new RegExp(`^\\*\\*${escaped}:\\*\\*[ \\t]*(.*)$`, 'm'))
  return match ? match[1].trim() : null
}

/** 读票头 Status；缺行或值不在 STATUS_VALUES 里时返回 problem。 */
export function readStatus(text) {
  const raw = readField(text, 'Status')
  if (raw === null) return { status: null, problem: '缺 **Status:** 行' }
  if (!STATUS_VALUES.includes(raw)) {
    return { status: null, problem: `Status 不是四值之一：${JSON.stringify(raw)}` }
  }
  return { status: raw, problem: null }
}

/** 解析 Blocked by：返回引用到的票号集合与通配前缀集合。 */
export function parseBlockedBy(text) {
  const raw = readField(text, 'Blocked by')
  if (raw === null) return { value: null, refs: [], wildcards: [] }
  const refs = []
  const wildcards = []
  for (const token of raw.split(/[、,，\s]+/).filter(Boolean)) {
    if (/^R\d+-\d+$/.test(token)) refs.push(token)
    else if (/^R\d+-\*$/.test(token)) wildcards.push(token.slice(0, -1))
    // `—`/`-`/`无` 与文字说明（外部阻塞）不算票号引用。
  }
  return { value: raw, refs, wildcards }
}

/** 数一张票验收节里的裸未勾框；顺带返回进了范围的节标题。 */
export function countBareFrames(text) {
  let bare = 0
  const sections = []
  for (const block of text.split(/\n## /).slice(1)) {
    const newline = block.indexOf('\n')
    const heading = (newline === -1 ? block : block.slice(0, newline)).trim()
    const body = newline === -1 ? '' : block.slice(newline + 1)
    if (!ACCEPTANCE_MARKERS.some((marker) => heading.includes(marker))) continue
    sections.push(heading)
    for (const line of body.split('\n')) {
      if (!/^[ \t]*- \[ \]/.test(line)) continue
      if (GUARD_WORDS.some((word) => line.includes(word))) continue
      bare += 1
    }
  }
  return { bare, sections }
}

/** 扫票面目录；返回结构化结果与带规则号的 problems。 */
export function checkTickets(root) {
  const ticketsDir = path.join(root, 'docs/tickets')
  const problems = []
  if (!existsSync(ticketsDir)) {
    return {
      ok: false,
      files: 0,
      statusCounts: {},
      debts: [],
      problems: [`票面目录不存在：${ticketsDir}（门禁没跑起来，不算通过）`],
    }
  }

  const files = readdirSync(ticketsDir)
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .sort()
  if (files.length === 0) {
    problems.push('票面目录里一张票 .md 都没有（门禁没跑起来，不算通过）')
  }

  const texts = new Map()
  const statusCounts = {}
  const debts = []
  const ids = new Set()

  for (const file of files) {
    const id = ticketIdOf(file)
    if (!id) {
      problems.push(`[规则1] 文件名认不出票号（应为 R<里程碑>-<序号>-*.md）：${file}`)
      continue
    }
    ids.add(id)
    const text = readFileSync(path.join(ticketsDir, file), 'utf8')
    texts.set(file, { id, text })

    const { status, problem } = readStatus(text)
    if (problem) problems.push(`[规则1] ${id}: ${problem}`)
    else statusCounts[status] = (statusCounts[status] ?? 0) + 1

    if (readField(text, 'Blocked by') === null) {
      problems.push(`[规则1] ${id}: 缺 **Blocked by:** 行（无依赖写 —）`)
    }
    if (readField(text, '写区') === null) {
      problems.push(`[规则1] ${id}: 缺 **写区:** 行`)
    }

    if (status === 'done') {
      const { bare, sections } = countBareFrames(text)
      if (bare > 0) debts.push({ id, bare, sections })
    }
  }

  for (const { id, text } of texts.values()) {
    const { value, refs, wildcards } = parseBlockedBy(text)
    if (value === null) continue
    for (const ref of refs) {
      if (ref === id) problems.push(`[规则1] ${id}: Blocked by 引用了自己`)
      else if (!ids.has(ref)) problems.push(`[规则1] ${id}: Blocked by 引用的票 ${ref} 不存在`)
    }
    for (const prefix of wildcards) {
      if (![...ids].some((other) => other.startsWith(prefix))) {
        problems.push(`[规则1] ${id}: Blocked by 通配 ${prefix}* 没有任何票匹配`)
      }
    }
  }

  for (const debt of debts) {
    problems.push(
      `[规则2] ${debt.id}: done 票验收节还有 ${debt.bare} 个裸未勾框（留框必须写不做/不判/跳过/不适用/未验＋理由；节：${debt.sections.join(' / ')}）`,
    )
  }

  return {
    ok: problems.length === 0,
    files: files.length,
    statusCounts,
    debts,
    problems,
  }
}

export function formatSummary(result) {
  const statuses = STATUS_VALUES.map((value) => `${value} ${result.statusCounts[value] ?? 0}`).join(' / ')
  return [`票面：${result.files} 张（${statuses}）`, `欠账：${result.debts.length} 张 done 票带裸未勾框`].join('\n')
}

function main() {
  const root = path.resolve(process.argv[2] ?? DEFAULT_ROOT)
  const result = checkTickets(root)
  if (!result.ok) {
    process.stdout.write(
      `TICKETS_FAIL problems=${result.problems.length} files=${result.files} debt_tickets=${result.debts.length}\n`,
    )
    for (const problem of result.problems) process.stdout.write(`${problem}\n`)
    process.exit(1)
  }
  process.stdout.write(`TICKETS_OK files=${result.files} debt_tickets=${result.debts.length}\n`)
  process.stdout.write(`${formatSummary(result)}\n`)
}

// 直接跑才执行 main（测试 import 本文件取纯函数时不起跑）。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
