/**
 * `![alt](src =W)` 图片宽度语法（M1-239 第一段）。
 *
 * 语法事实（micromark 探针实证）：CommonMark 的 dest 后只认引号 title，裸 `=W`
 * 让整个构造失败——`![alt](src =300)` 在 remark 里是**纯 text**。宽度识别由
 * markdown-core 在 parse 后把 text 里完整的构造拼成真 `Image` 节点（经
 * `parseFragment` / `parseDocument` 生效），URL/alt 解码口径对齐 micromark
 * （去反斜杠转义＋解完整字符引用；残缺引用保留源码）。
 *
 * 已知限界（钉死在用例里）：label 含行内构造（emphasis/code）、以及 angle dest 与
 * 行内 HTML 标签同形（`<b c.png>` 即合法标签写法，探针实证）时，失败构造已被
 * micromark 撕成多个节点，跨节点不重扫——该形态保持原样（与今日行为一致）。
 */
import { describe, expect, it } from 'vitest'
import type { Image, Root } from 'mdast'

import { imageWidthOf, parseDocument, parseFragment, serializeImage } from './index'

function findImage(node: Root): Image | null {
  for (const child of node.children) {
    if (child.type === 'image') return child
    const kids = (child as { children?: Root['children'] }).children
    if (kids) {
      for (const kid of kids) {
        if (kid.type === 'image') return kid
        const inner = (kid as { children?: Root['children'] }).children
        if (inner) {
          const hit = inner.find((n) => n.type === 'image')
          if (hit) return hit as Image
        }
      }
    }
  }
  return null
}

const imageOf = (md: string): Image => {
  const img = findImage(parseFragment(md))
  if (!img) throw new Error(`no image parsed from ${JSON.stringify(md)}`)
  return img
}

