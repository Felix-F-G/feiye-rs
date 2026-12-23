#!/usr/bin/env node
/**
 * R4-5：包校验（新仓最小闭环；旧 `verify-package.mjs` 的 setup/asar/NSIS 模式不移植——R4-3 出包链自建）。
 *
 * 已实现：`--test-docs <test-docs.zip>` —— 解包 → test-docs 门（`lib/test-docs-gate.mjs`，判据四条）
 * + 包身份四数（bytes / sha256 / entries / 打包 HEAD）；可选 `--identity <json>` 校验四数期望
 * （`{bytes, sha256, entries, head}`，通常由 R4-3 出包链/CI 生成）；`--head <sha>` 覆盖打包 HEAD
 * （缺省读当前 git HEAD，读不到为 `-`）。
 *
 * 裁定（Lead 2026-12-23，R4-5）：test-docs 包只带**同版清单 + `使用说明.txt`**（+ 若带 README
 * 则末行须「版本 x」），不要求清单正文引用历史夹具（夹具不随包）→ 本脚本按包内实际文件判。
 *
 * 机读行（不加前缀，红腿逐条可 grep）：
 *   TESTDOCS_*（test-docs 门；见 lib/test-docs-gate.mjs）
 *   PACKAGE_BYTES= / PACKAGE_SHA256= / PACKAGE_ENTRIES= / PACKAGE_HEAD=
 *   PACKAGE_IDENTITY=OK|SKIPPED|MISMATCH <keys>
 * 退出码：0 通过；1 门红或四数不符；2 用法/文件不存在/解包失败。
 * 跑法：node scripts/verify-package.mjs --test-docs <test-docs.zip> [--identity <json>] [--head <sha>]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  compareFourNumbers,
  computeArtifactFourNumbers,
  fourNumbersLines,
} from './lib/dist-identity.mjs'
import { auditTestDocs, testDocsReportLines } from './lib/test-docs-gate.mjs'
import { extractZip } from './lib/zip.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TEST_DOCS_SWITCH = '--test-docs'
const IDENTITY_SWITCH = '--identity'
const HEAD_SWITCH = '--head'

function usage() {
  console.log(`用法：
  node scripts/verify-package.mjs ${TEST_DOCS_SWITCH} <test-docs.zip> [${IDENTITY_SWITCH} <json>] [${HEAD_SWITCH} <sha>]
  node scripts/verify-package.mjs --help

  ${TEST_DOCS_SWITCH}：解包审 test-docs 包（同版唯一清单/引用/白名单末行版本/夹具豁免）并报四数。
  ${IDENTITY_SWITCH}：可选；给定期望四数 JSON（{bytes, sha256, entries, head}）时逐项校验。
  ${HEAD_SWITCH}：覆盖打包 HEAD（缺省读当前 git HEAD；读不到为 -）。
  退出码：0 通过 / 1 门红或四数不符 / 2 用法或文件错误。`)
}

function parseArgs(argv) {
  const parsed = { testDocs: null, identity: null, head: null, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      parsed.help = true
      continue
    }
    if (arg === TEST_DOCS_SWITCH) {
      parsed.testDocs = argv[++i] ?? null
      if (parsed.testDocs === null) return { error: `${TEST_DOCS_SWITCH} 缺 <test-docs.zip>` }
      continue
    }
    if (arg === IDENTITY_SWITCH) {
      parsed.identity = argv[++i] ?? null
      if (parsed.identity === null) return { error: `${IDENTITY_SWITCH} 缺 <json>` }
      continue
    }
    if (arg === HEAD_SWITCH) {
      parsed.head = argv[++i] ?? null
      if (parsed.head === null) return { error: `${HEAD_SWITCH} 缺 <sha>` }
      continue
    }
    return { error: `未知参数：${arg}` }
  }
  if (!parsed.help && parsed.testDocs === null) return { error: '只实现了 --test-docs 模式（旧 setup/asar 模式不移植）' }
  if (parsed.testDocs === null && (parsed.identity !== null || parsed.head !== null)) {
    return { error: '--identity/--head 只能与 --test-docs 同用' }
  }
  return parsed
}

/** 打包 HEAD：显式 --head 优先；否则当前 git HEAD；读不到为 null（机读行打 -）。 */
function resolveHead(explicit) {
  if (explicit !== null) return explicit
  const run = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' })
  const head = (run.stdout ?? '').trim()
  return run.status === 0 && head !== '' ? head : null
}

async function collectFiles(dir, prefix, out) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await collectFiles(full, rel, out)
    else out.push({ path: rel, content: await fs.readFile(full, 'utf8') })
  }
}

async function verifyTestDocs({ zip, identityFile, head }) {
  if (!existsSync(zip)) {
    console.error(`[verify:package] 失败：找不到 ${zip}`)
    return 2
  }
  const workDir = mkdtempSync(path.join(os.tmpdir(), 'fye-verify-test-docs-'))
  let files = []
  try {
    await extractZip(zip, workDir)
    await collectFiles(workDir, '', files)
  } catch (error) {
    console.error(`[verify:package] 失败：解包 ${zip} 出错：${error.message}`)
    return 2
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))

  const report = auditTestDocs(files)
  for (const line of testDocsReportLines(report)) console.log(line)

  // 四数：zip 本体 bytes/sha256 + 条目数（解包出的文件数，与 TESTDOCS_ENTRIES 同口径）+ 打包 HEAD
  const four = await computeArtifactFourNumbers({ artifactPath: zip, entries: files.length, head })
  for (const line of fourNumbersLines(four)) console.log(line)

  let identityOk = true
  if (identityFile !== null) {
    let expected
    try {
      expected = JSON.parse(readFileSync(identityFile, 'utf8'))
    } catch (error) {
      console.error(`[verify:package] 失败：读不到身份四数 ${identityFile}：${error.message}`)
      return 2
    }
    const compared = compareFourNumbers(expected, four)
    if (compared.ok) {
      console.log('PACKAGE_IDENTITY=OK')
    } else {
      identityOk = false
      console.log(`PACKAGE_IDENTITY=MISMATCH ${compared.mismatches.join(',')}`)
      for (const key of compared.mismatches) {
        console.error(`  ${key}: 期望 ${expected?.[key] ?? '-'} ≠ 实际 ${four[key] ?? '-'}`)
      }
    }
  } else {
    console.log('PACKAGE_IDENTITY=SKIPPED')
  }

  if (!report.ok) {
    console.error(`[verify:package] 红：${path.basename(zip)} test-docs 门禁不过（逐条见上方 TESTDOCS_* 行）`)
    return 1
  }
  if (!identityOk) {
    console.error(`[verify:package] 红：${path.basename(zip)} 包身份四数不符`)
    return 1
  }
  console.log(
    `[verify:package] 绿：${path.basename(zip)} test-docs 门禁过（${report.entries} 条目，` +
      `清单 ${report.checklistPath}，版本 ${report.version}）＋ 四数 ${four.bytes}B / ${four.sha256.slice(0, 12)}… / ` +
      `${four.entries} 条目 / HEAD ${four.head ?? '-'}`,
  )
  return 0
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.error) {
    console.error(`[verify:package] ${args.error}`)
    usage()
    return 2
  }
  if (args.help) {
    usage()
    return 0
  }
  return verifyTestDocs({
    zip: args.testDocs,
    identityFile: args.identity,
    head: resolveHead(args.head),
  })
}

const exitCode = await main()
process.exit(exitCode)
