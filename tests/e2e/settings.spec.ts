/**
 * M0-8 设置页：浏览器模式 E2E（草稿由 Host 写，QA 审后入库——`tests/**` 提交权在 QA）。
 *
 * 覆盖票面里能在浏览器验证的部分：主题切换、字号、自动保存开关、设置面板开合
 * **都真的落盘**（不是内存态）；第 5 条补 M0-6 的侧栏宽度持久化（那张票只有 probe 证据）。
 *
 * **不假装覆盖**（这些只能在真机或单测里保证，容器无 DISPLAY）：
 * - Electron 侧 `userData/settings.json` 落盘与 typed IPC → `settings-runtime.test.ts`；
 * - 崩溃恢复横幅「恢复/丢弃」、自动保存真写盘 → `journal.test.ts` / `autosave.test.ts`；
 * - `system` 跟随 `prefers-color-scheme` → `resolveTheme` 单测（e2e 没做 `emulateMedia`）；
 * - 设置面板的 Esc / 点外部关闭根本还没实现（M1），不写这类用例。
 *
 * 断言只用计算样式与 `data-*`，不猜像素：容器字体是近似字体，主题同理只断言
 * 「换过色了（≠ 浅色）+ 换对了色（真的暗）」，两条一起才拦得住「属性切了但 token 没接」。
 *
 * M0-49（定名 HEHYMD）补设置 key 迁移用例组（见文件尾 describe）：旧 key 一次性读入迁移，
 * 三态 = 新 key 无、旧 key 有才迁（字节照抄，坏 JSON 也照抄，校验兜底在 host 层）/
 * 迁移后只写新 key / 新 key 已有值则旧 key 原样不动；旧 key 永不写不删。
 * Electron 侧 userData 迁移浏览器模式验不了，独立验收单测在
 * `tests/unit/m0-49-user-data-migration.test.ts`（模拟旧 %APPDATA%，不碰真目录）。
 */
import { expect, test, type Page } from '@playwright/test'

import { openApp, reloadApp, requireBridge } from './bridge'

const panel = (page: Page) => page.getByTestId('settings-panel')
// M0-49 定名换 key：旧 key `md-studio:settings:v1` 由下方 M0-49 迁移用例组钉，不再出现在写路径
const storageKey = 'hehymd:settings:v1'
const legacyKey = 'md-studio:settings:v1'

/** 只读设置里的某一项（浏览器后端 = localStorage）。 */
async function stored(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
  }, storageKey)
}

const cmFontSize = (page: Page) =>
  page.locator('.cm-editor').evaluate((el) => getComputedStyle(el).fontSize)

const bodyBg = (page: Page) =>
  page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor)

/** `rgb(a, b, c)` → 三通道均值。用来断言「深色是真的深」，而不是只断言 `!= 白`。 */
function rgbMean(color: string): number {
  const channels = (color.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 3).map(Number)
  if (channels.length < 3 || channels.some((value) => !Number.isFinite(value))) {
    throw new Error(`expected an rgb() color, got ${color}`)
  }
  const [r, g, b] = channels as [number, number, number]
  return (r + g + b) / 3
}

async function openSettings(page: Page): Promise<void> {
  await page.getByTestId('open-settings').click()
  await expect(panel(page)).toBeVisible()
}

test.describe('M0-8 设置页', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('主题：切深色后 data-theme 生效，刷新后仍是深色', async ({ page }) => {
    await openSettings(page)
    // 先钉成浅色再取基准：容器默认 color-scheme 若是 dark，直接取基准会把「没变」当成通过
    await page.getByTestId('theme-light').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    const lightBg = await bodyBg(page)

    await page.getByTestId('theme-dark').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.getByTestId('theme-dark')).toHaveAttribute('aria-pressed', 'true')

    // 深色不只是属性：正文背景必须真的换成暗色（token 接线没接就会还是浅色）
    const darkBg = await bodyBg(page)
    expect(darkBg).not.toBe(lightBg)
    expect(rgbMean(darkBg)).toBeLessThan(rgbMean(lightBg) / 2)

    await reloadApp(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect((await stored(page)).theme).toBe('dark')
  })

  test('字号：改成 20px 后编辑器跟着变，刷新后保留', async ({ page }) => {
    await openSettings(page)
    await page.getByTestId('font-size').fill('20')
    await expect.poll(() => cmFontSize(page)).toBe('20px')

    await reloadApp(page)
    await expect.poll(() => cmFontSize(page)).toBe('20px')
    expect((await stored(page)).editor).toMatchObject({ fontSize: 20 })
  })

  test('自动保存开关：关掉写进设置，刷新后仍是关', async ({ page }) => {
    await openSettings(page)
    await expect(page.getByTestId('autosave-toggle')).toBeChecked()

    await page.getByTestId('autosave-toggle').uncheck()
    expect((await stored(page)).autosave).toMatchObject({ enabled: false })

    await reloadApp(page)
    await openSettings(page)
    await expect(page.getByTestId('autosave-toggle')).not.toBeChecked()
  })

  test('设置面板：关闭按钮收起面板，不影响编辑器', async ({ page }) => {
    await openSettings(page)
    await page.getByRole('button', { name: '关闭设置' }).click()
    await expect(panel(page)).toHaveCount(0)
    await expect(page.locator('.cm-editor')).toBeVisible()
  })

  test('侧栏宽度：键盘调宽写进设置，刷新后连渲染宽度一起恢复（M0-6 的浏览器侧缺口）', async ({
    page,
  }) => {
    const resizer = page.getByTestId('sidebar-resizer')
    const sidebar = page.locator('.app__sidebar')
    const widthOf = (locator: typeof sidebar): Promise<number> =>
      locator.evaluate((el) => el.getBoundingClientRect().width)

    await expect(resizer).toBeVisible()
    const before = Number(await resizer.getAttribute('aria-valuenow'))
    expect(Number.isFinite(before)).toBe(true)
    // 设置值真的落到了布局上，不只是 aria 属性
    expect(Math.abs((await widthOf(sidebar)) - before)).toBeLessThanOrEqual(1)

    await resizer.focus()
    await page.keyboard.press('Shift+ArrowRight') // 键盘调宽：Shift 一档 40px
    await expect(resizer).toHaveAttribute('aria-valuenow', String(before + 40))
    expect((await stored(page)).sidebar).toMatchObject({ width: before + 40 })

    await reloadApp(page)
    await expect(page.getByTestId('sidebar-resizer')).toHaveAttribute(
      'aria-valuenow',
      String(before + 40),
    )
    // 「重启后恢复」必须是布局恢复，不只是设置里有那个数字
    expect(Math.abs((await widthOf(page.locator('.app__sidebar'))) - (before + 40))).toBeLessThanOrEqual(1)
  })
})

