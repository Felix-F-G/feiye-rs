//! 远程图代取：URL 拒绝面 + 逐跳/响应/体积判定（纯函数；旧仓 `packages/host/src/remote-image-guard.ts`
//! 与 `apps/desktop/src/main/remote-image.ts` 的 Rust 对应，R4-2a）。
//!
//! **安全面就是拒绝面**（Chief 2026-11-16 令）：`judge_remote_image_url` 对**每一跳**（初始 URL 与每个
//! 重定向目标）都判；重定向到拒绝面任一条件即弃。判定基于 WHATWG URL 归一后的 host/port：
//! 本模块自实现最小 URL 归一（scheme/host/port、IPv4 数字形态含十六进制/八进制/十进制、IPv6 压缩与
//! IPv4-mapped、host 小写与尾点、默认端口 80/443 归一），不引网络/URL 依赖（`url`/`reqwest` 虽在
//! `Cargo.lock` 的传递依赖里，但本 crate 不加直接依赖；如未来要逐字节对齐 WHATWG 边缘语义，可换成
//! `url` crate，需 Lead 批准）。
//!
//! 拒绝面清单（与旧守卫逐条对应）：
//! - `invalid-url`：URL 解析失败（含 `//host/path` 无 scheme、`http://` 空 host、非法 IPv4/IPv6/端口）。
//! - `scheme`：只放 `http:` / `https:`；`file:`、`blob:`、`md-asset:`、`data:`、`javascript:`、`ftp:`、`ws:` 等一律拒。
//! - `loopback`：127/8、`0.0.0.0/8`（未指定地址）、`localhost`（含尾点）、`[::1]`、`[::]`、IPv4-mapped 环回
//!   （`[::ffff:127.0.0.1]`）。
//! - `link-local`：169.254/16（云元数据端点 169.254.169.254 在此段）、`fe80::/10`（上界 febf）。
//! - `private-range`：10/8、172.16/12、192.168/16、`fc00::/7`（含 fd00::/8）。
//! - `port`：http 非 80、https 非 443 的显式端口（缺省/标准端口放行）。
//!
//! 清单外不做 DNS 解析、不做域名画像：判定只看 URL 字面归一结果——重绑定攻击（DNS 解到内网 IP）不在本函数
//! 防御面内，由「每一跳都判」＋真机网络环境兜底。
//!
//! 代取器层（旧 `remote-image.ts`）的护栏也收成**纯函数**，不接真实网络：入参校验、重定向跳（守卫 + 跳数上限）、
//! 响应头（非 2xx / MIME `image/*`）、流式体积上限、超时/网络错误/成功结果构造；真实 `net.request` /
//! `host_remote_image_fetch` 命令接线由后续派（本模块无 IO、无异步、无全局状态）。失败一律
//! `RemoteImageResult { ok: false, status, reason }`，不抛异常/不 reject。
//!
//! 凭据隔离（旧 Chief 2026-11-16 追加①，属接线层）：`useSessionCookies: false`、隔离 session、请求全程零
//! `setHeader`——纯判定模块不产生请求头，接线层（R4-2b/后续）必须按旧 `remote-image.ts` 透传。

use serde::{Deserialize, Serialize};

/// 单图体积上限：20 MiB（旧 `REMOTE_IMAGE_MAX_BYTES`；base64 后约 +33%，产物体积可控）。
pub const REMOTE_IMAGE_MAX_BYTES: usize = 20 * 1024 * 1024;
/// 重定向跳数上限（旧 `REMOTE_IMAGE_MAX_REDIRECTS`；超过按重定向循环拒）。
pub const REMOTE_IMAGE_MAX_REDIRECTS: u32 = 5;
/// 整链超时（旧 `REMOTE_IMAGE_TIMEOUT_MS`；含重定向等待；超时属可用性护栏，不在 Chief 拒绝面清单内）。
pub const REMOTE_IMAGE_TIMEOUT_MS: u64 = 30_000;

/// 守卫拒绝原因（旧 `RemoteImageRejectReason`，kebab-case 字面逐字）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RemoteImageRejectReason {
    /// URL 解析失败。
    InvalidUrl,
    /// 非 http/https。
    Scheme,
    /// 环回 / 未指定地址 / localhost。
    Loopback,
    /// link-local（169.254/16、fe80::/10）。
    LinkLocal,
    /// 私网段（10/8、172.16/12、192.168/16、fc00::/7）。
    PrivateRange,
    /// 非标准端口。
    Port,
}

impl RemoteImageRejectReason {
    /// 旧 TS `reason` 字面（kebab-case）。
    pub fn as_str(self) -> &'static str {
        match self {
            RemoteImageRejectReason::InvalidUrl => "invalid-url",
            RemoteImageRejectReason::Scheme => "scheme",
            RemoteImageRejectReason::Loopback => "loopback",
            RemoteImageRejectReason::LinkLocal => "link-local",
            RemoteImageRejectReason::PrivateRange => "private-range",
            RemoteImageRejectReason::Port => "port",
        }
    }
}

/// 判定结果（旧 `RemoteImageJudgement`）：`{ allow: true }` 或 `{ allow: false, reason }`。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RemoteImageJudgement {
    /// 是否放行。
    pub allow: bool,
    /// 拒绝原因；放行时不出现（`undefined` 字段丢弃）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<RemoteImageRejectReason>,
}

impl RemoteImageJudgement {
    /// 放行。
    pub fn allow() -> Self {
        Self {
            allow: true,
            reason: None,
        }
    }

    /// 拒绝。
    pub fn deny(reason: RemoteImageRejectReason) -> Self {
        Self {
            allow: false,
            reason: Some(reason),
        }
    }
}

/// 代取结果（旧 `RemoteImageResult` / `crates/ipc` 同形；宿主领域类型，由 app 适配层映射为 IPC 类型）。
///
/// 失败一律 `ok:false` + `reason`（不抛异常）；`bytes`/`mime` 只在成功时出现；`status` 在非 2xx/超限时保留
/// 响应状态码，守卫/入参/网络/超时失败为 0。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteImageResult {
    /// 是否成功。
    pub ok: bool,
    /// HTTP 状态码；未收到响应时为 0。
    pub status: u16,
    /// 归一后的 MIME（仅成功时）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    /// 图片字节（仅成功时；失败时**无 bytes 无 mime**，不返回截断数据）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bytes: Option<Vec<u8>>,
    /// 失败原因（守卫 reason / `bad-request` / `timeout` / `too-many-redirects` / `http-status` /
    /// `mime` / `too-large` / `network: <msg>`）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

impl RemoteImageResult {
    /// 失败结果（`ok:false` + 原因；无 mime/bytes）。
    pub fn failure(status: u16, reason: impl Into<String>) -> Self {
        Self {
            ok: false,
            status,
            mime: None,
            bytes: None,
            reason: Some(reason.into()),
        }
    }

    /// 守卫拒绝：`status: 0` + 守卫 reason 字面。
    pub fn denied(reason: RemoteImageRejectReason) -> Self {
        Self::failure(0, reason.as_str())
    }

    /// 成功结果（`ok:true` + status/mime/bytes）。
    pub fn success(status: u16, mime: impl Into<String>, bytes: Vec<u8>) -> Self {
        Self {
            ok: true,
            status,
            mime: Some(mime.into()),
            bytes: Some(bytes),
            reason: None,
        }
    }

