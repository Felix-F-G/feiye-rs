/**
 * M1-146：图片自然尺寸会话内缓存（纯模块，无 DOM）。
 *
 * img load 后记 naturalWidth/Height，同 URL 二次渲染由 instance 写成
 * width/height 属性；上限单条淘汰（M1-98 同型），防长会话无界增长。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearImageSizeCache,
  IMAGE_SIZE_CACHE_CAP,
  lookupImageSize,
  rememberImageSize,
} from './image-size'

describe('registry: image-size 会话缓存（M1-146）', () => {
  beforeEach(() => {
    clearImageSizeCache()
  })

  it('remember 后同 src 查回尺寸', () => {
    rememberImageSize('md-asset://doc/a.png', 800, 400)

    expect(lookupImageSize('md-asset://doc/a.png')).toEqual({ width: 800, height: 400 })
  })

  it('未记录的 src 返回 undefined', () => {
    expect(lookupImageSize('md-asset://doc/missing.png')).toBeUndefined()
  })

  it('非法入参不进缓存（空 src、非正数尺寸）', () => {
    rememberImageSize('', 800, 400)
    rememberImageSize('md-asset://doc/a.png', 0, 400)
    rememberImageSize('md-asset://doc/a.png', 800, -1)

    expect(lookupImageSize('')).toBeUndefined()
    expect(lookupImageSize('md-asset://doc/a.png')).toBeUndefined()
  })

  it('clear 后全空', () => {
    rememberImageSize('md-asset://doc/a.png', 800, 400)
    clearImageSizeCache()

    expect(lookupImageSize('md-asset://doc/a.png')).toBeUndefined()
  })

  it(`超过上限 ${IMAGE_SIZE_CACHE_CAP} 条淘汰最旧一条（单条淘汰，M1-98 同型）`, () => {
    for (let i = 0; i <= IMAGE_SIZE_CACHE_CAP; i++) rememberImageSize(`s${i}`, 1, 1)

    expect(lookupImageSize('s0')).toBeUndefined()
    expect(lookupImageSize(`s${IMAGE_SIZE_CACHE_CAP}`)).toEqual({ width: 1, height: 1 })
  })

  it('重复 remember 刷新热度：最旧条目先被淘汰，刚记的不动', () => {
    rememberImageSize('a', 1, 1)
    for (let i = 0; i < IMAGE_SIZE_CACHE_CAP - 1; i++) rememberImageSize(`x${i}`, 1, 1)
    rememberImageSize('a', 2, 2)
    rememberImageSize('new', 1, 1)

    expect(lookupImageSize('a')).toEqual({ width: 2, height: 2 })
    expect(lookupImageSize('x0')).toBeUndefined()
  })
})
