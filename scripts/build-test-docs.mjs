#!/usr/bin/env node
/**
 * R4-3：test-docs 包构建（R4-5 裁定：同版清单 + `使用说明.txt`；不带历史夹具）。
 *
 * 规则（Lead 2026-12-23 裁定，R4-5 口径）：
 * - 包内只带两件：同版验收清单 `<版本>-acceptance.md`（或 `-checklist.md`）+ `使用说明.txt`；
 * - `使用说明.txt` 末行「版本 <版本>」= 包版本（= 清单版本；test-docs 版本含 `-rN` 修订，如 `2.0.0-beta.1-r3`）；
 * - 不随包带历史清单/夹具（旧 `fixtures-*` 不打包；`tests/manual/` 里的旧清单只作对照）；
 * - 清单默认取 `tests/manual/` 下**最新**一份（按 `compareVersions`），可用 `--version`/`--checklist` 指定；
 * - 构建前先跑 R4-5 `auditTestDocs` 自检（同版唯一/白名单末行版本/引用），红则不产出。
 *
 * 跑法（工作区根）：
 *   node scripts/build-test-docs.mjs --out release/test-docs.zip
 *   node scripts/build-test-docs.mjs --version 2.0.0-beta.1-r3 --out release/test-docs.zip
 *   node scripts/build-test-docs.mjs --checklist 2.0.0-beta.1-r3-acceptance.md --out /tmp/test-docs
 *   node scripts/build-test-docs.mjs --manual-dir <dir> --instructions <使用说明.txt> --out <zip|dir>
 *   （说明件缺省顺序：`--instructions` > `<manual-dir>/使用说明.txt`（若存在）> 脚本生成默认；末行均须「版本 <版本>」）
 *
 * `--out` 以 `.zip` 结尾 → 写 zip（`lib/zip.mjs` 的 `writeZip`）；否则视为目录（写出两件）。
 * 机读行：TESTDOCS_BUILD_VERSION= / TESTDOCS_BUILD_CHECKLIST= / TESTDOCS_BUILD_OUT= / TESTDOCS_BUILD_ENTRIES=
 * 退出码：0 成功；1 校验/构建失败；2 用法错误。
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { compareVersions } from './lib/test-docs-gate.mjs'
import { auditTestDocs, testDocsReportLines } from './lib/test-docs-gate.mjs'
import { sha256File } from './lib/dist-identity.mjs'
import { writeZip } from './lib/zip.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_MANUAL_DIR = path.join(ROOT, 'tests', 'manual')
const INSTRUCTIONS_NAME = '使用说明.txt'
const CHECKLIST_RE = /^(\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?(?:-r\d+)?)-(?:checklist|acceptance)\.md$/

function usage() {
  console.log(`用法：
  node scripts/build-test-docs.mjs --out <zip|dir> [--version <ver>] [--checklist <file>] [--manual-dir <dir>] [--instructions <file>]
  node scripts/build-test-docs.mjs --help

  --out        必填；以 .zip 结尾写 zip，否则写目录（两件：同版清单 + 使用说明.txt）
  --version    包版本（= 清单版本；缺省取 tests/manual 下最新清单的版本，如 2.0.0-beta.1-r3）
  --checklist  指定清单文件（名或路径；缺省取与 --version 同版的最新清单）
  --manual-dir 清单目录（缺省 tests/manual）
  --instructions 自定义 使用说明.txt（末行须「版本 <版本>」）；缺省取 <manual-dir>/使用说明.txt（若存在）否则生成
  退出码：0 成功 / 1 校验或构建失败 / 2 用法错误。`)
}

function parseArgs(argv) {
  const parsed = { out: null, version: null, checklist: null, manualDir: DEFAULT_MANUAL_DIR, instructions: null, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const value = () => {
      const next = argv[++i]
      if (next === undefined) throw new Error(`${arg} 缺参数值`)
      return next
    }
    try {
      if (arg === '--help' || arg === '-h') parsed.help = true
      else if (arg === '--out') parsed.out = value()
      else if (arg === '--version') parsed.version = value()
      else if (arg === '--checklist') parsed.checklist = value()
      else if (arg === '--manual-dir') parsed.manualDir = path.resolve(value())
      else if (arg === '--instructions') parsed.instructions = path.resolve(value())
      else return { error: `未知参数：${arg}` }
    } catch (error) {
      return { error: error.message }
    }
  }
  if (parsed.help) return parsed
  if (parsed.out === null) return { error: '缺 --out <zip|dir>' }
  return parsed
}

function versionOfChecklistName(name) {
  const matched = CHECKLIST_RE.exec(name)
  return matched ? matched[1] : null
}

/**
 * 解析要打的清单与版本。
 * 返回 `{version, checklistPath, checklistName, manualDir}` 或 `{error}`。
 */
