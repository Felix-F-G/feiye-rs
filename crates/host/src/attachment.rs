//! 附件落盘规则与写盘（R4-1b；对齐旧 `packages/host/src/attachment-policy.ts` +
//! `apps/desktop/src/main/attachments.ts`）。
//!
//! 旧仓规则（M1-82／M1-83／M1-84，Chief 定稿）：
//! - 附件目录：文档同目录 `assets/`；未保存文档（`docPath` 为 `null`/空/非 Windows 绝对路径）**不落游离文件**；
//! - 图片命名：`image-YYYYMMDD-HHmmss-n.<ext>`（**本地时间**），`n` 从 1 起、存在性检查递增、绝不覆盖；
//! - 扩展名：按 MIME 落 png/jpeg/webp/gif，判不出一律 `.png`；拖拽腿从源文件名取，认不出即拒绝（不套兜底）；
//! - 非图片附件（M1-84）：保留原文件名，重名从 `-2` 起递增；链接 `[原名](assets/转义)`；
//! - 路径段转义：`% # ? ( ) [ ] < > " ' ` | \ ^ { }`、空白、控制字符按 URL 语义百分号编码，**中文原样**；
//! - 写盘：图片腿直接写；非图片附件腿「临时名写入 → 改名」原子落盘，不留半截文件；失败一律 `Failed` + 可直接展示的中文原因。
//!
//! 本模块是 host 侧**唯一**的附件写盘点（旧 main/attachments.ts 的 Rust 对应）。规则纯函数（`plan_*`/`escape_*`/
//! `attachment_*`）不碰 fs；写盘经 [`AttachmentFs`] 抽象（生产 [`RealAttachmentFs`]，单测注入假盘——
//! 规则只认 Windows 绝对路径，Linux Pod 上不能拿真路径跑，旧仓同样用依赖注入单测）。
//! 剪贴板读图（旧 `clipboardImageOf`）需平台 API：本批不做，app 命令返回错误面（票尾登记）。

use crate::asset_url::{base_name, dir_name, is_windows_absolute_path, join_windows};
use chrono::{Datelike, Local, TimeZone, Timelike};
use std::fs;
use std::io;
use std::sync::atomic::{AtomicU64, Ordering};

/// 附件目录名（文档同目录下，旧 `ATTACHMENT_DIR_NAME`）。
pub const ATTACHMENT_DIR_NAME: &str = "assets";
/// 兜底扩展名（旧 `DEFAULT_ATTACHMENT_EXTENSION`：「判不出类型一律 `.png`」）。
pub const DEFAULT_ATTACHMENT_EXTENSION: AttachmentExtension = AttachmentExtension::Png;
/// 序号试到多少为止（旧 `maxAttempts` 默认 1000；试满即放弃，不无限循环）。
pub const DEFAULT_MAX_ATTEMPTS: usize = 1000;

/// 图片附件扩展名（旧 `AttachmentExtension`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AttachmentExtension {
    Png,
    Jpg,
    Webp,
    Gif,
}

impl AttachmentExtension {
    /// 旧字面量 `'png'` / `'jpg'` / `'webp'` / `'gif'`。
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpg => "jpg",
            Self::Webp => "webp",
            Self::Gif => "gif",
        }
    }
}

/// 拖入文件分流类别（旧 `'image' | 'attachment'`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AttachmentKind {
    Image,
    Attachment,
}

/// 剪贴板/字节腿写盘入参（旧 `AttachmentWriteInput` 的 host 侧镜像；app 层从 `fye_ipc` 映射）。
#[derive(Debug, Clone, PartialEq)]
pub struct AttachmentWriteRequest {
    /// 目标文档绝对路径；`None` = 未保存文档 → `Unsaved`，一字节不写。
    pub doc_path: Option<String>,
    /// 图片字节（剪贴板位图：PNG/JPEG/WebP/GIF 之一，或非图片附件的原始字节）。
    pub bytes: Vec<u8>,
    /// 剪贴板 MIME；判不出传 `None` → 落 `.png`。
    pub mime: Option<String>,
    /// 显式扩展名（拖拽腿）；不传/`None` 仍按 MIME。
    pub extension: Option<AttachmentExtension>,
    /// 非图片附件：原始文件名（保留原名，重名递增不覆盖）。
    pub file_name: Option<String>,
    /// 文件名时间戳用的钟点（epoch ms）；缺省取当前时刻。
    pub now_ms: Option<f64>,
}

/// 拖拽落盘入参（旧 `AttachmentImportInput` 的 host 侧镜像）。
#[derive(Debug, Clone, PartialEq)]
pub struct AttachmentImportRequest {
    /// 目标文档绝对路径；`None` = 未保存文档 → `Unsaved`。
    pub doc_path: Option<String>,
    /// 拖入文件的真实绝对路径。
    pub source_path: String,
    /// 分流类别；缺省 `image`。
    pub kind: Option<AttachmentKind>,
    /// 文件名时间戳用的钟点（epoch ms）。
    pub now_ms: Option<f64>,
}

/// 附件写盘结果（旧 `AttachmentWriteResult` 三态；app 层映射到 `fye_ipc` 同名联合）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AttachmentOutcome {
    /// 已写盘。`path` 是绝对路径；`src` 是插入 Markdown 的 POSIX 相对路径。
    Written {
        path: String,
        src: String,
        byte_length: u64,
    },
    /// 文档未保存 / 路径不是绝对路径：不写任何东西。
    Unsaved,
    /// 写失败：`reason` 必须能直接展示给用户。
    Failed { reason: String },
}

/// 一次落盘的目标三元组（旧 `AttachmentTarget`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AttachmentTarget {
    /// `D:\docs\assets` —— 目录绝对路径（Windows 反斜杠）。
    pub directory: String,
    /// `image-20261117-173012-1.png`（未转义真名）。
    pub file_name: String,
    /// `D:\docs\assets\image-20261117-173012-1.png` —— 写盘用。
    pub absolute_path: String,
    /// `assets/image-20261117-173012-1.png` —— 插入 Markdown 用（已按 URL 语义转义）。
    pub relative_src: String,
}

/// 附件写盘的 fs 抽象（旧 `AttachmentWriterDeps`/`AttachmentImporterDeps`）：生产用 [`RealAttachmentFs`]，
/// 单测注入内存假盘（规则只认 Windows 绝对路径，Linux Pod 上不碰真盘）。
pub trait AttachmentFs {
    /// 存在性检查（重名递增用）。
    fn exists(&self, absolute_path: &str) -> bool;
    /// 建目录（recursive）。
    fn create_dir_all(&self, directory: &str) -> io::Result<()>;
    /// 写字节。
    fn write_bytes(&self, absolute_path: &str, bytes: &[u8]) -> io::Result<()>;
    /// 临时名 → 最终名。
    fn rename(&self, from: &str, to: &str) -> io::Result<()>;
    /// 失败清理：删临时文件。
    fn remove_file(&self, absolute_path: &str) -> io::Result<()>;
    /// 复制源文件 → 附件目标（复制不移动）。
    fn copy_file(&self, source: &str, target: &str) -> io::Result<()>;
    /// 源文件字节数（空文件不复制）。
    fn file_len(&self, source: &str) -> io::Result<u64>;
}

