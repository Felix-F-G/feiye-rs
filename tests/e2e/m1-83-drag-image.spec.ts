import { expect, test } from '@playwright/test'
import { activateTab, getMarkdown, getTabs, loadMarkdown, openApp, openTab, requireBridge } from './bridge'

/**
 * M1-83（F1）拖拽图片文件插入：浏览器腿草稿（由 Host 起草，QA 审后提交）。
 *
 * 容器里能验什么、不能验什么（票面已写明，这里照录）：
 * - 能验：drop 事件带图片 File → 编辑器按 `isAttachmentFileName`（host 单源扩展名表）
 *   接管 → 浏览器适配器没有 `pathForFile`，回退「读字节 → `FileService.saveAttachment`
 *   虚拟盘」→ 光标处插入 `![](assets/image-YYYYMMDD-HHmmss-n.<ext>)`；同一批文件按拖入
 *   顺序串行插入；插入后的图片在**非活动行**渲染成 widget（不是源码、不是破图）；
 *   未保存文档不插入并提示；非图片文件本票不接管，且**外层「拖入 .md 打开」通道照常
 *   收到**（冒泡对照组：只看 defaultPrevented 会把「处理两遍」洗成绿）。
 * - 不能验：真复制（浏览器无真实路径、无真盘，虚拟 assets 只在内存里记名字，没有桥能
 *   读回，所以「文档同目录 assets/ 出现文件」这条只有真机能验）、`webUtils.getPathForFile`
 *   真路径、复制后预览真的解码出图（`md-asset://` 只在主进程注册，浏览器腿相对地址
 *   一律落 `md-image--unresolved` 占位）。这三条归真机腿，见票面「真机/Windows 腿」。
 *
 * 文档路径刻意用 Windows 绝对路径：定稿策略要求附件写在文档同目录，非 Windows 绝对
 * 路径在规划阶段就按「未保存」处理，浏览器腿要走到「已保存」分支必须用真机同款路径
 * 形态（与 m1-82-paste-image.spec.ts 同一约定）。
 */
const DOC_PATH = 'C:\\docs\\drag.md'

/** 插入语法的形状：POSIX 斜杠相对路径 + 定稿命名的 ASCII 图片名。 */
const INSERTED = /!\[\]\(assets\/image-\d{8}-\d{6}-\d+\.(png|jpg|webp)\)/g

/** 1×1 透明 PNG（与 images.spec.ts / m1-82 同一枚，避免再造 fixture）。 */
const PNG_1PX_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

interface DropFile {
  readonly name: string
  readonly type: string
  readonly base64?: string
}

/**
 * 在编辑区派发一次 dragover + drop，带上 `files` 指定的文件（数组顺序＝拖入顺序）。
 *
 * 形状照真实拖拽事件来：先 dragover（编辑器据此 `dropEffect='copy'`），再 drop。
 * `DataTransfer` 只能在页面上下文里造，所以整段走 `page.evaluate`。
 */
async function dropFiles(
  page: import('@playwright/test').Page,
  files: readonly DropFile[],
): Promise<void> {
  await page.evaluate((entries) => {
    const transfer = new DataTransfer()
    for (const entry of entries) {
      const binary = atob(entry.base64 ?? '')
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
      transfer.items.add(new File([bytes], entry.name, { type: entry.type }))
    }
    const target = document.querySelector('.cm-content')
    if (!target) throw new Error('编辑区没渲染出来')
    for (const type of ['dragover', 'drop'] as const) {
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }),
      )
    }
  }, files)
}

/** 文档里已插入的图片语法（按出现顺序）。 */
function insertedSrcs(markdown: string): string[] {
  return Array.from(markdown.matchAll(INSERTED), (match) => match[0])
}

