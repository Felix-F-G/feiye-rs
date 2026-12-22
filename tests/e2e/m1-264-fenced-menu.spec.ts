/**
 * M1-264 围栏代码块内右键菜单收敛（1.5.1）——真浏览器三条，对应票面验收②的 A／B／C。
 *
 * 走哪条通道：与 `context-menu.spec.ts` 同口径的**测试桥真通道**（桥能力
 * `getContextMenuAt`，签名冻结在 `bridge.ts`）。浏览器 runtime 下 App 不建 MenuHost，
 * 真实 contextmenu 监听不挂；桥按坐标在渲染层内部串**同一批产品函数**
 * （`domMenuHitOf(document.elementFromPoint)` → `posAtCoords` → `resolveMenuTargetAt`
 * → `buildContextMenu`），只读模型、绝不弹菜单、绝不改文档。真实弹出手感走票面验收③
 * 的真机一条（锋哥）。
 *
 * 为什么不能退化成「只调纯函数」：`resolveMenuTargetAt` 的入参是 (EditorView, pos, domHit)，
 * pos 来自 posAtCoords、domHit 来自 elementFromPoint——围栏判定用的是**块模型区间**，
 * 换句话说「点在这一行的这个位置算不算围栏内」必须由真渲染层的坐标映射来回答；
 * 纯函数直调等于把这条映射替换成手写 offset，正是本票最该看住的那一环。
 *
 * 三条判据（票面验收②）：
 *  A 围栏代码块内容行右键 → 收敛档：撤销／重做／分隔／剪切／复制／粘贴／全选，七格逐位比；
 *  B 围栏内链接样文本右键 → 仍收敛档（不翻 link 档、hit 不带 url）；
 *  C 4 空格缩进代码块右键 → 完整 generic 档（与围栏外一致），不误伤。
 *
 * 文件归属：QA（`tests/e2e/**`）。票：`docs/tickets/m1-264-fenced-code-context-menu.md`。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  getContextMenuAt,
  loadMarkdown,
  openApp,
  requireContextMenuBridge,
  type MdStudioTestBridgeMenuSpec,
} from './bridge'

/**
 * 一页备齐三种上下文。围栏内刻意放一行链接样文本（B 腿就点它）；
 * 缩进代码块放文末、与尾段隔空行，避免被当成段落续行。
 * 前置段落保证 loadMarkdown 后光标落在围栏外——活动块会露源码，非活动块才是渲染壳。
 */
const DOC = [
  '前言。',
  '',
  '```ts',
  'const a = 1',
  '看 [示例](https://x.example) 这行',
  '',
  'const b = 2',
  '```',
  '',
  '尾段。',
  '',
  '    缩进代码块第一个',
  '    缩进代码块第二个',
].join('\n')

/** 收敛档七格（`fencedCodeMenu()`＝撤销/重做＋分隔＋textMenuItems 四项）。 */
const FENCED_IDS = ['undo', 'redo', '---', 'cut', 'copy', 'paste', 'selectAll']

/** 围栏外完整 generic 档十五格（与 `context-menu.spec.ts` 的 GENERIC_IDS 逐字同源）。 */
const GENERIC_IDS = [
  'undo',
  'redo',
  '---',
  'cut',
  'copy',
  'paste',
  'edit.pastePlainText',
  'selectAll',
  '---',
  'copyAsMarkdown',
  'copyAsHtml',
  '---',
  'format',
  'paragraph',
  'insert',
]

/** 顶层 id 序列（分隔线记 '---'）。 */
function specIds(items: MdStudioTestBridgeMenuSpec[]): string[] {
  return items.map((spec) => (spec.kind === 'separator' ? '---' : spec.id))
}

/** 取元素中心点坐标；无布局盒直接判红（不可见/未渲染时 boundingBox 为 null）。 */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox()
  expect(box, '目标元素有布局盒（未渲染/不可见时 boundingBox 为 null）').not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

/** 文档里的某一行（按可见文本定位；代码块渲染成逐行 `cm-line`）。 */
function lineWith(page: Page, text: string): Locator {
  return page.locator('.cm-line', { hasText: text }).first()
}

/** 光标停在围栏外的前言段落：让代码块脱离活动态，露出渲染壳再点。 */
async function parkInLead(page: Page): Promise<void> {
  await lineWith(page, '前言。').click()
  await page.keyboard.press('Home')
}

test.describe('M1-264 围栏代码块内右键菜单收敛', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 })
    await openApp(page)
    await requireContextMenuBridge(page)
    await loadMarkdown(page, DOC, 'm1-264-fenced-menu.md')
    await parkInLead(page)
  })

  test('A 围栏内容行右键 → 收敛档七格（逐位比，不带子菜单与复制为 MD/HTML）', async ({ page }) => {
    const code = lineWith(page, 'const a = 1')
    await expect(code).toBeVisible()
    const pos = await centerOf(code)

    const model = await getContextMenuAt(page, pos.x, pos.y)
    expect(model?.hit).toEqual({ tier: 'generic', fencedCode: true })
    expect(specIds(model?.items ?? [])).toEqual(FENCED_IDS)

    // 反向守卫：全量档的三处特征项一格都不许漏进来（只断个数会放过「七项但错项」）。
    const ids = specIds(model?.items ?? [])
    for (const banned of ['copyAsMarkdown', 'copyAsHtml', 'format', 'paragraph', 'insert']) {
      expect(ids, `收敛档不得出现 ${banned}`).not.toContain(banned)
    }

    // 出块对照：同页尾段落仍是完整 generic 档——收敛只发生在围栏内，不是整页退化。
    const tail = await centerOf(lineWith(page, '尾段。'))
    const outside = await getContextMenuAt(page, tail.x, tail.y)
    expect(outside?.hit).toEqual({ tier: 'generic' })
    expect(specIds(outside?.items ?? [])).toEqual(GENERIC_IDS)
  })

  test('B 围栏内链接样文本右键 → 仍收敛档，不翻 link 档', async ({ page }) => {
    const linkish = lineWith(page, '[示例](https://x.example)')
    await expect(linkish).toBeVisible()
    const pos = await centerOf(linkish)

    const model = await getContextMenuAt(page, pos.x, pos.y)
    // 判定面：仍是 generic＋fencedCode，且不带 link 档才会有的 url 字段。
    expect(model?.hit).toEqual({ tier: 'generic', fencedCode: true })
    expect(model?.hit).not.toHaveProperty('url')
    // 模型面：七格收敛档，链接三动作（打开链接/复制链接地址/移除链接）一格都不许出。
    expect(specIds(model?.items ?? [])).toEqual(FENCED_IDS)
    const ids = specIds(model?.items ?? [])
    for (const banned of ['openLink', 'copyLinkAddress', 'removeLink']) {
      expect(ids, `围栏内不得出现 link 档项 ${banned}`).not.toContain(banned)
    }
  })

  test('C 4 空格缩进代码块右键 → 完整 generic 档，不误伤', async ({ page }) => {
    const indented = lineWith(page, '缩进代码块第一个')
    await expect(indented).toBeVisible()
    const pos = await centerOf(indented)

    const model = await getContextMenuAt(page, pos.x, pos.y)
    // 缩进代码块 fenced=false：hit 恰为 {tier:'generic'}，不带 fencedCode 键（toEqual 会抓多余键）。
    expect(model?.hit).toEqual({ tier: 'generic' })
    expect(specIds(model?.items ?? [])).toEqual(GENERIC_IDS)
  })
})