/// 生产 fs 实现（真盘；Windows 目标平台）。
#[derive(Debug, Clone, Copy, Default)]
pub struct RealAttachmentFs;

impl AttachmentFs for RealAttachmentFs {
    fn exists(&self, absolute_path: &str) -> bool {
        std::path::Path::new(absolute_path).exists()
    }

    fn create_dir_all(&self, directory: &str) -> io::Result<()> {
        fs::create_dir_all(directory)
    }

    fn write_bytes(&self, absolute_path: &str, bytes: &[u8]) -> io::Result<()> {
        fs::write(absolute_path, bytes)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        fs::rename(from, to)
    }

    fn remove_file(&self, absolute_path: &str) -> io::Result<()> {
        fs::remove_file(absolute_path)
    }

    fn copy_file(&self, source: &str, target: &str) -> io::Result<()> {
        fs::copy(source, target).map(|_| ())
    }

    fn file_len(&self, source: &str) -> io::Result<u64> {
        Ok(fs::metadata(source)?.len())
    }
}

/// 剪贴板 MIME → 扩展名（旧 `attachmentExtensionFromMime`）：只认票面点名四类，其余一律 `.png`。
pub fn attachment_extension_from_mime(mime: Option<&str>) -> AttachmentExtension {
    let Some(mime) = mime else {
        return DEFAULT_ATTACHMENT_EXTENSION;
    };
    match mime.trim().to_ascii_lowercase().as_str() {
        "image/png" => AttachmentExtension::Png,
        "image/jpeg" | "image/jpg" => AttachmentExtension::Jpg,
        "image/webp" => AttachmentExtension::Webp,
        "image/gif" => AttachmentExtension::Gif,
        _ => DEFAULT_ATTACHMENT_EXTENSION,
    }
}

/// 文件名 → 扩展名（旧 `attachmentExtensionFromFileName`，M1-83 拖拽腿）。
///
/// **认不出返回 `None`**，不套兜底 `.png`——拖拽是「拿到的只是一个路径」，猜错扩展名等于把 `.exe`
/// 改名成 `.png` 复制进文档目录，必须由调用方拒绝。
pub fn attachment_extension_from_file_name(file_name: Option<&str>) -> Option<AttachmentExtension> {
    let trimmed = file_name?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let dot = trimmed.rfind('.')?;
    if dot == trimmed.len() - 1 {
        return None;
    }
    let suffix = trimmed[dot + 1..].to_ascii_lowercase();
    match suffix.as_str() {
        "png" => Some(AttachmentExtension::Png),
        "jpg" | "jpeg" => Some(AttachmentExtension::Jpg),
        "webp" => Some(AttachmentExtension::Webp),
        "gif" => Some(AttachmentExtension::Gif),
        _ => None,
    }
}

/// 这个名字是不是可拖入的图片附件（旧 `isAttachmentFileName`；与扩展名判定同源）。
pub fn is_attachment_file_name(file_name: Option<&str>) -> bool {
    attachment_extension_from_file_name(file_name).is_some()
}

fn pad2(value: u32) -> String {
    if value < 10 {
        format!("0{value}")
    } else {
        value.to_string()
    }
}

/// 时间戳段 `YYYYMMDD-HHmmss`，用**本地时间**（旧 `attachmentTimestamp`；文件名要和人对照，UTC 会差 8 小时）。
///
/// 非法时间（非有限 / 超出 Date 范围）返回 `None`：宁可失败，不要产出 `image-NaN...png` 这种脏名字。
pub fn attachment_timestamp(now_ms: f64) -> Option<String> {
    if !now_ms.is_finite() || now_ms.abs() > 8_640_000_000_000_000.0 {
        return None;
    }
    let date = Local.timestamp_millis_opt(now_ms.trunc() as i64).single()?;
    Some(format!(
        "{:04}{}{}-{}{}{}",
        date.year(),
        pad2(date.month()),
        pad2(date.day()),
        pad2(date.hour()),
        pad2(date.minute()),
        pad2(date.second()),
    ))
}

/// 文件名主体（不含扩展名与序号）：`image-YYYYMMDD-HHmmss`（旧 `attachmentBaseName`）。
pub fn attachment_base_name(now_ms: f64) -> Option<String> {
    Some(format!("image-{}", attachment_timestamp(now_ms)?))
}

/// 完整文件名：`image-YYYYMMDD-HHmmss-n.<ext>`（n 从 1 起；旧 `attachmentFileName`）。
pub fn attachment_file_name(
    now_ms: f64,
    extension: AttachmentExtension,
    index: u32,
) -> Option<String> {
    if index < 1 {
        return None;
    }
    Some(format!(
        "{}-{index}.{}",
        attachment_base_name(now_ms)?,
        extension.as_str()
    ))
}

/// 文档路径 → 附件目录绝对路径（Windows 反斜杠）；未保存文档／非绝对路径返回 `None`（旧 `attachmentDirectoryOf`）。
///
/// 未保存文档这里直接 `None` 是刻意的：票面硬要求「不落游离文件」，把它挡在规划阶段比让调用方记得检查更可靠。
pub fn attachment_directory_of(doc_path: Option<&str>) -> Option<String> {
    let trimmed = doc_path?.trim();
    if trimmed.is_empty() || !is_windows_absolute_path(trimmed) {
        return None;
    }
    Some(join_windows(&dir_name(trimmed), ATTACHMENT_DIR_NAME))
}

/// 相对路径口径（与读侧互逆，POSIX 斜杠）：`assets/image-….png`（旧 `attachmentRelativeSrc`）。
pub fn attachment_relative_src(file_name: &str) -> String {
    format!("{ATTACHMENT_DIR_NAME}/{file_name}")
}

/// 路径段里必须转义的字符（旧 `escapeAttachmentPathSegment`）：URL 里会改语义的
/// `% # ? ( ) [ ] < > " ' ` | \ ^ { }`、空白、控制字符；**中文不转义**。
pub fn escape_attachment_path_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for ch in segment.chars() {
        let code = ch as u32;
        let unsafe_char = code < 0x20
            || matches!(
                ch,
                '%' | '#'
                    | '?'
                    | '('
                    | ')'
                    | '['
                    | ']'
                    | '<'
                    | '>'
                    | '"'
                    | '\''
                    | '`'
                    | '|'
                    | '\\'
                    | '^'
                    | '{'
                    | '}'
            )
            || ch.is_whitespace()
            || ch == '\u{feff}';
        if unsafe_char {
            let mut buffer = [0u8; 4];
            for byte in ch.encode_utf8(&mut buffer).as_bytes() {
                out.push_str(&format!("%{byte:02X}"));
            }
        } else {
            out.push(ch);
        }
    }
    out
}

