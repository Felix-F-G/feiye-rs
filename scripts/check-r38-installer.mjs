#!/usr/bin/env node
/**
 * R3-8 安装器/文件关联静态门禁（2026-12-22，Rust Host/Platform）。
 *
 * 为什么有它：Windows 文件关联/打开方式/卸载清账与 macOS Info.plist 的配置散在
 * `tauri.conf.json`、`installer/hooks.nsh`、`Info.plist` 三处，且 Pod 无 makensis / 无 macOS，
 * 真壳编译与真机安装归 runner/R3-10。本脚本只做**静态一致性**检查，防「改了一处忘另一处」：
 *   A. tauri.conf.json：`bundle.fileAssociations` 用 ProgID `HEHYMD.md` + `.md` + 旧描述；
 *      `bundle.windows.nsis` = currentUser + `installer/hooks.nsh` + SimpChinese；
 *      `bundle.publisher` = 扉页；`bundle.macOS.minimumSystemVersion` = 13.0；
 *      `app.macOSPrivateApi` = true（tauri-build allowlist 要求，见 README §8.6）。
 *   B. hooks.nsh 存在且定义 POSTINSTALL/POSTUNINSTALL 两个宏，含旧口径关键项：
 *      HEHYMD.md / Applications / FriendlyAppName / OpenWithProgids / Content Type /
 *      HEHYMD.ContentTypePrev / Software\HEHYMD / SHChangeNotify / HEHYMD.md_backup。
 *   C. Info.plist 存在且含 CFBundleDisplayName 扉页、CFBundleName Feiye、
 *      CFBundleDocumentTypes（md + markdown、Markdown、Editor）。
 *
 * 用法：node scripts/check-r38-installer.mjs [根目录]
 * 退出码：0＝通过；1＝有违规。
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

function read(file) {
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

export function checkR38(root) {
  const tauriDir = path.join(root, 'apps', 'desktop', 'src-tauri')
  const problems = []
  const confPath = path.join(tauriDir, 'tauri.conf.json')
  const confText = read(confPath)
  let conf = null
  if (confText === null) {
    problems.push(`缺 ${confPath}`)
  } else {
    try {
      conf = JSON.parse(confText)
    } catch (error) {
      problems.push(`tauri.conf.json 不是合法 JSON：${error.message}`)
    }
  }
  if (conf) {
    const app = conf.app ?? {}
    const bundle = conf.bundle ?? {}
    const assoc = Array.isArray(bundle.fileAssociations) ? bundle.fileAssociations : []
    const md = assoc.find((a) => Array.isArray(a.ext) && a.ext.includes('md'))
    if (!md) problems.push('bundle.fileAssociations 缺 .md 关联')
    else {
      if (md.name !== 'HEHYMD.md') problems.push(`fileAssociations.name 应为 HEHYMD.md（ProgID 不动），实际 ${JSON.stringify(md.name)}`)
      if (md.description !== '扉页 Markdown 文档') problems.push(`fileAssociations.description 应为「扉页 Markdown 文档」，实际 ${JSON.stringify(md.description)}`)
      if (md.role !== 'Editor') problems.push(`fileAssociations.role 应为 Editor，实际 ${JSON.stringify(md.role)}`)
    }
    const nsis = bundle.windows?.nsis ?? {}
    if (nsis.installMode !== 'currentUser') problems.push(`bundle.windows.nsis.installMode 应为 currentUser（per-user 不写系统级注册表），实际 ${JSON.stringify(nsis.installMode)}`)
    if (nsis.installerHooks !== 'installer/hooks.nsh') problems.push(`bundle.windows.nsis.installerHooks 应为 installer/hooks.nsh，实际 ${JSON.stringify(nsis.installerHooks)}`)
    if (nsis.startMenuFolder !== '扉页') problems.push(`bundle.windows.nsis.startMenuFolder 应为 扉页（旧开始菜单文件夹），实际 ${JSON.stringify(nsis.startMenuFolder)}`)
    if (!Array.isArray(nsis.languages) || !nsis.languages.includes('SimpChinese')) problems.push('bundle.windows.nsis.languages 应含 SimpChinese（对齐旧安装器中文界面）')
    if (bundle.publisher !== '扉页') problems.push(`bundle.publisher 应为 扉页（ARPPublisher / Publisher），实际 ${JSON.stringify(bundle.publisher)}`)
    if (bundle.macOS?.minimumSystemVersion !== '13.0') problems.push(`bundle.macOS.minimumSystemVersion 应为 13.0（旧 Electron 45 macOS 13 基线），实际 ${JSON.stringify(bundle.macOS?.minimumSystemVersion)}`)
    if (app.macOSPrivateApi !== true) problems.push('app.macOSPrivateApi 应为 true（tauri-build allowlist 与 macos-private-api feature 配对）')
    const win = Array.isArray(app.windows) ? app.windows[0] : null
    if (!win || win.create !== false) problems.push('app.windows[0].create 应为 false（R3-1 创建期 chrome 路径）')
    if (!win || win.transparent !== true) problems.push('app.windows[0].transparent 应为 true（Mica 前提）')
  }

  const hooksPath = path.join(tauriDir, 'installer', 'hooks.nsh')
  const hooks = read(hooksPath)
  if (hooks === null) {
    problems.push(`缺 ${hooksPath}`)
  } else {
    const required = [
      'NSIS_HOOK_POSTINSTALL',
      'NSIS_HOOK_POSTUNINSTALL',
      'HEHYMD.md',
      'Applications\\${R38_APP_EXE}',
      'FriendlyAppName',
      'OpenWithProgids',
      'Content Type',
      'HEHYMD.ContentTypePrev',
      'Software\\HEHYMD',
      'HEHYMD.md_backup',
      'SHChangeNotify',
      'QuietUninstallString',
      'CreateShortCut',
      '卸载 ${R38_APP_NAME}.lnk',
    ]
    for (const token of required) {
      if (!hooks.includes(token)) problems.push(`hooks.nsh 缺关键项：${token}`)
    }
  }

  const plistPath = path.join(tauriDir, 'Info.plist')
  const plist = read(plistPath)
  if (plist === null) {
    problems.push(`缺 ${plistPath}`)
  } else {
    for (const token of [
      '<key>CFBundleDisplayName</key>',
      '<string>扉页</string>',
      '<key>CFBundleName</key>',
      '<string>Feiye</string>',
      '<key>CFBundleDocumentTypes</key>',
      '<string>md</string>',
      '<string>markdown</string>',
      '<string>Markdown</string>',
      '<string>Editor</string>',
    ]) {
      if (!plist.includes(token)) problems.push(`Info.plist 缺关键项：${token}`)
    }
  }

  return { ok: problems.length === 0, problems }
}

function main() {
  const root = path.resolve(process.argv[2] ?? DEFAULT_ROOT)
  const result = checkR38(root)
  if (!result.ok) {
    process.stdout.write(`R38_INSTALLER_FAIL problems=${result.problems.length}\n`)
    for (const problem of result.problems) process.stdout.write(`${problem}\n`)
    process.exit(1)
  }
  process.stdout.write('R38_INSTALLER_OK (tauri.conf / installer/hooks.nsh / Info.plist)\n')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
