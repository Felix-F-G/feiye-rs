/**
 * M1-54 渲染态（未激活行）右键——DOM 命中层浏览器腿（真布局，桥直读产品判定链）。
 *
 * 病根（票面 806aa0b 定案）：渲染态行内链接是 mark 装饰的 span.cm-md-link[data-href]
 * （decorations.ts:1007/1013/1025/1039），domMenuHitOf 旧只认 a[data-href], a[href]
 * ——那个 a 分支是给 widgets 渲染的 <a class="md-link">（widgets/src/render/inline.ts:45）
 * 写的，span 形状漏出 DOM 命中层，真机第一击落 generic 档。修法（Core）：补认
 * .cm-md-link[data-href]（[title] 兜底），jsdom 单测腿见 editor-core context-menu.test.ts
 * 「渲染态右键」describe（真实装饰 DOM + 真实 resolveMenuTarget）。
 *
 * 为什么 e2e 单独钉 domHit：M1-1 桥路径（test-bridge.ts:263-266，elementFromPoint →
 * domMenuHitOf → posAtCoords → resolveMenuTargetAt）与真实事件壳（resolveMenuTarget，
 * context-menu.ts:380-385）同函数链，但 M1-1 链接腿只断 hit.tier——domHit 漏时
 * AST 兜底（syntaxHitAt 在 Link 区间内照样命中）仍出 link 档，洞被兜底绿盖住。
 * 本 spec 对三形状逐点断 domHit 全等，把 DOM 命中层钉死；hit.tier 作伴生断言
 * （不逐形状断 hit.url：裸地址/自动链接的 AST url 语义 urlFromNode 面另归单测，
 * 这里只守修法层与用户可见档位）。
 *
 * 同类洞审计（Chief 令：图片/删除线/行内公式一次查净，2026-11-16 群报）：
 * MenuHit 档位全集只有 generic/link/image/table 四档（context-menu.ts:36-53）——
 * 删除线（cm-md-strike，decorations.ts:955）与行内公式（KaTeX widget）无专属档，
 * 右键落 generic 是正确行为，不存在本类洞；图片两形状（img.md-image :364、
 * unresolved 壳 :366）DOM 命中层本就命中（真机 M1-53 实证图片档弹得出）——
 * 对照测试顺带把图片腿的 domHit 绿锁补上（M1-1 图腿同样没断 domHit 的盲区）。
 */

import { expect, test, type Locator } from '@playwright/test'
import {
  getContextMenuAt,
  loadMarkdown,
  openApp,
  requireContextMenuBridge,
} from './bridge'

/** 1×1 PNG（与 context-menu.spec.ts 同款），保证 img.md-image 真渲染出盒子可取坐标。 */
const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** 渲染态三形状一页备齐：内联链接 / 自动链接（CI-5）/ GF-4 裸地址，各占一行；
 *  图片行给对照测试的 domHit 绿锁。首行标题接 loadMarkdown 后的文档头光标，
 *  其余行全部保持渲染态（M1-1 同款，README 踩坑记录）。 */
const DOC = [
  '# 渲染态样例',
  '',
  '链接到 [示例站点](https://x.example) 看看。',
  '',
  '自动链接 <https://auto.example> 在这。',
  '',
  '裸地址 https://bare.example 在这。',
  '',
  `![示例图](${PNG_1PX})`,
  '',
].join('\n')

/** 三形状与期望 url（= data-href 源码口径；linkTarget 只给无 scheme 邮箱补 mailto，
 *  https 原样——decorations.ts:796-799）。decorations 生成点覆盖：:1013（[t](url)
 *  目标）/ :1039（自动链接）/ :1025（GF-4 裸 URL）；:1007（链接标签内裸 URL）与
 *  :1025 同为「无 Link 目标的 span」同形状，不另设坐标。 */
const SPAN_CASES = [
  {
    name: '行内链接',
    selector: '.cm-md-link[data-href="https://x.example"]',
    url: 'https://x.example',
  },
  {
    name: '自动链接',
    selector: '.cm-md-link[data-href="https://auto.example"]',
    url: 'https://auto.example',
  },
  {
    name: '裸地址',
    selector: '.cm-md-link[data-href="https://bare.example"]',
    url: 'https://bare.example',
  },
] as const

/** 元素中心（viewport 坐标 = clientX/clientY；config dsf=1，设备像素不掺和）。 */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox()
  expect(box, '目标元素有布局盒（未渲染/不可见时 boundingBox 为 null）').not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

test.describe('M1-54：渲染态（未激活行）右键 DOM 命中层（浏览器腿，桥直读）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireContextMenuBridge(page)
  })

  test('对照：AST 兜底路径通（洞被兜底盖住的机理留证）＋图片档 domHit 绿锁', async ({
    page,
  }) => {
    await loadMarkdown(page, DOC, 'm1-54-control.md')

    // 对照——domHit 即使漏，posAtCoords+AST 兜底也出 link 档：M1-1 链接腿绿着
    // 却放走洞的机理在此显式留证（该坐标 posAtCoords 落进 Link 区间是前提）。
    const link = page.locator(SPAN_CASES[0].selector)
    await expect(link).toBeVisible()
    const pos = await centerOf(link)
    const model = await getContextMenuAt(page, pos.x, pos.y)
    expect(model?.hit.tier).toBe('link')
    expect(model?.hit.url).toBe(SPAN_CASES[0].url)
    expect(model?.hit.from).not.toBeNull()
    expect(model?.hit.removable).toBe(true)

    // 图片绿锁：img.md-image 的 DOM 命中层（context-menu.ts:364）本就命中，
    // M1-1 图腿只断过 tier 没断 domHit——本钉补齐半边，防同类盲区再生。
    const img = page.locator('.cm-content img.md-image')
    await expect(img).toHaveCount(1)
    const imgPos = await centerOf(img)
    const imgModel = await getContextMenuAt(page, imgPos.x, imgPos.y)
    expect(imgModel?.domHit).toEqual({ kind: 'image', url: PNG_1PX })
    expect(imgModel?.hit.tier).toBe('image')
  })

  test('修法回归钉：内联/自动/裸 URL 三形状 span 的 domHit 全等（url=源码口径）', async ({
    page,
  }) => {
    await loadMarkdown(page, DOC, 'm1-54-domhit.md')

    for (const c of SPAN_CASES) {
      const loc = page.locator(c.selector)
      // 前置自证：红因不许是「没选到元素」——形状没渲染/data-href 值不符时这里先红并指名
      await expect(loc, `${c.name} 渲染态 span 在场（data-href 为期望值）`).toBeVisible()
      const pos = await centerOf(loc)
      const model = await getContextMenuAt(page, pos.x, pos.y)
      expect(model?.domHit, `${c.name} 的 domHit 命中 link`).toEqual({ kind: 'link', url: c.url })
      expect(model?.hit.tier, `${c.name} 的档位`).toBe('link')
    }
  })
})
