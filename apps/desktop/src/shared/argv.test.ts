/**
 * M1-204（N7 文件关联）argv 形状单测。
 *
 * 为什么单测钉 argv 而不是等真机：双击 `.md` 时应用拿到的是 `Feiye.exe "C:\a\b.md"`，
 * 开发态拿到的是 `electron . --inspect … a.md`——两者在第 0 个参数、相对路径基、
 * 混入开关三处都不一样。真机上错了只表现为「双击没反应 / 打开的是空文档」，
 * 没有报错、没有日志，所以形状必须在这里钉死。
 */
import { describe, expect, it } from 'vitest'

import { extractDocumentPath } from './argv'

const CWD = 'C:\\repo'

/** 打包态第 0 个参数是本应用的 exe。 */
const PACKAGED = 'C:\\Users\\a\\AppData\\Local\\Programs\\Feiye\\Feiye.exe'
/** 开发态第 0 个参数是 electron 可执行文件。 */
const ELECTRON = 'C:\\repo\\node_modules\\electron\\dist\\electron.exe'

describe('extractDocumentPath：打包态（双击 .md）', () => {
  it('绝对路径原样返回', () => {
    expect(extractDocumentPath([PACKAGED, 'C:\\Users\\a\\笔记.md'], 'C:\\Users\\b')).toBe(
      'C:\\Users\\a\\笔记.md',
    )
  })

  it('盘符小写与反斜杠混用照样认', () => {
    expect(extractDocumentPath([PACKAGED, 'd:/x/A.MD'], 'C:\\')).toBe('d:/x/A.MD')
  })

  it('UNC 路径（网络共享）认作绝对路径', () => {
    expect(extractDocumentPath([PACKAGED, '\\\\nas\\share\\a.md'], 'C:\\')).toBe(
      '\\\\nas\\share\\a.md',
    )
  })

  it('txt 也能被双击打开（DOCUMENT_OPEN 含 txt）', () => {
    expect(extractDocumentPath([PACKAGED, 'C:\\a\\notes.txt'], 'C:\\')).toBe('C:\\a\\notes.txt')
  })
})

describe('extractDocumentPath：开发态（electron . file.md）', () => {
  it('跳过项目目录 `.`', () => {
    expect(extractDocumentPath([ELECTRON, '.', 'C:\\a\\b.md'], CWD)).toBe('C:\\a\\b.md')
  })

  it('相对路径用 cwd 拼（cwd 带尾斜杠时不双写）', () => {
    expect(extractDocumentPath([ELECTRON, '.', 'docs\\a.md'], CWD)).toBe('C:\\repo\\docs\\a.md')
    expect(extractDocumentPath([ELECTRON, '.', 'docs\\a.md'], 'C:\\repo\\')).toBe(
      'C:\\repo\\docs\\a.md',
    )
  })

  it('cwd 为空串时相对路径不拼出前导分隔符', () => {
    expect(extractDocumentPath([ELECTRON, 'a.md'], '')).toBe('a.md')
  })

  it('--inspect 这类开关混进来不算文档', () => {
    expect(extractDocumentPath([ELECTRON, '--inspect=9229', '.', 'a.md'], CWD)).toBe(
      'C:\\repo\\a.md',
    )
  })

  it('只认第一个文档（Windows 关联一次只传一个）', () => {
    expect(extractDocumentPath([PACKAGED, 'C:\\1.md', 'C:\\2.md'], CWD)).toBe('C:\\1.md')
  })
})

describe('extractDocumentPath：不是文档就返回 null', () => {
  it('不认识的扩展名', () => {
    expect(extractDocumentPath([PACKAGED, 'C:\\a\\b.png'], CWD)).toBeNull()
  })

  it('只有可执行文件（纯启动，不带文件）', () => {
    expect(extractDocumentPath([PACKAGED], CWD)).toBeNull()
  })

  it('空 argv（极端兜底）', () => {
    expect(extractDocumentPath([], CWD)).toBeNull()
  })

  it('空串参数跳过', () => {
    expect(extractDocumentPath([PACKAGED, '', 'C:\\a.md'], CWD)).toBe('C:\\a.md')
  })
})

/**
 * m1-296：mac 形态的 argv。
 *
 * mac 上文件关联走 `open-file` 事件（不由 argv 传），但命令行 `Feiye /Users/a/a.md`、
 * 开发态 `electron . a.md` 仍是 argv 这条老路——而且它们是 POSIX 形态：
 * 绝对路径以 `/` 开头，cwd 也是 `/` 开头。只认盘符就会把绝对路径当相对路径
 * 再拼一次 cwd（`/Users/me/Users/me/a.md`），表现为「双击没反应 / 打开空文档」。
 */
describe('extractDocumentPath：mac（POSIX 形态）', () => {
  const MAC_APP = '/Applications/扉页.app/Contents/MacOS/Feiye'
  const MAC_ELECTRON = '/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'

  it('POSIX 绝对路径原样返回（不再当相对路径拼 cwd）', () => {
    expect(extractDocumentPath([MAC_APP, '/Users/me/笔记.md'], '/Users/other')).toBe(
      '/Users/me/笔记.md',
    )
  })

  it('相对路径用 POSIX cwd 拼，且用 `/` 作分隔符（不出现反斜杠）', () => {
    expect(extractDocumentPath([MAC_ELECTRON, '.', 'docs/a.md'], '/Users/me/repo')).toBe(
      '/Users/me/repo/docs/a.md',
    )
  })

  it('cwd 带尾斜杠时不双写', () => {
    expect(extractDocumentPath([MAC_ELECTRON, '.', 'docs/a.md'], '/Users/me/repo/')).toBe(
      '/Users/me/repo/docs/a.md',
    )
  })

  it('根目录当 cwd：`/` 之后直接接文件名', () => {
    expect(extractDocumentPath([MAC_ELECTRON, 'a.md'], '/')).toBe('/a.md')
  })
})

describe('extractDocumentPath：win 侧零变化（同一批老形状再锁一次）', () => {
  it('盘符 cwd 仍用反斜杠拼', () => {
    expect(extractDocumentPath([ELECTRON, 'docs\\a.md'], CWD)).toBe('C:\\repo\\docs\\a.md')
  })

  it('纯相对 cwd（无盘符）仍用反斜杠拼', () => {
    expect(extractDocumentPath([ELECTRON, 'a.md'], 'sub\\dir')).toBe('sub\\dir\\a.md')
  })

  it('Windows 形态绝对路径仍原样返回（大小写盘符与混用斜杠）', () => {
    expect(extractDocumentPath([PACKAGED, 'd:/x/A.MD'], 'C:\\')).toBe('d:/x/A.MD')
    expect(extractDocumentPath([PACKAGED, '\\\\nas\\share\\a.md'], 'C:\\')).toBe(
      '\\\\nas\\share\\a.md',
    )
  })
})