describe('图片宽度语法 =W（M1-239 第一段）', () => {
  describe('解析', () => {
    it('基本形态：url/alt/width/attr 区间/position 全构造', () => {
      const img = imageOf('![alt](src =300)')
      expect(img.url).toBe('src')
      expect(img.alt).toBe('alt')
      expect(img.title).toBeNull()
      expect(img.position?.start.offset).toBe(0)
      expect(img.position?.end.offset).toBe(16)
      expect(imageWidthOf(img)).toEqual({ width: 300, attrFrom: 11, attrTo: 15 })
    })

    it('空 alt：照 micromark 约定为空串', () => {
      const img = imageOf('![](pic.png =42)')
      expect(img.alt).toBe('')
      expect(img.url).toBe('pic.png')
      expect(imageWidthOf(img)).toEqual({ width: 42, attrFrom: 12, attrTo: 15 })
    })

    it('浮点宽度与前导零', () => {
      expect(imageWidthOf(imageOf('![a](b =100.5)'))?.width).toBe(100.5)
      expect(imageWidthOf(imageOf('![a](b =007)'))?.width).toBe(7)
    })

    it('同段多图＋前后 text：逐节点字节精确、区间衔接', () => {
      const para = parseFragment('![a](b =1) mid ![c](d =2)').children[0]!
      expect(para.type).toBe('paragraph')
      const kids = (para as { children: unknown[] }).children
      expect(kids).toHaveLength(3)
      const [img1, text, img2] = kids as [Image, { value: string; position: { start: { offset: number }; end: { offset: number } } }, Image]
      expect(img1.url).toBe('b')
      expect(imageWidthOf(img1)).toEqual({ width: 1, attrFrom: 7, attrTo: 9 })
      expect(text.value).toBe(' mid ')
      expect(text.position.start.offset).toBe(10)
      expect(text.position.end.offset).toBe(15)
      expect(img2.url).toBe('d')
      expect(imageWidthOf(img2)).toEqual({ width: 2, attrFrom: 22, attrTo: 24 })
    })

    it('emphasis 包裹：行内构造内层照常拼接', () => {
      const para = parseFragment('*![a](b =5)*').children[0]!
      expect(para.type).toBe('paragraph')
      const em = (para as { children: { type: string; children: unknown[] }[] }).children[0]!
      expect(em.type).toBe('emphasis')
      const img = (em as { children: unknown[] }).children[0] as Image
      expect(img.type).toBe('image')
      expect(imageWidthOf(img)?.width).toBe(5)
    })

    it('跨行 label：alt 保留换行，position 跨行推进', () => {
      const img = imageOf('![foo\nbar](c =5)')
      expect(img.alt).toBe('foo\nbar')
      expect(img.position?.start.line).toBe(1)
      expect(img.position?.end.line).toBe(2)
      expect(img.position?.end.offset).toBe(16)
    })

    it('label/dest 转义与字符引用对齐 micromark 解码口径', () => {
      expect(imageOf('![a&amp;b](c =5)').alt).toBe('a&b')
      expect(imageOf('![a\\]b](c =5)').alt).toBe('a]b')
      expect(imageOf('![a](b\\>c =5)').url).toBe('b>c')
      // angle dest 与行内 HTML 标签同形（`<b c>`）时被 micromark 回退撕成 html 节点（探针）；
      // 非标签形 angle 与 %20 空白编码两种写法可识别。
      expect(imageOf('![a](</b c.png> =5)').url).toBe('/b c.png')
      expect(imageOf('![a](my%20file.png =5)').url).toBe('my%20file.png')
    })

    it('parseDocument 同口径：attr 区间是文档绝对偏移（front matter 遮蔽不漂移）', () => {
      const md = '---\ntitle: x\n---\n\n![a](b =5)\n'
      const img = findImage(parseDocument(md).ast)
      expect(img).not.toBeNull()
      expect(imageWidthOf(img!)).toEqual({ width: 5, attrFrom: md.indexOf('=5'), attrTo: md.indexOf('=5') + 2 })
    })
  })

  describe('无宽度写法不误伤', () => {
    it('原生 image 无 data：普通写法', () => {
      const img = imageOf('![alt](src)')
      expect(imageWidthOf(img)).toBeNull()
      expect((img.data as Record<string, unknown> | undefined)?.mdImageWidth).toBeUndefined()
    })

    it('原生 image 无 data：url 查询串含 =N', () => {
      const img = imageOf('![a](img.png?v=5)')
      expect(img.url).toBe('img.png?v=5')
      expect(imageWidthOf(img)).toBeNull()
    })

    it('原生 image 无 data：引号 title 形式的 "=N" 不当宽度', () => {
      const img = imageOf('![a](b "=5")')
      expect(img.title).toBe('=5')
      expect(imageWidthOf(img)).toBeNull()
    })

    it.each([
      ['![a](b c)'],
      ['![a](b =5x50)'],
      ['![a](b =5%)'],
      ['![a](b =-5)'],
      ['![a](b =abc)'],
      ['![a](b =5 "t")'],
      ['![a](b =5'],
    ])('非法或无宽度构造保持原样 text：%s', (md) => {
      const para = parseFragment(md).children[0]!
      expect(para.type).toBe('paragraph')
      const kids = (para as { children: { type: string; value?: string }[] }).children
      expect(kids).toHaveLength(1)
      expect(kids[0]!.type).toBe('text')
      expect(kids[0]!.value).toBe(md)
    })

    it('转义叹号：不识别；text value 是 micromark 已解码形态（\\! → !）', () => {
      const para = parseFragment('\\![a](b =5)').children[0]!
      const kids = (para as { children: { type: string; value?: string }[] }).children
      expect(kids).toHaveLength(1)
      expect(kids[0]!.type).toBe('text')
      expect(kids[0]!.value).toBe('![a](b =5)')
    })

    it('label 含行内构造：micromark 已撕开，不重扫（已知限界钉住）', () => {
      const kids = (parseFragment('![a *b*](x =5)').children[0] as { children: { type: string }[] }).children
      expect(kids.map((k) => k.type)).toEqual(['text', 'emphasis', 'text'])
    })

    it('行内代码与围栏码块内不识别', () => {
      const inline = (parseFragment('`![a](b =5)`').children[0] as { children: { type: string; value: string }[] }).children[0]!
      expect(inline.type).toBe('inlineCode')
      expect(inline.value).toBe('![a](b =5)')
      const doc = parseDocument('```\n![a](b =5)\n```')
      expect(doc.ast.children).toHaveLength(1)
      expect(doc.ast.children[0]!.type).toBe('code')
    })
  })

  describe('data 面', () => {
    it('imageWidthOf 三态：有 / 无 / 垃圾形状', () => {
      expect(imageWidthOf(imageOf('![a](b =5)'))).toEqual({
        width: 5,
        attrFrom: 7,
        attrTo: 9,
      })
      expect(imageWidthOf(imageOf('![a](b)'))).toBeNull()
      expect(imageWidthOf({ data: { mdImageWidth: { width: '5', attrFrom: 1, attrTo: 2 } } })).toBeNull()
      expect(imageWidthOf({})).toBeNull()
      expect(imageWidthOf(undefined)).toBeNull()
    })
  })

  describe('serializeImage 与往返', () => {
    it('canonical 输出：带宽度 / 去宽度 / 浮点', () => {
      expect(serializeImage({ alt: 'alt', url: 'src' }, 300)).toBe('![alt](src =300)')
      expect(serializeImage({ alt: 'alt', url: 'src' })).toBe('![alt](src)')
      expect(serializeImage({ alt: 'a', url: 'b' }, 100.5)).toBe('![a](b =100.5)')
    })

    it('url 空白 %20 化（bare 可再识别，micromark 对 %20 原样透传）', () => {
      expect(serializeImage({ alt: 'a', url: 'b c.png' }, 5)).toBe('![a](b%20c.png =5)')
      const img = imageOf('![a](b%20c.png =5)')
      expect(img.url).toBe('b%20c.png')
      expect(imageWidthOf(img)?.width).toBe(5)
    })

    it('url 含 < > 或括号不平衡走 angle 形式（转义后不再像 HTML 标签）', () => {
      expect(serializeImage({ alt: 'a', url: 'b>c' }, 5)).toBe('![a](<b\\>c> =5)')
      const img = imageOf('![a](<b\\>c> =5)')
      expect(img.url).toBe('b>c')
      expect(imageWidthOf(img)?.width).toBe(5)
    })

    it.each([
      ['![alt](src =300)'],
      ['![a](b =100.5)'],
      ['![a](b%20file.png =5)'],
      ['![a](b\\>c =7)'],
      ['![a\\]b](c =7)'],
      ['![a&amp;b](c =7)'],
      ['![a](f(1).png =7)'],
    ])('parse(serialize(parse(x))) 在 {url, alt, width} 上恒等：%s', (md) => {
      const img = imageOf(md)
      const attr = imageWidthOf(img)
      const again = imageOf(serializeImage(img, attr?.width))
      expect(again.url).toBe(img.url)
      expect(again.alt).toBe(img.alt)
      expect(imageWidthOf(again)?.width ?? null).toBe(attr?.width ?? null)
    })
  })
})
