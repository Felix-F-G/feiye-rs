/**
 * M1-151 种子直通链回归钉（QA，票 `docs/tickets/m1-151-checkbox-state-tab-switch-loss.md`）。
 *
 * 缺陷：真清单里勾掉一个任务项（同长度 `[ ]`→`[x]`），切走再切回后 doc 仍是 `[x]`，
 * 但该行 checkbox 回落成空框——切回命中缓存腿一律 `compartment.reconfigure`，重配帧跑
 * 新 StateField 的 `create`，那里读的开档种子串是旧串，三点抽查放行后旧串成了 parse
 * 输入（整篇按 `[ ]` 重出装饰）。修法（`6053dda`）：种子校验改流式全等 ＋ 种子只对建
 * state 那一帧有效（facet combine 包一次性 handle，读到即消费）。
 *
 * 两条真断言、无 `test.fail`、无条件 skip、无环境门：
 *  ① 现象腿（修前红的那条路）：勾选 → 切走 → 切回 → doc 仍 `[x]`、该行框仍勾。
 *  ② 装置/收益腿：开档 create 腿 A1 收益不退——`stateCreate.count === 1`（窗口自证，
 *     见下）且 `docMaterialize.count === 0`（种子被全等校验放行，未回退 toString 物化）。
 *
 * ② 的 `stateCreate.count === 1` 不是多余的守卫，它是**窗口自证**：本 spec 的 state 是
 * 在 `openTab` 内部经 `switchTo → stateOf` 建起来的，所以 `resetBuildPhaseStats()` 必须
 * 落在 `openTab` **之前**。若照「打开后再清零、再 activate」的写法，create 的计数会被
 * 清掉，此时读到的 `docMaterialize.count === 0` 只证明「这个窗口里什么都没发生」，是被
 * 洗过的假绿（M1-151 QA 探针自查实证）。这一条断言把那个坑钉死在这里。
 *
 * 显式不做的事：不测 640KB 大档（体量面成本太高，且与本缺陷无关）；不测种子被拒的
 * 分支（本体在 `packages/editor-core/src/preview-seed-lifetime.test.ts` 单测面）。
 */
import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import {
  activateTab,
  assertNoPageError,
  getMarkdown,
  openApp,
  openTab,
  requireBridge,
} from './bridge'

/** 真清单（M1-151 复现夹具，与 0.21.0 手册同一份）。 */
const CHECKLIST = readFileSync('tests/manual/0.21.0-checklist.md', 'utf8')
const NEEDLE = '主判据，请录屏'
const OTHER_TAB = '别的标签-151.md'

interface PhaseEntry {
  readonly totalMs: number
  readonly count: number
  readonly maxMs: number
}

interface PhaseStats {
  readonly phases: Record<string, PhaseEntry | null>
}

async function setAutosave(page: Page, on: boolean): Promise<boolean> {
  await page.getByTestId('open-settings').click()
  const toggle = page.getByTestId('autosave-toggle')
  if (on) await toggle.check()
  else await toggle.uncheck()
  const state = await toggle.isChecked()
  await page.getByRole('button', { name: '关闭设置' }).click()
  return state
}

/** 把 needle 所在行滚进视口（视口化渲染，不滚到就直接点会落空）。 */
async function scrollToNeedle(page: Page, needle: string): Promise<number> {
  for (let step = 0; step < 800; step += 1) {
    const state = await page.evaluate((inner) => {
      const lines = Array.from(document.querySelectorAll<HTMLElement>('.cm-line'))
      if (lines.some((line) => (line.textContent ?? '').includes(inner))) return 'found' as const
      const scroller = document.querySelector('.cm-scroller') as HTMLElement | null
      if (scroller === null) return 'no-scroller' as const
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1)
        return 'bottom' as const
      scroller.scrollTop += 320
      return 'scrolled' as const
    }, needle)
    if (state === 'found') return step
    if (state === 'no-scroller' || state === 'bottom') return -1
    await page.waitForTimeout(20)
  }
  return -2
}

