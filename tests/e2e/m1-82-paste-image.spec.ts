import { expect, test } from '@playwright/test'
import { getMarkdown, loadMarkdown, openApp, openTab, requireBridge } from './bridge'

/**
 * M1-82（F1）粘贴剪贴板图片：浏览器腿草稿（由 Host 起草，QA 审后提交）。
 *
 * 容器里能验什么、不能验什么（票面已写明，这里照录）：
 * - 能验：paste 事件带 `image/*` File → 渲染层走 `FileService.saveAttachment` →
 *   按定稿策略产出 `assets/image-YYYYMMDD-HHmmss-n.png` → 光标处插入 `![](…)`；
 *   未保存文档不插入、状态栏出现「请先保存文档」；同一实例连粘两次序号递增不覆盖。
 * - 不能验：真落盘（浏览器适配器无真盘，虚拟 assets 只记名字）、预览真的解码出图
 *   （`md-asset://` 只在主进程注册）。这两条归真机腿，见票面「真机/Windows 腿」。
 *
 * 文档路径刻意用 Windows 绝对路径：定稿策略要求附件写在文档同目录，非 Windows
 * 绝对路径在规划阶段就返回 null（未保存语义），浏览器腿要走到「已保存」分支必须
 * 用真机同款路径形态。
 *
 * 2026-11-17 门禁轮订正（Chief 令）：「连粘两次」旧断言 `toContain(afterFirst)` 拿整篇
 * 快照钉「第一次粘贴后的全文形状」，隐含「插入点在文末」——**期望写错，不是实现让步**
 * （归因：插入链/state 工厂/桥/配置 ca3ef05..HEAD 零 diff；无焦点时 selection 停在
 * CM6 默认光标 0 是库行为，不是产品承诺）。现只钉四条用户可见不变式：两张互异／
 * 第一张完整图串保留／第一张在前第二张在后／标题正文原样；用例开头点击 `.cm-content`
 * 拿焦点，插入点改由产品路径（state.selection）决定，不再依赖环境未定义行为。
 */
const DOC_PATH = 'C:\\docs\\paste.md'

/** 1×1 透明 PNG（与 images.spec.ts 同一枚，避免再造 fixture）。 */
const PNG_1PX_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/**
 * 在编辑区派发一次带图片 File 的 paste 事件。
 *
 * `ClipboardEvent` 构造器的 init dict 按 TS DOM 类型没有 `clipboardData` 字段（浏览器
 * 里能传、类型上不认），所以用 `defineProperty` 挂上去——这同时是最贴近真实粘贴的
 * 形状：CM6 的 paste 处理器就是读 `event.clipboardData.files`。
 */
async function pastePng(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate((base64) => {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], 'clipboard.png', { type: 'image/png' }))
    const target = document.querySelector('.cm-content')
    if (!target) throw new Error('编辑区没渲染出来')
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: transfer })
    target.dispatchEvent(event)
  }, PNG_1PX_BASE64)
}

