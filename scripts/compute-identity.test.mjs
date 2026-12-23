/**
 * R4-3：compute-identity 四数薄 CLI（scripts/compute-identity.mjs）单测（假文件；真实产物读数留 CI）。
 * 跑法：node --test scripts/compute-identity.test.mjs
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { parseArgs } from './compute-identity.mjs'

const SCRIPT = fileURLToPath(new URL('./compute-identity.mjs', import.meta.url))

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
}

function makeArtifact(content = '扉页 2.0.0-beta.1 setup 假产物\n') {
  const dir = mkdtempSync(path.join(tmpdir(), 'fye-artifact-'))
  const file = path.join(dir, '扉页_2.0.0-beta.1_x64-setup.exe')
  writeFileSync(file, content)
  return { dir, file, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

test('parseArgs：位置参数/--out/--entries/--head；缺 artifact 报错', () => {
  assert.deepEqual(parseArgs(['a.exe', '--out', 'id.json', '--entries', '2', '--head', 'abc']), {
    artifact: 'a.exe',
    out: 'id.json',
    entries: 2,
    head: 'abc',
    help: false,
  })
  assert.match(parseArgs([]).error, /缺 <artifact>/)
  assert.match(parseArgs(['a.exe', '--entries', '-1']).error, /非负整数/)
  assert.match(parseArgs(['a.exe', '--bogus']).error, /未知参数/)
})

test('PACKAGE_* 机读行：bytes/sha256/entries/head 与文件一致；缺省 entries=1；HEAD 显式优先', () => {
  const art = makeArtifact()
  try {
    const bytes = Buffer.byteLength('扉页 2.0.0-beta.1 setup 假产物\n')
    const sha = createHash('sha256').update('扉页 2.0.0-beta.1 setup 假产物\n').digest('hex')
    const res = run([art.file, '--head', 'deadbeef'])
    assert.equal(res.status, 0, res.stderr)
    assert.match(res.stdout, new RegExp(`PACKAGE_BYTES=${bytes}`))
    assert.match(res.stdout, new RegExp(`PACKAGE_SHA256=${sha}`))
    assert.match(res.stdout, /PACKAGE_ENTRIES=1/)
    assert.match(res.stdout, /PACKAGE_HEAD=deadbeef/)
    assert.match(res.stdout, /\[compute-identity\] 绿/)

    const res2 = run([art.file, '--entries', '2'])
    assert.match(res2.stdout, /PACKAGE_ENTRIES=2/)
  } finally {
    art.cleanup()
  }
})

test('--out 写四数 JSON（{bytes, sha256, entries, head}）可直接喂 verify-package --identity', () => {
  const art = makeArtifact('abc')
  try {
    const out = path.join(art.dir, 'DIST-IDENTITY.json')
    const res = run([art.file, '--head', 'cafe01', '--out', out])
    assert.equal(res.status, 0, res.stderr)
    assert.match(res.stdout, /PACKAGE_IDENTITY_OUT=/)
    const json = JSON.parse(readFileSync(out, 'utf8'))
    assert.deepEqual(Object.keys(json).sort(), ['bytes', 'entries', 'head', 'sha256'])
    assert.equal(json.bytes, 3)
    assert.equal(json.sha256, createHash('sha256').update('abc').digest('hex'))
    assert.equal(json.entries, 1)
    assert.equal(json.head, 'cafe01')
  } finally {
    art.cleanup()
  }
})

test('缺省 HEAD = git HEAD（读不到为 -）；找不到产物 → 退出码 1；用法错误 → 2', () => {
  const art = makeArtifact('x')
  try {
    const res = run([art.file])
    assert.equal(res.status, 0, res.stderr)
    assert.match(res.stdout, /PACKAGE_HEAD=([0-9a-f]{7,40}|-)/)

    const missing = run([path.join(art.dir, 'nope.exe')])
    assert.equal(missing.status, 1)
    assert.match(missing.stderr, /找不到产物/)

    assert.equal(run([]).status, 2)
    assert.equal(run(['--help']).status, 0)
  } finally {
    art.cleanup()
  }
})
