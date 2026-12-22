/**
 * m1-308 表格格内行内格式（真浏览器门）。
 *
 * 真机症状（锋哥 2026-12-09 北京 15:50 原话）：「表格内选中文字，无法加粗，相关快捷键
 * 也不好用」。机理：格内文字活在 table-edit 叠的 `textarea.md-table-cell-editor` 里，
 * 不在 CM6 文档里；CM6 keymap 靠 `view.hasFocus`，焦点在 textarea 时整条 keymap 不跑，
 * 而 `format.*` 命令作用的是 view 的文档选区 ⇒ 快捷键与菜单两条入口都断在第一步。
 *
 * 为什么必须真浏览器：jsdom 腿（`table-cell-format.test.ts`、`App.cell-inline-command.test.tsx`）
 * 盖住了判定与路由，但盖不住三件事——①真 `Ctrl+B` 的 `event.key`／修饰位在 Chromium 里的
 * 实际形状；②`execCommand('insertText')` 原生 undo 通道（jsdom 没有实现，走的是赋值分支）；
 * ③真 DOM 里 `document.activeElement` 有没有被 `view.focus()` 抢回正文。任何一条走偏，
 * 单测都还是绿。
 *
 * 四条（Chief #W762 §3）：
 *   ① 格内选中文字派真 `Ctrl+B` ⇒ 格内 textarea 值变 `**…**`、正文 doc 一字不变、
 *      焦点仍在格内；
 *   ② 收尾（`Enter`／`Tab`）⇒ 写回后该格内容含 `**…**`、正文其余部分一字不变；
 *   ③ 菜单意图通道（主进程 `appMenu.onRequested` 推 `format.bold`）⇒ 只改格内、
 *      正文 doc 不变、光标不被抢出格子；
 *   ④ 反向腿（追加）：同一通道推不属行内层的 `block.heading1` ⇒ 正文 doc 一字不动、
 *      焦点仍在格内（格内编辑中绝不落到正文命令体，宁可这次点不动）。
 *
 * 装置事实见 `./cell-editor`（进格、选区、离表、判焦点四个动作由它提供，勿在此重抄）。
 * ③④ 的菜单意图：浏览器腿没有主进程，用 `addInitScript` 在应用脚本前挂一个只带
 * `appMenu` 的 `window.host` 桩（`hasNativeFiles` 只看 `files`，不因此切 Electron 适配器），
 * 把 `onRequested` 的监听器存到 window 上，测试里直接调——走的是 App 里同一条
 * `onRequested → handleAppMenuInvoke → runEditorCommand` 链路，不伪造命令执行。
 *
 * 跑法（显式 spec、先持锁；e2e 单跑道）：持锁＋`setup-container.sh`＋
 * `PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright` 后
 * `pnpm e2e tests/e2e/table-cell-inline-format.spec.ts`。
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import {
  assertNoPageError,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
  toLf,
} from './bridge'
import {
  CELL_EDITOR,
  TABLE_GRID,
  enterCell,
  expectFocusInCell,
  leaveTable,
  selectRange,
} from './cell-editor'

const DOC = [
  '前置段落。',
  '',
  '| 名称 | 数量 |',
  '| --- | --- |',
  '| 苹果 | 3 |',
  '| 香蕉 | 5 |',
  '',
].join('\n')

/** ① 的期望：只给「苹果」这一格加星号，其余一字不动。 */
const DOC_BOLD = DOC.replace('| 苹果 | 3 |', '| **苹果** | 3 |')