async function readTaskRow(page: Page, needle: string) {
  return page.evaluate((inner) => {
    const markdown = window.__mdstudioTest?.getMarkdown?.() ?? ''
    const line = markdown.split('\n').find((candidate) => candidate.includes(inner)) ?? null
    const rows = Array.from(document.querySelectorAll<HTMLElement>('.cm-line'))
    const row = rows.find((candidate) => (candidate.textContent ?? '').includes(inner)) ?? null
    const box = row?.querySelector<HTMLInputElement>('.md-task-checkbox') ?? null
    return {
      docLen: markdown.length,
      docChecked: /^- \[[xX]\]/.test(line ?? ''),
      boxRendered: box !== null,
      boxChecked: box?.checked ?? null,
      boxData: box?.getAttribute('data-md-marker-checked') ?? null,
    }
  }, needle)
}

test.describe('M1-151 种子直通链', () => {
  test('① 真清单勾选后切走切回：doc 仍 [x]，该行框仍勾', async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await setAutosave(page, false)
    await assertNoPageError(page, '开屏')

    await openTab(page, '清单151.md', CHECKLIST, '/docs/清单151.md')
    expect(await activateTab(page, '清单151.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toContain(NEEDLE)

    const beforeLen = (await readTaskRow(page, NEEDLE)).docLen
    await scrollToNeedle(page, NEEDLE)

    // 点勾：同长度替换（[ ] → [x]），这正是触发种子直通链的形态。
    await page
      .locator('.cm-line', { hasText: NEEDLE })
      .first()
      .locator('.md-task-checkbox')
      .first()
      .click()
    await expect
      .poll(async () => (await getMarkdown(page)).split('\n').find((l) => l.includes(NEEDLE)) ?? '')
      .toContain('- [x]')

    const clicked = await readTaskRow(page, NEEDLE)
    expect(clicked.boxChecked, '点击后该行框必须勾上（复现前置）').toBe(true)
    expect(clicked.docLen, '勾选是同长度替换，文档长度不许变').toBe(beforeLen)

    // 切走 → 切回：命中缓存腿，M1-108 一律 reconfigure，重配帧跑新 StateField 的 create。
    await openTab(page, OTHER_TAB, '# 别的标签\n\n无关内容。\n', `/docs/${OTHER_TAB}`)
    expect(await activateTab(page, OTHER_TAB)).toBe(true)
    await expect.poll(() => getMarkdown(page)).toContain('别的标签')

    expect(await activateTab(page, '清单151.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toContain(NEEDLE)
    await page.waitForTimeout(300)

    const after = await readTaskRow(page, NEEDLE)
    expect(after.docLen, '切回后文档长度不许变').toBe(beforeLen)
    expect(after.docChecked, '切回后 doc 必须仍是 [x]').toBe(true)
    expect(after.boxRendered, '切回后该行必须渲染出 checkbox').toBe(true)
    expect(after.boxChecked, '切回后该行框必须仍勾着（M1-151 缺陷点）').toBe(true)
    expect(after.boxData, '切回后 data-md-marker-checked 必须为 true').toBe('true')
    await assertNoPageError(page, '切回后')
  })

  test('② 开档 create 腿：A1 种子直通不退（stateCreate=1 自证窗口、docMaterialize=0）', async ({
    page,
  }) => {
    await openApp(page)
    await requireBridge(page)
    await setAutosave(page, false)
    await assertNoPageError(page, '开屏')

    // 清零必须在 openTab 之前：create 发生在 openTab 内部（switchTo → stateOf）。
    await page.evaluate(() => {
      window.__mdstudioTest?.resetBuildPhaseStats?.()
    })
    await openTab(page, '开档151.md', CHECKLIST, '/docs/开档151.md')

    const readStats = async (): Promise<PhaseStats | null> => page.evaluate(
      () => (window.__mdstudioTest?.getBuildPhaseStats?.() ?? null) as PhaseStats | null,
    )

    // 窗口自证：create 必须真的发生过；否则 count=0 是空窗口、不是 A1 收益。
    await expect
      .poll(async () => (await readStats())?.phases.stateCreate?.count ?? 0, {
        message: '装置红：清零后的窗口里没有 EditorState.create（窗口被洗过或 create 换了路径）',
      })
      .toBeGreaterThanOrEqual(1)
    await expect.poll(() => getMarkdown(page)).toContain(NEEDLE)

    const stats = await readStats()
    expect(stats?.phases.stateCreate?.count, '开档 window 内只许建一次 state').toBe(1)
    expect(
      stats?.phases.docMaterialize?.count ?? -1,
      '开档腿 docMaterialize 必须为 0：种子被全等校验放行，A1 收益不许退',
    ).toBe(0)
    await assertNoPageError(page, '开档后')
  })
})