    /// 入参非法（空/纯空白；非字符串由 IPC 层拒）：`bad-request`。
    pub fn bad_request() -> Self {
        Self::failure(0, "bad-request")
    }

    /// 超时：`timeout`（`status: 0`）。
    pub fn timeout() -> Self {
        Self::failure(0, "timeout")
    }

    /// 跳数超限：`too-many-redirects`（`status: 0`）。
    pub fn too_many_redirects() -> Self {
        Self::failure(0, "too-many-redirects")
    }

    /// 非 2xx：`http-status`（保留状态码）。
    pub fn http_status(status: u16) -> Self {
        Self::failure(status, "http-status")
    }

    /// MIME 非 `image/*`（含缺失）：`mime`（保留状态码）。
    pub fn mime_rejected(status: u16) -> Self {
        Self::failure(status, "mime")
    }

    /// 流累计超上限：`too-large`（保留响应状态码；**无 bytes 无 mime**）。
    pub fn too_large(status: u16) -> Self {
        Self::failure(status, "too-large")
    }

    /// 网络错误：`network: <message>`（`status: 0`）。
    pub fn network_error(message: &str) -> Self {
        Self::failure(0, format!("network: {message}"))
    }
}

/// 代取策略（旧 `RemoteImageFetcherDeps` 的三个可注入上限；默认常量见上）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RemoteImagePolicy {
    /// 单图体积上限（字节）。
    pub max_bytes: usize,
    /// 重定向跳数上限。
    pub max_redirects: u32,
    /// 整链超时（毫秒；纯模块只透传数值，计时由接线层做）。
    pub timeout_ms: u64,
}

impl Default for RemoteImagePolicy {
    fn default() -> Self {
        Self {
            max_bytes: REMOTE_IMAGE_MAX_BYTES,
            max_redirects: REMOTE_IMAGE_MAX_REDIRECTS,
            timeout_ms: REMOTE_IMAGE_TIMEOUT_MS,
        }
    }
}

/// 入口校验（旧 `createRemoteImageFetcher` 的入参形状 + 第一跳守卫）：空/纯空白 → `bad-request`；
/// 守卫拒 → 对应 reason；放行 → `Ok(())`（接线层随后对原 URL 发请求）。不碰网络。
pub fn check_remote_image_request(input: &str) -> Result<(), RemoteImageResult> {
    if input.trim().is_empty() {
        return Err(RemoteImageResult::bad_request());
    }
    let judgement = judge_remote_image_url(input);
    if judgement.allow {
        Ok(())
    } else {
        Err(RemoteImageResult::denied(
            judgement
                .reason
                .unwrap_or(RemoteImageRejectReason::InvalidUrl),
        ))
    }
}

/// 重定向跳判定（旧 `request.on('redirect')`）：**先**判目标 URL 守卫（重定向到拒绝面任一条件即弃），
/// **再**判跳数上限。`redirects_so_far` = 已跟随的跳数（不含本次）；`Ok(())` = 可跟随（调用方随后 +1），
/// `Err(result)` = `{ok:false,status:0,reason}`（守卫原因或 `too-many-redirects`）。
pub fn judge_remote_image_redirect(
    next_url: &str,
    redirects_so_far: u32,
    policy: &RemoteImagePolicy,
) -> Result<(), RemoteImageResult> {
    let judgement = judge_remote_image_url(next_url);
    if !judgement.allow {
        return Err(RemoteImageResult::denied(
            judgement
                .reason
                .unwrap_or(RemoteImageRejectReason::InvalidUrl),
        ));
    }
    if redirects_so_far.saturating_add(1) > policy.max_redirects {
        return Err(RemoteImageResult::too_many_redirects());
    }
    Ok(())
}

/// 响应头判定（旧 `on('response')` 前半）：非 2xx → `http-status`（保留 status）；`content-type` 取首值、
/// `;` 前、trim、小写，非 `image/` 开头（含缺失）→ `mime`（保留 status）；放行 → `(status, mime)`，
/// 调用方随后读流并判体积。
pub fn judge_remote_image_response(
    status: u16,
    content_type: Option<&str>,
) -> Result<(u16, String), RemoteImageResult> {
    if !(200..300).contains(&status) {
        return Err(RemoteImageResult::http_status(status));
    }
    let mime = normalize_content_type(content_type);
    if !mime.starts_with("image/") {
        return Err(RemoteImageResult::mime_rejected(status));
    }
    Ok((status, mime))
}

/// `content-type` 归一（旧 `readContentType`）：缺失 → 空串；`;` 前、trim、小写。
pub fn normalize_content_type(raw: Option<&str>) -> String {
    raw.unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase()
}

