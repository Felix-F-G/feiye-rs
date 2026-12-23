/**
 * 最小 zip 读写（W0-10）。
 *
 * 刻意不依赖 `unzip`/`zip` 命令行：W0-10 的产物在 CI 的 `windows-latest` 上出，
 * 那边没有 `unzip`，靠系统工具就得写两套分支。这里只用 node:zlib + fs，
 * 两个平台同一条路径，顺带能自己校验 CRC（踩过一次「CRC 少取反、每个条目都坏」）。
 *
 * 只支持普通 zip（无加密、无 zip64），够用：Electron 运行时包 < 4 GB、条目 < 65535。
 */

import { createReadStream, createWriteStream } from 'node:fs'
import { createDeflateRaw, inflateRawSync } from 'node:zlib'
import fs from 'node:fs/promises'
import path from 'node:path'

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_EOCD = 0x06054b50
const FLAG_UTF8 = 0x0800
const METHOD_STORE = 0
const METHOD_DEFLATE = 8

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c
  }
  return table
})()

export function crc32Update(crc, buf) {
  let c = crc
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return c
}

/** CRC-32 要 0xFFFFFFFF 起算、末尾再取反。 */
export function crc32(buf, seed = 0xffffffff) {
  return (crc32Update(seed, buf) ^ 0xffffffff) >>> 0
}

function dosDateTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { time, day }
}

async function readCentralDirectory(file) {
  const fh = await fs.open(file, 'r')
  try {
    const { size } = await fh.stat()
    const tailLen = Math.min(size, 66_000)
    const tail = Buffer.alloc(tailLen)
    await fh.read(tail, 0, tailLen, size - tailLen)

    let eocd = -1
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === SIG_EOCD) {
        eocd = i
        break
      }
    }
    if (eocd < 0) throw new Error(`不是合法的 zip（找不到 EOCD）：${file}`)

    const count = tail.readUInt16LE(eocd + 10)
    const cdSize = tail.readUInt32LE(eocd + 12)
    const cdOffset = tail.readUInt32LE(eocd + 16)
    const cd = Buffer.alloc(cdSize)
    await fh.read(cd, 0, cdSize, cdOffset)

    const entries = []
    let p = 0
    for (let i = 0; i < count; i += 1) {
      if (cd.readUInt32LE(p) !== SIG_CENTRAL) throw new Error('中央目录损坏')
      const flags = cd.readUInt16LE(p + 8)
      const method = cd.readUInt16LE(p + 10)
      const crc = cd.readUInt32LE(p + 16)
      const compressedSize = cd.readUInt32LE(p + 20)
      const size = cd.readUInt32LE(p + 24)
      const nameLen = cd.readUInt16LE(p + 28)
      const extraLen = cd.readUInt16LE(p + 30)
      const commentLen = cd.readUInt16LE(p + 32)
      const localOffset = cd.readUInt32LE(p + 42)
      const name = cd.toString('utf8', p + 46, p + 46 + nameLen)
      p += 46 + nameLen + extraLen + commentLen
      entries.push({ name, flags, method, crc, compressedSize, size, localOffset })
    }
    return { fh, entries }
  } catch (error) {
    await fh.close()
    throw error
  }
}

/** 读一个条目并解压（store / deflate 都支持），返回原始内容。 */
async function readEntry(fh, entry) {
  const header = Buffer.alloc(30)
  await fh.read(header, 0, 30, entry.localOffset)
  if (header.readUInt32LE(0) !== SIG_LOCAL) throw new Error(`条目头损坏：${entry.name}`)
  const nameLen = header.readUInt16LE(26)
  const extraLen = header.readUInt16LE(28)
  const dataStart = entry.localOffset + 30 + nameLen + extraLen

  const raw = Buffer.alloc(entry.compressedSize)
  await fh.read(raw, 0, raw.length, dataStart)
  const data = entry.method === METHOD_DEFLATE ? inflateRawSync(raw) : raw
  if (data.length !== entry.size) {
    throw new Error(`条目长度不符：${entry.name}（${data.length} != ${entry.size}）`)
  }
  const actual = crc32(data)
  if (actual !== entry.crc) {
    throw new Error(
      `条目 CRC 不符：${entry.name}（${actual.toString(16)} != ${entry.crc.toString(16)}）`,
    )
  }
  return data
}

