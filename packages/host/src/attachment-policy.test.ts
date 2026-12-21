import { describe, expect, it } from 'vitest'
import {
  ATTACHMENT_DIR_NAME,
  attachmentBaseName,
  attachmentDirectoryOf,
  attachmentExtensionFromFileName,
  attachmentExtensionFromMime,
  attachmentFileName,
  attachmentRelativeSrc,
  attachmentTimestamp,
  attachmentLinkSyntax,
  isAttachmentFileName,
  planAttachment,
  planNamedAttachment,
} from './attachment-policy'
import { resolveLocalAssetUrl } from './asset-url'

describe('M1-82 附件落盘规则单源', () => {
  describe('扩展名：按 MIME 落 png/jpeg/webp/gif，判不出一律 png', () => {
    it('四类认得的 MIME 各落各的扩展名', () => {
      expect(attachmentExtensionFromMime('image/png')).toBe('png')
      expect(attachmentExtensionFromMime('image/jpeg')).toBe('jpg')
      expect(attachmentExtensionFromMime('image/webp')).toBe('webp')
      expect(attachmentExtensionFromMime('image/gif')).toBe('gif')
    })

    it('大小写与空白不影响判定', () => {
      expect(attachmentExtensionFromMime('  IMAGE/PNG ')).toBe('png')
      expect(attachmentExtensionFromMime('Image/Jpeg')).toBe('jpg')
    })

    it('判不出类型一律 png（含非图片与空值）', () => {
      expect(attachmentExtensionFromMime(null)).toBe('png')
      expect(attachmentExtensionFromMime(undefined)).toBe('png')
      expect(attachmentExtensionFromMime('')).toBe('png')
      expect(attachmentExtensionFromMime('image/svg+xml')).toBe('png')
      expect(attachmentExtensionFromMime('text/plain')).toBe('png')
    })
  })

  describe('时间戳与文件名', () => {
    it('时间戳是本地时间 YYYYMMDD-HHmmss', () => {
      const now = new Date(2026, 10, 17, 17, 30, 12)
      expect(attachmentTimestamp(now)).toBe('20261117-173012')
      expect(attachmentBaseName(now)).toBe('image-20261117-173012')
    })

    it('月日时分秒补零', () => {
      expect(attachmentTimestamp(new Date(2026, 0, 2, 3, 4, 5))).toBe('20260102-030405')
    })

    it('完整文件名带序号', () => {
      const now = new Date(2026, 10, 17, 17, 30, 12)
      expect(attachmentFileName(now, 'png', 1)).toBe('image-20261117-173012-1.png')
      expect(attachmentFileName(now, 'gif', 12)).toBe('image-20261117-173012-12.gif')
    })

    it('非法 Date 与非法序号直接抛，不产出脏名字', () => {
      expect(() => attachmentTimestamp(new Date(Number.NaN))).toThrow()
      expect(() => attachmentFileName(new Date(), 'png', 0)).toThrow()
      expect(() => attachmentFileName(new Date(), 'png', 1.5)).toThrow()
    })
  })

  describe('附件目录与相对路径口径', () => {
    it('文档同目录下 assets', () => {
      expect(attachmentDirectoryOf('D:\\docs\\a.md')).toBe('D:\\docs\\assets')
      expect(attachmentDirectoryOf('C:\\a.md')).toBe('C:\\assets')
    })

    it('未保存文档（null／空串）返回 null', () => {
      expect(attachmentDirectoryOf(null)).toBeNull()
      expect(attachmentDirectoryOf(undefined)).toBeNull()
      expect(attachmentDirectoryOf('')).toBeNull()
    })

    it('非绝对路径返回 null（不落游离文件）', () => {
      expect(attachmentDirectoryOf('docs/a.md')).toBeNull()
      expect(attachmentDirectoryOf('a.md')).toBeNull()
    })

    it('相对路径用 POSIX 斜杠且落在 assets 下', () => {
      expect(attachmentRelativeSrc('image-20261117-173012-1.png')).toBe(
        'assets/image-20261117-173012-1.png',
      )
      expect(ATTACHMENT_DIR_NAME).toBe('assets')
    })

    it('写侧产出的相对路径读侧必须接受（与 resolveLocalAssetUrl 互逆）', () => {
      // 期望写错订正（2026-11-17）：resolveLocalAssetUrl 的第二个参数是**文档路径**，
      // 不是 baseUrl——首版此处传了 assetBaseUrl，红因是期望写错，不是实现要让步。
      const src = attachmentRelativeSrc('image-20261117-173012-1.png')
      const resolved = resolveLocalAssetUrl(src, 'D:\\docs\\a.md')
      expect(resolved).toBe('md-asset:///d:/docs/assets/image-20261117-173012-1.png')
    })

    it('负控：`../` 越界路径仍被读侧拒绝（写侧不得产出这种形态）', () => {
      // 期望写错订正其二：`assets/../x.png` 归一化后落在文档目录内（合法），
      // 真正越界的是文档目录的上一级 `../x.png`——负控用后者才钉得住边界。
      expect(resolveLocalAssetUrl('assets/../x.png', 'D:\\docs\\a.md')).toBe(
        'md-asset:///d:/docs/x.png',
      )
      expect(resolveLocalAssetUrl('../x.png', 'D:\\docs\\a.md')).toBeNull()
    })
  })

  describe('planAttachment：存在性递增、绝不覆盖', () => {
    const now = new Date(2026, 10, 17, 17, 30, 12)

    it('首件序号为 1', () => {
      const plan = planAttachment({ docPath: 'D:\\docs\\a.md', mime: 'image/png', now, exists: () => false })
      expect(plan).toEqual({
        directory: 'D:\\docs\\assets',
        fileName: 'image-20261117-173012-1.png',
        absolutePath: 'D:\\docs\\assets\\image-20261117-173012-1.png',
        relativeSrc: 'assets/image-20261117-173012-1.png',
      })
    })

    it('同秒已占用就递增，绝不覆盖既有文件', () => {
      const taken = new Set([
        'D:\\docs\\assets\\image-20261117-173012-1.png',
        'D:\\docs\\assets\\image-20261117-173012-2.png',
      ])
      const plan = planAttachment({
        docPath: 'D:\\docs\\a.md',
        mime: 'image/png',
        now,
        exists: (p) => taken.has(p),
      })
      expect(plan?.fileName).toBe('image-20261117-173012-3.png')
      expect(plan?.relativeSrc).toBe('assets/image-20261117-173012-3.png')
    })

    it('mime 判不出时落 png', () => {
      const plan = planAttachment({ docPath: 'D:\\docs\\a.md', mime: null, now, exists: () => false })
      expect(plan?.fileName).toBe('image-20261117-173012-1.png')
    })

    it('未保存文档不产生任何目标（不落游离文件）', () => {
      expect(planAttachment({ docPath: null, mime: 'image/png', now, exists: () => false })).toBeNull()
      expect(planAttachment({ docPath: 'docs/a.md', mime: 'image/png', now, exists: () => false })).toBeNull()
    })

    it('序号试满即放弃，不无限循环', () => {
      const plan = planAttachment({
        docPath: 'D:\\docs\\a.md',
        mime: 'image/png',
        now,
        exists: () => true,
        maxAttempts: 3,
      })
      expect(plan).toBeNull()
    })
  })
})

