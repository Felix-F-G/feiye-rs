/**
 * HTML 转义的唯一实现（`/render` 内部共享）。
 *
 * 纯函数、零依赖：编辑期 widget 与导出管线都走这里，避免三份实现各自漏字符
 * （`&` 必须最先替换，否则会把后面产生的实体再转一次）。
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * 显式拒绝的协议：不当作可加载资源、也不进 `<a href>`。
 * `data:image/` 由图片分支单独放行；`data:text/html` 是注入面，一律拒。
 */
export const UNSAFE_SCHEME = /^(?:javascript|vbscript|data:text\/html)/i

/** 外链：只认 http(s)，其余走本地资源解析（图片）或直接丢弃（链接）。 */
export const REMOTE_URL = /^https?:\/\//i
