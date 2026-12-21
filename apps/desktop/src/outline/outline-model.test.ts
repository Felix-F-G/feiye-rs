import { describe, expect, it } from 'vitest'
import {
  buildOutlineView,
  currentOutlineKey,
  outlineKeyOf,
  type OutlineView,
} from './outline-model'

const DOC = `# 甲

正文

## 甲-一

### 甲-一-1

## 甲-二

# 乙
`

function flatTexts(view: OutlineView): string[] {
  return view.flat.map((entry) => entry.text)
}

describe('outlineKeyOf', () => {
  it('key 是 tabId + ":" + id，不能只用 id', () => {
    expect(outlineKeyOf('tab-1', 'a')).toBe('tab-1:a')
    expect(outlineKeyOf('tab-2', 'a')).not.toBe(outlineKeyOf('tab-1', 'a'))
  })

  it('两个标签各一个 `# A`（slug 都叫 a）时 key 不串', () => {
    const one = buildOutlineView('tab-1', '# A\n')
    const two = buildOutlineView('tab-2', '# A\n')
    expect(one.flat[0]!.id).toBe('a')
    expect(two.flat[0]!.id).toBe('a')
    expect(one.flat[0]!.key).not.toBe(two.flat[0]!.key)
  })
})

describe('buildOutlineView', () => {
  it('树与文档顺序扁平表一致：flat 是 DOM/高亮用的唯一遍历顺序', () => {
    const view = buildOutlineView('tab-1', DOC)
    expect(flatTexts(view)).toEqual(['甲', '甲-一', '甲-一-1', '甲-二', '乙'])
    expect(view.roots.map((node) => node.text)).toEqual(['甲', '乙'])
    expect(view.roots[0]!.children.map((node) => node.text)).toEqual(['甲-一', '甲-二'])
  })

  it('flat 里每个 key 都带自己的 tabId', () => {
    const view = buildOutlineView('tab-9', DOC)
    expect(view.flat.every((entry) => entry.key.startsWith('tab-9:'))).toBe(true)
    expect(view.tabId).toBe('tab-9')
  })

  it('层级深度：子节点 depth 比父节点大 1（缩进用）', () => {
    const view = buildOutlineView('tab-1', DOC)
    const [root] = view.roots
    expect(root!.depth).toBe(0)
    expect(root!.children[0]!.depth).toBe(1)
    expect(root!.children[0]!.children[0]!.depth).toBe(2)
  })

  it('空文档给 document-empty，不给空壳', () => {
    expect(buildOutlineView('tab-1', '').empty).toBe('document-empty')
    expect(buildOutlineView('tab-1', '   \n\n').empty).toBe('document-empty')
    expect(buildOutlineView('tab-1', '').flat).toEqual([])
  })

  it('有内容但没标题给 no-headings（而不是 ready + 空列表）', () => {
    const view = buildOutlineView('tab-1', '只有正文，没有标题\n\n- 列表\n')
    expect(view.empty).toBe('no-headings')
    expect(view.flat).toEqual([])
  })

  it('代码块里的 # 不算标题（id 语义跟导出一致）', () => {
    const view = buildOutlineView('tab-1', '# 真标题\n\n```\n# 假标题\n```\n')
    expect(flatTexts(view)).toEqual(['真标题'])
  })

  it('CRLF 文本的 from 是相对同一份文本的 offset（跳转只用 from，不按行反算）', () => {
    const crlf = '# 甲\r\n\r\n## 乙\r\n'
    const view = buildOutlineView('tab-1', crlf)
    expect(view.flat.map((entry) => entry.from)).toEqual([0, crlf.indexOf('## 乙')])
  })
})

describe('currentOutlineKey', () => {
  it('光标在标题之前的正文里：不高亮任何标题', () => {
    // 文档以正文开头，第一个标题在 offset 6
    const view = buildOutlineView('tab-1', '开场白\n\n# 标题\n')
    expect(currentOutlineKey(view, 0)).toBeNull()
    expect(currentOutlineKey(view, 3)).toBeNull()
  })

  it('光标落在标题行上（含 `#` 之前的位置）就高亮该标题', () => {
    const view = buildOutlineView('tab-1', DOC)
    expect(currentOutlineKey(view, 0)).toBe('tab-1:甲'.replace('甲', view.flat[0]!.id))
    expect(currentOutlineKey(view, 3)).toBe(view.flat[0]!.key)
  })

  it('光标在标题下方的正文里，仍高亮最近的那个标题', () => {
    const text = '# 甲\n\n正文一\n\n## 甲-一\n\n正文二\n\n## 甲-二\n\n正文三\n'
    const view = buildOutlineView('tab-1', text)
    expect(currentOutlineKey(view, text.indexOf('正文二'))).toBe(view.flat[1]!.key)
    expect(currentOutlineKey(view, text.indexOf('正文三'))).toBe(view.flat[2]!.key)
    // 到下一个标题前一格仍然属于上一个标题
    expect(currentOutlineKey(view, text.indexOf('## 甲-二') - 1)).toBe(view.flat[1]!.key)
  })

  it('最后一个标题之后的正文归属最后一个标题（直到文末）', () => {
    const text = '# 唯一\n\n尾巴\n'
    const view = buildOutlineView('tab-1', text)
    expect(currentOutlineKey(view, text.length)).toBe(view.flat[0]!.key)
  })

  it('无标题文档/空视图返回 null', () => {
    expect(currentOutlineKey(buildOutlineView('tab-1', '正文'), 0)).toBeNull()
    expect(currentOutlineKey(null, 0)).toBeNull()
  })

  it('非法光标值（NaN）返回 null，不抛', () => {
    const view = buildOutlineView('tab-1', DOC)
    expect(currentOutlineKey(view, Number.NaN)).toBeNull()
  })
})