test.describe('m1-308 表格格内行内格式：快捷键与收尾写回', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-308-table-cell-inline-format.md')
  })

  test('① 格内选中文字派真 Ctrl+B：格内值变 **…**、正文 doc 不变、焦点仍在格内', async ({
    page,
  }) => {
    await leaveTable(page)
    const editor = await enterCell(page, 0, 0, '苹果')
    await selectRange(editor, 0, 2)

    // 真键盘事件（Chromium 输入管线），不是 dispatchEvent 合成体——
    // 键名/修饰位的真实形状与「焦点在 textarea 时 keymap 跑不跑」都在这一层。
    await page.keyboard.press('Control+b')

    await expect(editor).toHaveValue('**苹果**')
    // 正文（CM6 doc）一字不动：格内的字在 textarea 里，不许写回、更不许改到正文。
    expect(await getMarkdown(page)).toBe(toLf(DOC))
    // 表格仍是渲染形状、编辑态没退出。
    await expect(page.locator(TABLE_GRID)).toHaveCount(1)
    await expect(editor).toHaveCount(1)
    await expectFocusInCell(page)
    await assertNoPageError(page, '格内 Ctrl+B')
  })

  test('② Enter 收尾：该格写回 **…**、正文其余部分一字不变', async ({ page }) => {
    await leaveTable(page)
    const editor = await enterCell(page, 0, 0, '苹果')
    await selectRange(editor, 0, 2)
    await page.keyboard.press('Control+b')
    await expect(editor).toHaveValue('**苹果**')

    await page.keyboard.press('Enter')

    // 收尾后编辑面摘除、表格结构不塌。
    await expect(page.locator(CELL_EDITOR)).toHaveCount(0)
    await expect(page.locator(TABLE_GRID)).toHaveCount(1)
    // 精确到全文：只有「苹果」这一格多了星号，表头、香蕉那行、前置段落全部原样。
    await expect
      .poll(() => page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? ''))
      .toBe(toLf(DOC_BOLD))
    await assertNoPageError(page, '格内 Ctrl+B 后 Enter 收尾')
  })
})

test.describe('m1-308 表格格内行内格式：菜单意图通道', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    // 浏览器腿没有主进程：挂一个只带 `appMenu` 的 host 桩，把 onRequested 的监听器
    // 存到 window 上。`hasNativeFiles()` 只看 `files`，桩不因此切到 Electron 适配器。
    await page.addInitScript(() => {
      const w = window as unknown as {
        host?: unknown
        __e2eMenuPush?: (request: { id: string; path?: string }) => void
      }
      w.host = {
        appMenu: {
          invoke: () => Promise.resolve({ ok: true }),
          onRequested: (listener: (request: { id: string; path?: string }) => void) => {
            w.__e2eMenuPush = listener
            return () => {
              w.__e2eMenuPush = undefined
            }
          },
          onRecentMissing: () => () => undefined,
          isFullScreen: () => Promise.resolve(false),
          onFullScreenChanged: () => () => undefined,
        },
      }
    })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-308-table-cell-inline-format-menu.md')
    // App 挂载后才注册监听器；等它真的挂上再进格（不靠等时）。
    await expect
      .poll(() =>
        page.evaluate(
          () => typeof (window as unknown as { __e2eMenuPush?: unknown }).__e2eMenuPush,
        ),
      )
      .toBe('function')
  })

  async function pushMenuRequest(page: Page, id: string): Promise<void> {
    await page.evaluate((commandId) => {
      const push = (window as unknown as { __e2eMenuPush?: (request: { id: string }) => void })
        .__e2eMenuPush
      if (!push) throw new Error('appMenu.onRequested 监听器未注册')
      push({ id: commandId })
    }, id)
  }

  test('③ 推 format.bold：只改格内、正文 doc 不变、光标不被抢出格子', async ({ page }) => {
    await leaveTable(page)
    const editor = await enterCell(page, 0, 0, '苹果')
    await selectRange(editor, 0, 2)

    await pushMenuRequest(page, 'format.bold')

    await expect(editor).toHaveValue('**苹果**')
    expect(await getMarkdown(page)).toBe(toLf(DOC))
    await expect(editor).toHaveCount(1)
    await expectFocusInCell(page)
    await assertNoPageError(page, '菜单通道推 format.bold')
  })

  test('④ 反向腿：推 block.heading1 不落到正文，格内与焦点原样', async ({ page }) => {
    await leaveTable(page)
    const editor = await enterCell(page, 0, 0, '苹果')

    await pushMenuRequest(page, 'block.heading1')

    // 红线：格内编辑中绝不落到正文命令体——这次点不动，但正文一个字不许变。
    expect(await getMarkdown(page)).toBe(toLf(DOC))
    await expect(editor).toHaveValue('苹果')
    await expectFocusInCell(page)
    await assertNoPageError(page, '菜单通道推 block.heading1')
  })
})
