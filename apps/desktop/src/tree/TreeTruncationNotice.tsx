/**
 * M1-194：树被截断的**常驻**提示（纯展示，无状态、无定时器）。
 *
 * 不做 toast：截断是「当前这份扫描结果」的属性，不是一次性事件——rescan 之后结果仍然
 * 触顶时它必须还在，所以它由 `App` 按每次扫描结果重算后常驻渲染，自己没有任何卸载逻辑。
 * 判据与文案在 `scan-truncation.ts`（纯函数，可单测）。
 */
import type { ScanTruncation } from './scan-truncation'

export interface TreeTruncationNoticeProps {
  /** `detectScanTruncation` 的结果；`null`＝不触顶，不渲染。 */
  readonly truncation: ScanTruncation | null
}

export function TreeTruncationNotice(
  props: TreeTruncationNoticeProps,
): React.JSX.Element | null {
  const { truncation } = props
  if (truncation === null) return null

  return (
    <div className="app__tree-truncated" data-testid="files-truncated" role="status">
      <p className="app__tree-truncated-title">树已截断</p>
      {truncation.lines.map((line) => (
        <p key={line} className="app__tree-truncated-line">
          {line}
        </p>
      ))}
    </div>
  )
}
