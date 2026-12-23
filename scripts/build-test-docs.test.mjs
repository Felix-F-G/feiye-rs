/**
 * R4-3：test-docs 构建脚本（scripts/build-test-docs.mjs）单测。
 * 跑法：node --test scripts/build-test-docs.test.mjs
 *
 * 覆盖：最新清单选择（rN 语义比较）、--version/--checklist 指定、默认 使用说明.txt 生成、
 * 目录/zip 两种输出、构建后 `verify-package --test-docs` 绿、自检红不产出（未引用/版本不符）。
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildTestDocs, planTestDocs, resolveChecklist } from './build-test-docs.mjs'
import { sha256File } from './lib/dist-identity.mjs'

const SCRIPT = fileURLToPath(new URL('./build-test-docs.mjs', import.meta.url))
const VERIFY = fileURLToPath(new URL('./verify-package.mjs', import.meta.url))

function makeManual(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fye-manual-'))
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), content)
  }
  return dir
}

const CHECKLIST_R2 = '# r2 验收\n\n正文\n'
const CHECKLIST_R3 = '# r3 验收（本版）\n\n正文\n'

test('resolveChecklist：缺省取最新一份（2.0.0-beta.1-r3 > beta.1-r2 > beta.1 > alpha.0）', async () => {
  const manual = makeManual({
    '0.21.0-checklist.md': '旧夹具',
    '2.0.0-alpha.0-acceptance.md': 'a',
    '2.0.0-beta.1-acceptance.md': 'b',
    '2.0.0-beta.1-r2-acceptance.md': CHECKLIST_R2,
    '2.0.0-beta.1-r3-acceptance.md': CHECKLIST_R3,
    'README.md': 'readme',
  })
  try {
    const r = await resolveChecklist({ manualDir: manual })
    assert.equal(r.version, '2.0.0-beta.1-r3')
    assert.equal(r.checklistName, '2.0.0-beta.1-r3-acceptance.md')
    const r2 = await resolveChecklist({ manualDir: manual, version: '2.0.0-beta.1-r2' })
    assert.equal(r2.checklistName, '2.0.0-beta.1-r2-acceptance.md')
  } finally {
    rmSync(manual, { recursive: true, force: true })
  }
})

test('resolveChecklist：--version 不存在/--checklist 不存在/版本不一致 → 报错', async () => {
  const manual = makeManual({ '2.0.0-beta.1-r3-acceptance.md': CHECKLIST_R3 })
  try {
    assert.match((await resolveChecklist({ manualDir: manual, version: '9.9.9' })).error, /无版本 9\.9\.9/)
    assert.match((await resolveChecklist({ manualDir: manual, checklist: 'nope.md' })).error, /找不到指定清单/)
    assert.match(
      (await resolveChecklist({ manualDir: manual, version: '2.0.0-beta.1-r2', checklist: '2.0.0-beta.1-r3-acceptance.md' })).error,
      /不一致/,
    )
    const byPath = await resolveChecklist({ manualDir: manual, checklist: path.join(manual, '2.0.0-beta.1-r3-acceptance.md') })
    assert.equal(byPath.version, '2.0.0-beta.1-r3')
  } finally {
    rmSync(manual, { recursive: true, force: true })
  }
})

test('planTestDocs：默认 使用说明.txt 末行「版本 x」= 清单版本；两件；audit 绿', async () => {
  const manual = makeManual({ '2.0.0-beta.1-r3-acceptance.md': CHECKLIST_R3 })
  try {
    const planned = await planTestDocs({ manualDir: manual })
    assert.equal(planned.version, '2.0.0-beta.1-r3')
    assert.deepEqual(planned.files.map((f) => f.path), ['使用说明.txt', '2.0.0-beta.1-r3-acceptance.md'])
    const instructions = planned.files[0].content
    const lines = instructions.split('\n').filter((line) => line.trim() !== '')
    assert.equal(lines[lines.length - 1], '版本 2.0.0-beta.1-r3')
    assert.equal(planned.files[1].content, CHECKLIST_R3)
    assert.equal(planned.report.ok, true)
  } finally {
    rmSync(manual, { recursive: true, force: true })
  }
})

test('planTestDocs：自定义 使用说明.txt 版本行不符 → 自检红（auditTestDocs 拦）', async () => {
  const manual = makeManual({ '2.0.0-beta.1-r3-acceptance.md': CHECKLIST_R3 })
  const custom = path.join(manual, 'custom.txt')
  writeFileSync(custom, '说明正文\n\n版本 2.0.0-beta.1-r2\n')
  try {
    const planned = await planTestDocs({ manualDir: manual, instructions: custom })
    assert.match(planned.error, /自检红/)
    assert.equal(planned.report.ok, false)
    // 使用说明版本行 = 包版本（r2）；清单是 r3（高于包版本）→ 判据① 高版本红
    assert.equal(planned.report.version, '2.0.0-beta.1-r2')
    assert.deepEqual(planned.report.future, ['2.0.0-beta.1-r3-acceptance.md'])
  } finally {
    rmSync(manual, { recursive: true, force: true })
  }
})

test('planTestDocs：manual-dir 里有 使用说明.txt 时优先取它（版本行须与清单同版；不符则自检红）', async () => {
  const manual = makeManual({
    '2.0.0-beta.1-r3-acceptance.md': CHECKLIST_R3,
    '使用说明.txt': '扉页测试文档包\n\n包内共两件：使用说明.txt、2.0.0-beta.1-r3-acceptance.md。\n\n版本 2.0.0-beta.1-r3\n',
  })
  try {
    const planned = await planTestDocs({ manualDir: manual })
    assert.equal(planned.report.ok, true)
    assert.match(planned.files[0].content, /扉页测试文档包/)
    writeFileSync(path.join(manual, '使用说明.txt'), '旧说明\n\n版本 2.0.0-beta.1-r2\n')
    const bad = await planTestDocs({ manualDir: manual })
    assert.match(bad.error, /自检红/)
  } finally {
    rmSync(manual, { recursive: true, force: true })
  }
})

test('buildTestDocs：目录输出（两件）+ zip 输出（字节/sha256/条目）', async () => {
  const manual = makeManual({ '2.0.0-beta.1-r3-acceptance.md': CHECKLIST_R3 })
  const outDir = mkdtempSync(path.join(tmpdir(), 'fye-base-'))
  try {
    const dirOut = path.join(outDir, 'test-docs')
    const r1 = await buildTestDocs({ manualDir: manual, out: dirOut })
    assert.equal(r1.kind, 'dir')
    assert.equal(r1.entries, 2)
    assert.equal(readFileSync(path.join(dirOut, '使用说明.txt'), 'utf8').trimEnd().split('\n').pop(), '版本 2.0.0-beta.1-r3')
    assert.equal(readFileSync(path.join(dirOut, '2.0.0-beta.1-r3-acceptance.md'), 'utf8'), CHECKLIST_R3)

    const zipOut = path.join(outDir, 'test-docs.zip')
    const r2 = await buildTestDocs({ manualDir: manual, out: zipOut })
    assert.equal(r2.kind, 'zip')
    assert.equal(r2.entries, 2)
    assert.ok(r2.bytes > 0)
    assert.equal(r2.sha256, await sha256File(zipOut))
    assert.match(r2.sha256, /^[0-9a-f]{64}$/)
  } finally {
    rmSync(manual, { recursive: true, force: true })
    rmSync(outDir, { recursive: true, force: true })
  }
})

test('CLI：build → verify-package --test-docs 端到端绿；红时退出码 1 不产出', async () => {
  const manual = makeManual({ '2.0.0-beta.1-r3-acceptance.md': CHECKLIST_R3 })
  const outDir = mkdtempSync(path.join(tmpdir(), 'fye-cli-'))
  try {
    const zipOut = path.join(outDir, 'test-docs.zip')
    const built = spawnSync(process.execPath, [SCRIPT, '--manual-dir', manual, '--out', zipOut], { encoding: 'utf8' })
    assert.equal(built.status, 0, built.stderr)
    assert.match(built.stdout, /TESTDOCS_BUILD_VERSION=2\.0\.0-beta\.1-r3/)
    assert.match(built.stdout, /TESTDOCS_BUILD_ENTRIES=2/)

    const verified = spawnSync(process.execPath, [VERIFY, '--test-docs', zipOut], { encoding: 'utf8' })
    assert.equal(verified.status, 0, verified.stdout + verified.stderr)
    assert.match(verified.stdout, /TESTDOCS_GATE=OK/)
    assert.match(verified.stdout, /TESTDOCS_CHECKLIST=2\.0\.0-beta\.1-r3-acceptance\.md/)
    assert.match(verified.stdout, /PACKAGE_IDENTITY=SKIPPED/)

    // 红：目录里清单名版本与说明不符 → 自检红，退出码 1，不写 zip
    const badManual = makeManual({ '2.0.0-beta.1-r3-acceptance.md': CHECKLIST_R3 })
    const badCustom = path.join(badManual, 'wrong.txt')
    writeFileSync(badCustom, '版本 1.2.3\n')
    const badOut = path.join(outDir, 'bad.zip')
    const bad = spawnSync(
      process.execPath,
      [SCRIPT, '--manual-dir', badManual, '--instructions', badCustom, '--out', badOut],
      { encoding: 'utf8' },
    )
    assert.equal(bad.status, 1)
    assert.match(bad.stderr, /TESTDOCS_GATE=RED/)
    assert.match(bad.stderr, /TESTDOCS_CHECKLIST_FUTURE=2\.0\.0-beta\.1-r3-acceptance\.md/)
    assert.match(bad.stderr, /TESTDOCS_VERSION=1\.2\.3/)
    assert.equal(existsSync(badOut), false)
    rmSync(badManual, { recursive: true, force: true })
  } finally {
    rmSync(manual, { recursive: true, force: true })
    rmSync(outDir, { recursive: true, force: true })
  }
})

test('CLI 用法：缺 --out / 未知参数 → 退出码 2', () => {
  assert.equal(spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' }).status, 2)
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--nope'], { encoding: 'utf8' }).status, 2)
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' }).status, 0)
})

test('真实仓库默认参数：tests/manual 当前最新清单可规划（不依赖网络/构建）', async () => {
  const planned = await planTestDocs({})
  assert.match(planned.version, /^\d+\.\d+\.\d+/)
  assert.match(planned.checklistName, new RegExp(`^${planned.version}-(acceptance|checklist)\\.md$`))
  assert.equal(planned.report.ok, true)
  assert.equal(planned.report.entries, 2)
})
