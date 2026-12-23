/**
 * R4-5：dist-identity 四数/身份件单测（假 bundle 目录）。
 * 跑法：node --test scripts/dist-identity.test.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  compareFourNumbers,
  compareIdentities,
  computeArtifactFourNumbers,
  computeDistIdentity,
  fourNumbersLines,
  IDENTITY_BASENAME,
  IDENTITY_KIND,
  identityFourNumbers,
  identityLines,
  readIdentity,
  serializeIdentity,
  sha256Buffer,
  sha256File,
} from './lib/dist-identity.mjs'

function makeBundle() {
  const dir = mkdtempSync(path.join(tmpdir(), 'fye-identity-'))
  writeFileSync(path.join(dir, 'a.md'), '甲')
  mkdirSync(path.join(dir, 'sub'))
  writeFileSync(path.join(dir, 'sub', 'b.txt'), '乙乙')
  return dir
}

test('computeDistIdentity：files 清单 + bytesTotal/fileCount/digest/head/version 四数', async () => {
  const dir = makeBundle()
  try {
    const identity = await computeDistIdentity({
      distDir: dir,
      version: '2.0.0-beta.1-r3',
      head: 'abc123',
      now: new Date('2026-12-23T00:00:00Z'),
    })
    assert.equal(identity.kind, IDENTITY_KIND)
    assert.equal(identity.schema, 1)
    assert.equal(identity.version, '2.0.0-beta.1-r3')
    assert.equal(identity.head, 'abc123')
    assert.equal(identity.fileCount, 2)
    assert.equal(identity.bytesTotal, Buffer.byteLength('甲') + Buffer.byteLength('乙乙'))
    assert.equal(identity.files.length, 2)
    assert.equal(identity.files[0].path, 'a.md')
    assert.equal(identity.files[1].path, 'sub/b.txt')
    assert.equal(identity.files[0].sha256, sha256Buffer(Buffer.from('甲')))
    assert.match(identity.digest, /^[0-9a-f]{64}$/)
    // 四数
    assert.deepEqual(identityFourNumbers(identity), {
      bytes: identity.bytesTotal,
      sha256: identity.digest,
      entries: identity.fileCount,
      head: 'abc123',
    })
    const lines = identityLines(identity)
    assert.ok(lines.includes('IDENTITY_KIND=feiye-dist-identity'))
    assert.ok(lines.includes('IDENTITY_BYTES=9'))
    assert.ok(lines.includes('IDENTITY_ENTRIES=2'))
    assert.ok(lines.includes('IDENTITY_HEAD=abc123'))
    assert.ok(lines.includes('IDENTITY_VERSION=2.0.0-beta.1-r3'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('身份件自指豁免：DIST-IDENTITY.json 不进清单；序列化确定性；读回自洽', async () => {
  const dir = makeBundle()
  try {
    const identity = await computeDistIdentity({ distDir: dir, head: 'h', now: new Date('2026-12-23T00:00:00Z') })
    const file = path.join(dir, IDENTITY_BASENAME)
    writeFileSync(file, serializeIdentity(identity))
    const again = await computeDistIdentity({ distDir: dir, head: 'h', now: new Date('2026-12-23T00:00:00Z') })
    assert.deepEqual(again, identity) // 身份件自身不计入 files → 重扫仍相等
    assert.equal(serializeIdentity(identity), serializeIdentity(again))
    const readBack = await readIdentity(file)
    assert.deepEqual(readBack, identity)
    assert.equal(compareIdentities(identity, readBack).ok, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('篡改：文件内容变 → compareIdentities 报 sha-mismatch；身份件 digest 改坏 → readIdentity 抛', async () => {
  const dir = makeBundle()
  try {
    const identity = await computeDistIdentity({ distDir: dir, head: 'h' })
    const file = path.join(dir, IDENTITY_BASENAME)
    writeFileSync(file, serializeIdentity(identity))
    writeFileSync(path.join(dir, 'a.md'), '丙')
    const current = await computeDistIdentity({ distDir: dir, head: 'h' })
    const compared = compareIdentities(identity, current)
    assert.equal(compared.ok, false)
    assert.ok(compared.reasons.includes('digest 不等'))
    assert.deepEqual(compared.diffs.map((d) => `${d.kind}:${d.path}`), ['sha-mismatch:a.md'])

    const tampered = JSON.parse(serializeIdentity(identity))
    tampered.digest = '0'.repeat(64)
    writeFileSync(file, JSON.stringify(tampered))
    await assert.rejects(() => readIdentity(file), /digest 与 files 不符/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('缺件/多件差异样本；bytesTotal/fileCount 不一致也报', async () => {
  const dir = makeBundle()
  try {
    const identity = await computeDistIdentity({ distDir: dir, head: 'h' })
    writeFileSync(path.join(dir, 'extra.md'), 'x')
    const current = await computeDistIdentity({ distDir: dir, head: 'h' })
    const compared = compareIdentities(identity, current)
    assert.equal(compared.ok, false)
    assert.ok(compared.diffs.some((d) => d.kind === 'extra-in-current' && d.path === 'extra.md'))
    assert.ok(compared.reasons.some((r) => r.startsWith('文件数不等')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('单件产物四数：bytes/sha256 现算；entries/head 由调用方给；compareFourNumbers 逐项比', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fye-artifact-'))
  try {
    const file = path.join(dir, 'pkg.zip')
    writeFileSync(file, 'zip-bytes')
    const four = await computeArtifactFourNumbers({ artifactPath: file, entries: 7, head: 'abc' })
    assert.equal(four.bytes, 9)
    assert.equal(four.sha256, sha256Buffer(Buffer.from('zip-bytes')))
    assert.equal(four.entries, 7)
    assert.equal(four.head, 'abc')
    assert.deepEqual(fourNumbersLines(four), [
      'PACKAGE_BYTES=9',
      `PACKAGE_SHA256=${four.sha256}`,
      'PACKAGE_ENTRIES=7',
      'PACKAGE_HEAD=abc',
    ])
    assert.equal(compareFourNumbers({ bytes: 9, sha256: four.sha256, entries: 7, head: 'abc' }, four).ok, true)
    assert.deepEqual(compareFourNumbers({ ...four, head: 'other', entries: 6 }, four), {
      ok: false,
      mismatches: ['entries', 'head'],
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
