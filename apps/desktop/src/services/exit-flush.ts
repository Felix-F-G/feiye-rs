/**
 * 退出路径 flush 接线（M1-20）。
 *
 * 病根（盘点表见票尾）：journal 投影落盘靠渲染层 1s 防抖尾巴（App.tsx journal
 * effect），「保存成功后 1s 内退出」时尾巴没跑，journal 留旧脏条 → 下次启动假恢复。
 * 本模块在 pagehide（窗口真正关闭前，main 还活着）把「当前投影 + 设置原文」同步
 * send 给 main 落盘（preload 的 `host:journal:flush` / `host:settings:flush`）。
 * 写入的就是防抖尾巴会写的同一份投影，只是时机提前——journal 语义零变更（M0-8 单源不动）。
 *
 * 红线（M1-25 语义不许破）：丢弃授权（close-discarded）后**跳过** journal flush——
 * flush 等于把用户选择丢弃的内容记回 journal。设置与丢弃无关，照常 flush。
 *
 * 浏览器腿（预览包 / e2e，无 host 桥）：两个桥都缺 → 不注册监听，零开销 no-op。
 */
import type { JournalEntry } from '@md-studio/host'
import type { HostJournalBridge, HostSettingsBridge } from '../shared/api'

/** 只认 flush 用到的窄面（Pick 自 shared/api，`flush?` 可选性两侧一致）。 */
export interface ExitFlushBridges {
  readonly journal?: Pick<HostJournalBridge, 'flush'> | null
  readonly settings?: Pick<HostSettingsBridge, 'flush'> | null
}

export interface ExitFlushState {
  /** 丢弃授权（M1-25 close-discarded）后为 true：journal flush 跳过，不许记回。 */
  readonly discardAuthorized: () => boolean
  /** 当前全部标签的 journal 投影（与 App.tsx 防抖尾巴同一来源）；null = 无从投影。 */
  readonly journalProjection: () => readonly JournalEntry[] | null
  /** 当前设置的整份原文（main 侧走同一校验归一后落盘）；null = 无从快照。 */
  readonly settingsRaw: () => string | null
}

export function installExitFlush(win: Window, bridges: ExitFlushBridges, state: ExitFlushState): () => void {
  const journal = bridges.journal ?? null
  const settings = bridges.settings ?? null
  if (!journal && !settings) return (): void => undefined

  const onPageHide = (): void => {
    if (settings) {
      const raw = state.settingsRaw()
      if (raw !== null) settings.flush?.(raw)
    }
    if (journal && !state.discardAuthorized()) {
      const entries = state.journalProjection()
      if (entries !== null) journal.flush?.(entries)
    }
  }

  win.addEventListener('pagehide', onPageHide)
  return (): void => {
    win.removeEventListener('pagehide', onPageHide)
  }
}
