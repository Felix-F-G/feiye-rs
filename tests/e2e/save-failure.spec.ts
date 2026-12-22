import { expect, test } from '@playwright/test'
import {
  armSaveFailure,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
  restoreSaveFailure,
  saveViaBridge,
} from './bridge'

/**
 * M1-21：e2e 保存失败钩子（QA 红测先行；双写区裁定 Chief 2026-11-15——seam 与
 * test-bridge 实现归 Host，本文件与 bridge.ts 声明归 QA）。
 *
 * Chief 三条必钉（2026-11-15 群令，票面「接口裁定」节）——这里钉的是它们的
 * **e2e 行为投影**（store 的 take() 语义由 Host 单测另钉，两层各有测试面）：
 *   ① once 被 take() 消费后第二次 take() 返回 null → 投影：注入 once 后第一次保存
 *      失败、第二次保存成功（fault 已被消费，真实链路恢复）；
 *   ② always 持续到 restore() → 投影：连续两次保存都失败，restore() 后保存成功；
 *   ③ 不注入时保存路径零行为变化 → 对照组：不 arm 直接保存成功，失败呈现全程不出现。
 *
 * 可见行为断言（票面验收②「不只断内部状态」）钉 M0-8 既有呈现链：状态栏 `.app__meta`
 * 出现「保存失败：<message>」（App.tsx saveById catch → setStatus）＋ `retry-save`
 * 按钮（title = describeSaveFailures，含 <message>）。message 由注入方给定（MSG），
 * 只要 seam 在 saveFile/saveFileAs 入口 reject、错误原物透传（接口裁定节原文），
 * 断言就不依赖 Host 实现细节；成功面不断言具体成功文案（「已下载…/已保存…」是
 * 模式分支细节），钉「返回文本等值＋落盘＋retry-save 消失＋状态栏无失败文案」。
 *
 * **删壳记录（QA 2026-11-15）**：Host seam `0e5e4fc`（save-fault store＋适配器入口先问
 * ＋组合根接线＋test-bridge `saveFailure` 组）落地后，确认批实测两条壳「Expected to
 * fail, but passed」×2、对照组 ③ 同轮绿（EXIT=1 形态正确）——seam 生效实证，随即
 * 删壳，**断言一字不改**（M1-3/M1-23/M1-30 同款先例）；describe 标题去「红测（等
 * Host seam）」字样。tests/e2e/README.md 登记清单同步（绊线 2→0，数 202/43 不变）。
 * ③对照组**不在壳内**：它不碰 saveFailure 组、现状即绿（不注入零行为变化正是现状），
 * 放进 test.fail 壳会恒报「expected to fail, but passed」——首轮跑批实证后拆出，
 * 归「普通回归钉（现状即绿）」类。
 */
const MSG = '磁盘只读（注入）'
const DOC = '# 保存失败钩子\n\n正文第一段。\n'

test.describe('M1-21: 保存失败钩子（saveFailure 桥组）——注入面两钉', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-21.md')
  })

  test.afterEach(async ({ page }) => {
    // 还原通路（验收④：spec 结束即恢复）。restoreSaveFailure 容错：桥缺失时静默，
    // 还原不许在红测阶段制造 hook 红。
    await restoreSaveFailure(page)
  })

  test('①once：保存失败可见，消费后第二次保存成功（归零）', async ({ page }) => {
    await armSaveFailure(page, 'once', MSG)

    expect(await saveViaBridge(page), '注入 once 后第一次保存失败：桥返回 null').toBeNull()
    const retry = page.getByTestId('retry-save')
    await expect(retry, 'M0-8 呈现链：失败后 retry-save 按钮出现').toBeVisible()
    expect(await retry.getAttribute('title'), 'title 记账含注入的失败原因').toContain(MSG)
    await expect(page.locator('.app__meta')).toContainText(`保存失败：${MSG}`)

    // once 已被消费：第二次保存走真实链路（浏览器下载降级），失败呈现退场
    const [download, returned] = await Promise.all([
      page.waitForEvent('download'),
      saveViaBridge(page),
    ])
    expect(returned, 'once 消费后第二次保存成功：返回交给 FileService 的文本').toBe(
      await getMarkdown(page),
    )
    expect(await download.path(), '成功保存真的落盘（下载降级）').toBeTruthy()
    await expect(retry).toHaveCount(0)
    await expect(page.locator('.app__meta')).not.toContainText('保存失败')
  })

  test('②always：连续失败持续到 restore，restore 后保存成功', async ({ page }) => {
    await armSaveFailure(page, 'always', MSG)

    for (let i = 1; i <= 2; i++) {
      expect(await saveViaBridge(page), `第 ${i} 次保存失败（always 持续）`).toBeNull()
    }
    const retry = page.getByTestId('retry-save')
    await expect(retry).toBeVisible()
    expect(await retry.getAttribute('title')).toContain(MSG)
    await expect(page.locator('.app__meta')).toContainText(`保存失败：${MSG}`)

    await restoreSaveFailure(page)
    const [download, returned] = await Promise.all([
      page.waitForEvent('download'),
      saveViaBridge(page),
    ])
    expect(returned, 'restore 后保存恢复真实链路').toBe(await getMarkdown(page))
    expect(await download.path()).toBeTruthy()
    await expect(retry).toHaveCount(0)
    await expect(page.locator('.app__meta')).not.toContainText('保存失败')
  })
})

test.describe('M1-21: 保存失败钩子对照组——不注入零行为变化（普通回归钉，现状即绿）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-21.md')
  })

  test('③不注入：保存路径零行为变化（对照组）', async ({ page }) => {
    // 不 arm——直接保存：真实链路（下载降级）成功，失败呈现全程不出现
    const [download, returned] = await Promise.all([
      page.waitForEvent('download'),
      saveViaBridge(page),
    ])
    expect(returned, '未注入时保存成功，返回交给 FileService 的文本').toBe(await getMarkdown(page))
    expect(await download.path()).toBeTruthy()
    await expect(page.getByTestId('retry-save')).toHaveCount(0)
    await expect(page.locator('.app__meta')).not.toContainText('保存失败')
  })
})