/// Markdown 链接文字里要转义的方括号（否则 `[a[b].txt]` 会把链接写坏；旧 `escapeLinkLabel`）。
fn escape_link_label(label: &str) -> String {
    let mut out = String::with_capacity(label.len());
    for ch in label.chars() {
        if ch == '[' || ch == ']' {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

/// 非图片附件的插入语法（旧 `attachmentLinkSyntax`）：`[原名](assets/原名转义)`。
///
/// 链接文字保留原名（用户要认得出是哪个文件），URL 只转义会改语义的字符；
/// 读侧 `resolve_local_asset_url` 与浏览器 `new URL` 都按百分号语义解析，两者互逆。
pub fn attachment_link_syntax(file_name: &str, src: Option<&str>) -> String {
    let target = match src {
        Some(src) if !src.is_empty() => src.to_string(),
        _ => attachment_relative_src(&escape_attachment_path_segment(file_name)),
    };
    format!("[{}]({target})", escape_link_label(file_name))
}

/// 规划一次图片附件落盘（旧 `planAttachment`）；未保存文档／非绝对路径返回 `None`。
///
/// `extension` 给出时优先于 `mime`（拖拽腿：认不出就拒绝，不传/`None` 仍按 MIME）。
/// `exists` 为存在性检查（同秒已有同名文件就递增序号，绝不覆盖）；试满 `max_attempts` 返回 `None`。
pub fn plan_attachment(
    doc_path: Option<&str>,
    mime: Option<&str>,
    extension: Option<AttachmentExtension>,
    now_ms: f64,
    exists: impl Fn(&str) -> bool,
    max_attempts: usize,
) -> Option<AttachmentTarget> {
    let directory = attachment_directory_of(doc_path)?;
    let extension = extension.unwrap_or_else(|| attachment_extension_from_mime(mime));
    for index in 1..=max_attempts {
        let file_name = attachment_file_name(now_ms, extension, index as u32)?;
        let absolute_path = join_windows(&directory, &file_name);
        if !exists(&absolute_path) {
            return Some(AttachmentTarget {
                relative_src: attachment_relative_src(&file_name),
                directory,
                file_name,
                absolute_path,
            });
        }
    }
    None
}

/// 文件名拆成「主名 + 扩展名（含点）」；无扩展名时扩展名为空串（旧 `splitAttachmentFileName`）。
fn split_attachment_file_name(file_name: &str) -> (&str, &str) {
    match file_name.rfind('.') {
        Some(dot) if dot > 0 && dot < file_name.len() - 1 => (&file_name[..dot], &file_name[dot..]),
        _ => (file_name, ""),
    }
}

/// 规划一次**非图片附件**落盘（旧 `planNamedAttachment`，M1-84）：保留原文件名，重名从 `-2` 起递增
/// （第一份占原名）；含路径分隔符/空白/`..` 返回 `None`。`relative_src` 已按 URL 语义转义。
pub fn plan_named_attachment(
    doc_path: Option<&str>,
    file_name: Option<&str>,
    exists: impl Fn(&str) -> bool,
    max_attempts: usize,
) -> Option<AttachmentTarget> {
    let directory = attachment_directory_of(doc_path)?;
    let raw = file_name.unwrap_or("").trim();
    if raw.is_empty() || raw == "." || raw == ".." {
        return None;
    }
    if raw.contains('/') || raw.contains('\\') {
        return None;
    }
    let (stem, extension) = split_attachment_file_name(raw);
    for index in 1..=max_attempts {
        let name = if index == 1 {
            format!("{stem}{extension}")
        } else {
            format!("{stem}-{index}{extension}")
        };
        let absolute_path = join_windows(&directory, &name);
        if !exists(&absolute_path) {
            return Some(AttachmentTarget {
                relative_src: attachment_relative_src(&escape_attachment_path_segment(&name)),
                directory,
                file_name: name,
                absolute_path,
            });
        }
    }
    None
}

fn describe_failure(error: &io::Error) -> String {
    let message = error.to_string();
    if message.trim().is_empty() {
        format!("{:?}", error.kind())
    } else {
        format!("{:?}：{message}", error.kind())
    }
}

fn current_epoch_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as f64)
        .unwrap_or(0.0)
}

/// 解析图片腿的时间戳；`None` → 当前时刻；非有限值 → `Failed`（旧 `new Date(NaN)` 的失败面）。
fn resolve_now_ms(now_ms: Option<f64>) -> Result<f64, AttachmentOutcome> {
    match now_ms {
        Some(value) if value.is_finite() => Ok(value),
        Some(_) => Err(AttachmentOutcome::Failed {
            reason: "附件时间戳非法".to_string(),
        }),
        None => Ok(current_epoch_ms()),
    }
}

static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);

fn temp_path(absolute_path: &str) -> String {
    format!(
        "{absolute_path}.part-{}-{}",
        std::process::id(),
        NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
    )
}

/// 写字节原子落盘：临时名写入 → 改名；失败清理临时文件（旧 `writeAtomically`，M1-84 硬要求 b）。
fn write_atomically(
    fs: &dyn AttachmentFs,
    absolute_path: &str,
    write_temp: impl Fn(&str) -> io::Result<()>,
) -> io::Result<()> {
    let temp = temp_path(absolute_path);
    let result = (|| -> io::Result<()> {
        write_temp(&temp)?;
        fs.rename(&temp, absolute_path)
    })();
    if result.is_err() {
        let _ = fs.remove_file(&temp);
    }
    result
}

/// 落盘一个**非图片附件**（旧 `writeNamedAttachment`）：保留原名、重名递增、临时名 → 改名原子落盘。
fn write_named_attachment(
    request: &AttachmentWriteRequest,
    file_name: &str,
    fs: &dyn AttachmentFs,
) -> AttachmentOutcome {
    let target = plan_named_attachment(
        request.doc_path.as_deref(),
        Some(file_name),
        |path| fs.exists(path),
        DEFAULT_MAX_ATTEMPTS,
    );
    let Some(target) = target else {
        if attachment_directory_of(request.doc_path.as_deref()).is_none() {
            return AttachmentOutcome::Unsaved;
        }
        if file_name.is_empty()
            || file_name == "."
            || file_name == ".."
            || file_name.contains(['/', '\\'])
        {
            return AttachmentOutcome::Failed {
                reason: format!("文件名不可用，没法落盘：{file_name}"),
            };
        }
        return AttachmentOutcome::Failed {
            reason: format!("同一目录里同名附件太多，没能找到可用文件名：{file_name}"),
        };
    };
    if let Err(error) = fs.create_dir_all(&target.directory) {
        return AttachmentOutcome::Failed {
            reason: format!(
                "附件目录建不出来「{}」：{}",
                target.directory,
                describe_failure(&error)
            ),
        };
    }
    let outcome = write_atomically(fs, &target.absolute_path, |temp| {
        fs.write_bytes(temp, &request.bytes)
    });
    if let Err(error) = outcome {
        return AttachmentOutcome::Failed {
            reason: format!(
                "附件没能写入「{}」：{}",
                target.absolute_path,
                describe_failure(&error)
            ),
        };
    }
    AttachmentOutcome::Written {
        path: target.absolute_path,
        src: target.relative_src,
        byte_length: request.bytes.len() as u64,
    }
}

