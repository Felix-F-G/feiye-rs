/**
 * check-r38-installer.mjs 回归样例（R3-8）：仓库当前配置应通过；关键项被改坏即红。
 * 夹具只写系统临时目录，用毕即删。
 *
 * 跑法：node --test scripts/check-r38-installer.test.mjs
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const SCRIPT = fileURLToPath(new URL('./check-r38-installer.mjs', import.meta.url))

function runChecker(root) {
  return spawnSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' })
}

function makeFixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'fye-r38-'))
  const srcTauri = path.join(ROOT, 'apps', 'desktop', 'src-tauri')
  cpSync(srcTauri, path.join(root, 'apps', 'desktop', 'src-tauri'), {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(srcTauri, src)
      return !rel.startsWith('target') && !rel.startsWith('icons') && !rel.startsWith('src')
    },
  })
  return root
}

test('仓库当前配置通过', () => {
  const run = runChecker(ROOT)
  assert.equal(run.status, 0, `exit=${run.status}\n${run.stdout}\n${run.stderr}`)
  assert.match(run.stdout, /R38_INSTALLER_OK/)
})

test('ProgID 改坏 / hooks 缺宏 / Info.plist 缺关联即红', () => {
  const root = makeFixture()
  try {
    const confPath = path.join(root, 'apps', 'desktop', 'src-tauri', 'tauri.conf.json')
    const conf = JSON.parse(readFileSync(confPath, 'utf8'))
    conf.bundle.fileAssociations[0].name = 'Markdown'
    writeFileSync(confPath, JSON.stringify(conf, null, 2))

    const hooksPath = path.join(root, 'apps', 'desktop', 'src-tauri', 'installer', 'hooks.nsh')
    writeFileSync(hooksPath, readFileSync(hooksPath, 'utf8').replace('NSIS_HOOK_POSTUNINSTALL', 'X'))

    const plistPath = path.join(root, 'apps', 'desktop', 'src-tauri', 'Info.plist')
    writeFileSync(plistPath, readFileSync(plistPath, 'utf8').replace('<string>markdown</string>', '<string>txt</string>'))

    const run = runChecker(root)
    assert.equal(run.status, 1)
    assert.match(run.stdout, /fileAssociations\.name 应为 HEHYMD\.md/)
    assert.match(run.stdout, /hooks\.nsh 缺关键项：NSIS_HOOK_POSTUNINSTALL/)
    assert.match(run.stdout, /Info\.plist 缺关键项：<string>markdown<\/string>/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
