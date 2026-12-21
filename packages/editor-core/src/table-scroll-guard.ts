import { EditorState, type Extension, type Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { BlockInfo } from '@md-studio/markdown-core'

/**
 * 「是否 CM6 内建 scrollIntoView effect」的结构判读。`EditorView.scrollIntoView`
 * 是工厂函数而非 StateEffectType（state d.ts 的 is() 只收 StateEffectType），
 * 该 effect 的主类型是 view dist 模块私有量，公开面拿不到，只能按 ScrollTarget
 * 的 value 形状判读（view dist ScrollTarget 构造实证：{range, y, x, yMargin,
 * xMargin, isSnapshot}；本仓事务面里带 range+y 两个字段的即它）。
 */
function isScrollIntoViewEffect(effect: { value: unknown }): boolean {
  const value = effect.value as { range?: unknown; y?: unknown } | null
  return !!value && typeof value === 'object' && 'range' in value && 'y' in value
}

/**
 * m1-266 编辑器层守卫：表格内点击落选区后，CM6 measure 循环的锚块滚动补偿
 * 吃到 heightMap 假差（渲染态表格 tile 的估算高与 DOM 实高在修正前一瞬不一致），
 * 把 scroller 拉走一大截，观感是「点靠下的单元格页面跳走」。
 *
 * 守卫不碰内核、不改全局滚动策略，只给命中事务附加一枚
 * `EditorView.scrollIntoView(head)`（y=nearest、默认边距），并用一枚 `scrollHandler`
 * 把它认领吞掉（不真滚，见下方 `swallow` 注释）。CM6 的 measure 循环里
 * scrollTarget 分支与锚块补偿分支互斥，且 scrollTarget 消费后强制重锚
 * （scrollAnchorHeight 复位为 -1，重锚读已修正的 heightMap，下一趟补偿 diff=0）：
 * 净效果＝只抑制补偿、零滚动。补偿支路里 scrollAnchorPos<0（重锚时已贴底）的
 * `scrollTop = scroll.scrollHeight` 也被同一互斥挡住。
 *
 * 命中面（全部满足才附加）：
 * - 纯选区事务：`tr.selection` 存在且 `!tr.docChanged`（输入/写回面不碰）；
 * - userEvent 含 `select.pointer`（tr.isUserEvent 判定，CM6 内建 MouseSelection
 *   的契约值；键盘与程序性选区不碰）；
 * - 事务未携带既有 scrollIntoView effect（不重复附加）；
 * - 新 head 落在表格块内（blocksOf 供块序列，走预览 field 的增量块序列，
 *   零重复解析；不可用时静默穿过）。
 *
 * source 模式装配不挂本扩展（无渲染态 tile，无此幻影），见 preview.ts 装配处。
 */
export interface TableScrollGuardOptions {
  /** 取编辑器当前块序列；无增量序列可用时返回 null，守卫静默穿过。 */
  blocksOf(state: EditorState): readonly BlockInfo[] | null
}

export function tableScrollGuard({ blocksOf }: TableScrollGuardOptions): Extension {
  /**
   * 本守卫自己那枚 scrollTarget 的令牌（head 位）。
   *
   * scrollTarget 槽只有一枚，令牌一次性：被认领即清；被别的滚动请求顶掉（head 或
   * 形态不符）也清。留下过期令牌最坏只是「同一位置的下一次滚动请求不滚」，不写错
   * 滚动量。
   *
   * 令牌是装配实例闭包内的状态：本扩展由 `createPreviewExtension` 每次装配新建一份，
   * 单视图单实例；同一实例被两个 EditorView 共用时才会串味（当前装配没有这条路）。
   */
  let armed: number | null = null

  const decide = (tr: Transaction): { effects: ReturnType<typeof EditorView.scrollIntoView> } | null => {
    if (!tr.selection || tr.docChanged) return null
    // Transaction 上没有 userEvent 属性（那在 TransactionSpec 上）；运行时面是
    // isUserEvent()，且它按「等于或更具体」匹配（'select.pointer.multi' 也命中）。
    if (!tr.isUserEvent('select.pointer')) return null
    for (const effect of tr.effects) {
      if (isScrollIntoViewEffect(effect)) return null
    }
    const blocks = blocksOf(tr.startState)
    if (!blocks) return null
    const head = tr.selection.main.head
    for (const block of blocks) {
      if (block.kind === 'table' && head >= block.from && head <= block.to) {
        armed = head
        return { effects: EditorView.scrollIntoView(head) }
      }
    }
    return null
  }

  /**
   * 认领并吞掉本守卫那枚 scrollTarget——**这是 m1-266 的真因修复点**。
   *
   * 表格是块级 widget：表内位置的 `coordsAt` 给出的是**整张表**的矩形
   * （dist :3485 `DocView.scrollIntoView` → :3502 coordsAt → :546 `scrollRectIntoView`），
   * `y:'nearest'` 于是把 541px 高的表底对齐视口底，scroller 被写走一大截——观感就是
   * 「鼠标点第 4 行，视图跳到第 8 行」。光靠 scrollTarget 挡锚块补偿不够，它自己的
   * nearest 解析就是跳页本体。
   *
   * 这枚目标只为「让 measure 循环走 scrollTarget 分支、跳掉锚块补偿」而存在，不需要
   * 真滚：认领后返回 true，CM6 不再调 scrollRectIntoView（dist :3492）；measure 里
   * 分支照样把 scrollAnchorHeight 复位成 -1 并重锚（diff 归零），抑制效果不变。
   * 单元格是手点进去的，本来就可见，零滚动＝正确观感。
   *
   * 认领面只限「本守卫自己派出的那一发」：head 相同 **且** 形态是本守卫恒用的默认
   * `y:'nearest' / x:'nearest' / 5px / 5px`（dist :8745 缺省值实证）。目录跳转
   * （`tocNav`）与查找（`find.ts` / 应用侧搜索）都用 `{y:'center'}`、滚动恢复用
   * `{y:'start', yMargin:…}`，带的是真正要滚的位置——形态不符即放行，不全局吞。
   * 不匹配就作废令牌（scrollTarget 槽已被别人顶掉，留着只会误伤下一次同 head 请求）。
   * 快照目标（`scrollSnapshot`）在 dist :3480 就绕过 handler，本来就到不了这里。
   */
  const swallow = EditorView.scrollHandler.of((_view, range, target) => {
    if (armed === null) return false
    const ours =
      armed === range.head &&
      target.y === 'nearest' &&
      target.x === 'nearest' &&
      target.yMargin === 5 &&
      target.xMargin === 5
    armed = null
    return ours
  })

  return [EditorState.transactionExtender.of(decide), swallow]
}
