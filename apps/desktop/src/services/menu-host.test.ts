import { describe, expect, it, vi } from 'vitest'
import type { MenuSpec } from '@md-studio/editor-core'
import type { RendererHost } from '@md-studio/host'
import { createMenuHost, resolveImageSrc } from './menu-host'

function baseHost(overrides: Partial<RendererHost> = {}): RendererHost {
  return {
    runtime: 'electron',
    openExternal: vi.fn(async () => {}),
    toAssetUrl: () => null,
    showMessage: vi.fn(),
    ...overrides,
  }
}

function optionsOf(
  rendererHost: RendererHost,
  overrides: {
    docPath?: () => string | null
    sliceText?: (from: number, to: number) => string
    openDocument?: (
      absolutePath: string,
      meta?: { readonly anchorStripped?: boolean; readonly fragment?: string },
    ) => Promise<void>
    openAnchor?: (anchor: string) => void
  } = {},
) {
  return {
    rendererHost,
    docPath: overrides.docPath ?? (() => 'C:\\docs\\note.md' as string | null),
    theme: () => 'light' as const,
    sliceText: overrides.sliceText ?? (() => '选区源码'),
    ...(overrides.openDocument ? { openDocument: overrides.openDocument } : {}),
    ...(overrides.openAnchor ? { openAnchor: overrides.openAnchor } : {}),
  }
}

describe('resolveImageSrc（源码原文 → 文件系统路径）', () => {
  it('远程 / data: / 协议相对地址原样返回', () => {
    expect(resolveImageSrc('https://example.com/a.png', 'C:\\docs\\note.md')).toBe(
      'https://example.com/a.png',
    )
    expect(resolveImageSrc('data:image/png;base64,AAA', 'C:\\docs\\note.md')).toBe(
      'data:image/png;base64,AAA',
    )
    expect(resolveImageSrc('//cdn.example.com/a.png', 'C:\\docs\\note.md')).toBe(
      '//cdn.example.com/a.png',
    )
  })

  it('盘符绝对 / UNC / 长路径前缀原样返回', () => {
    expect(resolveImageSrc('C:\\img\\a.png', 'C:\\docs\\note.md')).toBe('C:\\img\\a.png')
    expect(resolveImageSrc('C:/img/a.png', 'C:\\docs\\note.md')).toBe('C:/img/a.png')
    expect(resolveImageSrc('\\\\srv\\share\\a.png', 'C:\\docs\\note.md')).toBe(
      '\\\\srv\\share\\a.png',
    )
    expect(resolveImageSrc('\\\\?\\C:\\img\\a.png', 'C:\\docs\\note.md')).toBe(
      '\\\\?\\C:\\img\\a.png',
    )
  })

  it('相对地址按文档所在目录解析，多段与 ./ 都规整成反斜杠', () => {
    expect(resolveImageSrc('img/a.png', 'C:\\docs\\note.md')).toBe('C:\\docs\\img\\a.png')
    expect(resolveImageSrc('assets/img/a.png', 'C:\\docs\\note.md')).toBe(
      'C:\\docs\\assets\\img\\a.png',
    )
    expect(resolveImageSrc('./x.png', 'C:\\docs\\note.md')).toBe('C:\\docs\\x.png')
    expect(resolveImageSrc('sub\\img.png', 'C:\\docs\\note.md')).toBe('C:\\docs\\sub\\img.png')
  })

  it('`..` 往上爬；越过盘根就钳在根，不产出非法路径', () => {
    expect(resolveImageSrc('../shared/x.png', 'C:\\docs\\note.md')).toBe('C:\\shared\\x.png')
    expect(resolveImageSrc('../../x.png', 'C:\\docs\\note.md')).toBe('C:\\x.png')
    expect(resolveImageSrc('../../x.png', 'C:\\note.md')).toBe('C:\\x.png')
  })

  it('未保存文档没有基准：原样上交，由主进程侧报错', () => {
    expect(resolveImageSrc('img/a.png', null)).toBe('img/a.png')
  })

  it('空地址原样返回（菜单侧本来就置灰）', () => {
    expect(resolveImageSrc('', 'C:\\docs\\note.md')).toBe('')
    expect(resolveImageSrc('  ', 'C:\\docs\\note.md')).toBe('')
  })

  it('M1-53 机制A：md-asset:// 反解成 Windows 绝对路径（真实串：%E6 编码段／尾斜杠／查询串剔除）', () => {
    // 真实 URL 形态（实测口径见 asset-url.test.ts:43）：只有盘符小写，其余段经百分号编码。
    expect(
      resolveImageSrc(
        'md-asset:///c:/Users/%E9%94%8B/%E6%96%87%E6%A1%A3/assets/%E5%9B%BE%E7%89%87.png',
        'C:\\docs\\note.md',
      ),
    ).toBe('C:\\Users\\锋\\文档\\assets\\图片.png')
    // query / fragment 剔除
    expect(resolveImageSrc('md-asset:///c:/docs/a.png?v=1#frag', null)).toBe('C:\\docs\\a.png')
    // 目录形态尾斜杠保留
    expect(resolveImageSrc('md-asset:///c:/users/x/%E6%96%87%E6%A1%A3/', null)).toBe(
      'C:\\users\\x\\文档\\',
    )
    // 未保存文档（基准 null）也反解：md-asset:// 自带绝对信息，不依赖 docPath
    expect(
      resolveImageSrc('md-asset:///c:/docs/img/a%20b.png', null),
    ).toBe('C:\\docs\\img\\a b.png')
  })
})