/// 流累计体积判定（旧 `on('data')`）：`received > max_bytes` → `too-large`（保留响应 status）；
/// 等于上限放行（旧判定 `received > maxBytes` 严格大于）。
pub fn judge_remote_image_body(
    received: usize,
    status: u16,
    policy: &RemoteImagePolicy,
) -> Result<(), RemoteImageResult> {
    if received > policy.max_bytes {
        return Err(RemoteImageResult::too_large(status));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// 纯 URL 归一 + 拒绝面判定（对齐旧守卫 `judgeRemoteImageUrl` / WHATWG URL 的 host/port 归一）
// ---------------------------------------------------------------------------

/// 归一后的 http(s) URL 关键部分。
#[derive(Debug, Clone, PartialEq, Eq)]
struct NormalizedHttpUrl {
    /// 小写 scheme（`http` / `https`）。
    scheme: &'static str,
    /// 归一后的 host：IPv4 为点分十进制；IPv6 为 8 组 16 位整数；域名为小写（保留尾点原样）。
    host: Host,
    /// 显式非标准端口（标准端口/缺省为 `None`）。
    port: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Host {
    IpV4([u8; 4]),
    IpV6([u16; 8]),
    Domain(String),
}

/// 远程图 URL 判定入口（旧 `judgeRemoteImageUrl`）：接线层对**每一跳**（初始 URL 与每个重定向目标）调用。
///
/// 判定只看 URL 字面归一结果：不做 DNS 解析、不做域名画像（重绑定攻击不在本函数防御面内）。
pub fn judge_remote_image_url(input: &str) -> RemoteImageJudgement {
    match parse_http_url(input) {
        Err(reason) => RemoteImageJudgement::deny(reason),
        Ok(url) => match judge_host_and_port(&url) {
            Some(reason) => RemoteImageJudgement::deny(reason),
            None => RemoteImageJudgement::allow(),
        },
    }
}

/// host/port 拒绝面；reason 次序跟 Chief 拒绝面清单走（环回/私网/link-local 先于非标准端口）。
fn judge_host_and_port(url: &NormalizedHttpUrl) -> Option<RemoteImageRejectReason> {
    let host_reason = match &url.host {
        Host::IpV6(groups) => judge_ipv6(groups),
        Host::IpV4(octets) => judge_ipv4(octets),
        Host::Domain(domain) => {
            let trimmed = domain.strip_suffix('.').unwrap_or(domain);
            if trimmed.eq_ignore_ascii_case("localhost") {
                Some(RemoteImageRejectReason::Loopback)
            } else {
                None
            }
        }
    };
    if host_reason.is_some() {
        return host_reason;
    }
    let standard: u16 = if url.scheme == "http" { 80 } else { 443 };
    match url.port {
        Some(port) if port != standard => Some(RemoteImageRejectReason::Port),
        _ => None,
    }
}

fn judge_ipv4(octets: &[u8; 4]) -> Option<RemoteImageRejectReason> {
    let (a, b) = (octets[0], octets[1]);
    if a == 127 || a == 0 {
        return Some(RemoteImageRejectReason::Loopback);
    }
    if a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168) {
        return Some(RemoteImageRejectReason::PrivateRange);
    }
    if a == 169 && b == 254 {
        return Some(RemoteImageRejectReason::LinkLocal);
    }
    None
}

fn judge_ipv6(groups: &[u16; 8]) -> Option<RemoteImageRejectReason> {
    // IPv4-mapped（::ffff:0:0/96）：尾 32 位按 IPv4 判。
    if groups[0..5].iter().all(|&group| group == 0) && groups[5] == 0xffff {
        return judge_ipv4(&[
            (groups[6] >> 8) as u8,
            (groups[6] & 0xff) as u8,
            (groups[7] >> 8) as u8,
            (groups[7] & 0xff) as u8,
        ]);
    }
    // `::` 与 `::1`（前 7 组全 0）→ 环回。
    if groups[0..7].iter().all(|&group| group == 0) {
        return Some(RemoteImageRejectReason::Loopback);
    }
    let first = groups[0];
    if (0xfe80..=0xfebf).contains(&first) {
        return Some(RemoteImageRejectReason::LinkLocal);
    }
    if (0xfc00..=0xfdff).contains(&first) {
        return Some(RemoteImageRejectReason::PrivateRange);
    }
    None
}

/// 解析并归一 http(s) URL；失败返回 `InvalidUrl` / `Scheme`。
fn parse_http_url(input: &str) -> Result<NormalizedHttpUrl, RemoteImageRejectReason> {
    // scheme：`^[A-Za-z][A-Za-z0-9+.-]*:`；无 scheme → invalid-url。
    let colon = input.find(':').ok_or(RemoteImageRejectReason::InvalidUrl)?;
    let scheme_raw = &input[..colon];
    let mut chars = scheme_raw.chars();
    let Some(first) = chars.next() else {
        return Err(RemoteImageRejectReason::InvalidUrl);
    };
    if !first.is_ascii_alphabetic()
        || !chars.all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '+' | '-' | '.'))
    {
        return Err(RemoteImageRejectReason::InvalidUrl);
    }
    let scheme = scheme_raw.to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err(RemoteImageRejectReason::Scheme);
    }
    let scheme_static: &'static str = if scheme == "http" { "http" } else { "https" };
    let rest = &input[colon + 1..];
    // http(s) 必须 `//authority`；`http://` 空 authority → invalid-url。
    let Some(authority_and_path) = rest.strip_prefix("//") else {
        return Err(RemoteImageRejectReason::InvalidUrl);
    };
    let authority_end = authority_and_path
        .find(['/', '?', '#'])
        .unwrap_or(authority_and_path.len());
    let authority = &authority_and_path[..authority_end];
    if authority.is_empty() {
        return Err(RemoteImageRejectReason::InvalidUrl);
    }
    // userinfo 剥掉（旧守卫只看 hostname/port；`user:pass@host` 的 host 取最后一个 '@' 之后）。
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let (host, port) = parse_host_port(host_port)?;
    Ok(NormalizedHttpUrl {
        scheme: scheme_static,
        host,
        port,
    })
}

/// host[:port] → (归一 host, 非标准端口或 `None`)；非法 host/端口 → `InvalidUrl`。
fn parse_host_port(host_port: &str) -> Result<(Host, Option<u16>), RemoteImageRejectReason> {
    if let Some(rest) = host_port.strip_prefix('[') {
        // IPv6 字面量：`[....]` 后只能跟 `:port` 或结束。
        let close = rest.find(']').ok_or(RemoteImageRejectReason::InvalidUrl)?;
        let inside = &rest[..close];
        let after = &rest[close + 1..];
        let groups = parse_ipv6(inside).ok_or(RemoteImageRejectReason::InvalidUrl)?;
        let port = parse_port_suffix(after)?;
        return Ok((Host::IpV6(groups), port));
    }
    let (host_raw, port_raw) = match host_port.find(':') {
        Some(index) => {
            let port = &host_port[index + 1..];
            if port.contains(':') {
                return Err(RemoteImageRejectReason::InvalidUrl);
            }
            (&host_port[..index], Some(port))
        }
        None => (host_port, None),
    };
    if host_raw.is_empty() {
        return Err(RemoteImageRejectReason::InvalidUrl);
    }
    let port = match port_raw {
        None => None,
        Some(raw) => Some(parse_port(raw)?),
    };
    // host 归一：小写；IPv4 数字形态（含 0x 十六进制、0 开头八进制、短形态）按 WHATWG 归一。
    let host = normalize_host(host_raw)?;
    Ok((host, port))
}

/// `:port` 后缀（可为空串 `:` → WHATWG 视作空端口，缺省）；非法 → `InvalidUrl`。
fn parse_port_suffix(after: &str) -> Result<Option<u16>, RemoteImageRejectReason> {
    if after.is_empty() {
        return Ok(None);
    }
    let Some(port) = after.strip_prefix(':') else {
        return Err(RemoteImageRejectReason::InvalidUrl);
    };
    if port.is_empty() {
        return Ok(None);
    }
    Ok(Some(parse_port(port)?))
}

fn parse_port(raw: &str) -> Result<u16, RemoteImageRejectReason> {
    if raw.is_empty() || !raw.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(RemoteImageRejectReason::InvalidUrl);
    }
    let value: u32 = raw
        .parse()
        .map_err(|_| RemoteImageRejectReason::InvalidUrl)?;
    u16::try_from(value).map_err(|_| RemoteImageRejectReason::InvalidUrl)
}

/// 归一 host（旧 `new URL()` 的 hostname 归一）：小写；IPv4 数字形态 → 点分十进制；否则域名。
fn normalize_host(raw: &str) -> Result<Host, RemoteImageRejectReason> {
    let lower = raw.to_ascii_lowercase();
    if lower.is_empty() {
        return Err(RemoteImageRejectReason::InvalidUrl);
    }
    // IPv4 形态：末段是数字（十进制/0x 十六进制/0 开头八进制）→ 按 WHATWG IPv4 解析；失败 → invalid-url。
    if ends_in_number(&lower) {
        let octets = parse_ipv4(&lower).ok_or(RemoteImageRejectReason::InvalidUrl)?;
        return Ok(Host::IpV4(octets));
    }
    Ok(Host::Domain(lower))
}

/// 末段是否是 IPv4 数字（十进制、`0x` 十六进制、`0` 开头八进制）。
fn ends_in_number(host: &str) -> bool {
    let last = host.rsplit('.').next().unwrap_or("");
    !last.is_empty() && parse_ipv4_number(last).is_some()
}

/// WHATWG IPv4 number：`0x`/`0X` 十六进制、`0` 开头八进制、其余十进制。
fn parse_ipv4_number(part: &str) -> Option<u64> {
    if part.is_empty() {
        return None;
    }
    let lower = part.to_ascii_lowercase();
    let (digits, radix) = if let Some(hex) = lower.strip_prefix("0x") {
        (hex, 16)
    } else if lower.len() > 1 && lower.starts_with('0') {
        (&lower[1..], 8)
    } else {
        (lower.as_str(), 10)
    };
    if digits.is_empty() {
        // `0x` 单独 → WHATWG 视作 0？旧 WHATWG：`0x` 解析为 0（空 hex 串值为 0）。这里按 0 处理。
        return if radix == 16 { Some(0) } else { None };
    }
    u64::from_str_radix(digits, radix).ok()
}

