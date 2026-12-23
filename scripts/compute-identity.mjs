#!/usr/bin/env node
/**
 * R4-3：单件产物四数（bytes / SHA-256 / entries / 打包 HEAD）薄 CLI。
 *
 * 用 R4-5 `scripts/lib/dist-identity.mjs` 的 `computeArtifactFourNumbers` 现算，写四数 JSON
 * （`{bytes, sha256, entries, head}`，可直接喂 `scripts/verify-package.mjs --test-docs <zip> --identity <json>`），
 * 并打印 `PACKAGE_*` 机读行（与 `verify-package` 同格式）。
 *
 * 四数口径（R4-5）：
 *   bytes   —— 产物字节数；
 *   sha256  —— 文件 SHA-256（小写 hex）；
 *   entries —— 条目数：单件产物（setup.exe/dmg）= 1（缺省；`--entries` 可覆盖，如 zip 传包内条目数）；
 *   head    —— 打包 HEAD：`--head` 优先，否则 `git rev-parse HEAD`（读不到为 `-`）。
 *
 * 跑法（工作区根）：
 *   node scripts/compute-identity.mjs <setup.exe> --out release/DIST-IDENTITY.json
 *   node scripts/compute-identity.mjs <test-docs.zip> --entries 2 --head <sha> --out release/DIST-IDENTITY.json
 *   node scripts/compute-identity.mjs <artifact>            # 只打印 PACKAGE_* 行
 * 机读行：PACKAGE_ARTIFACT= / PACKAGE_BYTES= / PACKAGE_SHA256= / PACKAGE_ENTRIES= / PACKAGE_HEAD=
 * 退出码：0 成功；1 文件/写入失败；2 用法错误。
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { computeArtifactFourNumbers, fourNumbersLines } from './lib/dist-identity.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function usage() {
  console.log(`用法：
  node scripts/compute-identity.mjs <artifact> [--out <json>] [--entries <n>] [--head <sha>]
  node scripts/compute-identity.mjs --help

  <artifact>  产物路径（setup.exe / dmg / zip 等）
  --out       写四数 JSON（{bytes, sha256, entries, head}；可喂 verify-package --identity）
  --entries   条目数（缺省 1 = 单件产物；zip 传包内条目数）
  --head      打包 HEAD（缺省 git rev-parse HEAD；读不到为 -）
  退出码：0 成功 / 1 文件或写入失败 / 2 用法错误。`)
}

export function parseArgs(argv) {
  const parsed = { artifact: null, out: null, entries: null, head: null, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      parsed.help = true
      continue
    }
    if (arg === '--out' || arg === '--entries' || arg === '--head') {
      const value = argv[++i]
      if (value === undefined) return { error: `${arg} 缺参数值` }
      if (arg === '--out') parsed.out = value
      else if (arg === '--entries') {
        const entries = Number(value)
        if (!Number.isInteger(entries) || entries < 0) return { error: `--entries 须为非负整数：${value}` }
        parsed.entries = entries
      } else parsed.head = value
      continue
    }
    if (arg.startsWith('-')) return { error: `未知参数：${arg}` }
    if (parsed.artifact !== null) return { error: `多余参数：${arg}` }
    parsed.artifact = arg
  }
  if (parsed.help) return parsed
  if (parsed.artifact === null) return { error: '缺 <artifact>' }
  return parsed
}

/** 打包 HEAD：显式 --head 优先；否则当前 git HEAD；读不到为 null。 */
function resolveHead(explicit) {
  if (explicit !== null) return explicit
  const run = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' })
  const head = (run.stdout ?? '').trim()
  return run.status === 0 && head !== '' ? head : null
}

/** 计算四数（不落盘）；`entries` 缺省 1（单件产物）。 */
export async function computeIdentity({ artifact, entries = 1, head = null } = {}) {
  const artifactPath = path.resolve(artifact)
  if (!existsSync(artifactPath)) return { error: `找不到产物：${artifact}` }
  const four = await computeArtifactFourNumbers({ artifactPath, entries, head: resolveHead(head) })
  return { artifact: artifactPath, four }
}

async function main(argv) {
  const parsed = parseArgs(argv)
  if (parsed.error) {
    console.error(`[compute-identity] 失败：${parsed.error}`)
    return 2
  }
  if (parsed.help) {
    usage()
    return 0
  }
  const result = await computeIdentity({
    artifact: parsed.artifact,
    entries: parsed.entries ?? 1,
    head: parsed.head,
  })
  if (result.error) {
    console.error(`[compute-identity] 失败：${result.error}`)
    return 1
  }
  const { artifact, four } = result
  console.log(`PACKAGE_ARTIFACT=${artifact}`)
  for (const line of fourNumbersLines(four)) console.log(line)
  if (parsed.out !== null) {
    const outPath = path.resolve(parsed.out)
    try {
      await writeFile(outPath, `${JSON.stringify(four, null, 2)}\n`, 'utf8')
    } catch (error) {
      console.error(`[compute-identity] 失败：写 ${outPath} 出错：${error.message}`)
      return 1
    }
    console.log(`PACKAGE_IDENTITY_OUT=${outPath}`)
  }
  console.log(
    `[compute-identity] 绿：${path.basename(artifact)} ${four.bytes}B / ${four.sha256.slice(0, 12)}… / ` +
      `${four.entries} 条目 / HEAD ${four.head ?? '-'}`,
  )
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code))
}
