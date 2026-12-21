/**
 * 远程图代取 URL 判定（M1-72，ADR-0014）——拒绝面纯函数。
 *
 * **这张票的安全面就是拒绝面**（Chief 2026-11-16 令）：白名单不是「允许什么」而是
 * 「拒绝什么」。判决结果供两处复用——main 代取器对**每一跳**（含重定向目标）都跑
 * 本函数（重定向到拒绝面任一条件即弃），渲染层不做二次判定。
 *
 * 判定基于 WHATWG URL 归一后的结果，**不自写解析器**：URL 构造器已把 `0x7f000001`、
 * `2130706433` 这类怪异 IPv4 host 归一成 `127.0.0.1`，八进制/十六进制绕不过本判定；
 * IPv6 归一成压缩小写形式。本文件不碰 fs、不 import electron（asset-url.ts 同款纪律），
 * Linux 容器可单测。
 *
 * 拒绝面清单（与票尾逐条对应）：
 * - `invalid-url`：URL 解析失败（含 `//host/path` 这类无 scheme 相对形态）。
 * - `scheme`：只放 `http:` / `https:`；`file:`、`blob:`、`md-asset:`、`data:`、
 *   `javascript:`、`ftp:` 等一律拒。
 * - `loopback`：127/8、`localhost` 主机名（含尾点）、`[::1]`、IPv4-mapped 环回
 *   （`[::ffff:127.0.0.1]`）、未指定地址（`0.0.0.0/8` 本网络段、`[::]`）。
 * - `link-local`：169.254/16（云元数据端点 169.254.169.254 在此段内）、`fe80::/10`。
 * - `private-range`：10/8、172.16/12（172.16–172.31）、192.168/16、`fc00::/7`（含 fd00::/8）。
 * - `port`：http 非 80、https 非 443 的显式端口（端口缺省＝标准端口，放行）。
 *
 * 清单外不做 DNS 解析、不做域名画像：判定只看 URL 字面归一结果——重绑定攻击
 * （DNS 解到内网 IP）不在本函数防御面内，由「每一跳都判」＋真机网络环境兜底，
 * 票尾有记。
 */

/** 拒绝原因，一一对应上方清单；'port' 即 Chief 清单「非标准端口」。 */
export type RemoteImageRejectReason =
  | 'invalid-url'
  | 'scheme'
  | 'loopback'
  | 'link-local'
  | 'private-range'
  | 'port'

export type RemoteImageJudgement =
  | { allow: true }
  | { allow: false; reason: RemoteImageRejectReason }

/** 8 组 16 位整数展开；非法段返回 null（URL 构造已保证合法，防御性返回）。 */
function expandIPv6(withoutBrackets: string): readonly number[] | null {
  const head: number[] = []
  const tail: number[] = []
  const halves = withoutBrackets.split('::')
  if (halves.length > 2) return null
  const [headPart, tailPart] = halves
  if (headPart !== '') {
    for (const group of headPart.split(':')) {
      if (!/^[0-9a-f]{1,4}$/i.test(group)) return null
      head.push(parseInt(group, 16))
    }
  }
  if (tailPart !== undefined && tailPart !== '') {
    for (const group of tailPart.split(':')) {
      if (!/^[0-9a-f]{1,4}$/i.test(group)) return null
      tail.push(parseInt(group, 16))
    }
  }
  const groups = [...head]
  if (halves.length === 2) {
    while (groups.length + tail.length < 8) groups.push(0)
  }
  groups.push(...tail)
  return groups.length === 8 ? groups : null
}

/** 点分十进制 → 4 段 0-255；非 IPv4 形态返回 null（那是域名）。 */
function parseIPv4(host: string): readonly number[] | null {
  const parts = host.split('.')
  if (parts.length !== 4) return null
  const octets: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const value = Number(part)
    if (value > 255) return null
    octets.push(value)
  }
  return octets
}

function judgeIPv4(octets: readonly number[]): RemoteImageRejectReason | null {
  const [a, b] = octets
  if (a === 127 || a === 0) return 'loopback'
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
    return 'private-range'
  }
  if (a === 169 && b === 254) return 'link-local'
  return null
}

function judgeIPv6(groups: readonly number[]): RemoteImageRejectReason | null {
  // IPv4-mapped（::ffff:0:0/96）：尾 32 位按 IPv4 判。
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return judgeIPv4([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff])
  }
  if (groups.every((g) => g === 0)) return 'loopback' // ::1 与未指定 ::
  if (groups.every((g) => g === 0) === false && groups.slice(0, 7).every((g) => g === 0)) {
    return 'loopback' // ::1 精确形态
  }
  const first = groups[0]
  if (first >= 0xfe80 && first <= 0xfebf) return 'link-local' // fe80::/10
  if (first >= 0xfc00 && first <= 0xfdff) return 'private-range' // fc00::/7
  return null
}

/** 判定一个 http(s) URL 的 host/端口是否落在拒绝面。URL 已归一、scheme 已验过。 */
function judgeHostAndPort(url: URL): RemoteImageRejectReason | null {
  // host 判定在端口前：reason 次序跟 Chief 拒绝面清单走（环回/私网先于非标准端口）。
  const hostname = url.hostname
  if (hostname.startsWith('[')) {
    const groups = expandIPv6(hostname.slice(1, -1))
    const hostReason = groups === null ? 'invalid-url' : judgeIPv6(groups)
    if (hostReason !== null) return hostReason
  } else if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    const octets = parseIPv4(hostname)
    const hostReason = octets === null ? 'invalid-url' : judgeIPv4(octets)
    if (hostReason !== null) return hostReason
  } else if (hostname.replace(/\.$/, '').toLowerCase() === 'localhost') {
    // 域名：只拒 localhost（含尾点归一）；其余域名不画像。
    return 'loopback'
  }
  if (url.port !== '') {
    const port = Number(url.port)
    const standard = url.protocol === 'http:' ? 80 : 443
    if (port !== standard) return 'port'
  }
  return null
}

/** 远程图 URL 判定入口：main 代取器逐跳调用（初始 URL 与每个重定向目标）。 */
export function judgeRemoteImageUrl(input: string): RemoteImageJudgement {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return { allow: false, reason: 'invalid-url' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { allow: false, reason: 'scheme' }
  const hostReason = judgeHostAndPort(url)
  return hostReason === null ? { allow: true } : { allow: false, reason: hostReason }
}