/// 落盘一张图片/一个附件（旧 `writeAttachment`）：返回三态，渲染层按 `kind` 分流。
///
/// `file_name` 非空走非图片附件腿（保留原名）；否则走图片腿（`image-YYYYMMDD-HHmmss-n.<ext>`）。
pub fn write_attachment(request: &AttachmentWriteRequest) -> AttachmentOutcome {
    write_attachment_with(request, &RealAttachmentFs)
}

/// 可注入 fs 的写盘实现（单测用假盘）。
pub fn write_attachment_with(
    request: &AttachmentWriteRequest,
    fs: &dyn AttachmentFs,
) -> AttachmentOutcome {
    if request.bytes.is_empty() {
        // 空字节不落盘：写出一个 0 字节 png 只会变成图片裂图，比报错更难排查。
        return AttachmentOutcome::Failed {
            reason: "图片是空的，没有可写入的内容".to_string(),
        };
    }
    let file_name = request.file_name.as_deref().map(str::trim).unwrap_or("");
    if !file_name.is_empty() {
        // M1-84 非图片附件腿
        return write_named_attachment(request, file_name, fs);
    }
    let now_ms = match resolve_now_ms(request.now_ms) {
        Ok(value) => value,
        Err(outcome) => return outcome,
    };
    let target = plan_attachment(
        request.doc_path.as_deref(),
        request.mime.as_deref(),
        request.extension,
        now_ms,
        |path| fs.exists(path),
        DEFAULT_MAX_ATTEMPTS,
    );
    let Some(target) = target else {
        if attachment_directory_of(request.doc_path.as_deref()).is_none() {
            return AttachmentOutcome::Unsaved;
        }
        return AttachmentOutcome::Failed {
            reason: "同一秒内同名附件太多，没能找到可用文件名；请稍后重试".to_string(),
        };
    };
    if let Err(error) = fs.create_dir_all(&target.directory) {
        return AttachmentOutcome::Failed {
            reason: format!(
                "图片没能写入「{}」：{}",
                target.absolute_path,
                describe_failure(&error)
            ),
        };
    }
    if let Err(error) = fs.write_bytes(&target.absolute_path, &request.bytes) {
        return AttachmentOutcome::Failed {
            reason: format!(
                "图片没能写入「{}」：{}",
                target.absolute_path,
                describe_failure(&error)
            ),
        };
    }
    AttachmentOutcome::Written {
        path: target.absolute_path,
        src: target.relative_src,
        byte_length: request.bytes.len() as u64,
    }
}

/// 把拖入的本地图片文件复制成附件（旧 `importAttachmentFromPath`，M1-83）。
///
/// 与 `write_attachment` 共用同一份规划（`assets/` + 存在性递增）；差别：扩展名从**源文件名**取，
/// 认不出就 `Failed`；落盘是复制（源文件不移动、不删除）。
pub fn import_attachment(request: &AttachmentImportRequest) -> AttachmentOutcome {
    import_attachment_with(request, &RealAttachmentFs)
}

/// 可注入 fs 的导入实现（单测用假盘）。
pub fn import_attachment_with(
    request: &AttachmentImportRequest,
    fs: &dyn AttachmentFs,
) -> AttachmentOutcome {
    let source_path = request.source_path.trim();
    if source_path.is_empty() {
        return AttachmentOutcome::Failed {
            reason: "没有拿到拖入文件的路径，没能复制".to_string(),
        };
    }
    if !is_windows_absolute_path(source_path) {
        return AttachmentOutcome::Failed {
            reason: format!("拖入的文件路径不是绝对路径：{source_path}"),
        };
    }
    let file_name = base_name(source_path);
    let is_attachment = request.kind == Some(AttachmentKind::Attachment);

    let target = if is_attachment {
        let named = plan_named_attachment(
            request.doc_path.as_deref(),
            Some(&file_name),
            |path| fs.exists(path),
            DEFAULT_MAX_ATTEMPTS,
        );
        match named {
            Some(target) => target,
            None => {
                if attachment_directory_of(request.doc_path.as_deref()).is_none() {
                    return AttachmentOutcome::Unsaved;
                }
                if file_name.is_empty()
                    || file_name == "."
                    || file_name == ".."
                    || file_name.contains(['/', '\\'])
                {
                    return AttachmentOutcome::Failed {
                        reason: format!("文件名不可用，没法落盘：{file_name}"),
                    };
                }
                return AttachmentOutcome::Failed {
                    reason: format!("同一目录里同名附件太多，没能找到可用文件名：{file_name}"),
                };
            }
        }
    } else {
        let Some(extension) = attachment_extension_from_file_name(Some(&file_name)) else {
            return AttachmentOutcome::Failed {
                reason: format!(
                    "不支持的图片格式：{file_name}（只支持 png / jpg / jpeg / webp / gif）"
                ),
            };
        };
        let now_ms = match resolve_now_ms(request.now_ms) {
            Ok(value) => value,
            Err(outcome) => return outcome,
        };
        let image = plan_attachment(
            request.doc_path.as_deref(),
            None,
            Some(extension),
            now_ms,
            |path| fs.exists(path),
            DEFAULT_MAX_ATTEMPTS,
        );
        match image {
            Some(target) => target,
            None => {
                if attachment_directory_of(request.doc_path.as_deref()).is_none() {
                    return AttachmentOutcome::Unsaved;
                }
                return AttachmentOutcome::Failed {
                    reason: "同一秒内同名附件太多，没能找到可用文件名；请稍后重试".to_string(),
                };
            }
        }
    };

    // 源文件读不到是拖拽腿最常见的失败面（拖来之后被移动/删除），单独一档回值：
    // 若混进下面的失败分支，用户会看到「没能复制到目标路径」，指向的是落点而不是源。
    let byte_length = match fs.file_len(source_path) {
        Ok(length) => length,
        Err(error) => {
            return AttachmentOutcome::Failed {
                reason: format!(
                    "拖入的源文件读不到（可能已被移动或删除）：{source_path}（{}）",
                    describe_failure(&error)
                ),
            };
        }
    };
    if byte_length == 0 {
        // 空源文件不复制：落一个 0 字节附件只会变裂图，比报错更难排查。
        return AttachmentOutcome::Failed {
            reason: format!("拖入的文件是空的，没有可复制的内容：{file_name}"),
        };
    }

    if is_attachment {
        // 非图片附件腿：临时名复制 → 改名；中途失败删临时文件，用户看不到半截附件。
        if let Err(error) = fs.create_dir_all(&target.directory) {
            return AttachmentOutcome::Failed {
                reason: format!(
                    "附件目录建不出来「{}」：{}",
                    target.directory,
                    describe_failure(&error)
                ),
            };
        }
        let outcome = write_atomically(fs, &target.absolute_path, |temp| {
            fs.copy_file(source_path, temp)
        });
        if let Err(error) = outcome {
            return AttachmentOutcome::Failed {
                reason: format!(
                    "文件没能复制到「{}」：{}",
                    target.absolute_path,
                    describe_failure(&error)
                ),
            };
        }
        return AttachmentOutcome::Written {
            path: target.absolute_path,
            src: target.relative_src,
            byte_length,
        };
    }

    if let Err(error) = fs.create_dir_all(&target.directory) {
        return AttachmentOutcome::Failed {
            reason: format!(
                "图片没能复制到「{}」：{}",
                target.absolute_path,
                describe_failure(&error)
            ),
        };
    }
    if let Err(error) = fs.copy_file(source_path, &target.absolute_path) {
        return AttachmentOutcome::Failed {
            reason: format!(
                "图片没能复制到「{}」：{}",
                target.absolute_path,
                describe_failure(&error)
            ),
        };
    }
    AttachmentOutcome::Written {
        path: target.absolute_path,
        src: target.relative_src,
        byte_length,
    }
}

