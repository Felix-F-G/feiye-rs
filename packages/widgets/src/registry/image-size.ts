/**
 * M1-146：图片自然尺寸的会话内缓存（纯模块，无 DOM）。
 *
 * img 首次 load 后由 instance 记下 naturalWidth/Height，同 URL 再次渲染时写成
 * width/height 属性——浏览器据此在加载前预留正确宽高比盒，Tab 切换/回滚不再跳。
 * 只活会话（模块级 Map）：不落盘、不跨会话——跨会话持久化涉 Host 存储，本票不做。
 * 主题无关（尺寸是图片自身属性），不经 `env.cache`（那是 mermaid SVG 的 per-registry
 * 缓存，换主题/换注册表就没了，撑不住 Tab 切换）。
 * 上限单条淘汰（M1-98 同型）：超 cap 淘汰最旧一条，防长会话无界增长。
 */
const cache = new Map<string, { width: number; height: number }>()

/** 与 M1-98 高亮缓存同型上限：4,096 条，足够单个会话的长文档用。 */
export const IMAGE_SIZE_CACHE_CAP = 4096

/** 查同 src 的自然尺寸；没记过返回 `undefined`（首见图走估高占位）。 */
export function lookupImageSize(src: string): { width: number; height: number } | undefined {
  return cache.get(src)
}

/**
 * 记一条自然尺寸。空 src / 非正数尺寸不进缓存（jsdom 或异常图给 0，记了也没用）。
 * 重复记录 delete＋set 刷新热度（Map 保插入序，最旧在首）。
 */
export function rememberImageSize(src: string, width: number, height: number): void {
  if (src.length === 0 || width <= 0 || height <= 0) return
  cache.delete(src)
  cache.set(src, { width, height })
  if (cache.size > IMAGE_SIZE_CACHE_CAP) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
}

/** 测试隔离用：清空会话缓存。 */
export function clearImageSizeCache(): void {
  cache.clear()
}
