/**
 * React 根错误边界（M1-24）：渲染层抛错不再白屏——画一张「界面出错了」的卡，
 * 给「重载界面」与「打开日志目录」两个动作，并把日志目录路径亮给用户
 * （真机清单要能点名让用户把日志发回来）。异常本身照走诊断桥落盘。
 *
 * 类组件是 React 官方错误边界的唯一形态；只有这一处用类组件，不引依赖。
 */
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { readHostBridge } from './services/electron-file-service'
import type { HostDiagEntry } from './shared/diag'

interface ErrorBoundaryProps {
  /** 与全局钩子同一条出口（main.tsx 装好后传进来）。 */
  readonly report: (entry: HostDiagEntry) => void
  readonly children: ReactNode
}

interface ErrorBoundaryState {
  readonly message: string | null
  readonly logsPath: string | null
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { message: null, logsPath: null }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { message: error instanceof Error ? error.message : String(error), logsPath: null }
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.props.report({
      level: 'error',
      event: 'react-render-error',
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      extra: { componentStack: info.componentStack ?? '' },
    })
    // 路径给错误卡展示；无桥（浏览器腿）拿不到，保持 null 走控制台提示
    void readHostBridge()
      ?.diag?.logsPath()
      .then((path) => {
        this.setState({ logsPath: path })
      })
      .catch(() => undefined)
  }

  private readonly reload = (): void => {
    window.location.reload()
  }

  private readonly openLogs = (): void => {
    void readHostBridge()
      ?.diag?.openLogsDir()
      .catch(() => undefined)
  }

  override render(): ReactNode {
    const { message, logsPath } = this.state
    if (message === null) return this.props.children
    const hasBridge = readHostBridge()?.diag !== undefined
    return (
      <div className="diag-fallback">
        <h1>界面出错了</h1>
        <p className="diag-fallback__message">{message}</p>
        <div className="diag-fallback__actions">
          <button type="button" onClick={this.reload}>
            重载界面
          </button>
          {hasBridge ? (
            <button type="button" onClick={this.openLogs}>
              打开日志目录
            </button>
          ) : null}
        </div>
        <p className="diag-fallback__path">
          {hasBridge
            ? (logsPath ?? '正在取日志目录…')
            : '浏览器模式没有日志文件，错误详情在开发者工具控制台。'}
        </p>
      </div>
    )
  }
}