/// 剪贴板读图（旧 `clipboardImageOf` + `read-clipboard-image`）：平台剪贴板 API 尚未接线。
///
/// 旧 Electron 走 `clipboard.read()`（W3C ClipboardItem）→ `nativeImage` 解码 → `toPNG()`；
/// Tauri 侧读位图需 Windows（Win32 剪贴板 + DIB→PNG 编码）/macOS（NSPasteboard + NSImage→PNG）平台实现，
/// R4-1b 第一批不做，返回明确错误面（调用方 `App.tsx` 已对 rejection 静默降级为「没有图片」）。
/// 不返回 `Ok(None)` 冒充「剪贴板里没有图片」；平台腿接线后按实际返回。
pub fn read_clipboard_image() -> Result<Option<ClipboardImage>, String> {
    Err("host_attachment_read_clipboard_image：平台剪贴板读图尚未接线（Windows/macOS 平台腿待做，R4-1b 后续）".to_string())
}

/// 剪贴板里的一张图（旧 `ClipboardImage` 的 host 侧镜像：`{ bytes, mime }`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClipboardImage {
    pub bytes: Vec<u8>,
    pub mime: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::asset_url::resolve_local_asset_url;
    use chrono::Local;
    use std::cell::RefCell;
    use std::collections::HashMap;

    /// 2026-11-17 17:30:12 **本地时间** → epoch ms（测试不依赖 Pod 时区；与旧 `new Date(2026,10,17,17,30,12)` 同义）。
    fn local_ms(year: i32, month: u32, day: u32, hour: u32, minute: u32, second: u32) -> f64 {
        Local
            .with_ymd_and_hms(year, month, day, hour, minute, second)
            .single()
            .expect("本地时间")
            .timestamp_millis() as f64
    }

    #[test]
    fn extension_from_mime_matches_old_rules() {
        assert_eq!(
            attachment_extension_from_mime(Some("image/png")),
            AttachmentExtension::Png
        );
        assert_eq!(
            attachment_extension_from_mime(Some("image/jpeg")),
            AttachmentExtension::Jpg
        );
        assert_eq!(
            attachment_extension_from_mime(Some("image/webp")),
            AttachmentExtension::Webp
        );
        assert_eq!(
            attachment_extension_from_mime(Some("image/gif")),
            AttachmentExtension::Gif
        );
        assert_eq!(
            attachment_extension_from_mime(Some("  IMAGE/PNG ")),
            AttachmentExtension::Png
        );
        assert_eq!(
            attachment_extension_from_mime(Some("Image/Jpeg")),
            AttachmentExtension::Jpg
        );
        assert_eq!(
            attachment_extension_from_mime(Some("image/jpg")),
            AttachmentExtension::Jpg
        );
        for raw in [None, Some(""), Some("image/svg+xml"), Some("text/plain")] {
            assert_eq!(
                attachment_extension_from_mime(raw),
                AttachmentExtension::Png,
                "raw={raw:?}"
            );
        }
    }

    #[test]
    fn extension_from_file_name_is_strict() {
        assert_eq!(
            attachment_extension_from_file_name(Some("a.png")),
            Some(AttachmentExtension::Png)
        );
        assert_eq!(
            attachment_extension_from_file_name(Some("a.JPG")),
            Some(AttachmentExtension::Jpg)
        );
        assert_eq!(
            attachment_extension_from_file_name(Some("a.jpeg")),
            Some(AttachmentExtension::Jpg)
        );
        assert_eq!(
            attachment_extension_from_file_name(Some("  截图 2026.webp  ")),
            Some(AttachmentExtension::Webp)
        );
        assert_eq!(
            attachment_extension_from_file_name(Some("a.gif")),
            Some(AttachmentExtension::Gif)
        );
        // 取最后一段后缀：a.tar.png 是 png
        assert_eq!(
            attachment_extension_from_file_name(Some("a.tar.png")),
            Some(AttachmentExtension::Png)
        );
        // 认不出返回 None，绝不套兜底 png
        for bad in [
            Some("a.exe"),
            Some("a.svg"),
            Some("没有后缀"),
            Some("尾巴带点."),
            Some(""),
            None,
        ] {
            assert_eq!(
                attachment_extension_from_file_name(bad),
                None,
                "bad={bad:?}"
            );
        }
        assert!(is_attachment_file_name(Some("x.png")));
        assert!(!is_attachment_file_name(Some("x.exe")));
        assert!(!is_attachment_file_name(None));
    }

    #[test]
    fn timestamp_and_file_name_are_local_time() {
        let now = local_ms(2026, 11, 17, 17, 30, 12);
        assert_eq!(
            attachment_timestamp(now).as_deref(),
            Some("20261117-173012")
        );
        assert_eq!(
            attachment_base_name(now).as_deref(),
            Some("image-20261117-173012")
        );
        assert_eq!(
            attachment_file_name(now, AttachmentExtension::Png, 1).as_deref(),
            Some("image-20261117-173012-1.png")
        );
        assert_eq!(
            attachment_file_name(now, AttachmentExtension::Gif, 12).as_deref(),
            Some("image-20261117-173012-12.gif")
        );
        // 月日时分秒补零
        let now = local_ms(2026, 1, 2, 3, 4, 5);
        assert_eq!(
            attachment_timestamp(now).as_deref(),
            Some("20260102-030405")
        );
        // 非法时间戳与非法序号返回 None，不产出脏名字
        assert_eq!(attachment_timestamp(f64::NAN), None);
        assert_eq!(attachment_timestamp(f64::INFINITY), None);
        assert_eq!(attachment_timestamp(1e20), None);
        assert_eq!(attachment_file_name(now, AttachmentExtension::Png, 0), None);
        assert_eq!(attachment_timestamp(f64::NAN), None);
    }

    #[test]
    fn attachment_directory_and_relative_src() {
        assert_eq!(
            attachment_directory_of(Some("D:\\docs\\a.md")).as_deref(),
            Some("D:\\docs\\assets")
        );
        assert_eq!(
            attachment_directory_of(Some("C:\\a.md")).as_deref(),
            Some("C:\\assets")
        );
        // 未保存文档
        assert_eq!(attachment_directory_of(None), None);
        assert_eq!(attachment_directory_of(Some("")), None);
        // 非绝对路径
        assert_eq!(attachment_directory_of(Some("docs/a.md")), None);
        assert_eq!(attachment_directory_of(Some("a.md")), None);
        // 相对路径 POSIX 斜杠
        assert_eq!(
            attachment_relative_src("image-20261117-173012-1.png"),
            "assets/image-20261117-173012-1.png"
        );
        assert_eq!(ATTACHMENT_DIR_NAME, "assets");
        // 写侧产出的相对路径读侧必须接受（与 resolve_local_asset_url 互逆）
        let src = attachment_relative_src("image-20261117-173012-1.png");
        assert_eq!(
            resolve_local_asset_url(&src, Some("D:\\docs\\a.md")).as_deref(),
            Some("md-asset:///d:/docs/assets/image-20261117-173012-1.png")
        );
    }

    #[test]
    fn plan_attachment_increments_index_and_never_overwrites() {
        let now = local_ms(2026, 11, 17, 17, 30, 12);
        let plan = plan_attachment(
            Some("D:\\docs\\a.md"),
            Some("image/png"),
            None,
            now,
            |_| false,
            DEFAULT_MAX_ATTEMPTS,
        )
        .unwrap();
        assert_eq!(
            plan,
            AttachmentTarget {
                directory: "D:\\docs\\assets".into(),
                file_name: "image-20261117-173012-1.png".into(),
                absolute_path: "D:\\docs\\assets\\image-20261117-173012-1.png".into(),
                relative_src: "assets/image-20261117-173012-1.png".into(),
            }
        );
        // 同秒已占用就递增
        let taken = [
            "D:\\docs\\assets\\image-20261117-173012-1.png",
            "D:\\docs\\assets\\image-20261117-173012-2.png",
        ];
        let plan = plan_attachment(
            Some("D:\\docs\\a.md"),
            Some("image/png"),
            None,
            now,
            |path| taken.contains(&path),
            DEFAULT_MAX_ATTEMPTS,
        )
        .unwrap();
        assert_eq!(plan.file_name, "image-20261117-173012-3.png");
        assert_eq!(plan.relative_src, "assets/image-20261117-173012-3.png");
        // mime 判不出落 png
        let plan = plan_attachment(
            Some("D:\\docs\\a.md"),
            None,
            None,
            now,
            |_| false,
            DEFAULT_MAX_ATTEMPTS,
        )
        .unwrap();
        assert_eq!(plan.file_name, "image-20261117-173012-1.png");
        // 未保存文档不产生目标
        assert_eq!(
            plan_attachment(
                None,
                Some("image/png"),
                None,
                now,
                |_| false,
                DEFAULT_MAX_ATTEMPTS
            ),
            None
        );
        assert_eq!(
            plan_attachment(
                Some("docs/a.md"),
                Some("image/png"),
                None,
                now,
                |_| false,
                DEFAULT_MAX_ATTEMPTS
            ),
            None
        );
        // 序号试满即放弃
        assert_eq!(
            plan_attachment(
                Some("D:\\docs\\a.md"),
                Some("image/png"),
                None,
                now,
                |_| true,
                3
            ),
            None
        );
        // 显式扩展名优先于 mime；None 回落 mime
        let plan = plan_attachment(
            Some("D:\\docs\\a.md"),
            Some("image/png"),
            Some(AttachmentExtension::Jpg),
            now,
            |_| false,
            DEFAULT_MAX_ATTEMPTS,
        )
        .unwrap();
        assert_eq!(plan.file_name, "image-20261117-173012-1.jpg");
        let plan = plan_attachment(
            Some("D:\\docs\\a.md"),
            Some("image/gif"),
            None,
            now,
            |_| false,
            DEFAULT_MAX_ATTEMPTS,
        )
        .unwrap();
        assert_eq!(plan.file_name, "image-20261117-173012-1.gif");
    }

    #[test]
    fn named_attachment_keeps_name_and_escapes_link() {
        let no_exists = |_: &str| false;
        let target = plan_named_attachment(
            Some("D:\\docs\\a.md"),
            Some("说明 文档.txt"),
            no_exists,
            DEFAULT_MAX_ATTEMPTS,
        )
        .unwrap();
        assert_eq!(
            target,
            AttachmentTarget {
                directory: "D:\\docs\\assets".into(),
                file_name: "说明 文档.txt".into(),
                absolute_path: "D:\\docs\\assets\\说明 文档.txt".into(),
                relative_src: "assets/说明%20文档.txt".into(),
            }
        );
        // 重名递增：第一份占原名，第二份 -2；已占到的名字跳到下一个
        let taken = ["D:\\docs\\assets\\说明.txt", "D:\\docs\\assets\\说明-2.txt"];
        let target = plan_named_attachment(
            Some("D:\\docs\\a.md"),
            Some("说明.txt"),
            |path| taken.contains(&path),
            DEFAULT_MAX_ATTEMPTS,
        )
        .unwrap();
        assert_eq!(target.file_name, "说明-3.txt");
        assert_eq!(target.relative_src, "assets/说明-3.txt");
        // 无扩展名也保留原名，重名序号加在末尾
        let target = plan_named_attachment(
            Some("D:\\docs\\a.md"),
            Some("LICENSE"),
            |path| path == "D:\\docs\\assets\\LICENSE",
            DEFAULT_MAX_ATTEMPTS,
        )
        .unwrap();
        assert_eq!(target.file_name, "LICENSE-2");
        assert_eq!(target.absolute_path, "D:\\docs\\assets\\LICENSE-2");
        // 未保存文档 / 非绝对路径 → None
        assert_eq!(
            plan_named_attachment(None, Some("a.txt"), no_exists, DEFAULT_MAX_ATTEMPTS),
            None
        );
        assert_eq!(
            plan_named_attachment(
                Some("relative/a.md"),
                Some("a.txt"),
                no_exists,
                DEFAULT_MAX_ATTEMPTS
            ),
            None
        );
        // 空文件名/null/.. /路径分隔符 → None
        for bad in [
            Some("   "),
            Some(".."),
            Some("a/b.txt"),
            Some("a\\b.txt"),
            None,
        ] {
            assert_eq!(
                plan_named_attachment(Some("D:\\docs\\a.md"), bad, no_exists, DEFAULT_MAX_ATTEMPTS),
                None,
                "bad={bad:?}"
            );
        }
    }

    #[test]
    fn link_syntax_escapes_url_and_label() {
        assert_eq!(
            attachment_link_syntax("说明 文档.txt", None),
            "[说明 文档.txt](assets/说明%20文档.txt)"
        );
        assert_eq!(
            attachment_link_syntax("a#b?c.txt", None),
            "[a#b?c.txt](assets/a%23b%3Fc.txt)"
        );
        assert_eq!(
            attachment_link_syntax("带括号(1).txt", None),
            "[带括号(1).txt](assets/带括号%281%29.txt)"
        );
        // 链接文字里的方括号转义
        assert_eq!(
            attachment_link_syntax("a[b].txt", None),
            "[a\\[b\\].txt](assets/a%5Bb%5D.txt)"
        );
        // src 由调用方传实际落盘相对路径（重名时 notes-2.txt 与原名不同）
        assert_eq!(
            attachment_link_syntax("notes.txt", Some("assets/notes-2.txt")),
            "[notes.txt](assets/notes-2.txt)"
        );
        // 链接目标与读侧互逆
        let link = attachment_link_syntax("说明 文档.txt", None);
        let target = link
            .trim_start_matches('[')
            .split_once("](")
            .map(|(_, rest)| rest.trim_end_matches(')'))
            .unwrap();
        assert_eq!(
            resolve_local_asset_url(target, Some("D:\\docs\\a.md")).as_deref(),
            Some("md-asset:///d:/docs/assets/%E8%AF%B4%E6%98%8E%20%E6%96%87%E6%A1%A3.txt")
        );
    }

    /// 内存假盘：路径是 Windows 绝对路径，但完全不碰真盘（Linux Pod 可跑）。
    #[derive(Default)]
    struct FakeFs {
        files: RefCell<HashMap<String, Vec<u8>>>,
        dirs: RefCell<std::collections::HashSet<String>>,
        fail_create_dir: RefCell<Option<String>>,
        fail_write: RefCell<Option<String>>,
    }

    impl FakeFs {
        fn with_file(path: &str, bytes: &[u8]) -> Self {
            let fs = Self::default();
            fs.files
                .borrow_mut()
                .insert(path.to_string(), bytes.to_vec());
            fs
        }
    }

    impl AttachmentFs for FakeFs {
        fn exists(&self, absolute_path: &str) -> bool {
            self.files.borrow().contains_key(absolute_path)
        }

        fn create_dir_all(&self, directory: &str) -> io::Result<()> {
            if let Some(fail) = self.fail_create_dir.borrow().as_deref() {
                if fail == directory {
                    return Err(io::Error::new(io::ErrorKind::PermissionDenied, "只读目录"));
                }
            }
            self.dirs.borrow_mut().insert(directory.to_string());
            Ok(())
        }

        fn write_bytes(&self, absolute_path: &str, bytes: &[u8]) -> io::Result<()> {
            if let Some(fail) = self.fail_write.borrow().as_deref() {
                if fail == absolute_path || absolute_path.starts_with(fail) {
                    return Err(io::Error::other("磁盘满"));
                }
            }
            self.files
                .borrow_mut()
                .insert(absolute_path.to_string(), bytes.to_vec());
            Ok(())
        }

        fn rename(&self, from: &str, to: &str) -> io::Result<()> {
            let Some(bytes) = self.files.borrow_mut().remove(from) else {
                return Err(io::Error::new(io::ErrorKind::NotFound, "临时文件不存在"));
            };
            self.files.borrow_mut().insert(to.to_string(), bytes);
            Ok(())
        }

        fn remove_file(&self, absolute_path: &str) -> io::Result<()> {
            self.files.borrow_mut().remove(absolute_path);
            Ok(())
        }

        fn copy_file(&self, source: &str, target: &str) -> io::Result<()> {
            let Some(bytes) = self.files.borrow().get(source).cloned() else {
                return Err(io::Error::new(io::ErrorKind::NotFound, "源文件不存在"));
            };
            self.files.borrow_mut().insert(target.to_string(), bytes);
            Ok(())
        }

        fn file_len(&self, source: &str) -> io::Result<u64> {
            self.files
                .borrow()
                .get(source)
                .map(|bytes| bytes.len() as u64)
                .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "源文件不存在"))
        }
    }

    fn write_request(bytes: &[u8], file_name: Option<&str>) -> AttachmentWriteRequest {
        AttachmentWriteRequest {
            doc_path: Some("D:\\docs\\a.md".into()),
            bytes: bytes.to_vec(),
            mime: Some("image/png".into()),
            extension: None,
            file_name: file_name.map(str::to_string),
            now_ms: Some(local_ms(2026, 11, 17, 17, 30, 12)),
        }
    }

    #[test]
    fn write_attachment_bytes_roundtrip_and_never_overwrites() {
        let fs = FakeFs::default();
        let outcome = write_attachment_with(&write_request(&[1, 2, 3, 4], None), &fs);
        assert_eq!(
            outcome,
            AttachmentOutcome::Written {
                path: "D:\\docs\\assets\\image-20261117-173012-1.png".into(),
                src: "assets/image-20261117-173012-1.png".into(),
                byte_length: 4,
            }
        );
        assert!(fs.dirs.borrow().contains("D:\\docs\\assets"));
        assert_eq!(
            fs.files
                .borrow()
                .get("D:\\docs\\assets\\image-20261117-173012-1.png")
                .cloned(),
            Some(vec![1, 2, 3, 4])
        );
        // 同秒第二次：递增到 -2，不覆盖第一张
        let outcome = write_attachment_with(&write_request(&[9, 9], None), &fs);
        assert_eq!(
            outcome,
            AttachmentOutcome::Written {
                path: "D:\\docs\\assets\\image-20261117-173012-2.png".into(),
                src: "assets/image-20261117-173012-2.png".into(),
                byte_length: 2,
            }
        );
        assert_eq!(
            fs.files
                .borrow()
                .get("D:\\docs\\assets\\image-20261117-173012-1.png")
                .cloned(),
            Some(vec![1, 2, 3, 4])
        );
        // 空字节 → Failed，不写盘
        let outcome = write_attachment_with(&write_request(&[], None), &fs);
        assert!(
            matches!(outcome, AttachmentOutcome::Failed { reason } if reason == "图片是空的，没有可写入的内容")
        );
        // 未保存文档 / 相对路径 → Unsaved，一字节不写
        for doc_path in [None, Some("docs/a.md")] {
            let mut request = write_request(&[1], None);
            request.doc_path = doc_path.map(str::to_string);
            assert_eq!(
                write_attachment_with(&request, &fs),
                AttachmentOutcome::Unsaved
            );
        }
    }

    #[test]
    fn write_named_attachment_keeps_name_and_uses_atomic_temp_rename() {
        let fs = FakeFs::default();
        let request = write_request(&[7, 8], Some("说明 文档.txt"));
        let outcome = write_attachment_with(&request, &fs);
        assert_eq!(
            outcome,
            AttachmentOutcome::Written {
                path: "D:\\docs\\assets\\说明 文档.txt".into(),
                src: "assets/说明%20文档.txt".into(),
                byte_length: 2,
            }
        );
        // 临时名已 rename 掉，不留半截文件
        assert!(
            fs.files
                .borrow()
                .keys()
                .all(|path| !path.contains(".part-")),
            "不应残留临时文件"
        );
        // 第二份重名 → -2
        let outcome = write_attachment_with(&request, &fs);
        assert_eq!(
            outcome,
            AttachmentOutcome::Written {
                path: "D:\\docs\\assets\\说明 文档-2.txt".into(),
                src: "assets/说明%20文档-2.txt".into(),
                byte_length: 2,
            }
        );
        // 写失败：清理临时文件 + Failed 带目标路径
        let fs = FakeFs::default();
        fs.fail_write
            .borrow_mut()
            .replace("D:\\docs\\assets\\image-20261117-173012-1.png".into());
        let outcome = write_attachment_with(&write_request(&[1], None), &fs);
        assert!(
            matches!(outcome, AttachmentOutcome::Failed { ref reason } if reason.starts_with("图片没能写入「D:\\docs\\assets\\image-20261117-173012-1.png」：Other：磁盘满")),
            "{outcome:?}"
        );
        // 目录建不出来
        let fs = FakeFs::default();
        fs.fail_create_dir
            .borrow_mut()
            .replace("D:\\docs\\assets".into());
        let outcome = write_attachment_with(&write_request(&[1], None), &fs);
        assert!(
            matches!(outcome, AttachmentOutcome::Failed { ref reason } if reason.starts_with("图片没能写入「D:\\docs\\assets\\image-20261117-173012-1.png」：PermissionDenied：只读目录")),
            "{outcome:?}"
        );
    }

    #[test]
    fn import_image_and_attachment_from_path() {
        // 图片：源文件名认得出 → 复制成 image-时间戳-n.png，源文件留在原地
        let fs = FakeFs::with_file("D:\\src\\截图 1.PNG", &[1, 2, 3]);
        let request = AttachmentImportRequest {
            doc_path: Some("D:\\docs\\a.md".into()),
            source_path: "D:\\src\\截图 1.PNG".into(),
            kind: None,
            now_ms: Some(local_ms(2026, 11, 17, 17, 30, 12)),
        };
        let outcome = import_attachment_with(&request, &fs);
        assert_eq!(
            outcome,
            AttachmentOutcome::Written {
                path: "D:\\docs\\assets\\image-20261117-173012-1.png".into(),
                src: "assets/image-20261117-173012-1.png".into(),
                byte_length: 3,
            }
        );
        assert!(fs.exists("D:\\src\\截图 1.PNG"), "源文件留在原地");
        assert_eq!(
            fs.files
                .borrow()
                .get("D:\\docs\\assets\\image-20261117-173012-1.png")
                .cloned(),
            Some(vec![1, 2, 3])
        );

        // 非图片附件：保留原名、重名 -2、临时名复制 → 改名
        let fs = FakeFs::with_file("D:\\src\\说明.txt", &[5, 6]);
        let request = AttachmentImportRequest {
            doc_path: Some("D:\\docs\\a.md".into()),
            source_path: "D:\\src\\说明.txt".into(),
            kind: Some(AttachmentKind::Attachment),
            now_ms: None,
        };
        let outcome = import_attachment_with(&request, &fs);
        assert_eq!(
            outcome,
            AttachmentOutcome::Written {
                path: "D:\\docs\\assets\\说明.txt".into(),
                src: "assets/说明.txt".into(),
                byte_length: 2,
            }
        );
        let outcome = import_attachment_with(&request, &fs);
        assert_eq!(
            outcome,
            AttachmentOutcome::Written {
                path: "D:\\docs\\assets\\说明-2.txt".into(),
                src: "assets/说明-2.txt".into(),
                byte_length: 2,
            }
        );
        assert!(
            fs.files
                .borrow()
                .keys()
                .all(|path| !path.contains(".part-")),
            "不应残留临时文件"
        );

        // 源文件读不到 / 空源文件
        let fs = FakeFs::default();
        let outcome = import_attachment_with(&request, &fs);
        assert!(
            matches!(outcome, AttachmentOutcome::Failed { ref reason } if reason.starts_with("拖入的源文件读不到（可能已被移动或删除）：D:\\src\\说明.txt（NotFound：源文件不存在）")),
            "{outcome:?}"
        );
        let fs = FakeFs::with_file("D:\\src\\空.txt", &[]);
        let empty_request = AttachmentImportRequest {
            doc_path: Some("D:\\docs\\a.md".into()),
            source_path: "D:\\src\\空.txt".into(),
            kind: Some(AttachmentKind::Attachment),
            now_ms: None,
        };
        let outcome = import_attachment_with(&empty_request, &fs);
        assert!(
            matches!(outcome, AttachmentOutcome::Failed { ref reason } if reason == "拖入的文件是空的，没有可复制的内容：空.txt"),
            "{outcome:?}"
        );
        // 图片源扩展名认不出 → Failed（不套兜底 png）
        let fs = FakeFs::with_file("D:\\src\\a.exe", &[1]);
        let request = AttachmentImportRequest {
            doc_path: Some("D:\\docs\\a.md".into()),
            source_path: "D:\\src\\a.exe".into(),
            kind: None,
            now_ms: None,
        };
        let outcome = import_attachment_with(&request, &fs);
        assert!(
            matches!(outcome, AttachmentOutcome::Failed { ref reason } if reason == "不支持的图片格式：a.exe（只支持 png / jpg / jpeg / webp / gif）"),
            "{outcome:?}"
        );
        // 未保存文档 → Unsaved
        let fs = FakeFs::with_file("D:\\src\\说明.txt", &[5]);
        let request = AttachmentImportRequest {
            doc_path: None,
            source_path: "D:\\src\\说明.txt".into(),
            kind: Some(AttachmentKind::Attachment),
            now_ms: None,
        };
        assert_eq!(
            import_attachment_with(&request, &fs),
            AttachmentOutcome::Unsaved
        );
        // 源路径不是绝对路径 → Failed
        let request = AttachmentImportRequest {
            doc_path: Some("D:\\docs\\a.md".into()),
            source_path: "relative\\a.png".into(),
            kind: None,
            now_ms: None,
        };
        let outcome = import_attachment_with(&request, &fs);
        assert!(
            matches!(outcome, AttachmentOutcome::Failed { ref reason } if reason == "拖入的文件路径不是绝对路径：relative\\a.png"),
            "{outcome:?}"
        );
        // 空源路径
        let request = AttachmentImportRequest {
            doc_path: Some("D:\\docs\\a.md".into()),
            source_path: "   ".into(),
            kind: None,
            now_ms: None,
        };
        let outcome = import_attachment_with(&request, &fs);
        assert!(
            matches!(outcome, AttachmentOutcome::Failed { ref reason } if reason == "没有拿到拖入文件的路径，没能复制")
        );
    }

    #[test]
    fn clipboard_image_is_explicitly_unsupported() {
        // 平台剪贴板读图尚未接线：返回明确错误面，不返回 Ok(None) 冒充「剪贴板里没有图片」。
        let error = read_clipboard_image().unwrap_err();
        assert!(error.contains("尚未接线"), "{error}");
    }
}