test.describe('M1-83：拖拽图片文件插入（浏览器模式）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  /**
   * ① 单张 png：插入恰一次（防「一次拖动插两遍」的重复处理）、状态栏可见、
   * 插入的图在非活动行渲染成 widget；写侧路径不许出盘符/反斜杠。
   */
  test('已保存文档拖入单张 png：只插入一次，且非活动行渲染成图片 widget', async ({ page }) => {
    await openTab(page, 'drag.md', '# 拖拽图片\n\n正文。\n', DOC_PATH)
    const content = page.locator('.cm-content')
    await expect(content).toBeVisible()
    // 先把光标放到文末：插入点在最后，稍后移开光标才能看到「非活动行」的渲染态
    await content.click()
    await page.keyboard.press('ControlOrMeta+End')

    await dropFiles(page, [{ name: '截图 2026.png', type: 'image/png', base64: PNG_1PX_BASE64 }])

    await expect
      .poll(async () => getMarkdown(page))
      .toMatch(/!\[\]\(assets\/image-\d{8}-\d{6}-1\.png\)/)

    // 防重复处理（真机最可能的怪现象就是冒泡到外层 .md 通道、同一批文件跑两遍）
    const markdown = await getMarkdown(page)
    expect(insertedSrcs(markdown)).toHaveLength(1)
    // 要点：不许出现盘符或反斜杠（写侧路径必须能被读侧 resolveLocalAssetUrl 吃下）
    expect(markdown).not.toMatch(/[A-Za-z]:\\|assets\\/)

    // 状态栏给出「已插入图片」+ 相对路径，用户能对上刚才那张图
    await expect(page.locator('.app__meta')).toContainText('已插入图片 assets/image-')

    // 预览渲染（浏览器腿口径）：移开光标后该行变成图片 widget；相对地址在浏览器里
    // 解析不出真图，按 images.spec.ts 的既定语义落 unresolved 占位而不是破图/源码。
    await page.keyboard.press('ControlOrMeta+Home')
    const placeholder = page.locator('.cm-content .md-image--unresolved')
    await expect(placeholder).toHaveCount(1)
    await expect(placeholder).toHaveAttribute('data-md-state', 'unresolved')
    await expect(placeholder.locator('a.md-image-src')).toHaveAttribute(
      'href',
      /^assets\/image-\d{8}-\d{6}-1\.png$/,
    )
    // 真解码（naturalWidth > 0）归真机腿：md-asset:// 只在主进程注册
    await expect(page.locator('.cm-content img.md-image')).toHaveCount(0)
  })

  /**
   * ② 文件名不影响扩展名判定：中文名、带空格名、大写扩展名都要按**原扩展名**落盘
   * （图片腿命名套 ASCII 时间戳，但扩展名必须来自文件名，不许一律 .png）。
   * 顺序同时钉住「按拖入顺序串行」。
   */
  test('中文名 / 带空格名 / 大写扩展名：按文件名取扩展名，顺序即拖入顺序', async ({ page }) => {
    await openTab(page, 'drag.md', '# 文件名\n\n', DOC_PATH)
    await expect(page.locator('.cm-content')).toBeVisible()

    await dropFiles(page, [
      { name: '截图 2026.png', type: 'image/png', base64: PNG_1PX_BASE64 },
      { name: '照片 01.JPG', type: 'image/jpeg', base64: PNG_1PX_BASE64 },
      { name: 'a b c.WebP', type: 'image/webp', base64: PNG_1PX_BASE64 },
    ])

    await expect.poll(async () => insertedSrcs(await getMarkdown(page))).toHaveLength(3)
    const srcs = insertedSrcs(await getMarkdown(page))
    // 扩展名逐个对得上拖入顺序（png → jpg → webp），且大小写归一
    expect(srcs[0]).toMatch(/\.png\)$/)
    expect(srcs[1]).toMatch(/\.jpg\)$/)
    expect(srcs[2]).toMatch(/\.webp\)$/)
    await expect(page.locator('.app__meta')).toContainText('已插入 3 张图片')
  })

  /** ③ 一次拖多张：两张都在、互不覆盖、序号不冲突，且不丢不重。 */
  test('一次拖两张：两张互异、序号不冲突、前一张原样保留（不丢不重）', async ({ page }) => {
    await openTab(page, 'drag.md', '# 拖拽多张\n\n', DOC_PATH)
    await expect(page.locator('.cm-content')).toBeVisible()

    await dropFiles(page, [
      { name: 'first.png', type: 'image/png', base64: PNG_1PX_BASE64 },
      { name: 'second.png', type: 'image/png', base64: PNG_1PX_BASE64 },
    ])

    // 不丢不重：恰好两条插入（不是插两次、也不是漏一张）
    await expect.poll(async () => insertedSrcs(await getMarkdown(page))).toHaveLength(2)
    const srcs = insertedSrcs(await getMarkdown(page))
    // 绝不覆盖：两个 src 必须互异（同秒则序号递增，跨秒则时间戳不同，两种都可接受）
    expect(new Set(srcs).size).toBe(2)
    // 同秒才谈「序号不冲突」：时间戳相同（image-YYYYMMDD-HHmmss- 前缀一致）时序号必须不同
    const stamps = srcs.map((src) => src.replace(/^!\[\]\(assets\/image-/, '').replace(/\.png\)$/, ''))
    if (stamps[0]!.slice(0, 15) === stamps[1]!.slice(0, 15)) {
      expect(stamps[0]!.slice(16)).not.toBe(stamps[1]!.slice(16))
    }
    await expect(page.locator('.app__meta')).toContainText('已插入 2 张图片')
  })

  /** ④ 未保存文档：不落盘、不插入、提示先保存（不出游离文件、不出死链）。 */
  test('未保存文档：不插入任何内容，状态栏提示先保存', async ({ page }) => {
    // 不带 pathHint＝新建未保存文档
    await loadMarkdown(page, '# 还没保存\n\n')
    await expect(page.locator('.cm-content')).toBeVisible()

    await dropFiles(page, [{ name: 'a.png', type: 'image/png', base64: PNG_1PX_BASE64 }])

    await expect(page.locator('.app__meta')).toContainText('请先保存文档')
    const markdown = await getMarkdown(page)
    expect(markdown).toBe('# 还没保存\n\n')
    expect(markdown).not.toContain('assets/')
  })

  /**
   * ⑤ md 家族文件：**本票不该处理**——冒泡对照组（Chief 2026-11-17 点名保留，别为全绿删）。
   *
   * 定稿口径（Chief 2026-11-17 14:42 解冻令，采纳 Architect 方案）：拖 `.md` 进编辑器内，
   * 内层不接管（不复制、不插链接、文档逐字不变），事件继续冒泡，外层「拖入 .md 打开」
   * 通道收到——标签栏恰好出现一个 `other.md` 即「外层收 1 次＋文档被打开」的可观测后果
   * （出现两个同名标签＝「一次拖动处理两遍」）。md 家族在 M1-84 外层口径（①不响应／
   * ②插链接）下都照旧透传，本条与 txt 口径无关，是纯冒泡对照组。
   *
   * 为什么不钉 setup.exe／.txt：三类分流后 txt/pdf/zip 的内外层归属是 M1-84 票面事
   * （「拖到编辑器外不响应」口径 Chief 另报锋哥），本条不再承载。冒泡对照的落点是
   * 外层的真实后果、不是事件标志位——只看 `defaultPrevented` 会把「处理两遍」洗成绿：
   * CM6 自带的 drop 会 preventDefault 但从不 stopPropagation。
   *
   * 沿革：2026-11-17 曾按 Chief 令暂时 test.skip（等拖拽行为口径），口径到手当日解冻
   * 定稿即本版；旧版 setup.exe/notes.txt 断言随三类分流口径作废，不是删除守卫。
   */
  test('md 家族文件不被本票通道接管：不产生附件语法、外层打开文档（冒泡对照组）', async ({ page }) => {
    const before = '# 非图片\n\n正文。\n'
    await openTab(page, 'drag.md', before, DOC_PATH)
    await expect(page.locator('.cm-content')).toBeVisible()

    // 外层收 1 次＋文档被打开：标签栏恰好出现一个 other.md（出现两个＝「处理两遍」）
    await dropFiles(page, [{ name: 'other.md', type: 'text/markdown' }])
    await expect
      .poll(async () => (await getTabs(page)).map((tab) => tab.name))
      .toContain('other.md')
    expect((await getTabs(page)).filter((tab) => tab.name === 'other.md')).toHaveLength(1)

    // 内层没接管：drag.md 逐字不变、没有附件语法（外层打开可能切走活动标签，先切回再查）
    // 装置同步（run 17 红因）：`activateTab` 只 dispatch，编辑器换 state 在 React 提交后的
    // effect 里；立刻 `getMarkdown()` 读到的还是仍处活动态的 other.md（空文本）。先等
    // 「drag.md 成为活动标签」＋「正文等于 before」再读；断言一字未改（若真被改成别的，
    // poll 会超时红，不靠等待掩盖）。
    await activateTab(page, 'drag.md')
    await expect
      .poll(async () => (await getTabs(page)).find((tab) => tab.name === 'drag.md')?.active ?? false)
      .toBe(true)
    await expect
      .poll(() => getMarkdown(page), { message: '切回 drag.md 后正文应逐字不变' })
      .toBe(before)
    const markdown = await getMarkdown(page)
    expect(markdown).toBe(before)
    expect(markdown).not.toContain('![](')
    expect(markdown).not.toContain('assets/')
    expect(insertedSrcs(markdown)).toHaveLength(0)
  })
})
