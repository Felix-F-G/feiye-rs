/**
 * R4-5：test-docs 门（scripts/lib/test-docs-gate.mjs）单测。
 * 跑法：node --test scripts/test-docs-gate.test.mjs
 *
 * 判据四条（旧 M1-223/#W391 继承，新仓适配预发布/rN 版本名）：
 * ① 同版唯一（低版本清单=夹具、高版本红）；② 其余每条（含夹具）被同包清单按 basename 引用 ≥1；
 * ③ 白名单件（使用说明.txt / README*）末行「版本 x」= 包版本；④ 非 --test-docs 模式不调用本模块。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  auditTestDocs,
  compareVersions,
  entryBasename,
  isInstructionFile,
  lastVersionLine,
  testDocsReportLines,
  versionFromLine,
} from './lib/test-docs-gate.mjs'

const V = '2.0.0-beta.1-r3'
const INSTRUCTIONS = `使用说明\n\n版本 ${V}\n`
const README = `# 使用说明\n\n版本 ${V}\n`
const CHECKLIST = `# 2.0.0-beta.1-r3 真机验收\n\n夹具：0.21.0-checklist.md、格1-文件关联.md\n`

function files(overrides = {}) {
  return [
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: README },
    { path: `${V}-acceptance.md`, content: CHECKLIST },
    { path: '0.21.0-checklist.md', content: '旧清单夹具' },
    { path: 'fixtures-0.30.0/格1-文件关联.md', content: '夹具' },
    ...(overrides.extra ?? []),
  ].filter((file) => !(overrides.drop ?? []).includes(file.path))
}

test('纯函数小件：basename / 白名单 / 末行版本 / 版本比较（含预发布与 rN）', () => {
  assert.equal(entryBasename('fixtures-0.30.0/格1-文件关联.md'), '格1-文件关联.md')
  assert.equal(entryBasename('a\\b\\c.md'), 'c.md')
  assert.equal(isInstructionFile('使用说明.txt'), true)
  assert.equal(isInstructionFile('README.md'), true)
  assert.equal(isInstructionFile('README'), true)
  assert.equal(isInstructionFile('README2.md'), true)
  assert.equal(isInstructionFile('0.21.0-checklist.md'), false)
  assert.equal(lastVersionLine('正文\n\n版本 1.2.3\n'), '版本 1.2.3')
  assert.equal(lastVersionLine('正文\r\n版本 1.2.3\r\n'), '版本 1.2.3')
  assert.equal(versionFromLine('版本 2.0.0-beta.1-r3'), '2.0.0-beta.1-r3')
  assert.equal(versionFromLine('版本 1.2.3'), '1.2.3')
  assert.equal(versionFromLine('适用于版本 1.2.3'), null)
  assert.equal(compareVersions('2.0.0-alpha.0', '2.0.0-alpha.1'), -1)
  assert.equal(compareVersions('2.0.0-alpha.1', '2.0.0-beta.1'), -1)
  assert.equal(compareVersions('2.0.0-beta.1', '2.0.0-beta.1-r2'), -1)
  assert.equal(compareVersions('2.0.0-beta.1-r2', '2.0.0-beta.1-r3'), -1)
  assert.equal(compareVersions('2.0.0-beta.1', '2.0.0'), -1)
  assert.equal(compareVersions('0.21.0', '1.12.2'), -1)
  assert.equal(compareVersions('1.12.2', '2.0.0-beta.1'), -1)
  assert.equal(compareVersions('2.0.0-beta.1-r3', '2.0.0-beta.1-r3'), 0)
})

test('绿包：使用说明.txt 定版 2.0.0-beta.1-r3；同版唯一清单；低版本清单/夹具被引用', () => {
  const report = auditTestDocs(files())
  assert.equal(report.ok, true, JSON.stringify(report))
  assert.equal(report.version, V)
  assert.equal(report.versionSource, 'instructions')
  assert.equal(report.checklistPath, `${V}-acceptance.md`)
  assert.equal(report.checklistProblem, null)
  assert.deepEqual(report.fixtures, ['0.21.0-checklist.md'])
  assert.deepEqual(report.future, [])
  assert.deepEqual(report.unreferenced, [])
  assert.equal(report.whitelisted.length, 2)
  assert.ok(report.whitelisted.every((item) => item.ok))
  const lines = testDocsReportLines(report)
  assert.ok(lines.includes('TESTDOCS_CHECKLIST=2.0.0-beta.1-r3-acceptance.md'))
  assert.ok(lines.includes('TESTDOCS_FIXTURES=0.21.0-checklist.md'))
  assert.ok(lines.includes(`TESTDOCS_VERSION=${V}`))
  assert.ok(lines.includes('TESTDOCS_WHITELISTED=使用说明.txt version=OK'))
  assert.ok(lines.includes('TESTDOCS_WHITELISTED=README.md version=OK'))
  assert.ok(lines.includes('TESTDOCS_GATE=OK'))
})

test('无 使用说明.txt：包版本退回唯一清单版本（checklist 来源）', () => {
  // 包内只有一份清单（无低版本夹具/其它清单）时才能从唯一清单版本定包版本
  const report = auditTestDocs(
    files({ drop: ['使用说明.txt', 'README.md', '0.21.0-checklist.md', 'fixtures-0.30.0/格1-文件关联.md'] }),
  )
  assert.equal(report.ok, true, JSON.stringify(report))
  assert.equal(report.version, V)
  assert.equal(report.versionSource, 'checklist')
})

test('夹具豁免：低版本清单不参与唯一判定；0.21.0-checklist.md 可作夹具但必须被引用', () => {
  const report = auditTestDocs(files())
  assert.equal(report.ok, true)
  assert.ok(report.checklistNames.includes('0.21.0-checklist.md'))
  assert.deepEqual(report.fixtures, ['0.21.0-checklist.md'])
  // 未被清单正文引用 → 红
  const unreferenced = auditTestDocs([
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: README },
    { path: `${V}-acceptance.md`, content: '只有正文，没提夹具' },
    { path: '0.21.0-checklist.md', content: '旧清单' },
  ])
  assert.equal(unreferenced.ok, false)
  assert.deepEqual(unreferenced.unreferenced, ['0.21.0-checklist.md'])
  assert.ok(testDocsReportLines(unreferenced).includes('TESTDOCS_UNREFERENCED=0.21.0-checklist.md'))
  assert.ok(testDocsReportLines(unreferenced).includes('TESTDOCS_GATE=RED'))
})

test('高版本清单一律红（TESTDOCS_CHECKLIST_FUTURE）', () => {
  const report = auditTestDocs([
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: README },
    { path: `${V}-acceptance.md`, content: '正文' },
    { path: '2.0.0-beta.1-r4-acceptance.md', content: '未来版' },
  ])
  assert.equal(report.ok, false)
  assert.deepEqual(report.future, ['2.0.0-beta.1-r4-acceptance.md'])
  assert.ok(
    testDocsReportLines(report).includes('TESTDOCS_CHECKLIST_FUTURE=2.0.0-beta.1-r4-acceptance.md'),
  )
})

test('同版缺失：包内无同版清单 → MISSING 红', () => {
  const report = auditTestDocs([
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: README },
    { path: '0.21.0-checklist.md', content: '旧清单' },
  ])
  assert.equal(report.ok, false)
  assert.equal(report.checklistProblem, 'missing')
  assert.ok(testDocsReportLines(report).includes('TESTDOCS_CHECKLIST=MISSING'))
})

test('同版多份（acceptance + checklist 同名版本）→ AMBIGUOUS count=2 红', () => {
  const report = auditTestDocs([
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: README },
    { path: `${V}-acceptance.md`, content: '甲' },
    { path: `${V}-checklist.md`, content: '乙' },
  ])
  assert.equal(report.ok, false)
  assert.equal(report.checklistProblem, 'ambiguous')
  assert.equal(report.ambiguousCount, 2)
  assert.ok(testDocsReportLines(report).includes('TESTDOCS_CHECKLIST=AMBIGUOUS count=2'))
})

test('白名单件末行版本不符 → 红（README 同样核末行）', () => {
  const report = auditTestDocs([
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: '版本 2.0.0-beta.1-r2\n' },
    { path: `${V}-acceptance.md`, content: '正文' },
  ])
  assert.equal(report.ok, false)
  assert.ok(
    testDocsReportLines(report).some((line) =>
      line.startsWith('TESTDOCS_VERSION_MISMATCH=README.md'),
    ),
  )
})

test('普通件未在清单正文按 basename 引用 → 红；引用即绿（夹具同一机制）', () => {
  const base = [
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: README },
    { path: `${V}-acceptance.md`, content: '没有引用任何件' },
    { path: 'assets/图.md', content: 'x' },
  ]
  const red = auditTestDocs(base)
  assert.equal(red.ok, false)
  assert.deepEqual(red.unreferenced, ['图.md'])
  const green = auditTestDocs([
    ...base.slice(0, 2),
    { path: `${V}-acceptance.md`, content: '见 图.md（basename 命中即算引用）' },
    base[3],
  ])
  assert.equal(green.ok, true)
})

test('无清单：checklistProblem=missing；全部非白名单件计未引用（宁红不绿）', () => {
  const report = auditTestDocs([
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: README },
    { path: 'notes.txt', content: 'x' },
  ])
  assert.equal(report.ok, false)
  assert.equal(report.checklistProblem, 'missing')
  assert.deepEqual(report.unreferenced, ['notes.txt'])
})

test('新仓实际文件名适配：alpha/beta/r2/r3 清单都被识别；notes 不算清单', () => {
  const report = auditTestDocs([
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: README },
    { path: `${V}-acceptance.md`, content: '正文引用 2.0.0-alpha.0-r2-acceptance.md 与 0.21.0-checklist.md' },
    { path: '2.0.0-alpha.0-r2-acceptance.md', content: '旧 alpha 夹具' },
    { path: '0.21.0-checklist.md', content: '旧清单夹具' },
    { path: '2.0.0-alpha.1-notes.md', content: '发布注记（非清单）' },
  ])
  assert.equal(report.ok, false) // notes 未被引用 → 红（普通件按 basename 引用规则）
  assert.deepEqual(report.fixtures.sort(), ['0.21.0-checklist.md', '2.0.0-alpha.0-r2-acceptance.md'])
  assert.ok(report.unreferenced.includes('2.0.0-alpha.1-notes.md'))
  // notes 被清单引用后转绿
  const green = auditTestDocs([
    { path: '使用说明.txt', content: INSTRUCTIONS },
    { path: 'README.md', content: README },
    { path: `${V}-acceptance.md`, content: '正文引用 2.0.0-alpha.0-r2-acceptance.md、0.21.0-checklist.md、2.0.0-alpha.1-notes.md' },
    { path: '2.0.0-alpha.0-r2-acceptance.md', content: '旧 alpha 夹具' },
    { path: '0.21.0-checklist.md', content: '旧清单夹具' },
    { path: '2.0.0-alpha.1-notes.md', content: '发布注记（非清单）' },
  ])
  assert.equal(green.ok, true, JSON.stringify(green))
})
