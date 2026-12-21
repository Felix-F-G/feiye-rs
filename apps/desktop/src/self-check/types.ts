/**
 * M1-270 产品内自检：读数与状态的形状（单源）。
 *
 * 判据数值与文案模板不在这里——`format.ts` 是那份单源，运行器只按它出读数与判决。
 */

/** 一项检查的生命周期状态（面板三行的显示态）。 */
export type SelfCheckStatus = 'waiting' | 'running' | 'green' | 'red' | 'grey'

/** 三项检查名，顺序即输出行顺序（spec §3 字段顺序固定）。 */
export type SelfCheckItemName = 'hb' | 'raf' | 'recv'

export interface SelfCheckItem {
  readonly name: SelfCheckItemName
  readonly status: SelfCheckStatus
  /** 读数段（括号内那串），例如 `帧120/最长18ms/长帧0`。 */
  readonly reading: string
  /** 判红时的一句描述（§4 模板）；其余为 null。 */
  readonly failure: string | null
}

export interface SelfCheckReport {
  readonly items: readonly SelfCheckItem[]
  /** 一行可复制纯文本（§3 格式）。 */
  readonly line: string
}

/**
 * 编辑器观测腿（自检跑起来时由 `MarkdownEditor` 挂上，跑完注销）。
 *
 * 观测逻辑放在编辑器侧而不是自检模块里，有两个理由：① 自检模块里连「合成输入」
 * 那一类 API 的字面都不出现——§5.3 的静态扫描要「不合成输入」可机检，观测细节留在
 * 编辑器更好审；② 监听器与 `updateListener` 的挂/卸都碰 `EditorView`，本来就属编辑器职责。
 * 三个计数器只读自增，除计数外零语句（§2.3 无副作用守线）。
 */
export interface EditorSelfCheckProbe {
  /** 到达 contentDOM 的文本插入事件数（含中文 IME 组合提交）。 */
  inputEvents(): number
  /** 上述事件声明的插入字符合计（腿 B 的期望值）。 */
  insertedChars(): number
  /** 观测窗内是否出现过删除类操作（腿 B 据此跳过）。 */
  sawDeletion(): boolean
  /** 进过文档的 `docChanged` 事务数。 */
  transactions(): number
  /** 当前文档长度（腿 B 净字用）。 */
  docLength(): number
  /** 注销监听与 `updateListener`；调用后残留 0，重复调用无副作用。 */
  stop(): void
  /** 是否已注销（机检「跑完零残留」读它）。 */
  readonly stopped: boolean
}

/** 运行器对宿主的最小要求：观测腿全部经这里进来，自检自身不碰 doc。 */
export interface SelfCheckTarget {
  /** 触发一次源码模式往返（`App` 的 `toggleSourceMode`，与 Ctrl+/ 同一处理器）。 */
  readonly toggleMode: () => void
  /** 当前是否混合模式（往返净零校验用）。 */
  readonly isHybrid: () => boolean
  /** 挂观测腿；编辑器未挂载返回 null。 */
  readonly beginProbe: () => EditorSelfCheckProbe | null
}

/** 时间/帧/可见性来源；默认取浏览器全局，单测整份替身。 */
export interface SelfCheckRuntime {
  readonly now: () => number
  readonly raf: (callback: (time: number) => void) => number
  readonly cancelRaf: (id: number) => void
  readonly setTimeout: (callback: () => void, ms: number) => number
  readonly clearTimeout: (id: number) => void
  readonly isVisible: () => boolean
}