export async function resolveChecklist({ manualDir = DEFAULT_MANUAL_DIR, version = null, checklist = null } = {}) {
  const entries = (await readdir(manualDir)).filter((name) => CHECKLIST_RE.test(name)).sort()
  if (entries.length === 0) return { error: `清单目录无 *-acceptance.md / *-checklist.md：${manualDir}` }

  if (checklist !== null) {
    const resolved = existsSync(checklist)
      ? path.resolve(checklist)
      : path.join(manualDir, path.basename(checklist))
    if (!existsSync(resolved)) return { error: `找不到指定清单：${checklist}` }
    const name = path.basename(resolved)
    const fileVersion = versionOfChecklistName(name)
    if (fileVersion === null) return { error: `指定清单名不是 <版本>-acceptance.md/-checklist.md：${name}` }
    if (version !== null && version !== fileVersion) {
      return { error: `--version ${version} 与清单版本 ${fileVersion} 不一致（${name}）` }
    }
    return { version: fileVersion, checklistPath: resolved, checklistName: name, manualDir }
  }

  if (version !== null) {
    const same = entries.filter((name) => versionOfChecklistName(name) === version)
    if (same.length === 0) return { error: `清单目录无版本 ${version} 的清单：${manualDir}` }
    if (same.length > 1) return { error: `版本 ${version} 有 ${same.length} 份清单（应恰好一份）：${same.join('、')}` }
    return { version, checklistPath: path.join(manualDir, same[0]), checklistName: same[0], manualDir }
  }

  // 缺省：最新一份（compareVersions 逐段比；同版多份时取排序最后一份并交 audit 兜底）
  const sorted = [...entries].sort((a, b) => compareVersions(versionOfChecklistName(a), versionOfChecklistName(b)) || (a < b ? -1 : a > b ? 1 : 0))
  const latest = sorted[sorted.length - 1]
  return {
    version: versionOfChecklistName(latest),
    checklistPath: path.join(manualDir, latest),
    checklistName: latest,
    manualDir,
  }
}

/** 默认生成的 `使用说明.txt`（末行「版本 <版本>」是判据③的唯一版本来源）。 */
export function defaultInstructions({ version, checklistName }) {
  return [
    `扉页（Feiye）${version} 测试文档包`,
    '',
    `包内共两件：这份说明（${INSTRUCTIONS_NAME}）、本版验收清单（${checklistName}）。`,
    `${checklistName} 是本版真机验收清单：每格写明「怎么验 / 预期 / 证据」；结果只写「对 / 不对 / 留空」，留空 = 未验，不代填、不推测。`,
    '验收前请先安装本版安装包；卸载不会删除 %APPDATA%\\HEHYMD 里的设置与文档（清单另有说明的以清单为准）。',
    '',
    `版本 ${version}`,
    '',
  ].join('\n')
}

/**
 * 组装并校验 test-docs 两件（不落盘）；返回 `{version, checklistName, files}` 或 `{error}`。
 * `files` = `[{path, content}]`（顺序：使用说明.txt 在前，清单在后）。
 */
