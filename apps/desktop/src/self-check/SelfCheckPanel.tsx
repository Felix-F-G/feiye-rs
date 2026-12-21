/**
 * M1-270 产品内自检：设置面板第 6 组的入口与结果区（spec §1）。
 *
 * 形态钉死：无组标题的一个 `settings__group`（与③④⑤同款），内含一行按钮＋按钮下方
 * 的结果区；结果**面板内嵌**而不是底部提示条——读数要驻留供复制，提示条会自动消失。
 * 面板本身是条件渲染（`App` 里 `settingsPanelOpen`），关掉即卸载；本组件卸载时中止在跑
 * 的自检并注销观测腿（「关掉后零常驻」由 `runSelfCheck` 的 finally 与这里的 cleanup
 * 双兜底）。
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { readHostBridge } from '../services/electron-file-service'
import type { MarkdownEditorHandle } from '../editor/MarkdownEditor'
import { emptyReport, runSelfCheck, type SelfCheckProgress } from './runner'
import type { SelfCheckItem, SelfCheckRuntime, SelfCheckStatus } from './types'

/** 三行的状态字面（§1：等待／运行中／绿／红／灰）。 */
const STATUS_LABEL: Record<SelfCheckStatus, string> = {
  waiting: '等待',
  running: '运行中',
  green: '绿',
  red: '红',
  grey: '灰',
}

const ITEM_TITLE: Record<SelfCheckItem['name'], string> = {
  hb: '主线程心跳',
  raf: '切换往返帧流',
  recv: '输入接收',
}

export interface SelfCheckPanelProps {
  /** 当前编辑器 handle（未挂载为 null）。 */
  readonly getHandle: () => MarkdownEditorHandle | null
  /** 源码模式往返（与 Ctrl+/ 同一处理器）。 */
  readonly toggleMode: () => void
  /** 当前是否混合模式（往返净零校验）。 */
  readonly isHybrid: () => boolean
  /** 既有剪贴板通道（`rendererHost.copyText`，与右键「复制」同路）。 */
  readonly copyText?: (text: string) => Promise<void>
  /** 单测注入：帧/时间来源。 */
  readonly runtime?: SelfCheckRuntime
  /** 单测注入：版本号解析（生产走 HostInfo）。 */
  readonly resolveVersion?: () => Promise<string | null>
}

/** 版本号与 `AppVersionRow`（M1-33）同源：`readHostBridge().describe()`，不带 `v`。 */
async function readAppVersion(): Promise<string | null> {
  const bridge = readHostBridge()
  if (!bridge) return null
  try {
    const info = await bridge.describe()
    return info.version
  } catch {
    return null
  }
}

/** 复制读数：优先既有 host 通道，浏览器腿退到 Clipboard API。 */
async function writeReading(text: string, copyText?: (text: string) => Promise<void>): Promise<void> {
  if (copyText) {
    await copyText(text)
    return
  }
  await navigator.clipboard.writeText(text)
}

export function SelfCheckPanel(props: SelfCheckPanelProps): React.JSX.Element {
  const [version, setVersion] = useState<string | null>(null)
  const [items, setItems] = useState<readonly SelfCheckItem[]>(() => emptyReport('').items)
  const [line, setLine] = useState('')
  const [running, setRunning] = useState(false)
  const [copied, setCopied] = useState(false)
  const aliveRef = useRef(true)
  const runningRef = useRef(false)

  useEffect(() => {
    aliveRef.current = true
    const resolve = props.resolveVersion ?? readAppVersion
    void resolve().then((value) => {
      if (aliveRef.current) setVersion(value)
    })
    return () => {
      aliveRef.current = false
    }
  }, [props.resolveVersion])

  const onProgress: SelfCheckProgress = useCallback((next) => {
    if (!aliveRef.current) return
    setItems(next)
  }, [])

  const start = useCallback(async (): Promise<void> => {
    if (runningRef.current) return
    runningRef.current = true
    setRunning(true)
    setCopied(false)
    setLine('')
    const resolved = version ?? (await (props.resolveVersion ?? readAppVersion)())
    const handle = props.getHandle()
    try {
      const report = await runSelfCheck(
        {
          toggleMode: props.toggleMode,
          isHybrid: props.isHybrid,
          beginProbe: () => handle?.beginSelfCheckProbe() ?? null,
        },
        {
          version: resolved ?? '未知',
          onProgress,
          isAborted: () => !aliveRef.current,
          ...(props.runtime ? { runtime: props.runtime } : {}),
        },
      )
      if (!aliveRef.current) return
      setItems(report.items)
      setLine(report.line)
    } finally {
      runningRef.current = false
      if (aliveRef.current) setRunning(false)
    }
  }, [onProgress, props, version])

  const copy = useCallback(async (): Promise<void> => {
    if (line.length === 0) return
    try {
      await writeReading(line, props.copyText)
      if (aliveRef.current) setCopied(true)
    } catch {
      if (aliveRef.current) setCopied(false)
    }
  }, [line, props.copyText])

  return (
    <section className="settings__group">
      <button
        type="button"
        className="settings__choice"
        data-testid="self-check-run"
        disabled={running}
        onClick={() => {
          void start()
        }}
      >
        运行自检
      </button>
      {/* 小字只解释检查什么，不加长；按钮保持三字可扫读（§1 文案钉死）。 */}
      <p className="settings__self-check-hint">
        只读检查，不改文档；输入检查需要你在正文里打几个字
      </p>
      <div className="settings__self-check" data-testid="self-check-result">
        {items.map((item) => (
          <p
            key={item.name}
            className="settings__self-check-row"
            data-testid={`self-check-${item.name}`}
            data-status={item.status}
          >
            <span className="settings__self-check-name">{ITEM_TITLE[item.name]}</span>
            <span className={`settings__self-check-status is-${item.status}`}>
              {STATUS_LABEL[item.status]}
            </span>
            <span className="settings__self-check-reading">{item.reading}</span>
          </p>
        ))}
        <p className="settings__self-check-output" data-testid="self-check-output">
          {line}
        </p>
        {line.length > 0 ? (
          <button
            type="button"
            className="settings__self-check-copy"
            data-testid="self-check-copy"
            onClick={() => {
              void copy()
            }}
          >
            {copied ? '已复制' : '复制读数'}
          </button>
        ) : null}
        {items.some((item) => item.status === 'grey') ? (
          <p className="settings__self-check-hint">灰＝未取样：窗口不在前台，或还没打字</p>
        ) : null}
      </div>
    </section>
  )
}
