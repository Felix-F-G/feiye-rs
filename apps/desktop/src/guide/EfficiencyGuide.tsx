/**
 * 效率指南浮层（M1-273 第二段）：只读速查表，三列「功能／快捷键／Markdown」。
 *
 * 数据面全部来自 `services/efficiency-guide.ts`——本文件**不写任何键位与文案**，
 * 只负责把表画成表。键位是命令表现取的（同源门钉着），这里再排版成 `Ctrl＋F` 这种
 * 可读形态；手抄一份就会绕过那道门，正是 1.7.0 立票的起因。
 *
 * 形态照 `design-lab/efficiency-guide-1.7/GUIDE-PLAN.md`（Chief 拍板，别再改）：
 * 单列 380 宽、四组小标题、27 行一屏；**非 modal** `role="dialog"`（不铺遮罩、不锁焦点、
 * 不设 aria-modal——指南是查着用的，用户要能一边看一边在正文里按键）；Esc／点外关，
 * 焦点回入口；**不落设置、不记忆开合**，关了就关。
 *
 * 语义用 `<table>` 而不是菜单：速查表本质是表，用 menu 语义读屏会把每行当「不可操作项」
 * 念一遍。每组一个 `<tbody>`、组首行 `th scope="colgroup"`，表头三列 `th scope="col"`。
 */
import { useEffect, useRef } from 'react'

import {
  GUIDE_NO_KEY,
  resolveGuideGroups,
  type GuideDisplayRow,
  type GuideGroup,
} from '@renderer/services/efficiency-guide'

export interface EfficiencyGuideProps {
  /** 关面板（画的入口是 App 的状态，本组件不自己开合）。 */
  readonly onClose: () => void
  /**
   * 状态栏入口按钮：点它自己不算「点外」——否则 pointerdown 先关、click 再开，看着像没反应。
   */
  readonly entryRef: React.RefObject<HTMLButtonElement | null>
}

/** 键位排版：`Ctrl-Shift-k` → `Ctrl＋Shift＋K`（单一字符的末段转大写，修饰键原样）。 */
export function formatGuideKey(key: string): string {
  if (key === GUIDE_NO_KEY) return key
  return key
    .split('-')
    .map((part, index) => (index > 0 && part.length === 1 ? part.toUpperCase() : part))
    .join('＋')
}

/** 一行（三列）。无键位／无写法的格子用占位符，不空着——空单元格看起来像数据缺了。 */
function GuideRowCells(props: { readonly row: GuideDisplayRow }): React.JSX.Element {
  const { row } = props
  const noKey = row.key === GUIDE_NO_KEY
  return (
    <tr className="guide__row">
      <th scope="row" className="guide__feature">
        {row.feature}
      </th>
      <td className={noKey ? 'guide__key guide__key--none' : 'guide__key'}>
        {formatGuideKey(row.key)}
      </td>
      <td className="guide__markdown">{row.markdown}</td>
    </tr>
  )
}

export function EfficiencyGuide(props: EfficiencyGuideProps): React.JSX.Element {
  const { onClose, entryRef } = props
  const panelRef = useRef<HTMLDivElement>(null)
  const groups: readonly GuideGroup[] = resolveGuideGroups()

  // 开面板把焦点给面板本体：读屏从「效率指南」念起，Tab 从表头开始走（非 modal 也不抢
  // 正文焦点——面板里没有输入框，焦点只是落点）。
  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  // Esc 挂窗口级（照 QuickOpenPanel／CloseConfirmDialog 的既有口径）：焦点落在表里任何
  // 一格都能关。IME 组合态的 Esc 是取消候选，不算关闭。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  // 点外关：pointerdown 比 click 早，输入框之外的按下都算放弃查看。入口按钮自己除外。
  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (panelRef.current?.contains(target)) return
      if (entryRef.current?.contains(target)) return
      onClose()
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
    }
  }, [entryRef, onClose])

  return (
    <div
      ref={panelRef}
      className="guide"
      data-testid="guide"
      role="dialog"
      aria-label="效率指南"
      tabIndex={-1}
    >
      <div className="guide__title">效率指南</div>
      <div className="guide__scroll" data-testid="guide-scroll">
        <table className="guide__table">
          <thead>
            <tr>
              <th scope="col" className="guide__col">
                功能
              </th>
              <th scope="col" className="guide__col">
                快捷键
              </th>
              <th scope="col" className="guide__col">
                Markdown
              </th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.label}>
              <tr>
                <th scope="colgroup" colSpan={3} className="guide__group">
                  {group.label}
                </th>
              </tr>
              {group.rows.map((row) => (
                <GuideRowCells key={row.feature} row={row} />
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  )
}