/// WHATWG IPv4 解析：1–4 段数字（末段可覆盖更多位）；非法 → `None`。
fn parse_ipv4(host: &str) -> Option<[u8; 4]> {
    let mut parts: Vec<&str> = host.split('.').collect();
    if parts.last().is_some_and(|last| last.is_empty()) {
        parts.pop();
    }
    if parts.is_empty() || parts.len() > 4 {
        return None;
    }
    let mut numbers: Vec<u64> = Vec::with_capacity(parts.len());
    for part in &parts {
        let number = parse_ipv4_number(part)?;
        if number > 255 && !(part == parts.last().unwrap()) {
            return None;
        }
        numbers.push(number);
    }
    let last = numbers.pop()?;
    if last >= 256u64.pow(5 - numbers.len() as u32) {
        return None;
    }
    let mut value = last;
    for (index, number) in numbers.iter().enumerate() {
        value += number * 256u64.pow(3 - index as u32);
    }
    Some([
        ((value >> 24) & 0xff) as u8,
        ((value >> 16) & 0xff) as u8,
        ((value >> 8) & 0xff) as u8,
        (value & 0xff) as u8,
    ])
}

/// IPv6 解析（WHATWG 压缩/IPv4 尾）；非法 → `None`。
fn parse_ipv6(input: &str) -> Option<[u16; 8]> {
    if input.is_empty() {
        return None;
    }
    // 末段含 '.' → IPv4 尾（如 `::ffff:127.0.0.1`）：先转成两组 16 位再按纯十六进制组解析。
    let owned;
    let text = if input.contains('.') {
        let last_colon = input.rfind(':')?;
        let (head, tail) = input.split_at(last_colon + 1);
        let octets = parse_ipv4(tail)?;
        owned = format!(
            "{head}{:x}:{:x}",
            u16::from(octets[0]) << 8 | u16::from(octets[1]),
            u16::from(octets[2]) << 8 | u16::from(octets[3])
        );
        owned.as_str()
    } else {
        input
    };
    let halves: Vec<&str> = text.split("::").collect();
    if halves.len() > 2 {
        return None;
    }
    let parse_groups = |part: &str| -> Option<Vec<u16>> {
        if part.is_empty() {
            return Some(Vec::new());
        }
        let mut groups = Vec::new();
        for group in part.split(':') {
            if group.is_empty() || group.len() > 4 || !group.bytes().all(|b| b.is_ascii_hexdigit())
            {
                return None;
            }
            groups.push(u16::from_str_radix(group, 16).ok()?);
        }
        Some(groups)
    };
    let mut head = parse_groups(halves[0])?;
    let mut tail = if halves.len() == 2 {
        parse_groups(halves[1])?
    } else {
        Vec::new()
    };
    if halves.len() == 1 && head.len() != 8 {
        return None;
    }
    if head.len() + tail.len() > 8 {
        return None;
    }
    while head.len() + tail.len() < 8 {
        head.push(0);
    }
    head.append(&mut tail);
    head.try_into().ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn allow(url: &str) -> bool {
        let judgement = judge_remote_image_url(url);
        assert!(judgement.allow, "期望放行：{url}（实际 {judgement:?}）");
        assert!(judgement.reason.is_none());
        true
    }

    fn deny(url: &str, reason: RemoteImageRejectReason) {
        assert_eq!(
            judge_remote_image_url(url),
            RemoteImageJudgement::deny(reason),
            "期望拒绝：{url}"
        );
    }

    #[test]
    fn allows_public_http_https_and_standard_ports() {
        for url in [
            "http://example.com/a.png",
            "https://example.com/a.png",
            "HTTP://EXAMPLE.COM/A.PNG",
            "https://Example.COM/path?q=1#frag",
            "http://example.com:80/a.png",
            "https://example.com:443/a.png",
            "http://93.184.216.34/img.png",
            "https://[2606:2800:220:1:248:1893:25c8:1946]/img.png",
            "http://172.32.0.1/img.png",
            "http://169.255.0.1/img.png",
            "https://[fec0::1]/img.png",
            "http://93.184.216.34:80/img.png",
        ] {
            assert!(allow(url));
        }
    }

    #[test]
    fn rejects_non_http_schemes() {
        for url in [
            "file:///etc/passwd",
            "file:///C:/Windows/win.ini",
            "blob:https://example.com/uuid",
            "md-asset:///c:/Users/x/doc.md",
            "data:image/png;base64,iVBOR",
            "javascript:alert(1)",
            "ftp://example.com/a.png",
            "ws://example.com/",
        ] {
            deny(url, RemoteImageRejectReason::Scheme);
        }
    }

    #[test]
    fn rejects_unparsable_urls() {
        for url in ["", "not-a-url", "//example.com/a.png", "http://"] {
            deny(url, RemoteImageRejectReason::InvalidUrl);
        }
        for url in [
            "http://127.0.0.1:99999/a.png",
            "http://example.com:abc/a.png",
            "http://[::1/a.png",
            "http://[zzzz::1]/a.png",
        ] {
            deny(url, RemoteImageRejectReason::InvalidUrl);
        }
    }

    #[test]
    fn rejects_loopback_and_unspecified() {
        for url in [
            "http://127.0.0.1:8000/",
            "http://127.0.0.1/a.png",
            "http://127.3.4.5/a.png",
            "http://localhost/a.png",
            "http://LOCALHOST./a.png",
            "http://[::1]/a.png",
            "http://0.0.0.0/a.png",
            "http://[::]/a.png",
            "http://[::ffff:127.0.0.1]/a.png",
            // WHATWG IPv4 数字形态归一（旧守卫头注点名的绕过形态）：十六进制/纯十进制/八进制/短形态。
            "http://0x7f000001/a.png",
            "http://2130706433/a.png",
            "http://0177.0.0.1/a.png",
            "http://127.1/a.png",
            "http://[::ffff:7f00:1]/a.png",
        ] {
            deny(url, RemoteImageRejectReason::Loopback);
        }
    }

    #[test]
    fn rejects_link_local_and_metadata() {
        for url in [
            "http://169.254.169.254/latest/meta-data/",
            "http://169.254.0.1/a.png",
            "http://[fe80::1]/a.png",
            "http://[fe80::abcd:1234]/a.png",
            "http://[febf::1]/a.png",
        ] {
            deny(url, RemoteImageRejectReason::LinkLocal);
        }
    }

    #[test]
    fn rejects_private_ranges() {
        for url in [
            "http://10.0.0.1/a.png",
            "http://10.255.255.255/a.png",
            "http://172.16.0.1/a.png",
            "http://172.31.255.255/a.png",
            "http://192.168.1.1/a.png",
            "http://192.168.0.0/a.png",
            "http://[fc00::1]/a.png",
            "http://[fd12:3456::1]/a.png",
        ] {
            deny(url, RemoteImageRejectReason::PrivateRange);
        }
    }

    #[test]
    fn rejects_non_standard_ports() {
        for url in [
            "http://example.com:8080/a.png",
            "https://example.com:8443/a.png",
            "http://example.com:22/a.png",
            "https://93.184.216.34:9000/a.png",
        ] {
            deny(url, RemoteImageRejectReason::Port);
        }
    }

    #[test]
    fn judgement_json_matches_old_shape() {
        assert_eq!(
            serde_json::to_value(judge_remote_image_url("https://example.com/a.png")).unwrap(),
            json!({"allow": true})
        );
        assert_eq!(
            serde_json::to_value(judge_remote_image_url("http://127.0.0.1/a.png")).unwrap(),
            json!({"allow": false, "reason": "loopback"})
        );
        for (reason, literal) in [
            (RemoteImageRejectReason::InvalidUrl, "invalid-url"),
            (RemoteImageRejectReason::Scheme, "scheme"),
            (RemoteImageRejectReason::Loopback, "loopback"),
            (RemoteImageRejectReason::LinkLocal, "link-local"),
            (RemoteImageRejectReason::PrivateRange, "private-range"),
            (RemoteImageRejectReason::Port, "port"),
        ] {
            assert_eq!(reason.as_str(), literal);
            assert_eq!(
                serde_json::to_string(&reason).unwrap(),
                format!("\"{literal}\"")
            );
        }
    }

    #[test]
    fn request_entry_checks_input_and_first_hop() {
        assert_eq!(
            check_remote_image_request(""),
            Err(RemoteImageResult {
                ok: false,
                status: 0,
                mime: None,
                bytes: None,
                reason: Some("bad-request".into())
            })
        );
        assert_eq!(
            check_remote_image_request("   "),
            Err(RemoteImageResult {
                ok: false,
                status: 0,
                mime: None,
                bytes: None,
                reason: Some("bad-request".into())
            })
        );
        assert_eq!(
            check_remote_image_request("file:///etc/passwd"),
            Err(RemoteImageResult {
                ok: false,
                status: 0,
                mime: None,
                bytes: None,
                reason: Some("scheme".into())
            })
        );
        assert_eq!(
            check_remote_image_request("http://127.0.0.1:8000/"),
            Err(RemoteImageResult {
                ok: false,
                status: 0,
                mime: None,
                bytes: None,
                reason: Some("loopback".into())
            })
        );
        assert_eq!(
            check_remote_image_request("https://example.com/a.png"),
            Ok(())
        );
    }

    #[test]
    fn redirect_hops_judge_url_first_then_redirect_limit() {
        let policy = RemoteImagePolicy::default();
        // 公网目标、未超跳数 → 可跟随。
        assert_eq!(
            judge_remote_image_redirect("https://cdn.example.com/a.png", 0, &policy),
            Ok(())
        );
        assert_eq!(
            judge_remote_image_redirect("https://cdn.example.com/a.png", 4, &policy),
            Ok(())
        );
        // 第 6 跳（已跟 5 跳再跟 1 跳）→ too-many-redirects。
        assert_eq!(
            judge_remote_image_redirect("https://cdn.example.com/a.png", 5, &policy),
            Err(RemoteImageResult {
                ok: false,
                status: 0,
                mime: None,
                bytes: None,
                reason: Some("too-many-redirects".into())
            })
        );
        // 守卫先于跳数：第 6 跳目标在拒绝面 → 仍报守卫原因。
        assert_eq!(
            judge_remote_image_redirect("http://127.0.0.1:9000/x.png", 5, &policy),
            Err(RemoteImageResult {
                ok: false,
                status: 0,
                mime: None,
                bytes: None,
                reason: Some("loopback".into())
            })
        );
        // 重定向到私网同样拒。
        assert_eq!(
            judge_remote_image_redirect("http://10.1.2.3/x.png", 0, &policy),
            Err(RemoteImageResult {
                ok: false,
                status: 0,
                mime: None,
                bytes: None,
                reason: Some("private-range".into())
            })
        );
        // 上限可注入缩小。
        let tiny = RemoteImagePolicy {
            max_redirects: 1,
            ..RemoteImagePolicy::default()
        };
        assert_eq!(
            judge_remote_image_redirect("https://cdn.example.com/a.png", 1, &tiny),
            Err(RemoteImageResult {
                ok: false,
                status: 0,
                mime: None,
                bytes: None,
                reason: Some("too-many-redirects".into())
            })
        );
    }

    #[test]
    fn response_head_judges_status_and_mime() {
        // 200 image/png → 放行并回 (status, mime)。
        assert_eq!(
            judge_remote_image_response(200, Some("image/png")),
            Ok((200, "image/png".into()))
        );
        // content-type 带参数归一。
        assert_eq!(
            judge_remote_image_response(200, Some("image/png; charset=binary")),
            Ok((200, "image/png".into()))
        );
        // content-type 缺失按空串拒（mime）。
        assert_eq!(
            judge_remote_image_response(200, None),
            Err(RemoteImageResult {
                ok: false,
                status: 200,
                mime: None,
                bytes: None,
                reason: Some("mime".into())
            })
        );
        // 非 image/* 拒（mime）——text/html 伪装。
        assert_eq!(
            judge_remote_image_response(200, Some("text/html")),
            Err(RemoteImageResult {
                ok: false,
                status: 200,
                mime: None,
                bytes: None,
                reason: Some("mime".into())
            })
        );
        // 非 2xx 拒（http-status），保留 status。
        assert_eq!(
            judge_remote_image_response(404, Some("image/png")),
            Err(RemoteImageResult {
                ok: false,
                status: 404,
                mime: None,
                bytes: None,
                reason: Some("http-status".into())
            })
        );
        // 3xx/1xx 同样非 2xx。
        assert_eq!(
            judge_remote_image_response(302, Some("image/png")),
            Err(RemoteImageResult {
                ok: false,
                status: 302,
                mime: None,
                bytes: None,
                reason: Some("http-status".into())
            })
        );
    }

    #[test]
    fn body_size_limit_is_strictly_greater_and_drops_payload() {
        let policy = RemoteImagePolicy {
            max_bytes: 20,
            ..RemoteImagePolicy::default()
        };
        // 恰等于上限 → 放行。
        assert_eq!(judge_remote_image_body(20, 200, &policy), Ok(()));
        // 超 1 字节 → too-large（保留响应 status；无 bytes/mime）。
        let result = judge_remote_image_body(21, 200, &policy).unwrap_err();
        assert_eq!(result, RemoteImageResult::too_large(200));
        assert_eq!(
            serde_json::to_value(&result).unwrap(),
            json!({"ok": false, "status": 200, "reason": "too-large"})
        );
    }

    #[test]
    fn success_and_failure_result_shapes() {
        let success = RemoteImageResult::success(200, "image/png", vec![1, 2]);
        assert_eq!(
            serde_json::to_value(&success).unwrap(),
            json!({"ok": true, "status": 200, "mime": "image/png", "bytes": [1, 2]})
        );
        let denied = RemoteImageResult::denied(RemoteImageRejectReason::LinkLocal);
        assert_eq!(
            serde_json::to_value(&denied).unwrap(),
            json!({"ok": false, "status": 0, "reason": "link-local"})
        );
        assert_eq!(
            serde_json::to_value(RemoteImageResult::network_error("ENOTFOUND")).unwrap(),
            json!({"ok": false, "status": 0, "reason": "network: ENOTFOUND"})
        );
        assert_eq!(
            serde_json::to_value(RemoteImageResult::timeout()).unwrap(),
            json!({"ok": false, "status": 0, "reason": "timeout"})
        );
        assert_eq!(
            serde_json::to_value(RemoteImageResult::http_status(404)).unwrap(),
            json!({"ok": false, "status": 404, "reason": "http-status"})
        );
    }

    #[test]
    fn policy_defaults_match_old_constants() {
        assert_eq!(REMOTE_IMAGE_MAX_BYTES, 20 * 1024 * 1024);
        assert_eq!(REMOTE_IMAGE_MAX_REDIRECTS, 5);
        assert_eq!(REMOTE_IMAGE_TIMEOUT_MS, 30_000);
        let policy = RemoteImagePolicy::default();
        assert_eq!(policy.max_bytes, REMOTE_IMAGE_MAX_BYTES);
        assert_eq!(policy.max_redirects, REMOTE_IMAGE_MAX_REDIRECTS);
        assert_eq!(policy.timeout_ms, REMOTE_IMAGE_TIMEOUT_MS);
    }
}

