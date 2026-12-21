/**
 * M1-152 关窗弹窗状态机（L1 纯逻辑面）。
 * 判据文档 L1-11 要求「闸必须做成可单测的纯状态，不许只留 main 里一个裸局部变量」，
 * 这里逐条钉住：不叠加、saving 里进不去、失败并集、取消退 prompt。
 */
import { describe, expect, it } from 'vitest'

import {
  IDLE_CLOSE_CONFIRM,
  abortCloseSave,
  beginCloseSave,
  closeCloseConfirm,
  dismissCloseConfirm,
  failCloseSave,
  isCloseConfirmBusy,
  openCloseConfirm,
  revertCloseSave,
  type CloseConfirmState,
} from './state'

function promptState(unsaved = 3): CloseConfirmState {
  return openCloseConfirm(IDLE_CLOSE_CONFIRM, unsaved)
}

describe('M1-152 关窗弹窗状态机', () => {
  it('没有脏标签（0 / 坏值）时不开弹窗', () => {
    expect(openCloseConfirm(IDLE_CLOSE_CONFIRM, 0)).toBe(IDLE_CLOSE_CONFIRM)
    expect(openCloseConfirm(IDLE_CLOSE_CONFIRM, -1)).toBe(IDLE_CLOSE_CONFIRM)
    expect(openCloseConfirm(IDLE_CLOSE_CONFIRM, 1.5)).toBe(IDLE_CLOSE_CONFIRM)
    expect(openCloseConfirm(IDLE_CLOSE_CONFIRM, '2')).toBe(IDLE_CLOSE_CONFIRM)
    expect(openCloseConfirm(IDLE_CLOSE_CONFIRM, null)).toBe(IDLE_CLOSE_CONFIRM)
  })

  it('main 报 3 个脏标签 → prompt 态带数量，计数从零开始', () => {
    const state = promptState(3)
    expect(state.mode).toBe('prompt')
    expect(state.unsaved).toBe(3)
    expect(state.saveRuns).toBe(0)
    expect(state.failures).toEqual([])
  })

  it('已经在问时收到第二次请求：不叠加、不重置（main 单飞之外的第二道闸）', () => {
    const first = promptState(2)
    expect(openCloseConfirm(first, 5)).toBe(first)
  })

  it('saving 里收到重复请求也不改状态（连点不叠加弹窗）', () => {
    const saving = beginCloseSave(promptState(1))
    expect(openCloseConfirm(saving, 9)).toBe(saving)
  })

  it('begin：prompt → saving，saveRuns 加一；saving 里再 begin 无效', () => {
    const saving = beginCloseSave(promptState(2))
    expect(saving.mode).toBe('saving')
    expect(saving.saveRuns).toBe(1)
    expect(isCloseConfirmBusy(saving)).toBe(true)
    expect(beginCloseSave(saving)).toBe(saving)
    expect(isCloseConfirmBusy(promptState(1))).toBe(false)
  })

  it('失败：saving → failed，清单并集累加；重试再 begin 会清空清单、saveRuns 加一', () => {
    const saving = beginCloseSave(promptState(2))
    const failed = failCloseSave(saving, [{ file: 'a.md', reason: 'EACCES' }])
    expect(failed.mode).toBe('failed')
    expect(failed.failures).toEqual([{ file: 'a.md', reason: 'EACCES' }])
    // 重试又失败一次：两次的清单都在，同一条不重复
    const retried = beginCloseSave(failed)
    expect(retried.failures).toEqual([])
    expect(retried.saveRuns).toBe(2)
    const failedAgain = failCloseSave(retried, [
      { file: 'a.md', reason: 'EACCES' },
      { file: 'b.md', reason: 'EROFS' },
    ])
    expect(failedAgain.failures).toEqual([
      { file: 'a.md', reason: 'EACCES' },
      { file: 'b.md', reason: 'EROFS' },
    ])
  })

  it('非 saving 态的 fail / revert / abort 不生效（幂等，不制造半截状态）', () => {
    const prompt = promptState(1)
    expect(failCloseSave(prompt, [])).toBe(prompt)
    expect(revertCloseSave(prompt, 'x.md')).toBe(prompt)
    expect(abortCloseSave(prompt, 'x')).toBe(prompt)
  })

  it('M1-173 撞外部修改中止：退回 prompt、说明原样带入、保存计数不清零', () => {
    const saving = beginCloseSave(promptState(2))
    const back = abortCloseSave(saving, '已保存 1 个，「b.md」在磁盘上已被外部修改，先处理冲突。')
    expect(back.mode).toBe('prompt')
    expect(back.failures).toEqual([])
    expect(back.note).toBe('已保存 1 个，「b.md」在磁盘上已被外部修改，先处理冲突。')
    // 中止不是「重开一次问话」：序列启动次数照旧留着（与 revert 同口径）
    expect(back.saveRuns).toBe(1)
  })

  it('未命名文档取消保存位置：退回 prompt 并留一句说明（不静默跳过）', () => {
    const saving = beginCloseSave(promptState(2))
    const back = revertCloseSave(saving, '未命名文档')
    expect(back.mode).toBe('prompt')
    expect(back.failures).toEqual([])
    expect(back.note).toContain('未命名文档')
    expect(back.unsaved).toBe(2)
  })

  it('关掉弹窗回到空闲（取消 / 已放行关窗），下一次问话从头计数', () => {
    const saving = beginCloseSave(promptState(4))
    expect(closeCloseConfirm(saving)).toEqual(IDLE_CLOSE_CONFIRM)
    expect(closeCloseConfirm(IDLE_CLOSE_CONFIRM)).toBe(IDLE_CLOSE_CONFIRM)
    expect(promptState(4).saveRuns).toBe(0)
  })

  it('收起弹窗保留保存序列启动次数（L2-3 / L2-5 要在弹窗消失后读计数）', () => {
    const saving = beginCloseSave(promptState(2))
    const dismissed = dismissCloseConfirm(saving)
    expect(dismissed.mode).toBe('idle')
    expect(dismissed.saveRuns).toBe(1)
    // 清单、提示、文案计数照旧清掉，不能留成半截状态
    expect(dismissed.failures).toEqual([])
    expect(dismissed.note).toBe('')
    expect(dismissed.unsaved).toBe(0)

    // 失败态收起同样保留计数（失败过几次也算跑过几条序列）
    const failed = failCloseSave(saving, [{ file: 'a.md', reason: 'EACCES' }])
    expect(dismissCloseConfirm(failed).saveRuns).toBe(1)

    // 空闲态是恒等，不会把上一次的计数抹掉，也不制造新对象
    expect(dismissCloseConfirm(dismissed)).toBe(dismissed)
  })

  it('新一次问话才把计数归零（收起 ≠ 重置）', () => {
    const dismissed = dismissCloseConfirm(beginCloseSave(promptState(2)))
    expect(dismissed.saveRuns).toBe(1)
    const reopened = openCloseConfirm(dismissed, 3)
    expect(reopened.mode).toBe('prompt')
    expect(reopened.saveRuns).toBe(0)
  })
})
