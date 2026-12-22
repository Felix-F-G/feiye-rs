/**
 * M1-54 病根二（`d0daf29`）浏览器腿——「打开链接」菜单 → host 的输入契约（渲染态）。
 *
 * 钉什么：渲染态（未激活行）右键三形状（内联 / 自动链接 / GF-4 裸地址）＋**相对 .md**
 * 链接，执行「打开链接」项，host（桥内记录型 stub）收到的 url 恰是 data-href 源码
 * 原值——相对 `.md` 的 `下一页.md` 原样上交，菜单侧不吞不改。这是真分派链的**输入半段**：
 * 适配层拿这个 url 做 planOpenLink 三态分派（external / document / unsupported）。
 *
 * 为什么输出端（状态栏提示 / 文档真打开）不在本 spec：menu-host 适配层只在 Electron
 * runtime 装配（App.tsx:319-331 `services.runtime === 'electron'` 门，浏览器预览
 * menuHost=null；预览 Ctrl+点击在浏览器腿直连 rendererHost.openExternal=window.open，
 * Host 按口径「浏览器腿维持原样」）——浏览器 e2e 到不了真分派的输出端。输出端各腿：
 * ① 适配层 jsdom 单测 menu-host.test.ts（Host，机制 C 失败可见化／机制 D 相对 .md
 *    三态＋范围面＋边界面，24/24）；
 * ② 文档通道 readFile→openWithReread→编辑器打开：global-search.spec.ts「跳转：未开
 *    文件点 hit → 按路径打开」（同一 openWithReread 链，浏览器腿已钉）；
 * ③ 端到端 concatenation（链接打不开→状态栏提示；相对 .md 真打开）：0.6.2 真机复测
 *    清单三（docs/parity/0.6.2-manual-retest.md，容器无 Electron）。
 *
 * 与既有腿的分界：M1-1 源码态 openLink 执行在 context-menu.spec.ts:144（活动行源码态）；
 * 本 spec 全部坐标取自**渲染态 span**（M1-54 修法 `fffae19` 的命中面），相对 .md 为
 * 病根二新增画像。
 */

import { expect, test, type Locator } from '@playwright/test'
import {
  loadMarkdown,
  openApp,
  requireContextMenuBridge,
  runContextMenuItemAt,
} from './bridge'

/** 渲染态四形状一页备齐，各占一行；首行标题接 loadMarkdown 后的文档头光标，
 *  其余行全部保持渲染态（m1-54-rendered-inline-contextmenu 同款）。 */
const DOC = [
  '# 打开链接样例',
  '',
  '链接到 [示例站点](https://x.example) 看看。',
  '',
  '自动链接 <https://auto.example> 在这。',
  '',
  '裸地址 https://bare.example 在这。',
  '',
  '下一章 [下一页](下一页.md)。',
  '',
].join('\n')

/** 四形状：渲染态 span 选择器 → 执行「打开链接」后 host 应收到的 url（= data-href 原值）。 */
const CASES = [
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
  {
    name: '相对 .md',
    selector: '.cm-md-link[data-href="下一页.md"]',
    url: '下一页.md',
  },
] as const

/** 元素中心（viewport 坐标 = clientX/clientY；config dsf=1，设备像素不掺和）。 */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox()
  expect(box, '目标元素有布局盒（未渲染/不可见时 boundingBox 为 null）').not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

test.describe('M1-54：渲染态「打开链接」菜单→host 输入契约（浏览器腿，桥执行）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireContextMenuBridge(page)
  })

  test('三形状＋相对 .md：执行 openLink 项，host 收到 data-href 原值（分派输入不吞不改）', async ({
    page,
  }) => {
    await loadMarkdown(page, DOC, 'm1-54-openlink.md')

    for (const c of CASES) {
      const loc = page.locator(c.selector)
      // 前置自证：红因不许是「没选到元素」——形状没渲染/data-href 值不符时这里先红并指名
      await expect(loc, `${c.name} 渲染态 span 在场（data-href 为期望值）`).toBeVisible()
      const pos = await centerOf(loc)
      const outcome = await runContextMenuItemAt(page, pos.x, pos.y, 'openLink')
      expect(outcome?.executed, `${c.name} 的「打开链接」项可执行`).toBe(true)
      expect(
        outcome?.hostCalls,
        `${c.name}：menu 侧交给 host 的 url = data-href 原值`,
      ).toEqual([{ method: 'openExternal', url: c.url }])
    }
  })
})