test.describe('M1-82：粘贴剪贴板图片（浏览器模式）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('已保存文档粘贴图片：落盘请求按定稿策略命名，光标处插入相对路径', async ({ page }) => {
    await openTab(page, 'paste.md', '# 粘贴图片\n\n正文。\n', DOC_PATH)
    await expect(page.locator('.cm-content')).toBeVisible()

    await pastePng(page)

    // 插入的是 POSIX 斜杠相对路径，且命名落在定稿策略的形状上
    await expect
      .poll(async () => getMarkdown(page))
      .toMatch(/!\[\]\(assets\/image-\d{8}-\d{6}-1\.png\)/)
    // 要点：不许出现盘符或反斜杠（写侧路径必须能被读侧 resolveLocalAssetUrl 吃下）
    expect(await getMarkdown(page)).not.toMatch(/[A-Za-z]:\\|assets\\/)

    // 状态栏给出「已插入图片」+ 相对路径，用户能对上刚才那张图
    await expect(page.locator('.app__meta')).toContainText('已插入图片 assets/image-')
  })

  test('连粘两次：产出两张互异图，绝不覆盖前一张（同秒则序号递增）', async ({ page }) => {
    await openTab(page, 'paste.md', '# 粘贴图片\n\n', DOC_PATH)
    const content = page.locator('.cm-content')
    await expect(content).toBeVisible()
    // 先点编辑区拿焦点：插入点=state.selection（replaceSelection 的产品语义）。不点击时
    // selection 停在 CM6 默认光标 0，属环境未定义行为，不构成产品承诺（2026-11-17 归因）。
    await content.click()

    await pastePng(page)
    await expect
      .poll(async () => getMarkdown(page))
      .toMatch(/!\[\]\(assets\/image-\d{8}-\d{6}-\d+\.png\)/)
    const first = (await getMarkdown(page)).match(/!\[\]\(assets\/image-\d{8}-\d{6}-\d+\.png\)/)?.[0]
    expect(first).toBeTruthy()

    await pastePng(page)
    // QA 审稿改（2026-11-17）：不要求两次粘贴落在同一秒——第一次插入落在秒尾时，第二次
    // 会落到下一秒、命名回 -1，「-2 必现」的旧断言有 ~10-30% 跨秒翻车面。这里只钉用户
    // 可见不变式：两张互异图、前一张整体原样保留；「同秒才递增 -n」的形状由
    // attachment-policy 18 条单测钉住，e2e 不钉时钟。
    await expect
      .poll(
        async () =>
          ((await getMarkdown(page)).match(/assets\/image-\d{8}-\d{6}-\d+\.png/g) ?? []).length,
      )
      .toBe(2)
    const markdown = await getMarkdown(page)
    // 门禁轮订正（Chief 令 2026-11-17，四条不变式）：旧 toContain(afterFirst) 拿整篇快照，
    // 隐含「插入点在文末」——期望写错，不是实现让步（归因：产品码面 ca3ef05..HEAD 零 diff）。
    const links = markdown.match(/!\[\]\(assets\/image-\d{8}-\d{6}-\d+\.png\)/g) ?? []
    expect(links).toHaveLength(2) // ① 两张图都在
    expect(new Set(links).size).toBe(2) // ①' 文件名互异，前一张未被覆盖
    expect(markdown).toContain(first ?? '\u0000-never-') // ② 第一张完整图串原样保留（防被拆坏）
    expect(links[0]).toBe(first) // ③ 顺序：第一张在前、第二张在后（replaceSelection 落插入末尾的产品语义）
    expect(markdown).toContain('# 粘贴图片') // ④ 标题正文原样
  })

  test('未保存文档：不插入任何内容，状态栏提示先保存（不落游离文件、不出死链）', async ({ page }) => {
    // 不带 pathHint＝新建未保存文档
    await loadMarkdown(page, '# 还没保存\n\n')
    await expect(page.locator('.cm-content')).toBeVisible()

    await pastePng(page)

    await expect(page.locator('.app__meta')).toContainText('请先保存文档')
    const markdown = await getMarkdown(page)
    expect(markdown).toBe('# 还没保存\n\n')
    expect(markdown).not.toContain('assets/')
  })

  test('普通文字粘贴不被接管（回归：有文字载荷时不读剪贴板位图、不拦默认）', async ({ page }) => {
    await openTab(page, 'paste.md', '# 粘贴图片\n\n', DOC_PATH)
    const content = page.locator('.cm-content')
    await expect(content).toBeVisible()
    await content.click()

    // 走真实键盘路径：剪贴板内容由浏览器写入，粘贴后文本必须原样进文档
    await page.evaluate(async () => {
      await navigator.clipboard.writeText('纯文字粘贴')
    })
    await page.keyboard.press('ControlOrMeta+V')

    await expect.poll(async () => getMarkdown(page)).toContain('纯文字粘贴')
    expect(await getMarkdown(page)).not.toContain('assets/')
  })
})