/**
 * M1-83 拖拽腿用到的三条：文件名 → 扩展名、可拖入判定、显式扩展名覆盖 MIME。
 *
 * 口径差别写在票面定稿里：粘贴腿「判不出类型一律 .png」，拖拽腿**认不出就拒绝**
 * ——拖进来的可能根本不是图片，按 png 命名会造出「扩展名骗人」的坏文件。
 */
describe('attachmentExtensionFromFileName（M1-83）', () => {
  it('认得四种扩展名，大小写与前后空白都归一', () => {
    expect(attachmentExtensionFromFileName('a.png')).toBe('png')
    expect(attachmentExtensionFromFileName('a.JPG')).toBe('jpg')
    expect(attachmentExtensionFromFileName('a.jpeg')).toBe('jpg')
    expect(attachmentExtensionFromFileName('  截图 2026.webp  ')).toBe('webp')
    expect(attachmentExtensionFromFileName('a.gif')).toBe('gif')
  })

  it('取最后一段后缀：`a.tar.png` 是 png，不是 tar', () => {
    expect(attachmentExtensionFromFileName('a.tar.png')).toBe('png')
  })

  it('认不出返回 null，绝不套兜底 png', () => {
    expect(attachmentExtensionFromFileName('a.exe')).toBeNull()
    expect(attachmentExtensionFromFileName('a.svg')).toBeNull()
    expect(attachmentExtensionFromFileName('没有后缀')).toBeNull()
    expect(attachmentExtensionFromFileName('尾巴带点.')).toBeNull()
    expect(attachmentExtensionFromFileName('')).toBeNull()
    expect(attachmentExtensionFromFileName(null)).toBeNull()
    expect(attachmentExtensionFromFileName(undefined)).toBeNull()
  })

  it('isAttachmentFileName 与扩展名判定同源（分流拖拽用）', () => {
    expect(isAttachmentFileName('x.png')).toBe(true)
    expect(isAttachmentFileName('x.exe')).toBe(false)
    expect(isAttachmentFileName(null)).toBe(false)
  })
})