// ---------------------------------------------------------------------------
// 代取编排（R4-2；旧 `main/remote-image.ts` 的 `createRemoteImageFetcher` 纯编排面）
//
// 真实 HTTP 客户端（reqwest）**未引入**：`reqwest 0.13.5` 在 `Cargo.lock` 里但源码不在本 Pod 缓存、
// 且 lock 解析未带 TLS/特性（`rustls` 等需新拉依赖）——按 Lead「不硬加」口径，本批只落可注入
// `RemoteImageHttp` 的编排 + 守卫逐跳/响应/体积/重定向/超时语义；app 命令在 HTTP 未接线时返回
// `ok:false, reason:"network: …"`（不 reject、不伪造成功）。真实 HTTP 接线待后续/真机（票尾）。
// ---------------------------------------------------------------------------

/// HTTP 响应（接线层给；**不自动跟随重定向**：3xx + `location` 由编排层逐跳判守卫后再请求）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteImageHttpResponse {
    /// HTTP 状态码。
    pub status: u16,
    /// 3xx 的 `location`（绝对 URL；相对 location 按守卫 `invalid-url` 拒绝——旧 Electron 给的是绝对 URL）。
    pub location: Option<String>,
    /// `content-type` 原值（可带 `; charset=…`）。
    pub content_type: Option<String>,
    /// 响应体字节（已读完；超 `max_bytes` 的截断/流式上限由编排层按 `body.len()` 判 `too-large`）。
    pub body: Vec<u8>,
}

