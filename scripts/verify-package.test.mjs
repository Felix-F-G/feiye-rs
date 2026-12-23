/**
 * R4-5：verify-package `--test-docs <zip>` + 四数校验（假 zip / 假身份 JSON；真实产物校验留 R4-3/CI）。
 * 跑法：node --test scripts/verify-package.test.mjs
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { computeArtifactFourNumbers } from './lib/dist-identity.mjs'
import { writeZip } from './lib/zip.mjs'

const SCRIPT = fileURLToPath(new URL('./verify-package.mjs', import.meta.url))
const V = '2.0.0-beta.1-r3'

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
}

/** 造一个假 test-docs zip（按 R4-5 裁定：同版清单 + 使用说明.txt；可加未引用件造红）。 */
async function makeZip(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fye-verify-zip-'))
  const src = path.join(dir, 'src')
  mkdirSync(src, { recursive: true })
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(src, rel)
    mkdirSync(path.dirname(abs), { recursive: true })
    writeFileSync(abs, content)
  }
  const zip = path.join(dir, 'test-docs.zip')
  await writeZip(src, zip)
  return { dir, zip, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

const GREEN_FILES = {
  '使用说明.txt': `扉页 2.0.0-beta.1-r3\n\n版本 ${V}\n`,
  [`${V}-acceptance.md`]: '# 2.0.0-beta.1-r3 真机验收\n\n正文\n',
}

test('绿包：同版唯一清单 + 使用说明.txt（无夹具）→ 门绿 + 四数行；--head 覆盖打包 HEAD', async () => {
  const { zip, cleanup } = await makeZip(GREEN_FILES)
  try {
    const res = run(['--test-docs', zip, '--head', 'abc123'])
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`)
    assert.match(res.stdout, /TESTDOCS_GATE=OK/)
    assert.match(res.stdout, new RegExp(`TESTDOCS_CHECKLIST=${V}-acceptance.md`))
    assert.match(res.stdout, new RegExp(`TESTDOCS_VERSION=${V}`))
    assert.match(res.stdout, /TESTDOCS_WHITELISTED=使用说明\.txt version=OK/)
    assert.match(res.stdout, /PACKAGE_BYTES=\d+/)
    assert.match(res.stdout, /PACKAGE_SHA256=[0-9a-f]{64}/)
    assert.match(res.stdout, /PACKAGE_ENTRIES=2/)
    assert.match(res.stdout, /PACKAGE_HEAD=abc123/)
    assert.match(res.stdout, /PACKAGE_IDENTITY=SKIPPED/)
  } finally {
    cleanup()
  }
})

test('红：包内未引用件 → TESTDOCS_UNREFERENCED + 退出 1', async () => {
  const { zip, cleanup } = await makeZip({
    ...GREEN_FILES,
    '夹具.md': '未在清单正文引用',
  })
  try {
    const res = run(['--test-docs', zip, '--head', 'abc123'])
    assert.equal(res.status, 1)
    assert.match(res.stdout, /TESTDOCS_GATE=RED/)
    assert.match(res.stdout, /TESTDOCS_UNREFERENCED=夹具\.md/)
    assert.match(res.stdout, /PACKAGE_ENTRIES=3/)
  } finally {
    cleanup()
  }
})

test('红：README 末行版本不符 → TESTDOCS_VERSION_MISMATCH + 退出 1（使用说明定版，README 核末行）', async () => {
  const { zip, cleanup } = await makeZip({
    '使用说明.txt': `扉页\n\n版本 ${V}\n`,
    'README.md': '版本 2.0.0-beta.1-r2\n',
    [`${V}-acceptance.md`]: '正文',
  })
  try {
    const res = run(['--test-docs', zip, '--head', 'abc123'])
    assert.equal(res.status, 1)
    assert.match(res.stdout, /TESTDOCS_VERSION_MISMATCH=README\.md/)
    assert.match(res.stdout, /TESTDOCS_GATE=RED/)
  } finally {
    cleanup()
  }
})

test('四数校验：--identity 期望匹配 → OK；head/bytes 不符 → MISMATCH + 退出 1', async () => {
  const { dir, zip, cleanup } = await makeZip(GREEN_FILES)
  try {
    const actual = await computeArtifactFourNumbers({ artifactPath: zip, entries: 2, head: 'abc123' })
    const identityFile = path.join(dir, 'identity.json')
    writeFileSync(identityFile, JSON.stringify(actual))

    const ok = run(['--test-docs', zip, '--identity', identityFile, '--head', 'abc123'])
    assert.equal(ok.status, 0, `${ok.stdout}\n${ok.stderr}`)
    assert.match(ok.stdout, /PACKAGE_IDENTITY=OK/)

    writeFileSync(identityFile, JSON.stringify({ ...actual, head: 'other', bytes: actual.bytes + 1 }))
    const bad = run(['--test-docs', zip, '--identity', identityFile, '--head', 'abc123'])
    assert.equal(bad.status, 1)
    assert.match(bad.stdout, /PACKAGE_IDENTITY=MISMATCH bytes,head/)
  } finally {
    cleanup()
  }
})

test('用法：--help → 0；无参 / 未知模式 → 2（新仓仅 --test-docs；旧 setup/asar 模式不移植）', () => {
  const help = run(['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /--test-docs/)
  const none = run([])
  assert.equal(none.status, 2)
  assert.match(none.stderr, /只实现了 --test-docs 模式/)
  const unknown = run(['--setup', 'x.exe'])
  assert.equal(unknown.status, 2)
})
