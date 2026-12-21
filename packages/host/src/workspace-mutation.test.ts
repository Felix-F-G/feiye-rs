import { describe, expect, it } from 'vitest'

import {
  INVALID_NAME_CHARS,
  hasEntryName,
  isWithinRoot,
  isWorkspaceRoot,
  uniqueEntryName,
  uniqueName,
  validateEntryName,
} from './workspace-mutation'

/**
 * M1-189 规则面单测（ADR-0025 裁决③④）。
 *
 * 这一层是纯函数：**不碰 fs**，存在性/目录列表全由调用方注入（照
 * `attachment-policy.test.ts` 先例）。真 fs 分支在 `workspace-node.test.ts`。
 */

describe('非法名判定（ADR-0025 裁决③：八字符＋空名＋结尾空点）', () => {
  it('八个非法字符逐个判 invalid（每种都给出原因）', () => {
    for (const char of INVALID_NAME_CHARS.split('')) {
      const reason = validateEntryName(`a${char}b.md`)
      expect(reason, `字符 ${char} 应判非法`).not.toBeNull()
    }
    expect(INVALID_NAME_CHARS).toBe('\\/:*?"<>|')
  })

  it('空名、纯空白名、结尾句点、结尾空格都非法', () => {
    expect(validateEntryName('')).not.toBeNull()
    expect(validateEntryName('   ')).not.toBeNull()
    expect(validateEntryName('note.')).not.toBeNull()
    expect(validateEntryName('note ')).not.toBeNull()
    expect(validateEntryName('.')).not.toBeNull()
    expect(validateEntryName('..')).not.toBeNull()
  })

  it('Windows 保留设备名不分大小写、无论有无扩展名（票面四向量）', () => {
    for (const name of ['CON', 'con.txt', 'Com1', 'LPT9']) {
      expect(validateEntryName(name), name).not.toBeNull()
    }
    // 目录形式、其它保留名同样拦（同一分支、同一错误码）
    expect(validateEntryName('nul')).not.toBeNull()
    expect(validateEntryName('AUX.md')).not.toBeNull()
    expect(validateEntryName('com9.tar.gz')).not.toBeNull()
  })

  it('合法的近邻名放行（不误伤 COM0／LPT10／conifer）', () => {
    for (const name of ['COM0', 'LPT10', 'conifer.md', '笔记.md', '未命名.md', 'a b.md', '.md']) {
      expect(validateEntryName(name), name).toBeNull()
    }
  })
})

describe('同名判定（Windows 大小写不敏感）', () => {
  it('Readme.md 与 readme.md 视为同名', () => {
    expect(hasEntryName(['Readme.md'], 'readme.md')).toBe(true)
    expect(hasEntryName(['readme.md'], 'README.MD')).toBe(true)
    expect(hasEntryName(['notes'], 'notes.md')).toBe(false)
  })
})

describe('uniqueName 查盘定序号（同一命名空间，大小写不敏感）', () => {
  it('未撞名原样返回', () => {
    expect(uniqueEntryName('未命名.md', [])).toBe('未命名.md')
    expect(uniqueEntryName('未命名.md', ['别的.md'])).toBe('未命名.md')
  })

  it('撞名从 2 起往上找空位（序号在扩展名前）', () => {
    expect(uniqueEntryName('未命名.md', ['未命名.md'])).toBe('未命名 2.md')
    expect(uniqueEntryName('未命名.md', ['未命名.md', '未命名 2.md'])).toBe('未命名 3.md')
    expect(uniqueEntryName('a.b.md', ['a.b.md'])).toBe('a.b 2.md')
  })

  it('文件夹无扩展名：notes 被占 → notes 2（同命名空间，跨类型）', () => {
    expect(uniqueEntryName('notes', ['notes'])).toBe('notes 2')
    expect(uniqueEntryName('notes', ['NOTES'])).toBe('notes 2')
  })

  it('uniqueName 磁盘版按注入的列目录函数查盘', async () => {
    const asked: string[] = []
    const name = await uniqueName('C:\\docs', '未命名.md', async (dir) => {
      asked.push(dir)
      return ['未命名.md', '未命名 2.md']
    })
    expect(asked).toEqual(['C:\\docs'])
    expect(name).toBe('未命名 3.md')
  })
})

