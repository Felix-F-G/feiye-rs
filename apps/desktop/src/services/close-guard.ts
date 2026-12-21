/**
 * 关窗拦截的运行时分腿（M1-25）：关窗确认单一所有者。
 *
 * - native（Electron 运行时，有 host 桥）：主进程 confirmClose 是唯一所有者，
 *   渲染层**不注册** beforeunload——两套确认互不知情正是本票根因（第一次选
 *   「不保存」后渲染层仍拦、第二次静默无响应）；
 * - 浏览器腿（预览包 / e2e，无 host 桥）：这里保留唯一的关窗提示面，不回退。
 */
export interface CloseGuardOptions {
  /** 有未保存修改才拦。 */
  readonly active: boolean
  /** Electron 运行时（有 host 桥）为 true：让位给主进程。 */
  readonly native: boolean
}

export function installCloseGuard(win: Window, options: CloseGuardOptions): () => void {
  if (options.native || !options.active) return (): void => undefined

  const onBeforeUnload = (event: BeforeUnloadEvent): void => {
    event.preventDefault()
    event.returnValue = ''
  }
  win.addEventListener('beforeunload', onBeforeUnload)
  return (): void => {
    win.removeEventListener('beforeunload', onBeforeUnload)
  }
}
