/**
 * R4-5：包身份四数（移植旧 `HEHY/src/scripts/lib/dist-identity.mjs` + `verify-dist-provenance.mjs`
 * 的「files 清单 + 身份摘要」思路，适配新仓 Tauri 产物；不移植旧 Electron asar 校验）。
 *
 * 包身份四数（M0/AGENTS 口径，R4-3 出包链/CI 消费）：
 *   bytes   —— 产物字节数（bundle 目录=所有文件字节和；单件产物=文件字节数）；
 *   sha256  —— 身份摘要（bundle=files 清单排序后 sha256；单件产物=文件 sha256）；
 *   entries —— 条目数（bundle=文件数；zip=包内条目数）；
 *   head    —— 打包 HEAD（git commit sha；由调用方传入，本模块纯函数不跑 git）。
 *
 * 纯函数面：`computeDistIdentity({distDir, version, head, now})` 吃目录；`computeArtifactFourNumbers`
 * 吃单件产物；`readIdentity`/`compareIdentities` 校验身份件；`identityLines`/`fourNumbersLines`
 * 出机读行。不碰 Electron asar（新仓无 asar；R4-3 产物是 setup/dmg/zip）。
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

export const IDENTITY_SCHEMA = 1
/** 新仓身份 kind（旧仓 `md-studio-dist-identity`；产品更名后新 kind）。 */
export const IDENTITY_KIND = 'feiye-dist-identity'
/** 身份件名（不进 files 清单，否则自指）。 */
export const IDENTITY_BASENAME = 'DIST-IDENTITY.json'

/** 最多报几处差异样本。 */
const MAX_REPORTED = 10

export function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

export async function sha256File(file) {
  return sha256Buffer(await fs.readFile(file))
}

/** 递归列目录下普通文件（相对 posix 路径、排序；不跟符号链接、不列目录）。 */
export async function listFiles(root) {
  const found = []
  async function walk(dir, prefix) {
    const names = await fs.readdir(dir, { withFileTypes: true })
    for (const dirent of names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const rel = prefix ? `${prefix}/${dirent.name}` : dirent.name
      const abs = path.join(dir, dirent.name)
      if (dirent.isDirectory()) await walk(abs, rel)
      else if (dirent.isFile()) found.push(rel)
    }
  }
  await walk(root, '')
  return found
}

/** 摘要：`path\tsha256\tbytes` 行排序后取 sha256（跨机器同值、与文件系统顺序无关）。 */
export function digestOfEntries(entries) {
  const text = entries
    .map((entry) => `${entry.path}\t${entry.sha256}\t${entry.bytes}`)
    .sort()
    .join('\n')
  return sha256Buffer(Buffer.from(text, 'utf8'))
}

/**
 * 现扫 bundle 目录 → 身份对象（files 清单 + bytesTotal + digest + fileCount + head + version）。
 * `DIST-IDENTITY.json` 自身不进清单；`head` 由调用方传（打包 HEAD；不传为 null）。
 */
export async function computeDistIdentity({ distDir, version = null, head = null, now = new Date() } = {}) {
  const files = []
  for (const rel of await listFiles(distDir)) {
    if (rel === IDENTITY_BASENAME) continue
    const buffer = await fs.readFile(path.join(distDir, rel))
    files.push({ path: rel, sha256: sha256Buffer(buffer), bytes: buffer.length })
  }
  const entries = files.map(({ path: p, sha256: h, bytes }) => ({ path: p, sha256: h, bytes }))
  return {
    kind: IDENTITY_KIND,
    schema: IDENTITY_SCHEMA,
    version,
    head,
    algorithm: 'sha256',
    createdAt: now.toISOString(),
    fileCount: files.length,
    bytesTotal: files.reduce((sum, file) => sum + file.bytes, 0),
    digest: digestOfEntries(entries),
    files,
  }
}

/** 身份件序列化：字段序固定、末尾换行（同一身份两次写盘逐字节相同）。 */
export function serializeIdentity(identity) {
  return `${JSON.stringify(identity, null, 2)}\n`
}