/// 单次请求失败（超时 vs 其它网络错误；都折成 `RemoteImageResult`，不抛）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RemoteImageHttpError {
    /// 整链/单次超时 → `timeout`。
    Timeout,
    /// 其它网络错误 → `network: <message>`。
    Network(String),
}

/// 可注入 HTTP 客户端（生产由真实 HTTP 接线；单测注入假件，不连外网）。`timeout_ms` 为整链预算
/// （旧 `REMOTE_IMAGE_TIMEOUT_MS`；纯编排透传，计时由接线层做）。
pub trait RemoteImageHttp {
    /// GET 一个 URL（**不跟随重定向**；凭据隔离由接线层保证：无 cookies/无自定义 header）。
    fn get(
        &self,
        url: &str,
        timeout_ms: u64,
    ) -> Result<RemoteImageHttpResponse, RemoteImageHttpError>;
}

/// 远程图代取编排（旧 `createRemoteImageFetcher`）：入参/首跳守卫 → 逐跳请求 → 每跳先判守卫再判跳数 →
/// 响应 2xx/MIME → 体积 → 成功；失败一律 `ok:false`（不 reject）。
///
/// 凭据隔离（旧 Chief 2026-11-16 追加①）是接线层职责：`RemoteImageHttp` 实现不得带 cookies/自定义 header。
pub fn fetch_remote_image(
    input: &str,
    http: &dyn RemoteImageHttp,
    policy: &RemoteImagePolicy,
) -> RemoteImageResult {
    fetch_remote_image_with_judge(input, http, policy, &judge_remote_image_url)
}

/// 可注入守卫的代取编排（旧 `RemoteImageFetcherDeps.judge`）：生产用 `judge_remote_image_url`；
/// 单测对本地 mock 服务器用「放行」替身（loopback 在真实守卫下必拒，无法用真客户端测 200/302/404/超时）。
/// 其余语义与 [`fetch_remote_image`] 完全一致：空输入 `bad-request`；每跳先判守卫再判跳数；整链超时预算
/// （`Instant` 计已耗时，每次请求只给剩余预算）；失败一律 `ok:false` 不 reject。
pub fn fetch_remote_image_with_judge(
    input: &str,
    http: &dyn RemoteImageHttp,
    policy: &RemoteImagePolicy,
    judge: &dyn Fn(&str) -> RemoteImageJudgement,
) -> RemoteImageResult {
    if input.trim().is_empty() {
        return RemoteImageResult::bad_request();
    }
    let first = judge(input);
    if !first.allow {
        return RemoteImageResult::denied(
            first.reason.unwrap_or(RemoteImageRejectReason::InvalidUrl),
        );
    }
    let started = std::time::Instant::now();
    let mut current = input.to_string();
    let mut redirects = 0u32;
    loop {
        let elapsed_ms = started.elapsed().as_millis() as u64;
        if elapsed_ms >= policy.timeout_ms {
            return RemoteImageResult::timeout();
        }
        let remaining_ms = policy.timeout_ms.saturating_sub(elapsed_ms).max(1);
        let response = match http.get(&current, remaining_ms) {
            Ok(response) => response,
            Err(RemoteImageHttpError::Timeout) => return RemoteImageResult::timeout(),
            Err(RemoteImageHttpError::Network(message)) => {
                return RemoteImageResult::network_error(&message);
            }
        };
        if (300..400).contains(&response.status) {
            if let Some(location) = response
                .location
                .as_deref()
                .filter(|value| !value.trim().is_empty())
            {
                // 先判目标 URL 守卫，再判跳数上限（旧 redirect 事件口径）。
                let hop = judge(location);
                if !hop.allow {
                    return RemoteImageResult::denied(
                        hop.reason.unwrap_or(RemoteImageRejectReason::InvalidUrl),
                    );
                }
                redirects += 1;
                if redirects > policy.max_redirects {
                    return RemoteImageResult::too_many_redirects();
                }
                current = location.to_string();
                continue;
            }
        }
        let (status, mime) =
            match judge_remote_image_response(response.status, response.content_type.as_deref()) {
                Ok(value) => value,
                Err(result) => return result,
            };
        if let Err(result) = judge_remote_image_body(response.body.len(), status, policy) {
            return result;
        }
        return RemoteImageResult::success(status, mime, response.body);
    }
}

/// 真实 HTTP 客户端（reqwest blocking + rustls）：**禁自动重定向**（逐跳由编排层判守卫）、
/// **无 cookies/默认 header**（凭据隔离；不启用 `cookies` feature、不 `setHeader`）、`no_proxy`（不走系统代理）、
/// 单次请求超时 = 编排层给的剩余预算；响应体最多读 `REMOTE_IMAGE_MAX_BYTES + 1` 字节（超限由编排层判 `too-large`）。
pub struct ReqwestRemoteImageHttp {
    client: reqwest::blocking::Client,
}

impl ReqwestRemoteImageHttp {
    /// 构造客户端（无 cookie store、无自动重定向、无系统代理）。
    pub fn new() -> Result<Self, String> {
        let client = reqwest::blocking::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .build()
            .map_err(|error| format!("构造 HTTP 客户端失败：{error}"))?;
        Ok(Self { client })
    }
}

