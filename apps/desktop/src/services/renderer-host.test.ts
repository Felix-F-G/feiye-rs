import { describe, expect, it, vi } from 'vitest'
import type { MenuSpec } from '@md-studio/editor-core'
import { assetUrlToPath, resolveLocalAssetUrl } from '@md-studio/host'
import type { HostMenuSpec } from '@md-studio/host'
import { createRendererHost, resolveAssetUrl } from './renderer-host'

/**
 * M1-90：浏览器腿 asset URL 契约（Chief 裁定 2026-11-17，四条）。
 *
 * 契约固定「第二个参数＝文档**文件**路径」，base 取它的 dirname。旧写法把 docPath 当目录
 * 自己补 `/`，于是 `a.md/img/x.png` 被当成合法相对路径——POSIX 上也是错的，只因 Chromium
 * 对 `C:\…` 形态 base 不抛错才一直没暴露（Node 抛 ERR_INVALID_URL，两运行时不同）。
 *
 * 分工（Chief 钉死）：dirname 纯函数逻辑与 null 分支归 vitest；「Chromium 里实际吐出什么
 * URL」归 e2e / 页面内探针（`tests/e2e/m1-90-asset-url-docpath.spec.ts`）。
 * 所以这里的 docPath 一律用 `file://` / `md-asset://` 形态——它们是合法 URL，能验 dirname
 * 与转义；Windows 盘符路径的「页面内实测」不在本文件。
 */