/** 读身份件并校验自洽（kind/schema/digest/files/fileCount/bytesTotal 任一不符即抛错）。 */
export async function readIdentity(file) {
  let text
  try {
    text = await fs.readFile(file, 'utf8')
  } catch (error) {
    const wrapped = new Error(`读不到身份件 ${file}：${error.message}`, { cause: error })
    wrapped.code = 'NO_BASELINE'
    throw wrapped
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`身份件 ${file} 不是 JSON：${error.message}`, { cause: error })
  }
  const problems = []
  if (parsed?.kind !== IDENTITY_KIND) problems.push(`kind=${JSON.stringify(parsed?.kind)}`)
  if (parsed?.schema !== IDENTITY_SCHEMA) problems.push(`schema=${JSON.stringify(parsed?.schema)}`)
  if (typeof parsed?.digest !== 'string' || !/^[0-9a-f]{64}$/.test(parsed.digest))
    problems.push('digest 不是 64 位 hex')
  if (!Array.isArray(parsed?.files)) problems.push('files 不是数组')
  if (Array.isArray(parsed?.files)) {
    const entries = parsed.files.map((entry) => ({
      path: entry?.path,
      sha256: entry?.sha256,
      bytes: entry?.bytes,
    }))
    const malformed = entries.some(
      (entry) =>
        typeof entry.path !== 'string' ||
        !/^[0-9a-f]{64}$/.test(entry.sha256 ?? '') ||
        !Number.isFinite(entry.bytes),
    )
    if (malformed) problems.push('files 条目字段不全（path/sha256/bytes）')
    else if (digestOfEntries(entries) !== parsed.digest) problems.push('digest 与 files 不符')
    else if (parsed.files.length !== parsed.fileCount) problems.push('fileCount 与 files 条数不符')
    else if (parsed.files.reduce((sum, file) => sum + file.bytes, 0) !== parsed.bytesTotal)
      problems.push('bytesTotal 与 files 字节和不符')
  }
  if (problems.length > 0) {
    throw new Error(`身份件 ${file} 结构不认识（${problems.join('、')}），拒绝采信`)
  }
  return parsed
}

/** 两份身份逐项比对（digest/fileCount/bytesTotal + 差异样本）。 */
export function compareIdentities(packaged, current) {
  const reasons = []
  if (packaged.digest !== current.digest) reasons.push('digest 不等')
  if (packaged.fileCount !== current.fileCount)
    reasons.push(`文件数不等（身份 ${packaged.fileCount} ≠ 现扫 ${current.fileCount}）`)
  if (packaged.bytesTotal !== current.bytesTotal)
    reasons.push(`字节数不等（身份 ${packaged.bytesTotal} ≠ 现扫 ${current.bytesTotal}）`)
  if (reasons.length === 0) return { ok: true, reasons: [], diffs: [] }
  const packagedMap = new Map(packaged.files.map((file) => [file.path, file]))
  const currentMap = new Map(current.files.map((file) => [file.path, file]))
  const diffs = []
  for (const [rel, file] of packagedMap) {
    const other = currentMap.get(rel)
    if (!other) diffs.push({ path: rel, kind: 'missing-in-current' })
    else if (other.sha256 !== file.sha256) diffs.push({ path: rel, kind: 'sha-mismatch' })
  }
  for (const rel of currentMap.keys()) {
    if (!packagedMap.has(rel)) diffs.push({ path: rel, kind: 'extra-in-current' })
  }
  diffs.sort((a, b) => (a.path < b.path ? -1 : 1))
  return { ok: false, reasons, diffs: diffs.slice(0, MAX_REPORTED), diffCount: diffs.length }
}

/** bundle 身份 → 四数（bytes/sha256/entries/head）。 */
export function identityFourNumbers(identity) {
  return {
    bytes: identity.bytesTotal,
    sha256: identity.digest,
    entries: identity.fileCount,
    head: identity.head ?? null,
  }
}

/** 单件产物四数（zip/exe/dmg）：bytes/sha256 现算；entries/head 由调用方给。 */
export async function computeArtifactFourNumbers({ artifactPath, entries = null, head = null } = {}) {
  const buffer = await fs.readFile(artifactPath)
  return { bytes: buffer.length, sha256: sha256Buffer(buffer), entries, head }
}

/** 四数比对（期望 vs 实际；缺项/不等即列）。 */
export function compareFourNumbers(expected, actual) {
  const mismatches = []
  for (const key of ['bytes', 'sha256', 'entries', 'head']) {
    if ((expected?.[key] ?? null) !== (actual?.[key] ?? null)) mismatches.push(key)
  }
  return { ok: mismatches.length === 0, mismatches }
}

/** 机读行：IDENTITY_*（bundle 身份）。 */
export function identityLines(identity) {
  return [
    `IDENTITY_KIND=${identity.kind}`,
    `IDENTITY_VERSION=${identity.version ?? '-'}`,
    `IDENTITY_BYTES=${identity.bytesTotal}`,
    `IDENTITY_SHA256=${identity.digest}`,
    `IDENTITY_ENTRIES=${identity.fileCount}`,
    `IDENTITY_HEAD=${identity.head ?? '-'}`,
  ]
}

/** 机读行：PACKAGE_*（单件产物四数）。 */
export function fourNumbersLines(four) {
  return [
    `PACKAGE_BYTES=${four.bytes}`,
    `PACKAGE_SHA256=${four.sha256}`,
    `PACKAGE_ENTRIES=${four.entries ?? '-'}`,
    `PACKAGE_HEAD=${four.head ?? '-'}`,
  ]
}
