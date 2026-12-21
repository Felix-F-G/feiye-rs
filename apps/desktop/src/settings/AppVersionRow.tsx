import { useEffect, useState } from 'react'
import { readHostBridge } from '../services/electron-file-service'
import { PRODUCT_DISPLAY_NAME } from '../shared/product'

/**
 * M1-33 应用内版本可见面——设置面板版本行。
 * 零新桥（M1-33 票面设计）：只读既有 `readHostBridge().describe()`，版本串取自
 * HostInfo 返回值，渲染层不硬编码；无桥（浏览器腿）不画。样式复用 settings__foot。
 */
export function AppVersionRow() {
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    const bridge = readHostBridge()
    if (!bridge) return
    let alive = true
    void bridge
      .describe()
      .then((info) => {
        if (alive) setVersion(info.version)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  if (version === null) return null
  return (
    <p className="settings__foot" data-testid="app-version">
      应用 {PRODUCT_DISPLAY_NAME} {version}
    </p>
  )
}