describe('planAttachment 的显式扩展名（M1-83）', () => {
  const now = new Date(2026, 10, 17, 17, 30, 12)

  it('给出 extension 时不再看 mime', () => {
    const plan = planAttachment({
      docPath: 'D:\\docs\\a.md',
      mime: 'image/png',
      extension: 'jpg',
      now,
      exists: () => false,
    })
    expect(plan?.fileName).toBe('image-20261117-173012-1.jpg')
    expect(plan?.relativeSrc).toBe('assets/image-20261117-173012-1.jpg')
  })

  it('extension 为 null 时回落 mime 口径（粘贴腿不受影响）', () => {
    const plan = planAttachment({
      docPath: 'D:\\docs\\a.md',
      mime: 'image/gif',
      extension: null,
      now,
      exists: () => false,
    })
    expect(plan?.fileName).toBe('image-20261117-173012-1.gif')
  })
})

describe('M1-84 非图片附件：保留原文件名、重名递增、链接转义', () => {
  const now = new Date(2026, 10, 17, 21, 30, 12)
  const noExists = (): boolean => false

  it('保留原文件名（中文＋空格），相对路径按 URL 转义：空格 %20、中文原样', () => {
    const target = planNamedAttachment({
      docPath: 'D:\\docs\\a.md',
      fileName: '说明 文档.txt',
      now,
      exists: noExists,
    })
    expect(target).toEqual({
      directory: 'D:\\docs\\assets',
      fileName: '说明 文档.txt',
      absolutePath: 'D:\\docs\\assets\\说明 文档.txt',
      relativeSrc: 'assets/说明%20文档.txt',
    })
  })

  it('重名递增序号、绝不覆盖：第一份占原名，第二份 -2；已占到的名字跳到下一个', () => {
    const taken = new Set(['D:\\docs\\assets\\说明.txt', 'D:\\docs\\assets\\说明-2.txt'])
    const target = planNamedAttachment({
      docPath: 'D:\\docs\\a.md',
      fileName: '说明.txt',
      now,
      exists: (absolutePath: string) => taken.has(absolutePath),
    })
    expect(target?.fileName).toBe('说明-3.txt')
    expect(target?.relativeSrc).toBe('assets/说明-3.txt')
  })

  it('无扩展名文件也保留原名，重名序号加在末尾（不硬塞扩展名）', () => {
    const target = planNamedAttachment({
      docPath: 'D:\\docs\\a.md',
      fileName: 'LICENSE',
      now,
      exists: (absolutePath: string) => absolutePath === 'D:\\docs\\assets\\LICENSE',
    })
    expect(target?.fileName).toBe('LICENSE-2')
    expect(target?.absolutePath).toBe('D:\\docs\\assets\\LICENSE-2')
  })

  it('未保存文档／非绝对路径 → null（不落游离文件，与图片腿同口径）', () => {
    expect(planNamedAttachment({ docPath: null, fileName: 'a.txt', now, exists: noExists })).toBeNull()
    expect(planNamedAttachment({ docPath: 'relative/a.md', fileName: 'a.txt', now, exists: noExists })).toBeNull()
  })

  it('空文件名/null 不猜：返回 null，交给调用方报可见失败', () => {
    expect(planNamedAttachment({ docPath: 'D:\\docs\\a.md', fileName: '   ', now, exists: noExists })).toBeNull()
    expect(planNamedAttachment({ docPath: 'D:\\docs\\a.md', fileName: '..', now, exists: noExists })).toBeNull()
    expect(planNamedAttachment({ docPath: 'D:\\docs\\a.md', fileName: 'a/b.txt', now, exists: noExists })).toBeNull()
  })

  it('链接语法 = [原名](assets/转义)：空格 %20、中文保留、# 与 ? 按 URL 语义转义', () => {
    expect(attachmentLinkSyntax('说明 文档.txt')).toBe('[说明 文档.txt](assets/说明%20文档.txt)')
    expect(attachmentLinkSyntax('a#b?c.txt')).toBe('[a#b?c.txt](assets/a%23b%3Fc.txt)')
    expect(attachmentLinkSyntax('带括号(1).txt')).toBe('[带括号(1).txt](assets/带括号%281%29.txt)')
  })

  it('链接文字里的方括号转义，避免把链接写坏', () => {
    expect(attachmentLinkSyntax('a[b].txt')).toBe('[a\\[b\\].txt](assets/a%5Bb%5D.txt)')
  })

  it('图片与非图片分流同源：isAttachmentFileName 只认图片，其余扩展名一律走本票', () => {
    for (const name of ['a.png', 'a.jpg', 'a.JPEG', 'a.webp', 'a.gif']) {
      expect(isAttachmentFileName(name)).toBe(true)
    }
    for (const name of ['a.txt', 'a.pdf', 'a.docx', 'a.zip', 'a.md']) {
      expect(isAttachmentFileName(name)).toBe(false)
    }
  })
})