describe('root 限定谓词（ADR-0025 裁决③，照 ADR-0006 §3 白名单算法）', () => {
  it('根内路径放行；根自身也算根内（删根由调用方单独拦）', () => {
    expect(isWithinRoot('C:\\docs', 'C:\\docs\\a.md')).toBe(true)
    expect(isWithinRoot('C:\\docs', 'C:\\docs\\sub\\a.md')).toBe(true)
    expect(isWithinRoot('C:\\docs', 'C:\\docs')).toBe(true)
  })

  it('中段 `..` 逃逸必须判出（票面向量 dir\\..\\..\\x.md）', () => {
    expect(isWithinRoot('C:\\docs', 'C:\\docs\\dir\\..\\..\\x.md')).toBe(false)
    expect(isWithinRoot('C:\\docs', 'C:\\docs\\..\\x.md')).toBe(false)
    expect(isWithinRoot('C:\\docs', 'C:\\docs\\sub\\..\\a.md')).toBe(true)
  })

  it('绝对路径跳出、盘符跳转、相对路径都拒', () => {
    expect(isWithinRoot('C:\\docs', 'C:\\other\\a.md')).toBe(false)
    expect(isWithinRoot('C:\\docs', 'D:\\docs\\a.md')).toBe(false)
    expect(isWithinRoot('C:\\docs', 'a.md')).toBe(false)
    expect(isWithinRoot('C:\\docs', '..\\a.md')).toBe(false)
  })

  it('大小写不敏感（Windows 同目录）', () => {
    expect(isWithinRoot('C:\\Docs', 'c:\\docs\\a.md')).toBe(true)
  })

  it('长路径前缀剥离后参与比较；UNC 前缀是合法路径、不误判逃逸', () => {
    expect(isWithinRoot('C:\\docs', '\\\\?\\C:\\docs\\a.md')).toBe(true)
    expect(isWithinRoot('\\\\server\\share\\docs', '\\\\?\\UNC\\server\\share\\docs\\a.md')).toBe(
      true,
    )
    expect(isWithinRoot('\\\\server\\share\\docs', '\\\\server\\share\\docs\\sub\\a.md')).toBe(true)
    expect(isWithinRoot('\\\\server\\share\\docs', '\\\\server\\share\\other\\a.md')).toBe(false)
  })

  it('前后缀相似不算根内（C:\\docs 不是 C:\\docs2 的前缀）', () => {
    expect(isWithinRoot('C:\\docs', 'C:\\docs2\\a.md')).toBe(false)
  })

  it('isWorkspaceRoot 只在完全相同（含大小写折叠）时为真', () => {
    expect(isWorkspaceRoot('C:\\docs', 'c:\\DOCS')).toBe(true)
    expect(isWorkspaceRoot('C:\\docs\\', 'C:\\docs')).toBe(true)
    expect(isWorkspaceRoot('C:\\docs', 'C:\\docs\\a.md')).toBe(false)
  })
})

/**
 * m1-296：非 Windows 平台的比较口径。
 *
 * 票面点名的误判：`/Users/me/docs` 与 `/users/me/docs` 在 mac／Linux 上是**两个目录**，
 * 折叠大小写会让写闸门把另一个目录当成工作区根。默认（不传 options）仍是 Win32 口径，
 * 上面那组断言一字不改就是证据。
 */
describe('root 限定谓词：非 Windows 严格比较（m1-296）', () => {
  const STRICT = { caseFold: false } as const

  it('大小写不同即不在根内（/users 不是 /Users）', () => {
    expect(isWithinRoot('/Users/me/docs', '/users/me/docs/a.md', STRICT)).toBe(false)
    expect(isWithinRoot('/Users/me/docs', '/Users/me/docs/a.md', STRICT)).toBe(true)
  })

  it('isWorkspaceRoot 同样严格：/Users/me 不是 /users/me', () => {
    expect(isWorkspaceRoot('/Users/me/docs', '/users/me/docs', STRICT)).toBe(false)
    expect(isWorkspaceRoot('/Users/me/docs', '/Users/me/docs/', STRICT)).toBe(true)
  })

  it('严格口径下中段 `..` 仍要真解析、跳出仍判出', () => {
    expect(isWithinRoot('/Users/me/docs', '/Users/me/docs/sub/../a.md', STRICT)).toBe(true)
    expect(isWithinRoot('/Users/me/docs', '/Users/me/docs/../other/a.md', STRICT)).toBe(false)
  })

  it('缺省不传 options ＝ Win32 口径（既有调用零变化）', () => {
    expect(isWithinRoot('/Users/me/docs', '/users/me/docs/a.md')).toBe(true)
    expect(isWorkspaceRoot('/Users/me/docs', '/users/me/docs')).toBe(true)
  })
})