/** `file:///C:/docs/img/x.png` → `C:\docs\img\x.png`（浏览器腿结果还原成文件路径）。 */
function fileUrlToWindowsPath(href: string): string {
  const pathname = new URL(href).pathname // /C:/docs/img/x.png
  return decodeURIComponent(pathname.slice(1)).replace(/\//g, '\\')
}

describe('resolveAssetUrl（ADR-0006 资源降级 / M1-90 docPath 契约）', () => {
  it('远程 / data: / 协议地址原样返回', () => {
    expect(resolveAssetUrl('https://example.com/a.png', null)).toBe('https://example.com/a.png')
    expect(resolveAssetUrl('data:image/png;base64,AAA', null)).toBe('data:image/png;base64,AAA')
    expect(resolveAssetUrl('file:///C:/docs/a.png', null)).toBe('file:///C:/docs/a.png')
  })

  it('契约②：第二个参数是文档文件路径，base 取 dirname', () => {
    expect(resolveAssetUrl('img/a.png', 'file:///C:/docs/a.md')).toBe('file:///C:/docs/img/a.png')
    expect(resolveAssetUrl('img/a.png', 'md-asset:///c:/Users/x/%E6%96%87%E6%A1%A3/a.md')).toBe(
      'md-asset:///c:/Users/x/%E6%96%87%E6%A1%A3/img/a.png',
    )
    // 反向把文件名当目录用（旧缺陷）：任何返回值里都不许出现 `<文档名>/`
    for (const docPath of ['file:///C:/docs/a.md', 'md-asset:///c:/docs/a.md']) {
      expect(resolveAssetUrl('img/a.png', docPath)).not.toContain('a.md/')
    }
  })

  it('契约③：docPath 不是合法 URL 时返回 null（盘符路径 / 无 scheme 相对路径）', () => {
    // 拖图失败现场的同款入参（QA 探针实录）
    expect(resolveAssetUrl('assets/image-20261117-215207-1.png', 'C:\\docs\\drag.md')).toBeNull()
    expect(resolveAssetUrl('img/a.png', 'c:/docs/drag.md')).toBeNull()
    expect(resolveAssetUrl('img/a.png', 'docs/drag.md')).toBeNull()
    expect(resolveAssetUrl('img/a.png', 'C:')).toBeNull()
    expect(resolveAssetUrl('img/a.png', '')).toBeNull()
  })

  it('盘符绝对地址不当协议透传（浏览器读不到本地文件，降级为占位）', () => {
    expect(resolveAssetUrl('C:\\docs\\x.png', null)).toBeNull()
    expect(resolveAssetUrl('c:/docs/x.png', 'file:///C:/docs/a.md')).toBeNull()
  })

  it('拿不到 docPath 时返回 null，由 widget 降级为源码占位', () => {
    expect(resolveAssetUrl('img/a.png', null)).toBeNull()
  })

  it('非法 docPath 不抛错', () => {
    expect(resolveAssetUrl('img/a.png', 'not a url')).toBeNull()
    expect(resolveAssetUrl('img/a.png', 'http://')).toBeNull()
  })

  it('空地址返回 null', () => {
    expect(resolveAssetUrl('   ', 'file:///C:/docs/a.md')).toBeNull()
  })

  /**
   * 契约①兜底（Chief 2026-11-17 采纳 QA 建议，长期钉住）：畸形 base 里带反斜杠时，
   * 解析结果仍含反斜杠就必须返 null。
   *
   * QA 探针实录（2026-11-17）：`md-asset` 非特殊 scheme，反斜杠不会被归一，
   * 裸 `new URL('img/a.png', 'md-asset:///c:/back\\slash/')` 实吐
   * `md-asset:///c:/back\slash/img/a.png`——反斜杠伪 URL 真实存在，所以这层兜底不是摆设。
   * 对照组：`file://` 是特殊 scheme，解析器自己把 `\` 归一成 `/`，结果无反斜杠、允许通过。
   */
  it('契约①兜底：畸形 base（反斜杠）解析出反斜杠伪 URL 时返 null', () => {
    expect(resolveAssetUrl('img/a.png', 'md-asset:///c:/back\\slash/a.md')).toBeNull()
    expect(resolveAssetUrl('img/a.png', 'file:///C:/back\\slash/a.md')).toBe(
      'file:///C:/back/slash/img/a.png',
    )
  })

  it('契约①：任何输入都不返回带反斜杠的伪 URL', () => {
    const cases: ReadonlyArray<readonly [string, string | null]> = [
      ['img/a.png', 'file:///C:/docs/a.md'],
      ['img\\a.png', 'file:///C:/docs/a.md'],
      ['img/a.png', 'C:\\docs\\a.md'],
      ['assets/x.png', 'C:/docs/a.md'],
      ['img/a.png', 'docs/a.md'],
    ]
    for (const [src, docPath] of cases) {
      const resolved = resolveAssetUrl(src, docPath)
      if (resolved !== null) expect(resolved).not.toContain('\\')
    }
  })

  /**
   * 读写同源：同一份文档、同一个相对地址，浏览器腿（`resolveAssetUrl` + `file://`）
   * 与 Electron 腿（`resolveLocalAssetUrl` + Windows 路径）必须落到**同一个文件**。
   * 两条腿的协议不同（`file://` vs `md-asset://`），所以比较对象是还原后的文件路径，
   * 不是 URL 字符串本身。六类名字全覆盖（Chief 令）。
   */
  it.each([
    ['纯 ASCII', 'img/a.png'],
    ['中文', 'img/图片.png'],
    ['空格', 'img/图 1.png'],
    ['括号', 'img/图(1).png'],
    // `#` / `?` 在相对地址里必须由写侧转义好（M1-84 转义单源），否则会被 URL 解析成
    // fragment / query——这是 URL 语义，不是本函数的缺陷，所以按已转义形态喂进来。
    ['井号', 'img/图%231.png'],
    ['问号', 'img/图%3F1.png'],
  ])('读写同源（%s）：两条腿落到同一个文件', (_label, src) => {
    const browser = resolveAssetUrl(src, 'file:///C:/docs/名 字(1).md')
    const electron = resolveLocalAssetUrl(src, 'C:\\docs\\名 字(1).md')

    expect(browser).not.toBeNull()
    expect(electron).not.toBeNull()
    expect(fileUrlToWindowsPath(browser as string)).toBe(assetUrlToPath(electron))
  })
})

describe('createRendererHost：M1-1 菜单能力组按存在性挂载', () => {
  it('六个能力一个都不传：菜单字段全缺（= editor-core MenuHost 侧 `?` 可缺语义）', () => {
    const host = createRendererHost('browser', {})
    expect(host.popupMenu).toBeUndefined()
    expect(host.copyText).toBeUndefined()
    expect(host.openPath).toBeUndefined()
    expect(host.showItemInFolder).toBeUndefined()
    expect(host.copyImageToClipboard).toBeUndefined()
    expect(host.writeClipboardHtml).toBeUndefined()
  })

  it('传了就挂上，调用逐个透传到 options', async () => {
    const popupMenu = vi.fn(async () => 'copy')
    const copyText = vi.fn(async () => {})
    const openPath = vi.fn(async () => {})
    const showItemInFolder = vi.fn(async () => {})
    const copyImageToClipboard = vi.fn(async () => {})
    const writeClipboardHtml = vi.fn(async () => {})
    const host = createRendererHost('electron', {
      popupMenu,
      copyText,
      openPath,
      showItemInFolder,
      copyImageToClipboard,
      writeClipboardHtml,
    })

    await host.popupMenu?.([{ kind: 'separator' }])
    expect(popupMenu).toHaveBeenCalledWith([{ kind: 'separator' }])
    await host.copyText?.('x')
    expect(copyText).toHaveBeenCalledWith('x')
    await host.openPath?.('C:\\a.png')
    expect(openPath).toHaveBeenCalledWith('C:\\a.png')
    await host.showItemInFolder?.('C:\\a.png')
    expect(showItemInFolder).toHaveBeenCalledWith('C:\\a.png')
    await host.copyImageToClipboard?.('C:\\a.png')
    expect(copyImageToClipboard).toHaveBeenCalledWith('C:\\a.png')
    await host.writeClipboardHtml?.('<p>x</p>', 'x')
    expect(writeClipboardHtml).toHaveBeenCalledWith('<p>x</p>', 'x')
  })
})

/**
 * 双向结构钉（M1-1，放 apps/desktop：host → editor-core 是方向倒挂，钉不能放 packages/host）。
 * contracts.ts 不 import editor-core，两侧结构漂移靠这条编译期断言当场显形。
 */
type TwoWayAssignable<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

describe('MenuSpec ↔ HostMenuSpec 结构钉', () => {
  it('editor-core MenuSpec 与 host HostMenuSpec 双向可赋值', () => {
    const pin: TwoWayAssignable<MenuSpec, HostMenuSpec> = true
    expect(pin).toBe(true)
  })

  it('RendererHost.popupMenu 入参位直接收 MenuSpec（接线处不搬运）', () => {
    const items: MenuSpec[] = [
      { kind: 'item', id: 'copy', label: '复制' },
      {
        kind: 'submenu',
        id: 'format',
        label: '格式',
        items: [{ kind: 'item', id: 'format.bold', label: '加粗', command: 'format.bold' }],
      },
    ]
    const popupMenu = vi.fn(async () => null)
    const host = createRendererHost('electron', { popupMenu })

    void host.popupMenu?.(items)

    expect(popupMenu).toHaveBeenCalledWith(items)
  })
})
