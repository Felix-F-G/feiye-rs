/**
 * M1-25 浏览器腿 beforeunload 提示面 e2e（QA 补桥面断言；票面验收第 4 条
 * 「预览包 / e2e 的 beforeunload 提示保留并有断言」，本票 QA review 必改②）。
 *
 * 为什么 jsdom 单测不够（Host close-guard.test.ts 已钉语义）：真 Chromium 的
 * beforeunload 对话框链路（handler preventDefault → 原生确认框 → Playwright
 * dialog 事件）只有真浏览器跑得出；本文件钉的就是这条链路。
 *
 * 分腿判据（close-guard.ts）：浏览器腿（e2e，无 host 桥）native=false，
 * active=anyDirty 才注册 beforeunload（探针实测：置脏前 dispatch 不拦、置脏后
 * 拦截生效——handler 注册严格跟随 anyDirty）；Electron 腿绝不注册——容器测不到
 * 主进程，归真机清单（票面验收第 7 条），本文件不伪装。
 *
 * close 语义契约（_probe-m1-25-close v2 实测，探针跑完已删）：
 * page.close({ runBeforeUnload: true }) **立即 resolve（+1~3ms）**，dialog 弹出
 * 与页面销毁都异步在后——dialog 断言必须 close 前挂 waitForEvent 竞速，页面销毁
 * 断言必须 poll isClosed，不能同步读。
 *
 * 断言口径：
 * - dirty：真实键序置脏 → close(runBeforeUnload) → dialog type='beforeunload'
 *   弹出，dismiss（=用户点「留下」）后页面不被销毁——提示面在、拦截生效；
 * - 非 dirty 对照：close 直接完成、零对话框、页面销毁——active=false 不注册，
 *   不是恒拦（防「永远弹框」回归；「handler 拦但不弹框」的静默形态也会被
 *   「页面必须销毁」抓到）。
 *
 * 前置钉：loadMarkdown（打开文件语义）本身不得置脏——dirty = text !==
 * savedText（App.tsx），打开时两者相等；两臂开头都断言 getTabs() 全不 dirty，
 * 若红则说明打开语义变脏，先查产品再查本文件。
 */
import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

const DOC = '# beforeunload 提示面\n\n正文一段。\n'

const noDirtyTabs = (page: Page) =>
  page.evaluate(() => window.__mdstudioTest?.getTabs().every((t) => !t.dirty) ?? false)

test.describe('M1-25 浏览器腿 beforeunload 提示面（关窗确认单一所有者·浏览器半边）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-25-beforeunload.md')
    expect(await noDirtyTabs(page), '前置钉：打开文件语义不得置脏').toBe(true)
  })

  test('dirty：关闭触发 beforeunload 对话框，dismiss 后页面仍在（提示面保留）', async ({
    page,
  }) => {
    // 真实键序置脏（不走桥写内容：dirty 记账在编辑器事务路径上）
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('脏')
    await expect
      .poll(() =>
        page.evaluate(() => window.__mdstudioTest?.getTabs().some((t) => t.dirty) ?? false),
      )
      .toBe(true)

    // close 立即 resolve（实测契约，见文件头），dialog 异步在后——先挂竞速再 close
    const dialogPromise = page.waitForEvent('dialog', { timeout: 6000 })
    await page.close({ runBeforeUnload: true })
    const dialog = await dialogPromise
    expect(dialog.type(), 'dirty 关窗必须弹 beforeunload 对话框').toBe('beforeunload')
    await dialog.dismiss() // = 用户点「留下」
    await expect
      .poll(() => page.isClosed(), '拦截生效：dismiss 后页面不应被销毁')
      .toBe(false)
  })

  test('非 dirty 对照：关闭直接完成、零对话框（active=false 不注册，不是恒拦）', async ({
    page,
  }) => {
    const dialogResult = page
      .waitForEvent('dialog', { timeout: 2500 })
      .then((d) => d.type())
      .catch(() => 'none')
    await page.close({ runBeforeUnload: true })
    expect(await dialogResult, '非 dirty 关窗不得弹框').toBe('none')
    await expect.poll(() => page.isClosed(), '非 dirty 应直接关闭（销毁即证明未拦截）').toBe(true)
  })
})
