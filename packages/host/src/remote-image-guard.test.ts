/**
 * M1-72 远程图代取 URL 判定（ADR-0014）：拒绝面纯函数单测。
 *
 * 拒绝面＝白名单的反面（Chief 2026-11-16 令）：这张票的安全面就是拒绝面。
 * 逐条对应票尾「拒绝面清单」：scheme / loopback / link-local / private-range / port。
 * 判定细节见 remote-image-guard.ts 头注（WHATWG URL 归一后判定，不自写解析器）。
 */
import { describe, expect, it } from 'vitest'

import { judgeRemoteImageUrl } from './remote-image-guard'

describe('judgeRemoteImageUrl：放行面（公网 http/https、标准端口）', () => {
  it.each([
    'http://example.com/a.png',
    'https://example.com/a.png',
    'HTTP://EXAMPLE.COM/A.PNG',
    'https://Example.COM/path?q=1#frag',
    'http://example.com:80/a.png',
    'https://example.com:443/a.png',
    'http://93.184.216.34/img.png',
    'https://[2606:2800:220:1:248:1893:25c8:1946]/img.png',
    'http://172.32.0.1/img.png',
    'http://169.255.0.1/img.png',
    'https://[fec0::1]/img.png', // fec0::/10 已废弃 site-local，不在拒绝段（fe80::/10 上界是 febf）
  ])('放行 %s', (url) => {
    expect(judgeRemoteImageUrl(url)).toEqual({ allow: true })
  })
})

describe('judgeRemoteImageUrl：scheme 拒绝（只放 http/https）', () => {
  it.each([
    'file:///etc/passwd',
    'file:///C:/Windows/win.ini',
    'blob:https://example.com/uuid',
    'md-asset:///c:/Users/x/doc.md',
    'data:image/png;base64,iVBOR',
    'javascript:alert(1)',
    'ftp://example.com/a.png',
    'ws://example.com/',
  ])('拒绝 %s', (url) => {
    expect(judgeRemoteImageUrl(url)).toEqual({ allow: false, reason: 'scheme' })
  })

  it.each(['', 'not-a-url', '//example.com/a.png', 'http://'])(
    '解析失败拒绝（invalid-url）：%s',
    (url) => {
      expect(judgeRemoteImageUrl(url)).toEqual({ allow: false, reason: 'invalid-url' })
    },
  )
})

describe('judgeRemoteImageUrl：环回拒绝（127/8、::1、localhost、未指定地址）', () => {
  it.each([
    'http://127.0.0.1:8000/', // Chief 清单点名
    'http://127.0.0.1/a.png',
    'http://127.3.4.5/a.png', // 127/8 整段
    'http://localhost/a.png',
    'http://LOCALHOST./a.png', // 大小写＋尾点归一
    'http://[::1]/a.png',
    'http://0.0.0.0/a.png', // 未指定地址事实环回
    'http://[::]/a.png',
    'http://[::ffff:127.0.0.1]/a.png', // IPv4-mapped 环回
  ])('拒绝 %s', (url) => {
    expect(judgeRemoteImageUrl(url)).toEqual({ allow: false, reason: 'loopback' })
  })
})

describe('judgeRemoteImageUrl：link-local 拒绝（169.254/16 云元数据、fe80::/10）', () => {
  it.each([
    'http://169.254.169.254/latest/meta-data/', // 云元数据端点，清单点名
    'http://169.254.0.1/a.png',
    'http://[fe80::1]/a.png',
    'http://[fe80::abcd:1234]/a.png',
    // 期望写错订正（首版把 febf::1 放进放行组）：febf 是 fe80::/10 的上界，在段内，拒。
    'http://[febf::1]/a.png',
  ])('拒绝 %s', (url) => {
    expect(judgeRemoteImageUrl(url)).toEqual({ allow: false, reason: 'link-local' })
  })
})

describe('judgeRemoteImageUrl：私网段拒绝（10/8、172.16/12、192.168/16、fc00::/7）', () => {
  it.each([
    'http://10.0.0.1/a.png',
    'http://10.255.255.255/a.png',
    'http://172.16.0.1/a.png',
    'http://172.31.255.255/a.png', // 172.16/12 上界
    'http://192.168.1.1/a.png',
    'http://192.168.0.0/a.png',
    'http://[fc00::1]/a.png',
    'http://[fd12:3456::1]/a.png', // fd00::/8 唯一本地
  ])('拒绝 %s', (url) => {
    expect(judgeRemoteImageUrl(url)).toEqual({ allow: false, reason: 'private-range' })
  })
})

describe('judgeRemoteImageUrl：非标准端口拒绝（http 80 / https 443 之外）', () => {
  it.each([
    'http://example.com:8080/a.png',
    'https://example.com:8443/a.png',
    'http://example.com:22/a.png',
    'https://93.184.216.34:9000/a.png',
  ])('拒绝 %s', (url) => {
    expect(judgeRemoteImageUrl(url)).toEqual({ allow: false, reason: 'port' })
  })
})