/**
 * M0-49 设置 key 迁移（定名 HEHYMD）。
 *
 * Host 交底并经实现核对（`local-settings.ts` 的 `migrateLegacySettingsKey`）：
 * 建 store 时一次性读入迁移，三态 = ① 新 key 无、旧 key 有 → 字节照抄到新 key（接管）；
 * ② 之后写路径只落新 key；③ 新 key 已有值 → 旧 key 原样不动（新优先，与 userData
 * 迁移「新目录无才复制」对称）。旧 key 永不写、不删。
 *
 * 预置走 `addInitScript`：在应用任何脚本前写好 localStorage，等价「上个版本留下的旧数据」，
 * 每条用例独立 context，不互相污染。
 */
test.describe('M0-49 设置 key 迁移', () => {
  /** 在应用启动前往 localStorage 预置键值（等价旧版本留下的数据）。 */
  async function presetStorage(page: Page, entries: Array<[string, string]>): Promise<void> {
    await page.addInitScript((list) => {
      for (const [key, value] of list) window.localStorage.setItem(key, value)
    }, entries)
  }

  /**
   * 旧版本真实落盘形状（与 `packages/host` 的 `DEFAULT_SETTINGS` 同形，version: 2）。
   * 迁移语义钉必须用这个形状：settings 层读回校验 `version !== 2` 会整份退默认值，
   * 用裸 `{theme:"dark"}` 预置测的是默认值回退、不是值继承（首轮实跑踩过）。
   */
  function settingsJson(theme: 'dark' | 'light'): string {
    return JSON.stringify({
      version: 2,
      sidebar: { width: 260, collapsed: false },
      theme,
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 15 },
    })
  }

  /** 直读 localStorage 原始字节（null = 不存在）。 */
  async function rawOf(page: Page, key: string): Promise<string | null> {
    return page.evaluate((k) => window.localStorage.getItem(k), key)
  }

  test('旧 key 有值、新 key 无 → 首启迁移：新 key 字节照抄接管、值继承、旧 key 原样', async ({
    page,
  }) => {
    const legacy = settingsJson('dark')
    await presetStorage(page, [[legacyKey, legacy]])
    await openApp(page)
    await requireBridge(page)

    // 值继承：迁移来的 dark 首启即生效（不是只有字节搬过去）
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    // 新 key 接管 = 字节级照抄（坏 JSON 也照抄，校验兜底在 host 层）
    expect(await rawOf(page, storageKey)).toBe(legacy)
    // 旧 key 不写不删：字节原样保留（用户回滚旧版应用照常能用）
    expect(await rawOf(page, legacyKey)).toBe(legacy)
  })

  test('迁移后改设置只写新 key，旧 key 字节不变', async ({ page }) => {
    const legacy = settingsJson('dark')
    await presetStorage(page, [[legacyKey, legacy]])
    await openApp(page)
    await requireBridge(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

    await openSettings(page)
    await page.getByTestId('theme-light').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

    // 写路径只落新 key：新 key 翻新，旧 key 仍是迁移前的原字节
    expect((await stored(page)).theme).toBe('light')
    expect(await rawOf(page, legacyKey)).toBe(legacy)
  })

  test('新 key 已有值 → 新优先生效，旧 key 原样不动', async ({ page }) => {
    // 判别形状：新 dark / 旧 light——若迁移错把旧值顶上去，data-theme 会翻成 light，本条必红
    const legacy = settingsJson('light')
    const mine = settingsJson('dark')
    await presetStorage(page, [
      [legacyKey, legacy],
      [storageKey, mine],
    ])
    await openApp(page)
    await requireBridge(page)

    // 新 key 赢：dark（新值）生效，light（旧值）不许顶上来——与 userData「两边都有保留新值」对称
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(JSON.parse((await rawOf(page, storageKey)) ?? '{}')).toMatchObject({ theme: 'dark' })
    expect(await rawOf(page, legacyKey)).toBe(legacy)
  })

  test('旧 key 是坏 JSON → 字节照抄进新 key，应用照常启动（校验兜底在 host 层）', async ({
    page,
  }) => {
    const legacy = '{"theme": dark' // 故意坏：JSON.parse 必炸
    await presetStorage(page, [[legacyKey, legacy]])
    // openApp 的 waitForShell 已断言 #root 有内容且无 pageerror——坏 JSON 不许挡启动
    await openApp(page)
    await requireBridge(page)

    expect(await rawOf(page, storageKey)).toBe(legacy)
    expect(await rawOf(page, legacyKey)).toBe(legacy)
  })
})