/** 解压到目录，边解边校验 CRC。 */
export async function extractZip(file, destDir) {
  const { fh, entries } = await readCentralDirectory(file)
  let files = 0
  try {
    for (const entry of entries) {
      if (entry.name.endsWith('/')) continue
      const target = path.join(destDir, ...entry.name.split('/'))
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.writeFile(target, await readEntry(fh, entry))
      files += 1
    }
  } finally {
    await fh.close()
  }
  return files
}

/** 只校验：逐个解压比 CRC，不落盘。 */
export async function verifyZip(file) {
  const { fh, entries } = await readCentralDirectory(file)
  try {
    for (const entry of entries) {
      if (entry.name.endsWith('/')) continue
      await readEntry(fh, entry)
    }
  } finally {
    await fh.close()
  }
  return entries.filter((entry) => !entry.name.endsWith('/')).length
}

/**
 * 从已写好的 zip 里反读单个条目的原始内容（M1-228：包内身份件要能从包里读回来才算真进包）。
 * 条目不存在返回 null——调用方据此判红，不是静默跳过。
 */
export async function readZipEntry(file, name) {
  const { fh, entries } = await readCentralDirectory(file)
  try {
    const entry = entries.find((item) => item.name === name)
    if (!entry) return null
    return await readEntry(fh, entry)
  } finally {
    await fh.close()
  }
}

async function collectFiles(dir, base = dir) {
  const entries = []
  for (const dirent of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, dirent.name)
    if (dirent.isDirectory()) entries.push(...(await collectFiles(full, base)))
    else if (dirent.isFile()) {
      entries.push({ file: full, name: path.relative(base, full).split(path.sep).join('/') })
    }
  }
  return entries.sort((a, b) => (a.name < b.name ? -1 : 1))
}

async function compressFile(file) {
  const chunks = []
  let crc = 0xffffffff
  let size = 0
  const src = createReadStream(file)
  src.on('data', (chunk) => {
    crc = crc32Update(crc, chunk)
    size += chunk.length
  })
  const deflate = createDeflateRaw({ level: 6 })
  src.pipe(deflate)
  for await (const chunk of deflate) chunks.push(chunk)
  return { crc: (crc ^ 0xffffffff) >>> 0, size, data: Buffer.concat(chunks) }
}

/** 把目录压成 zip（路径用 `/`，Windows 解压同样认）。 */
export async function writeZip(srcDir, outFile) {
  const entries = await collectFiles(srcDir)
  const out = createWriteStream(outFile)
  const write = (buf) => new Promise((resolve) => out.write(buf, resolve))

  let offset = 0
  const central = []

  for (const entry of entries) {
    const stat = await fs.stat(entry.file)
    const { crc, size, data } = await compressFile(entry.file)
    const name = Buffer.from(entry.name, 'utf8')
    const { time, day } = dosDateTime(stat.mtime)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(SIG_LOCAL, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(FLAG_UTF8, 6)
    local.writeUInt16LE(METHOD_DEFLATE, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(day, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)

    await write(local)
    await write(name)
    await write(data)

    const header = Buffer.alloc(46)
    header.writeUInt32LE(SIG_CENTRAL, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(20, 6)
    header.writeUInt16LE(FLAG_UTF8, 8)
    header.writeUInt16LE(METHOD_DEFLATE, 10)
    header.writeUInt16LE(time, 12)
    header.writeUInt16LE(day, 14)
    header.writeUInt32LE(crc, 16)
    header.writeUInt32LE(data.length, 20)
    header.writeUInt32LE(size, 24)
    header.writeUInt16LE(name.length, 28)
    header.writeUInt16LE(0, 30)
    header.writeUInt16LE(0, 32)
    header.writeUInt16LE(0, 34)
    header.writeUInt16LE(0, 36)
    header.writeUInt32LE(0, 38)
    header.writeUInt32LE(offset, 42)
    central.push(Buffer.concat([header, name]))

    offset += local.length + name.length + data.length
  }

  const centralBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(SIG_EOCD, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  await write(centralBuf)
  await write(eocd)
  await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())))

  return entries.length
}

export { METHOD_STORE, METHOD_DEFLATE }