impl RemoteImageHttp for ReqwestRemoteImageHttp {
    fn get(
        &self,
        url: &str,
        timeout_ms: u64,
    ) -> Result<RemoteImageHttpResponse, RemoteImageHttpError> {
        use std::io::Read;
        let request = self
            .client
            .get(url)
            .timeout(std::time::Duration::from_millis(timeout_ms.max(1)));
        let response = request.send().map_err(|error| {
            if error.is_timeout() {
                RemoteImageHttpError::Timeout
            } else {
                RemoteImageHttpError::Network(error.to_string())
            }
        })?;
        let status = response.status().as_u16();
        let header = |name: reqwest::header::HeaderName| {
            response
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
                .map(str::to_string)
        };
        let location = header(reqwest::header::LOCATION);
        let content_type = header(reqwest::header::CONTENT_TYPE);
        let mut body = Vec::new();
        let mut limited = response.take((REMOTE_IMAGE_MAX_BYTES as u64) + 1);
        limited.read_to_end(&mut body).map_err(|error| {
            if error.kind() == std::io::ErrorKind::TimedOut {
                RemoteImageHttpError::Timeout
            } else {
                RemoteImageHttpError::Network(error.to_string())
            }
        })?;
        Ok(RemoteImageHttpResponse {
            status,
            location,
            content_type,
            body,
        })
    }
}

#[cfg(test)]
mod fetch_tests {
    use super::*;
    use std::cell::RefCell;

    /// 假 HTTP：按请求顺序返回预设响应，记录被请求的 URL（单测不连外网）。
    struct MockHttp {
        responses: RefCell<Vec<Result<RemoteImageHttpResponse, RemoteImageHttpError>>>,
        requested: RefCell<Vec<String>>,
    }

    impl MockHttp {
        fn new(responses: Vec<Result<RemoteImageHttpResponse, RemoteImageHttpError>>) -> Self {
            Self {
                responses: RefCell::new(responses),
                requested: RefCell::new(Vec::new()),
            }
        }
    }

    impl RemoteImageHttp for MockHttp {
        fn get(
            &self,
            url: &str,
            _timeout_ms: u64,
        ) -> Result<RemoteImageHttpResponse, RemoteImageHttpError> {
            self.requested.borrow_mut().push(url.to_string());
            let mut responses = self.responses.borrow_mut();
            if responses.is_empty() {
                return Err(RemoteImageHttpError::Network("mock 耗尽".to_string()));
            }
            responses.remove(0)
        }
    }

    fn ok_response(
        status: u16,
        content_type: Option<&str>,
        body: &[u8],
    ) -> RemoteImageHttpResponse {
        RemoteImageHttpResponse {
            status,
            location: None,
            content_type: content_type.map(str::to_string),
            body: body.to_vec(),
        }
    }

    fn redirect(location: &str) -> RemoteImageHttpResponse {
        RemoteImageHttpResponse {
            status: 302,
            location: Some(location.to_string()),
            content_type: None,
            body: Vec::new(),
        }
    }

    #[test]
    fn bad_request_and_first_hop_guard_reject_without_network() {
        let policy = RemoteImagePolicy::default();
        let http = MockHttp::new(vec![]);
        assert_eq!(
            fetch_remote_image("   ", &http, &policy),
            RemoteImageResult::bad_request()
        );
        for (url, reason) in [
            ("http://127.0.0.1/a.png", "loopback"),
            ("http://localhost/a.png", "loopback"),
            ("http://10.0.0.1/a.png", "private-range"),
            ("http://169.254.169.254/latest", "link-local"),
            ("http://example.com:8080/a.png", "port"),
            ("ftp://example.com/a.png", "scheme"),
            ("file:///C:/a.png", "scheme"),
            ("not a url", "invalid-url"),
        ] {
            let result = fetch_remote_image(url, &http, &policy);
            assert!(!result.ok);
            assert_eq!(result.status, 0, "{url}");
            assert_eq!(result.reason.as_deref(), Some(reason), "{url}");
            assert_eq!(result.bytes, None);
            assert_eq!(result.mime, None);
        }
        assert!(http.requested.borrow().is_empty(), "守卫拒绝不得发请求");
    }

    #[test]
    fn success_returns_mime_and_bytes_and_normalizes_content_type() {
        let policy = RemoteImagePolicy::default();
        let http = MockHttp::new(vec![Ok(ok_response(
            200,
            Some("Image/PNG; charset=utf-8"),
            &[1, 2, 3, 4],
        ))]);
        let result = fetch_remote_image("https://cdn.example.com/a.png", &http, &policy);
        assert_eq!(
            result,
            RemoteImageResult::success(200, "image/png", vec![1, 2, 3, 4])
        );
        assert_eq!(
            *http.requested.borrow(),
            vec!["https://cdn.example.com/a.png".to_string()]
        );
    }

    #[test]
    fn follows_redirects_with_per_hop_guard_and_hop_limit() {
        let policy = RemoteImagePolicy::default();
        // 302 → 另一台允许的主机 → 200
        let http = MockHttp::new(vec![
            Ok(redirect("https://cdn.example.com/final.png")),
            Ok(ok_response(200, Some("image/webp"), &[9])),
        ]);
        let result = fetch_remote_image("https://img.example.com/a.png", &http, &policy);
        assert_eq!(
            result,
            RemoteImageResult::success(200, "image/webp", vec![9])
        );
        assert_eq!(
            *http.requested.borrow(),
            vec![
                "https://img.example.com/a.png".to_string(),
                "https://cdn.example.com/final.png".to_string()
            ]
        );
        // 重定向到拒绝面：守卫拒（loopback），不再发第二跳
        let http = MockHttp::new(vec![Ok(redirect("http://127.0.0.1/secret.png"))]);
        let result = fetch_remote_image("https://img.example.com/a.png", &http, &policy);
        assert_eq!(
            result,
            RemoteImageResult::denied(RemoteImageRejectReason::Loopback)
        );
        assert_eq!(
            http.requested.borrow().len(),
            1,
            "拒绝的重定向目标不得被请求"
        );
        // 跳数上限：max_redirects=2；第 3 次重定向 → too-many-redirects（且第 3 个目标不再请求）
        let http = MockHttp::new(vec![
            Ok(redirect("https://a.example.com/1.png")),
            Ok(redirect("https://b.example.com/2.png")),
            Ok(redirect("https://c.example.com/3.png")),
            Ok(ok_response(200, Some("image/png"), &[1])),
        ]);
        let policy = RemoteImagePolicy {
            max_redirects: 2,
            ..Default::default()
        };
        let result = fetch_remote_image("https://a.example.com/0.png", &http, &policy);
        assert_eq!(result, RemoteImageResult::too_many_redirects());
        assert_eq!(http.requested.borrow().len(), 3, "超限后不再发请求");
        // 恰好 max_redirects 跳后成功
        let http = MockHttp::new(vec![
            Ok(redirect("https://a.example.com/1.png")),
            Ok(redirect("https://b.example.com/2.png")),
            Ok(ok_response(200, Some("image/png"), &[2])),
        ]);
        let result = fetch_remote_image("https://a.example.com/0.png", &http, &policy);
        assert_eq!(
            result,
            RemoteImageResult::success(200, "image/png", vec![2])
        );
    }