describe('createMenuHost（MenuHost → RendererHost 适配）', () => {
  it('popupMenu 透传菜单模型并带回被点项 id', async () => {
    const popupMenu = vi.fn(async () => 'copyAsHtml')
    const host = createMenuHost(optionsOf(baseHost({ popupMenu })))
    const items: MenuSpec[] = [
      { kind: 'item', id: 'copyAsHtml', label: '复制为 HTML' },
      { kind: 'separator' },
    ]

    await expect(host.popupMenu(items)).resolves.toBe('copyAsHtml')
    expect(popupMenu).toHaveBeenCalledWith(items)
  })

  it('RendererHost 没挂菜单能力（桥缺失）：popupMenu 返 null，不炸', async () => {
    const host = createMenuHost(optionsOf(baseHost()))
    await expect(host.popupMenu([{ kind: 'item', id: 'x', label: 'x' }])).resolves.toBeNull()
  })

  it('openExternal 透传给 RendererHost（与正文链接同一条 openExternal 出口）', async () => {
    const openExternal = vi.fn(async () => {})
    const host = createMenuHost(optionsOf(baseHost({ openExternal })))

    await host.openExternal('https://example.com')

    expect(openExternal).toHaveBeenCalledWith('https://example.com')
  })

  it('M1-54 机制C：openExternal 桥失败 → 状态栏「打开链接失败：<原因>」，不静默无 unhandled', async () => {
    const openExternal = vi.fn(async () => {
      throw new Error('不允许打开这个链接')
    })
    const showMessage = vi.fn()
    const host = createMenuHost(optionsOf(baseHost({ openExternal, showMessage })))

    await host.openExternal('javascript:alert(1)')

    expect(showMessage).toHaveBeenCalledWith('打开链接失败：不允许打开这个链接')
  })

  it('M1-54 机制D：相对 .md 链接进宿主文档通道（Typora 语义），不交 openExternal', async () => {
    const openExternal = vi.fn(async () => {})
    const openDocument = vi.fn(async () => {})
    const host = createMenuHost(optionsOf(baseHost({ openExternal }), { openDocument }))

    await host.openExternal('./sub/笔记.md')

    expect(openDocument).toHaveBeenCalledWith('C:\\docs\\sub\\笔记.md')
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('机制D 补面：.markdown 扩展与 Windows 绝对路径 .md 同走文档通道', async () => {
    const openExternal = vi.fn(async () => {})
    const openDocument = vi.fn(async () => {})
    const host = createMenuHost(optionsOf(baseHost({ openExternal }), { openDocument }))

    await host.openExternal('手记.markdown')
    await host.openExternal('C:\\other\\手册.md')

    expect(openDocument).toHaveBeenNthCalledWith(1, 'C:\\docs\\手记.markdown')
    expect(openDocument).toHaveBeenNthCalledWith(2, 'C:\\other\\手册.md')
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('（M1-234 改写本组，原 M1-54 收尾断言）：相对/绝对 .md#sec 是文档链接——剥锚点进文档通道，fragment 原样透传且 anchorStripped 仍在', async () => {
    const openExternal = vi.fn(async () => {})
    const openDocument = vi.fn(async () => {})
    const showMessage = vi.fn()
    const host = createMenuHost(
      optionsOf(baseHost({ openExternal, showMessage }), { openDocument }),
    )

    await host.openExternal('./a.md#sec')
    await host.openExternal('C:\\other\\手册.md#intro')

    // 两个字段同时在场：fragment 是本层原样切下来的串（不含 `#`、未解码）
    expect(openDocument).toHaveBeenNthCalledWith(1, 'C:\\docs\\a.md', {
      anchorStripped: true,
      fragment: 'sec',
    })
    expect(openDocument).toHaveBeenNthCalledWith(2, 'C:\\other\\手册.md', {
      anchorStripped: true,
      fragment: 'intro',
    })
    expect(openExternal).not.toHaveBeenCalled()
    expect(showMessage).not.toHaveBeenCalled()
  })

  it('M1-234：fragment 逐字透传（中文/百分号编码/重复标题后缀都不在本层归一），空 fragment `a.md#` 也原样给', async () => {
    const openExternal = vi.fn(async () => {})
    const openDocument = vi.fn(async () => {})
    const host = createMenuHost(optionsOf(baseHost({ openExternal }), { openDocument }))

    await host.openExternal('./a.md#目标小节终点')
    await host.openExternal('./a.md#%E4%B8%AD%E6%96%87')
    await host.openExternal('./a.md#标题-1')
    await host.openExternal('./a.md#')

    expect(openDocument).toHaveBeenNthCalledWith(1, 'C:\\docs\\a.md', {
      anchorStripped: true,
      fragment: '目标小节终点',
    })
    expect(openDocument).toHaveBeenNthCalledWith(2, 'C:\\docs\\a.md', {
      anchorStripped: true,
      fragment: '%E4%B8%AD%E6%96%87',
    })
    expect(openDocument).toHaveBeenNthCalledWith(3, 'C:\\docs\\a.md', {
      anchorStripped: true,
      fragment: '标题-1',
    })
    expect(openDocument).toHaveBeenNthCalledWith(4, 'C:\\docs\\a.md', {
      anchorStripped: true,
      fragment: '',
    })
  })

  it('M1-234：无 fragment 的 .md 仍只传一个参数（旧形状零变化），且 `#…` 纯锚点照旧进 in-page 档、不掉进文档档', async () => {
    const openExternal = vi.fn(async () => {})
    const openDocument = vi.fn(async () => {})
    const openAnchor = vi.fn()
    const host = createMenuHost(
      optionsOf(baseHost({ openExternal }), { openDocument, openAnchor }),
    )

    await host.openExternal('./a.md')
    expect(openDocument).toHaveBeenCalledWith('C:\\docs\\a.md')
    expect(openDocument.mock.calls[0]).toHaveLength(1)

    await host.openExternal('#目标小节终点')
    expect(openAnchor).toHaveBeenCalledWith('目标小节终点')
    expect(openDocument).toHaveBeenCalledTimes(1)
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('对照组（壳外常绿）：网页链接的 fragment 是网页语义，原样交 openExternal 不许剥', async () => {
    const openExternal = vi.fn(async () => {})
    const host = createMenuHost(optionsOf(baseHost({ openExternal })))

    await host.openExternal('https://example.com/page#sec')

    expect(openExternal).toHaveBeenCalledWith('https://example.com/page#sec')
  })

  it('双轴评审订正（M1-54 收尾）：无文档通道的提示是用户语言——「暂时打不开这个本地文档」，不得出现内部说法「宿主」', async () => {
    const openExternal = vi.fn(async () => {})
    const showMessage = vi.fn()
    const host = createMenuHost(optionsOf(baseHost({ openExternal, showMessage })))

    await host.openExternal('./note.md')

    expect(showMessage).toHaveBeenCalledTimes(1)
    const message = vi.mocked(showMessage).mock.calls[0]?.[0] ?? ''
    expect(message).not.toContain('宿主')
    expect(message).toContain('暂时打不开这个本地文档')
  })

  it('机制D 失败面：文档通道读不到 → 状态栏显式提示', async () => {
    const showMessage = vi.fn()
    const openDocument = vi.fn(async () => {
      throw new Error('读不到这个文件')
    })
    const host = createMenuHost(optionsOf(baseHost({ showMessage }), { openDocument }))

    await host.openExternal('./没了.md')

    expect(showMessage).toHaveBeenCalledWith('打开链接失败：读不到这个文件')
  })

  it('机制D 缺席面：宿主没接文档通道 → 状态栏显式提示，不静默也不误交 openExternal', async () => {
    const openExternal = vi.fn(async () => {})
    const showMessage = vi.fn()
    const host = createMenuHost(optionsOf(baseHost({ openExternal, showMessage })))

    await host.openExternal('./note.md')

    expect(openExternal).not.toHaveBeenCalled()
    // 期望随需求改（Chief 双轴评审令：用户可见文案不得出现内部说法「宿主」），非实现让步
    expect(showMessage).toHaveBeenCalledWith('暂时打不开这个本地文档：C:\\docs\\note.md')
  })

  it('机制D 范围面：文内锚点（M1-208）交渲染侧 / file: / 相对非 md 资源 → 显式提示不静默', async () => {
    const openExternal = vi.fn(async () => {})
    const openDocument = vi.fn(async () => {})
    const openAnchor = vi.fn()
    const showMessage = vi.fn()
    const host = createMenuHost(
      optionsOf(baseHost({ openExternal, showMessage }), { openDocument, openAnchor }),
    )

    await host.openExternal('#sec')
    await host.openExternal('file:///C:/docs/x.md')
    await host.openExternal('./assets/img.png')

    // M1-208 起 `#slug` 不再算「暂不支持」：判定层只剥 `#`，slug 原样交渲染侧
    // （解码与 headingIds 解析都在那一处，双写必然漂移）
    expect(openAnchor).toHaveBeenCalledTimes(1)
    expect(openAnchor).toHaveBeenCalledWith('sec')
    expect(openExternal).not.toHaveBeenCalled()
    expect(openDocument).not.toHaveBeenCalled()
    expect(showMessage).toHaveBeenCalledTimes(2)
    expect(showMessage).toHaveBeenNthCalledWith(1, '暂不支持打开 file: 链接')
    expect(showMessage).toHaveBeenNthCalledWith(
      2,
      '暂不支持打开该链接（仅支持网页链接与 Markdown 文档）',
    )
  })

  it('机制D 缺席面（M1-208）：没接文内锚点通道 → 状态栏显式提示，不静默', async () => {
    const openExternal = vi.fn(async () => {})
    const showMessage = vi.fn()
    const host = createMenuHost(optionsOf(baseHost({ openExternal, showMessage })))

    await host.openExternal('#一级标题本篇的起点')

    expect(openExternal).not.toHaveBeenCalled()
    expect(showMessage).toHaveBeenCalledWith('暂时跳不到这一节：「一级标题本篇的起点」')
  })

  it('机制D 边界面：未保存文档（无基准）的相对 .md → 显式提示', async () => {
    const openDocument = vi.fn(async () => {})
    const showMessage = vi.fn()
    const host = createMenuHost(
      optionsOf(baseHost({ showMessage }), { openDocument, docPath: () => null }),
    )

    await host.openExternal('./note.md')

    expect(openDocument).not.toHaveBeenCalled()
    expect(showMessage).toHaveBeenCalledWith('未保存文档的相对链接没有基准路径，无法打开')
  })

  it('copyText 透传（复制链接地址 / 复制为 Markdown 的出口）', async () => {
    const copyText = vi.fn(async () => {})
    const host = createMenuHost(optionsOf(baseHost({ copyText })))

    await host.copyText('hello')

    expect(copyText).toHaveBeenCalledWith('hello')
  })

  it('图片动作：相对地址先解析成绝对路径再进桥', async () => {
    const openPath = vi.fn(async () => {})
    const showItemInFolder = vi.fn(async () => {})
    const copyImageToClipboard = vi.fn(async () => {})
    const host = createMenuHost(
      optionsOf(baseHost({ openPath, showItemInFolder, copyImageToClipboard })),
    )

    await host.openPath?.('img/a.png')
    await host.showItemInFolder?.('./shot.png')
    await host.copyImageToClipboard?.('../assets/logo.png')

    expect(openPath).toHaveBeenCalledWith('C:\\docs\\img\\a.png')
    expect(showItemInFolder).toHaveBeenCalledWith('C:\\docs\\shot.png')
    expect(copyImageToClipboard).toHaveBeenCalledWith('C:\\assets\\logo.png')
  })

  it('远程图片地址原样进桥（能不能读由主进程裁）', async () => {
    const openPath = vi.fn(async () => {})
    const host = createMenuHost(optionsOf(baseHost({ openPath })))

    await host.openPath?.('https://example.com/a.png')

    expect(openPath).toHaveBeenCalledWith('https://example.com/a.png')
  })

  it('M1-53 机制B：resolveImagePath 接 resolveImageSrc＋docPath 每次现取，不缓存', () => {
    const docPath = vi.fn(() => 'C:\\docs\\note.md' as string | null)
    const host = createMenuHost(optionsOf(baseHost(), { docPath }))

    expect(host.resolveImagePath).toBeDefined()
    // 未解析占位的源码原文：按当前文档目录解析
    expect(host.resolveImagePath?.('img/a.png')).toBe('C:\\docs\\img\\a.png')
    // 已解析图片的 md-asset://：反解成 Windows 绝对路径
    expect(host.resolveImagePath?.('md-asset:///c:/docs/img/a%20b.png')).toBe(
      'C:\\docs\\img\\a b.png',
    )
    // 切到未保存标签后现取新值：相对地址原样上交，md-asset 反解不受影响
    docPath.mockImplementation(() => null)
    expect(host.resolveImagePath?.('img/a.png')).toBe('img/a.png')
    expect(docPath).toHaveBeenCalledTimes(3)
  })

  it('桥失败转状态栏一句话：不带 Error 栈，只带短句', async () => {
    const showMessage = vi.fn()
    const openPath = vi.fn(async () => {
      throw new Error('读不到这张图片：C:\\docs\\img\\a.png')
    })
    const host = createMenuHost(optionsOf(baseHost({ openPath, showMessage })))

    await host.openPath?.('img/a.png')

    expect(showMessage).toHaveBeenCalledWith('打开失败：读不到这张图片：C:\\docs\\img\\a.png')
  })

  it('copyAsHtml(from,to)：sliceText 取选区源码 → 渲染 → 主进程双 flavor 桥', async () => {
    const writeClipboardHtml = vi.fn(async () => {})
    const host = createMenuHost({
      ...optionsOf(baseHost({ writeClipboardHtml })),
      sliceText: (from, to) => `slice(${from},${to})`,
      render: async () => '<p>片段</p>',
    })

    await host.copyAsHtml?.(3, 9)

    expect(writeClipboardHtml).toHaveBeenCalledWith('<p>片段</p>', 'slice(3,9)')
  })

  it('copyAsHtml 失败：状态栏拿到「复制为 HTML 失败：…」，成功时不出声', async () => {
    const showMessage = vi.fn()
    const host = createMenuHost({
      ...optionsOf(baseHost({ writeClipboardHtml: vi.fn(async () => {}), showMessage })),
      render: async () => {
        throw new Error('渲染炸了')
      },
    })

    await host.copyAsHtml?.(0, 5)

    expect(showMessage).toHaveBeenCalledTimes(1)
    expect(showMessage).toHaveBeenCalledWith('复制为 HTML 失败：渲染炸了')
  })
})