export async function planTestDocs({ manualDir = DEFAULT_MANUAL_DIR, version = null, checklist = null, instructions = null } = {}) {
  const resolved = await resolveChecklist({ manualDir, version, checklist })
  if (resolved.error) return { error: resolved.error }
  const checklistContent = await readFile(resolved.checklistPath, 'utf8')
  // 说明件：显式 --instructions 优先；其次清单目录里的 `使用说明.txt`（若存在，如 QA 随清单落档）；否则生成默认。
  const autoInstructions = path.join(resolved.manualDir, INSTRUCTIONS_NAME)
  let instructionsContent
  if (instructions !== null) {
    instructionsContent = await readFile(instructions, 'utf8')
  } else if (existsSync(autoInstructions)) {
    instructionsContent = await readFile(autoInstructions, 'utf8')
  } else {
    instructionsContent = defaultInstructions({ version: resolved.version, checklistName: resolved.checklistName })
  }
  const files = [
    { path: INSTRUCTIONS_NAME, content: instructionsContent },
    { path: resolved.checklistName, content: checklistContent },
  ]
  const report = auditTestDocs(files)
  if (!report.ok) {
    return { error: 'test-docs 自检红（auditTestDocs）', report, resolved }
  }
  return { version: resolved.version, checklistName: resolved.checklistName, files, report, resolved }
}

/**
 * 构建 test-docs 到 `out`（.zip → zip；否则目录）。返回 `{out, kind, bytes, sha256, entries, version, checklistName}` 或 `{error}`。
 */
export async function buildTestDocs({ out, manualDir = DEFAULT_MANUAL_DIR, version = null, checklist = null, instructions = null } = {}) {
  const planned = await planTestDocs({ manualDir, version, checklist, instructions })
  if (planned.error) return planned
  const outAbs = path.resolve(out)
  const isZip = outAbs.toLowerCase().endsWith('.zip')
  await mkdir(path.dirname(outAbs), { recursive: true })

  if (isZip) {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'fye-test-docs-'))
    try {
      for (const file of planned.files) {
        await writeFile(path.join(tmpDir, file.path), file.content, 'utf8')
      }
      await writeZip(tmpDir, outAbs)
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  } else {
    await mkdir(outAbs, { recursive: true })
    for (const file of planned.files) {
      await writeFile(path.join(outAbs, file.path), file.content, 'utf8')
    }
  }

  const result = {
    out: outAbs,
    kind: isZip ? 'zip' : 'dir',
    entries: planned.files.length,
    version: planned.version,
    checklistName: planned.checklistName,
    bytes: null,
    sha256: null,
  }
  if (isZip) {
    result.bytes = statSync(outAbs).size
    result.sha256 = await sha256File(outAbs)
  }
  return result
}

async function main(argv) {
  const parsed = parseArgs(argv)
  if (parsed.error) {
    console.error(`[build-test-docs] 失败：${parsed.error}`)
    return 2
  }
  if (parsed.help) {
    usage()
    return 0
  }
  const result = await buildTestDocs(parsed)
  if (result.error) {
    console.error(`[build-test-docs] 失败：${result.error}`)
    if (result.report) for (const line of testDocsReportLines(result.report)) console.error(line)
    return 1
  }
  console.log(`TESTDOCS_BUILD_VERSION=${result.version}`)
  console.log(`TESTDOCS_BUILD_CHECKLIST=${result.checklistName}`)
  console.log(`TESTDOCS_BUILD_OUT=${result.out}`)
  console.log(`TESTDOCS_BUILD_ENTRIES=${result.entries}`)
  if (result.bytes !== null) {
    console.log(`TESTDOCS_BUILD_BYTES=${result.bytes}`)
    console.log(`TESTDOCS_BUILD_SHA256=${result.sha256}`)
  }
  console.log(
    `[build-test-docs] 绿：${path.basename(result.out)}（${result.kind}，${result.entries} 条目，` +
      `版本 ${result.version}，清单 ${result.checklistName}）`,
  )
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code))
}