    #[test]
    fn response_status_mime_and_size_guards() {
        let policy = RemoteImagePolicy {
            max_bytes: 4,
            ..Default::default()
        };
        // 非 2xx → http-status（保留状态码）
        let http = MockHttp::new(vec![Ok(ok_response(404, Some("image/png"), &[1]))]);
        let result = fetch_remote_image("https://x.example.com/a.png", &http, &policy);
        assert_eq!(result, RemoteImageResult::http_status(404));
        // MIME 非 image/*（含缺失）→ mime（保留状态码）
        for content_type in [None, Some("text/html"), Some("application/octet-stream")] {
            let http = MockHttp::new(vec![Ok(ok_response(200, content_type, &[1]))]);
            let result = fetch_remote_image("https://x.example.com/a.png", &http, &policy);
            assert_eq!(
                result,
                RemoteImageResult::mime_rejected(200),
                "{content_type:?}"
            );
        }
        // 3xx 无 location → 走响应判定 → http-status
        let http = MockHttp::new(vec![Ok(RemoteImageHttpResponse {
            status: 302,
            location: None,
            content_type: None,
            body: Vec::new(),
        })]);
        let result = fetch_remote_image("https://x.example.com/a.png", &http, &policy);
        assert_eq!(result, RemoteImageResult::http_status(302));
        // 体积：> max 拒（无 bytes/mime），== max 放行
        let http = MockHttp::new(vec![Ok(ok_response(
            200,
            Some("image/png"),
            &[1, 2, 3, 4, 5],
        ))]);
        let result = fetch_remote_image("https://x.example.com/a.png", &http, &policy);
        assert_eq!(result, RemoteImageResult::too_large(200));
        let http = MockHttp::new(vec![Ok(ok_response(200, Some("image/png"), &[1, 2, 3, 4]))]);
        let result = fetch_remote_image("https://x.example.com/a.png", &http, &policy);
        assert_eq!(
            result,
            RemoteImageResult::success(200, "image/png", vec![1, 2, 3, 4])
        );
    }

    #[test]
    fn timeout_and_network_errors_fold_to_ok_false() {
        let policy = RemoteImagePolicy::default();
        let http = MockHttp::new(vec![Err(RemoteImageHttpError::Timeout)]);
        assert_eq!(
            fetch_remote_image("https://x.example.com/a.png", &http, &policy),
            RemoteImageResult::timeout()
        );
        let http = MockHttp::new(vec![Err(RemoteImageHttpError::Network(
            "连接被重置".to_string(),
        ))]);
        assert_eq!(
            fetch_remote_image("https://x.example.com/a.png", &http, &policy),
            RemoteImageResult::network_error("连接被重置")
        );
    }
}

#[cfg(test)]
mod real_http_tests {
    use super::*;

    /// 本地 mock HTTP 服务器（纯 std `TcpListener`，不引 dev 依赖、不连外网）。
    struct MockServer {
        base: String,
    }

    impl MockServer {
        fn start() -> Self {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind mock server");
            let addr = listener.local_addr().expect("mock server addr");
            let base = format!("http://{addr}");
            let base_for_thread = base.clone();
            std::thread::spawn(move || {
                for stream in listener.incoming().flatten() {
                    let base = base_for_thread.clone();
                    std::thread::spawn(move || handle_connection(stream, &base));
                }
            });
            Self { base }
        }
    }

    fn handle_connection(mut stream: std::net::TcpStream, base: &str) {
        use std::io::{Read, Write};
        let mut buffer = [0u8; 4096];
        let read = stream.read(&mut buffer).unwrap_or(0);
        let request = String::from_utf8_lossy(&buffer[..read]);
        let path = request.split_whitespace().nth(1).unwrap_or("/");
        let (status, content_type, location, body): (u16, &str, Option<String>, Vec<u8>) =
            match path {
                "/ok.png" => (200, "image/png", None, vec![1, 2, 3]),
                "/redirect" => (
                    302,
                    "text/plain",
                    Some(format!("{base}/ok.png")),
                    Vec::new(),
                ),
                "/html" => (200, "text/html", None, b"<html>".to_vec()),
                "/slow" => {
                    std::thread::sleep(std::time::Duration::from_millis(800));
                    (200, "image/png", None, vec![7])
                }
                _ => (404, "text/plain", None, Vec::new()),
            };
        let mut head = format!(
            "HTTP/1.1 {status} MOCK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n",
            body.len()
        );
        if let Some(location) = location {
            head.push_str(&format!("Location: {location}\r\n"));
        }
        head.push_str("\r\n");
        let _ = stream.write_all(head.as_bytes());
        let _ = stream.write_all(&body);
        let _ = stream.flush();
    }

    #[test]
    fn reqwest_client_follows_manual_redirects_and_respects_guards() {
        let server = MockServer::start();
        let http = ReqwestRemoteImageHttp::new().expect("构造 reqwest 客户端");
        let policy = RemoteImagePolicy::default();
        let allow_all = |_url: &str| RemoteImageJudgement::allow();

        // 200：MIME + 字节
        let result = fetch_remote_image_with_judge(
            &format!("{}/ok.png", server.base),
            &http,
            &policy,
            &allow_all,
        );
        assert_eq!(
            result,
            RemoteImageResult::success(200, "image/png", vec![1, 2, 3])
        );

        // 302 → 编排层逐跳跟随（客户端本身不自动跟）
        let result = fetch_remote_image_with_judge(
            &format!("{}/redirect", server.base),
            &http,
            &policy,
            &allow_all,
        );
        assert_eq!(
            result,
            RemoteImageResult::success(200, "image/png", vec![1, 2, 3])
        );
        // 直接测客户端：3xx 原样返回 status + location（不自动跟随）
        let response = http
            .get(&format!("{}/redirect", server.base), 5_000)
            .expect("redirect response");
        assert_eq!(response.status, 302);
        assert!(
            response
                .location
                .as_deref()
                .is_some_and(|location| location.ends_with("/ok.png")),
            "{:?}",
            response.location
        );
        assert_eq!(response.content_type.as_deref(), Some("text/plain"));

        // 404 → http-status（保留状态码）
        let result = fetch_remote_image_with_judge(
            &format!("{}/missing", server.base),
            &http,
            &policy,
            &allow_all,
        );
        assert_eq!(result, RemoteImageResult::http_status(404));

        // MIME 非 image/* → mime
        let result = fetch_remote_image_with_judge(
            &format!("{}/html", server.base),
            &http,
            &policy,
            &allow_all,
        );
        assert_eq!(result, RemoteImageResult::mime_rejected(200));

        // 体积上限（小策略 2 字节 vs 3 字节 body）→ too-large
        let small = RemoteImagePolicy {
            max_bytes: 2,
            ..Default::default()
        };
        let result = fetch_remote_image_with_judge(
            &format!("{}/ok.png", server.base),
            &http,
            &small,
            &allow_all,
        );
        assert_eq!(result, RemoteImageResult::too_large(200));

        // 真实守卫：loopback 在发请求前被拒（不触网）
        let result = fetch_remote_image(&format!("{}/ok.png", server.base), &http, &policy);
        assert_eq!(
            result,
            RemoteImageResult::denied(RemoteImageRejectReason::Loopback)
        );

        // 超时：150ms 预算 vs /slow 800ms → timeout
        let short = RemoteImagePolicy {
            timeout_ms: 150,
            ..Default::default()
        };
        let result = fetch_remote_image_with_judge(
            &format!("{}/slow", server.base),
            &http,
            &short,
            &allow_all,
        );
        assert_eq!(result, RemoteImageResult::timeout());
    }
}
