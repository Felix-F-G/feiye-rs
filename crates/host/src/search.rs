//! 跨文件行级搜索引擎（R4-2b；对齐旧 `packages/host/src/search-engine.ts` 的 `scanTexts` +
//! `search-node.ts` 读盘层 + `packages/markdown-core/src/search.ts` 的 `compileMatcher` 语义）。
//!
//! P1 裁定 **A-2 保旧**（`docs/status/r4-2-search-targets.md` §5）：Tauri 跨文件搜索保持旧
//! 1.12.2 的**行级原文**匹配（不解析、不消费 `collect_search_targets`、不读 `fye-md-core`）。
//!
//! 旧仓口径（冻结，逐条对齐 `search-engine.test.ts`）：
//! - 查询校验顺序：含 `\n`/`\r` → `invalid-query{newline}`（不读文件）；`trim()==''` → `invalid-query{empty}`；
//!   非法正则 → `done{0,0,false}` 不读文件（旧 `compileMatcher` 返回 null 的无命中口径）。
//! - 按行匹配：行号 1 基、`from`/`to` 行内偏移（**UTF-16 码元**，与 JS 字符串索引同口径）；
//!   `preview` 原文行截窗（`SEARCH_MAX_PREVIEW_CHARS=500`、上下文 100）；`from`/`to` 是行内**绝对**
//!   偏移（截窗不改写），`previewFrom`/`previewTo` 是窗内偏移；行尾 `\r` 剥（CRLF）；跨行不匹配。
//! - `word` 边界按旧 `WORD_CHAR = A-Za-z0-9_`（ASCII 词字符）；`caseSensitive` 缺省不敏感；
//!   `regex` 透传。
//! - 文件跳过（引擎单源）：`size` 已知 > `SEARCH_MAX_FILE_CHARS` 短路不读；无 size 读后按
//!   `text.length`（UTF-16）兜底；前 `SEARCH_BINARY_SNIFF_CHARS=8000` 个 UTF-16 码元含 U+0000 跳过；
//!   `read` 失败跳过；跳过的文件也计 `scanned`。
//! - 上限：`SEARCH_MAX_HITS=1000`（触发 `truncated=true` 即停扫）；`SEARCH_MAX_MATCH_FILES=200`
//!   （达到即 `truncated=true`）；批次 `SEARCH_BATCH_SIZE=50`（文件边界也 flush，一批不跨文件）；
//!   进度 `SEARCH_PROGRESS_EVERY=500`（每 500 文件一报）。
//! - 取消：每个文件开扫前问 `should_continue`，false → `cancelled{scanned}` 终态（**不 flush、不发 done**）。
//! - 排序：组序 = 文件表扫描序；组内命中按行升序、同行按命中先后。
//! - 终态（`invalid-query`/`cancelled`/`done`）之后不再 emit 任何事件。
//!
//! 读盘层（旧 `search-node.ts`）：`collect_search_files` 只做遍历 + `stat` + 惰性读，**不做跳过判定**
//! （跳过判定单源在引擎）；`IGNORED_DIRECTORIES` + `isMarkdownFile`（`.md`/`.markdown`）+ 符号链接跳过 +
//! 深度上限 12；不排序（`readdir` 给什么序就是什么序）；读不了的目录/`stat` 失败跳过、不带 size。
//!
//! **已知差异（不假装等价；Rust `regex` 非 JS RegExp）**：
//! - JS 正则的 lookahead/lookbehind/反向引用在 Rust `regex` 里是非法正则 → 本引擎按 `done{0,0,false}`
//!   （旧引擎会正常匹配）；反向：Rust 接受而 JS 拒绝的语法（如 `(?P<n>…)`）在本引擎会匹配、旧引擎
//!   判非法 → 0 命中。
//! - `\d`/`\w`/`\s` 在 Rust `regex` 默认 Unicode 语义（JS 的 `\d`/`\w` 为 ASCII；`\s` 两边集合略有差异）；
//!   大小写不敏感 `(?i)` 的 Unicode 折叠也与 JS `i` 不完全一致。
//! - 零宽匹配按字符边界推进（JS 是 `lastIndex += 1` 一个 UTF-16 码元，星外字符处可能不同）；
//!   命中不跨行、`^`/`$` 按行生效与旧一致。
//! - preview 截窗按 UTF-16 码元计算；若窗口边界落在代理对中间，Rust 侧回退到字符边界（JS 会切出
//!   孤立代理项），仅影响星外字符长行的展示串，`from`/`to` 绝对偏移不变。
//!
//! 旧 `search_text`/`search_file`（M0 最小 API）保留兼容；`scan_texts`/`scan_workspace` 是
//! `host_search_start` 使用的完整引擎入口。

use crate::error::HostError;
use regex::Regex;
use std::path::Path;

/// 结果硬指标：命中条数上限（旧 `SEARCH_MAX_HITS`）。
pub const SEARCH_MAX_HITS: usize = 1000;
/// 结果硬指标：命中文件数上限（旧 `SEARCH_MAX_MATCH_FILES`）。
pub const SEARCH_MAX_MATCH_FILES: usize = 200;
/// 进度上报间隔：每 N 个文件一报（旧 `SEARCH_PROGRESS_EVERY`）。
pub const SEARCH_PROGRESS_EVERY: u64 = 500;
/// 批次聚合大小：缓冲到 N 条即 flush（文件边界也会 flush，一批不跨文件；旧 `SEARCH_BATCH_SIZE`）。
pub const SEARCH_BATCH_SIZE: usize = 50;
/// 二进制嗅探窗：前 8K 字符含 U+0000 即按二进制跳过（旧 `SEARCH_BINARY_SNIFF_CHARS`）。
pub const SEARCH_BINARY_SNIFF_CHARS: usize = 8000;
/// 超尺寸阈值：单文件字符数上限（旧 `SEARCH_MAX_FILE_CHARS`；按 UTF-16 码元/字节双轨见头注）。
pub const SEARCH_MAX_FILE_CHARS: usize = 10_000_000;
/// 命中行 preview 截窗上限（旧 `SEARCH_MAX_PREVIEW_CHARS`）。
pub const SEARCH_MAX_PREVIEW_CHARS: usize = 500;
/// 截窗时命中前保留的上下文字符数（旧 `SEARCH_PREVIEW_CONTEXT`）。
pub const SEARCH_PREVIEW_CONTEXT: usize = 100;
/// 搜索遍历深度上限（旧 `search-node.ts` `MAX_SEARCH_DEPTH`；与 workspace 扫描默认一致）。
pub const MAX_SEARCH_DEPTH: usize = 12;
/// 搜索忽略的目录名（旧 `workspace-scan.ts` `IGNORED_DIRECTORIES`，小写比较）。
pub const IGNORED_DIRECTORIES: &[&str] = &[
    "node_modules",
    ".git",
    "dist",
    "out",
    "build",
    "coverage",
    ".next",
    ".nuxt",
    ".cache",
    ".turbo",
    ".pnpm-store",
    "release",
    "target",
    ".idea",
    ".vscode",
];

/// 搜索查询与选项（旧 `SearchRunOptions` / `FindOptions` 的宿主侧形状；`search_text` 用）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchQuery {
    pub text: String,
    /// 缺省 `false`（不区分大小写）。
    pub case_sensitive: bool,
    /// 整词匹配（旧 `word`）。
    pub word: bool,
    /// 按正则解释查询（旧 `regex`）。
    pub regex: bool,
}

impl SearchQuery {
    /// 字面量查询（缺省不区分大小写、非整词）。
    pub fn new(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            case_sensitive: false,
            word: false,
            regex: false,
        }
    }

    /// 大小写敏感。
    pub fn case_sensitive(mut self, value: bool) -> Self {
        self.case_sensitive = value;
        self
    }

    /// 整词匹配。
    pub fn word(mut self, value: bool) -> Self {
        self.word = value;
        self
    }

    /// 正则匹配。
    pub fn regex(mut self, value: bool) -> Self {
        self.regex = value;
        self
    }
}

/// 一条命中（旧 `SearchMatch`）：行 1 基；`from`/`to` 为行内 UTF-16 偏移（0 基、绝对）；
/// `preview_from`/`preview_to` 为高亮在 `preview` 串里的窗内偏移。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchMatch {
    /// 工作区相对路径（分组键 + 展示），统一正斜杠。
    pub path: String,
    pub line: u32,
    pub from: u32,
    pub to: u32,
    /// 展示串（原文行；超长行按命中位置截窗，≤ `SEARCH_MAX_PREVIEW_CHARS`）。
    pub preview: String,
    pub preview_from: u32,
    pub preview_to: u32,
}

/// 搜索错误（旧 `invalid-query` 的宿主侧形状；`search_text` 等最小 API 用）。
#[derive(Debug, thiserror::Error)]
pub enum SearchError {
    /// 查询为空/纯空白（旧 `invalid-query{empty}`）。
    #[error("查询为空")]
    EmptyQuery,
    /// 查询含换行（旧 `invalid-query{newline}`，不支持跨行查询）。
    #[error("查询不能包含换行")]
    NewlineInQuery,
    /// 非法正则（旧引擎按无命中处理；最小 API 显式报错便于诊断）。
    #[error("非法正则：{0}")]
    InvalidRegex(String),
    /// 读盘等宿主错误。
    #[error(transparent)]
    Host(#[from] HostError),
}

impl PartialEq for SearchError {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::EmptyQuery, Self::EmptyQuery) => true,
            (Self::NewlineInQuery, Self::NewlineInQuery) => true,
            (Self::InvalidRegex(left), Self::InvalidRegex(right)) => left == right,
            (Self::Host(left), Self::Host(right)) => left.to_string() == right.to_string(),
            _ => false,
        }
    }
}

/// `invalid-query` 的 reason（旧 `'empty' | 'newline'`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SearchInvalidQueryReason {
    Empty,
    Newline,
}

/// 搜索事件（旧 `SearchEvent`，与 `fye_ipc::search::SearchEvent` 同形；app 层映射）。
///
/// 用 `type` 判别；`generation` 可选、原样回显；终态（`invalid-query`/`cancelled`/`done`）之后
/// 不再有事件。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SearchEvent {
    Batch {
        matches: Vec<SearchMatch>,
        generation: Option<u32>,
    },
    Progress {
        scanned: u64,
        total: u64,
        generation: Option<u32>,
    },
    InvalidQuery {
        reason: SearchInvalidQueryReason,
        generation: Option<u32>,
    },
    Cancelled {
        scanned: u64,
        generation: Option<u32>,
    },
    Done {
        match_count: u64,
        file_count: u64,
        truncated: bool,
        generation: Option<u32>,
    },
}

/// 引擎输入（旧 `SearchFileInput`）：`path` 是展示/分组用相对路径；`size` 是读盘层 `stat` 的字节数
/// （无 size 时读后按字符兜底）；`read` 惰性读全文（失败 = 跳过该文件）。
pub struct SearchFileInput {
    pub path: String,
    pub size: Option<u64>,
    pub read: Box<dyn Fn() -> Result<String, String>>,
}

impl SearchFileInput {
    /// 用 `read` 闭包构造（`size` 缺省）。
    pub fn new(
        path: impl Into<String>,
        read: impl Fn() -> Result<String, String> + 'static,
    ) -> Self {
        Self {
            path: path.into(),
            size: None,
            read: Box::new(read),
        }
    }

    /// 带 `stat` 字节数（旧 worker 只 stat 供 `size`，不做跳过决策）。
    pub fn with_size(mut self, size: u64) -> Self {
        self.size = Some(size);
        self
    }
}

/// `scanTexts` 选项（旧 `ScanTextsOptions`）：缺省值 = 冻结的 `SEARCH_*` 定数。
pub struct ScanTextsOptions {
    pub case_sensitive: bool,
    pub word: bool,
    pub regex: bool,
    pub max_hits: usize,
    pub max_match_files: usize,
    pub progress_every: u64,
    pub batch_size: usize,
    /// 轮次令牌，原样回显到每个事件；由调用方用于丢弃旧轮次的迟到事件。
    pub generation: Option<u32>,
    /// 每个文件开扫前询问；返回 false → `cancelled` 终态（真实停止）。
    pub should_continue: Option<Box<dyn Fn() -> bool>>,
}

impl Default for ScanTextsOptions {
    fn default() -> Self {
        Self {
            case_sensitive: false,
            word: false,
            regex: false,
            max_hits: SEARCH_MAX_HITS,
            max_match_files: SEARCH_MAX_MATCH_FILES,
            progress_every: SEARCH_PROGRESS_EVERY,
            batch_size: SEARCH_BATCH_SIZE,
            generation: None,
            should_continue: None,
        }
    }
}

/// 旧 `WORD_CHAR = A-Za-z0-9_`：整词边界只看 ASCII 词字符。
fn is_word_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// 字符串的 UTF-16 码元数（JS 字符串索引口径）。
fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

/// 字符串前缀的 UTF-16 码元数（JS 字符串索引口径）。
fn utf16_offset(text: &str) -> u32 {
    utf16_len(text) as u32
}

/// 编译查询为单行匹配器；查询校验与旧 `compileMatcher` 口径对齐。
///
/// 顺序对齐旧 `scanTexts`：先判换行（`foo\r\nbar`/`\n` → newline），再判空/纯空白；`regex` 直接
/// 用用户串，否则 `regex::escape`；缺省不区分大小写用 `(?i)`。
fn compile(query: &SearchQuery) -> Result<Regex, SearchError> {
    if query.text.contains('\n') || query.text.contains('\r') {
        return Err(SearchError::NewlineInQuery);
    }
    if query.text.trim().is_empty() {
        return Err(SearchError::EmptyQuery);
    }
    let body = if query.regex {
        query.text.clone()
    } else {
        regex::escape(&query.text)
    };
    let pattern = if query.case_sensitive {
        body
    } else {
        format!("(?i){body}")
    };
    Regex::new(&pattern).map_err(|error| SearchError::InvalidRegex(error.to_string()))
}

fn next_char_boundary(text: &str, index: usize) -> usize {
    let mut next = index;
    while next < text.len() && !text.is_char_boundary(next) {
        next += 1;
    }
    if next == index && index < text.len() {
        // index 恰在字符边界上：前进到下一个字符边界。
        next += text[index..]
            .chars()
            .next()
            .map(char::len_utf8)
            .unwrap_or(0);
    }
    next
}

/// 在单行内找命中（字节区间）；`word` 时按 ASCII 词字符判左右边界。
fn find_in_line(line: &str, regex: &Regex, word: bool) -> Vec<(usize, usize)> {
    let mut found = Vec::new();
    let mut start = 0usize;
    while start <= line.len() {
        let Some(matched) = regex.find_at(line, start) else {
            break;
        };
        let (from, to) = (matched.start(), matched.end());
        let left_ok = !word
            || line[..from]
                .chars()
                .next_back()
                .map(|c| !is_word_char(c))
                .unwrap_or(true);
        let right_ok = !word
            || line[to..]
                .chars()
                .next()
                .map(|c| !is_word_char(c))
                .unwrap_or(true);
        if left_ok && right_ok {
            if to > from {
                found.push((from, to));
            }
            let next = if to > from {
                to
            } else {
                // 零宽匹配：前进一步防死循环（旧 `lastIndex++`）。
                next_char_boundary(line, to)
            };
            if next <= start {
                break;
            }
            start = next;
        } else {
            // 边界不满足：从命中的下一个字符继续找（允许重叠候选，如 `aaa` 找 `aa`）。
            let next = next_char_boundary(line, from);
            if next <= start {
                break;
            }
            start = next;
        }
    }
    found
}

/// UTF-16 偏移 → 字节偏移（**不跨进代理对**：落在代理对中间时回退到该字符起点）；同时返回
/// 实际落点的 UTF-16 偏移。用于 preview 截窗（JS `slice` 会切出孤立代理项，Rust `String` 不能）。
fn utf16_to_byte_floor(text: &str, target: usize) -> (usize, usize) {
    let mut units = 0usize;
    let mut byte = 0usize;
    for ch in text.chars() {
        if units >= target {
            break;
        }
        let len = ch.len_utf16();
        if units + len > target {
            break;
        }
        units += len;
        byte += ch.len_utf8();
    }
    (byte, units)
}

/// 超长行按命中位置截窗（旧 `clipPreview`）：返回 `(preview, preview_from, preview_to)`；
/// `from`/`to` 是行内绝对 UTF-16 偏移（截窗不改写）。窗口 ≤ `SEARCH_MAX_PREVIEW_CHARS`，命中前
/// 保留 `SEARCH_PREVIEW_CONTEXT` 字符；命中本身超窗时取命中前段铺满窗口（`preview_from=0`）。
fn clip_preview(line: &str, from: u32, to: u32) -> (String, u32, u32) {
    let line_len = utf16_len(line) as u32;
    let max_preview = SEARCH_MAX_PREVIEW_CHARS as u32;
    if line_len <= max_preview {
        return (line.to_string(), from, to);
    }
    if to - from >= max_preview {
        // 命中本身超窗：preview 取命中前段铺满窗口，绝对偏移仍是真实命中范围
        let end = line_len.min(from + max_preview);
        let (start_byte, _) = utf16_to_byte_floor(line, from as usize);
        let (end_byte, _) = utf16_to_byte_floor(line, end as usize);
        return (line[start_byte..end_byte].to_string(), 0, end - from);
    }
    let mut start = from.saturating_sub(SEARCH_PREVIEW_CONTEXT as u32);
    let end = line_len.min(start + max_preview);
    start = start.min(end.saturating_sub(max_preview));
    let (start_byte, start_actual) = utf16_to_byte_floor(line, start as usize);
    let (end_byte, _) = utf16_to_byte_floor(line, end as usize);
    (
        line[start_byte..end_byte].to_string(),
        from - start_actual as u32,
        to - start_actual as u32,
    )
}

fn flush_batch(
    buffer: &mut Vec<SearchMatch>,
    generation: Option<u32>,
    emit: &mut dyn FnMut(SearchEvent),
) {
    if buffer.is_empty() {
        return;
    }
    let matches = std::mem::take(buffer);
    emit(SearchEvent::Batch {
        matches,
        generation,
    });
}

/// 有序扫描文件表并产出批次 / 进度 / 终态事件（旧 `scanTexts`）。
///
/// 组序 = 文件表扫描序，组内命中按行升序；批次按 `batch_size` 聚合且不跨文件；进度每
/// `progress_every` 个文件一报（跳过的文件也计入 `scanned`）。上限触发即停：`truncated` 置真，
/// 后续文件不再扫描。取消（`should_continue` 返回 false）→ `cancelled{scanned}` 终态，**不 flush
/// 未出的缓冲、不发 done**（已出批次留在面板）。
pub fn scan_texts(
    files: &[SearchFileInput],
    query: &str,
    options: &ScanTextsOptions,
    mut emit: impl FnMut(SearchEvent),
) {
    let max_hits = options.max_hits;
    let max_match_files = options.max_match_files;
    let progress_every = options.progress_every;
    let batch_size = options.batch_size.max(1);
    let generation = options.generation;

    // 查询校验顺序对齐旧引擎：换行优先于空（`"\n"` 是 newline，不是 empty）。
    if query.contains('\n') || query.contains('\r') {
        emit(SearchEvent::InvalidQuery {
            reason: SearchInvalidQueryReason::Newline,
            generation,
        });
        return;
    }
    if query.trim().is_empty() {
        emit(SearchEvent::InvalidQuery {
            reason: SearchInvalidQueryReason::Empty,
            generation,
        });
        return;
    }
    let search_query = SearchQuery {
        text: query.to_string(),
        case_sensitive: options.case_sensitive,
        word: options.word,
        regex: options.regex,
    };
    let regex = match compile(&search_query) {
        Ok(regex) => regex,
        Err(SearchError::EmptyQuery) => {
            emit(SearchEvent::InvalidQuery {
                reason: SearchInvalidQueryReason::Empty,
                generation,
            });
            return;
        }
        Err(SearchError::NewlineInQuery) => {
            emit(SearchEvent::InvalidQuery {
                reason: SearchInvalidQueryReason::Newline,
                generation,
            });
            return;
        }
        Err(_) => {
            // 非法正则：零命中收场、不读任何文件（旧 `compileMatcher` 返回 null 的无命中口径）。
            emit(SearchEvent::Done {
                match_count: 0,
                file_count: 0,
                truncated: false,
                generation,
            });
            return;
        }
    };

    let mut hits = 0usize;
    let mut matched_files = 0usize;
    let mut scanned: u64 = 0;
    let mut truncated = false;
    let mut buffer: Vec<SearchMatch> = Vec::new();
    let total = files.len() as u64;

    for file in files {
        if let Some(should_continue) = &options.should_continue {
            if !should_continue() {
                // 终态：不 flush、不发 done；已出批次留面板（取消留结果）。
                emit(SearchEvent::Cancelled {
                    scanned,
                    generation,
                });
                return;
            }
        }

        // size 已知且超阈 → 不读（字节口径短路）；无 size 时读后按字符口径兜底。
        let mut text: Option<String> = None;
        if file
            .size
            .is_none_or(|size| size <= SEARCH_MAX_FILE_CHARS as u64)
        {
            text = (file.read)().ok();
        }
        scanned += 1;
        if progress_every > 0 && scanned % progress_every == 0 {
            emit(SearchEvent::Progress {
                scanned,
                total,
                generation,
            });
        }
        let Some(text) = text else {
            continue;
        };
        // 无 size 兜底：超阈读进来即弃（字节/字符双轨，v1 接受的边界差）。
        if utf16_len(&text) > SEARCH_MAX_FILE_CHARS {
            continue;
        }
        if has_nul_in_sniff_window(&text) {
            continue;
        }

        let mut file_had_match = false;
        for (index, raw_line) in text.split('\n').enumerate() {
            let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
            for (from_byte, to_byte) in find_in_line(line, &regex, options.word) {
                let from = utf16_offset(&line[..from_byte]);
                let to = utf16_offset(&line[..to_byte]);
                let (preview, preview_from, preview_to) = clip_preview(line, from, to);
                file_had_match = true;
                hits += 1;
                buffer.push(SearchMatch {
                    path: file.path.clone(),
                    line: index as u32 + 1,
                    from,
                    to,
                    preview,
                    preview_from,
                    preview_to,
                });
                if buffer.len() >= batch_size {
                    flush_batch(&mut buffer, generation, &mut emit);
                }
                if hits >= max_hits {
                    truncated = true;
                    break;
                }
            }
            if truncated {
                break;
            }
        }
        if file_had_match {
            matched_files += 1;
            // 文件边界 flush：一批不跨文件，UI 分组即到即渲。
            flush_batch(&mut buffer, generation, &mut emit);
            if matched_files >= max_match_files {
                truncated = true;
            }
        }
        if truncated {
            break;
        }
    }

    flush_batch(&mut buffer, generation, &mut emit);
    emit(SearchEvent::Done {
        match_count: hits as u64,
        file_count: matched_files as u64,
        truncated,
        generation,
    });
}

/// 前 `SEARCH_BINARY_SNIFF_CHARS` 个 UTF-16 码元里是否含 U+0000（旧 `text.slice(0, 8000).includes('\0')`）。
fn has_nul_in_sniff_window(text: &str) -> bool {
    let mut units = 0usize;
    for ch in text.chars() {
        if ch == '\0' {
            return true;
        }
        units += ch.len_utf16();
        if units >= SEARCH_BINARY_SNIFF_CHARS {
            break;
        }
    }
    false
}

/// 在一份文本里按行搜索（纯函数，不碰 fs；M0 最小 API，保留兼容）。
///
/// 与 `scan_texts` 同一套匹配/CRLF/preview 截窗口径；无上限/取消/批次/进度。非法正则返回
/// `Err(InvalidRegex)`（`scan_texts` 按旧口径折成 `done{0,0,false}`）。
pub fn search_text(
    path: &str,
    text: &str,
    query: &SearchQuery,
) -> Result<Vec<SearchMatch>, SearchError> {
    let regex = compile(query)?;
    let mut matches = Vec::new();
    for (index, raw_line) in text.split('\n').enumerate() {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        for (from_byte, to_byte) in find_in_line(line, &regex, query.word) {
            let from = utf16_offset(&line[..from_byte]);
            let to = utf16_offset(&line[..to_byte]);
            let (preview, preview_from, preview_to) = clip_preview(line, from, to);
            matches.push(SearchMatch {
                path: path.to_string(),
                line: index as u32 + 1,
                from,
                to,
                preview,
                preview_from,
                preview_to,
            });
        }
    }
    Ok(matches)
}

/// 读一个文件并搜索（UTF-8 文本；非 UTF-8 → `HostError::Unsupported`）。
pub fn search_file(
    file_path: &Path,
    display_path: &str,
    query: &SearchQuery,
) -> Result<Vec<SearchMatch>, SearchError> {
    let file = crate::files::read_text(file_path)?;
    search_text(display_path, &file.text, query)
}

/// 是否搜索的 Markdown 文件（旧 `isMarkdownFile`：只 `.md`/`.markdown`，大小写不敏感；
/// `.mdx`/`.txt` 留给「打开文件」对话框，不进搜索）。
pub fn is_markdown_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".md") || lower.ends_with(".markdown")
}

/// 旧 `workspace-scan.ts` `joinPath`：分隔符跟父路径走（含 `\` 用 `\`，否则 `/`）。
fn join_path(directory: &str, name: &str) -> String {
    let separator = if directory.contains('\\') { '\\' } else { '/' };
    if directory.ends_with('\\') || directory.ends_with('/') {
        format!("{directory}{name}")
    } else {
        format!("{directory}{separator}{name}")
    }
}

/// 收集工作区全部 Markdown 文件为引擎输入表（旧 `collectNodeSearchFiles`；不读内容——`read` 惰性）。
///
/// 遍历纪律对齐旧 `search-node.ts`：`IGNORED_DIRECTORIES` + `isMarkdownFile` + 符号链接跳过 +
/// 深度上限 12 + 不排序；读不了的目录/`stat` 失败跳过（stat 失败不带 `size`，由引擎读后兜底）。
/// 跳过判定（NUL/超尺寸）不在这里做——单源在引擎。
pub fn collect_search_files(root: &str) -> Vec<SearchFileInput> {
    let mut files = Vec::new();
    walk_search_dir(root, "", 0, &mut files);
    files
}

fn walk_search_dir(
    directory: &str,
    rel_prefix: &str,
    depth: usize,
    files: &mut Vec<SearchFileInput>,
) {
    if depth > MAX_SEARCH_DEPTH {
        return;
    }
    let Ok(entries) = std::fs::read_dir(crate::asset_url::to_long_path(directory)) else {
        // 读不了的目录跳过（权限/离线）；根读不了 → 空表 → done 0，不是错误。
        return;
    };
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        // `DirEntry::file_type` 不跟随符号链接：符号链接（文件/目录）一律跳过。
        if file_type.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let absolute = join_path(directory, &name);
        let rel = if rel_prefix.is_empty() {
            name.clone()
        } else {
            format!("{rel_prefix}/{name}")
        };
        if file_type.is_dir() {
            if IGNORED_DIRECTORIES.contains(&name.to_ascii_lowercase().as_str()) {
                continue;
            }
            walk_search_dir(&absolute, &rel, depth + 1, files);
            continue;
        }
        if !file_type.is_file() || !is_markdown_file(&name) {
            continue;
        }
        let long_path = crate::asset_url::to_long_path(&absolute);
        // stat 失败不带 size：引擎读后按字符口径兜底，不当错误。
        let size = std::fs::metadata(&long_path).ok().map(|meta| meta.len());
        let read_path = long_path;
        let read: Box<dyn Fn() -> Result<String, String>> = Box::new(move || {
            std::fs::read_to_string(&read_path).map_err(|error| error.to_string())
        });
        files.push(SearchFileInput {
            path: rel,
            size,
            read,
        });
    }
}

/// 组合入口（旧 `createNodeSearch` 的同步 Rust 对应）：收集 → 喂引擎 → 转发事件。
///
/// 取消由调用方在 `options.should_continue` 里表达（app 层 worker 持 generation 状态），引擎在
/// 每个文件边界询问——返回 false 即 `cancelled` 终态，后续文件不再读。
pub fn scan_workspace(
    root: &str,
    query: &str,
    options: &ScanTextsOptions,
    emit: impl FnMut(SearchEvent),
) {
    let files = collect_search_files(root);
    scan_texts(&files, query, options, emit);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use std::cell::Cell;
    use std::rc::Rc;

    fn texts(matches: &[SearchMatch]) -> Vec<(u32, u32, u32)> {
        matches.iter().map(|m| (m.line, m.from, m.to)).collect()
    }

    // ---- 旧 search-engine.test.ts 语义搬运（内存文件表，不碰盘） ----

    fn md_file(path: &str, text: &str) -> SearchFileInput {
        let text = text.to_string();
        SearchFileInput::new(path, move || Ok(text.clone()))
    }

    fn counting_file(path: &str, text: &str, reads: Rc<Cell<usize>>) -> SearchFileInput {
        let text = text.to_string();
        SearchFileInput::new(path, move || {
            reads.set(reads.get() + 1);
            Ok(text.clone())
        })
    }

    fn run(files: &[SearchFileInput], query: &str, options: ScanTextsOptions) -> Vec<SearchEvent> {
        let mut events = Vec::new();
        scan_texts(files, query, &options, |event| events.push(event));
        events
    }

    fn matches_of(events: &[SearchEvent]) -> Vec<SearchMatch> {
        events
            .iter()
            .flat_map(|event| match event {
                SearchEvent::Batch { matches, .. } => matches.clone(),
                _ => Vec::new(),
            })
            .collect()
    }

    fn types_of(events: &[SearchEvent]) -> Vec<&'static str> {
        events
            .iter()
            .map(|event| match event {
                SearchEvent::Batch { .. } => "batch",
                SearchEvent::Progress { .. } => "progress",
                SearchEvent::InvalidQuery { .. } => "invalid-query",
                SearchEvent::Cancelled { .. } => "cancelled",
                SearchEvent::Done { .. } => "done",
            })
            .collect()
    }

    fn done_event(events: &[SearchEvent]) -> &SearchEvent {
        events.last().expect("至少一个事件")
    }

    #[test]
    fn invalid_queries_are_reported_without_reading_files() {
        // 空查询 → invalid-query{empty}，且是唯一事件
        let events = run(
            &[md_file("a.md", "needle")],
            "",
            ScanTextsOptions::default(),
        );
        assert_eq!(
            events,
            vec![SearchEvent::InvalidQuery {
                reason: SearchInvalidQueryReason::Empty,
                generation: None,
            }]
        );
        // 纯空白查询按 empty 处理
        let events = run(&[], "   ", ScanTextsOptions::default());
        assert_eq!(
            events,
            vec![SearchEvent::InvalidQuery {
                reason: SearchInvalidQueryReason::Empty,
                generation: None,
            }]
        );
        // 查询含换行 → newline，文件不被读取
        let reads = Rc::new(Cell::new(0));
        let files = vec![counting_file("a.md", "needle", Rc::clone(&reads))];
        for query in ["foo\nbar", "foo\r\nbar"] {
            let events = run(&files, query, ScanTextsOptions::default());
            assert_eq!(
                events,
                vec![SearchEvent::InvalidQuery {
                    reason: SearchInvalidQueryReason::Newline,
                    generation: None,
                }],
                "query={query:?}"
            );
        }
        assert_eq!(reads.get(), 0);
    }

    #[test]
    fn matches_by_line_with_line_numbers_and_offsets() {
        let events = run(
            &[md_file("a.md", "hello\nfind me here\nbye")],
            "find",
            ScanTextsOptions::default(),
        );
        assert_eq!(
            matches_of(&events),
            vec![SearchMatch {
                path: "a.md".into(),
                line: 2,
                from: 0,
                to: 4,
                preview: "find me here".into(),
                preview_from: 0,
                preview_to: 4,
            }]
        );
        // 同行多个命中逐个产出
        let events = run(
            &[md_file("a.md", "cat and cat")],
            "cat",
            ScanTextsOptions::default(),
        );
        assert_eq!(
            matches_of(&events),
            vec![
                SearchMatch {
                    path: "a.md".into(),
                    line: 1,
                    from: 0,
                    to: 3,
                    preview: "cat and cat".into(),
                    preview_from: 0,
                    preview_to: 3,
                },
                SearchMatch {
                    path: "a.md".into(),
                    line: 1,
                    from: 8,
                    to: 11,
                    preview: "cat and cat".into(),
                    preview_from: 8,
                    preview_to: 11,
                },
            ]
        );
        // 跨行复用 matcher 不串状态：连续两行同词都命中
        let events = run(
            &[md_file("a.md", "foo\nfoo")],
            "foo",
            ScanTextsOptions::default(),
        );
        assert_eq!(
            matches_of(&events)
                .iter()
                .map(|m| m.line)
                .collect::<Vec<_>>(),
            vec![1, 2]
        );
        // CRLF：\r 不进 preview 与偏移
        let events = run(
            &[md_file("a.md", "x\r\nfoo bar\r\ny")],
            "foo",
            ScanTextsOptions::default(),
        );
        assert_eq!(
            matches_of(&events),
            vec![SearchMatch {
                path: "a.md".into(),
                line: 2,
                from: 0,
                to: 3,
                preview: "foo bar".into(),
                preview_from: 0,
                preview_to: 3,
            }]
        );
    }

    #[test]
    fn case_sensitive_word_and_regex_options() {
        let text = "Hello hello HELLO";
        let all = run(
            &[md_file("a.md", text)],
            "hello",
            ScanTextsOptions::default(),
        );
        assert_eq!(matches_of(&all).len(), 3);
        let strict = run(
            &[md_file("a.md", text)],
            "hello",
            ScanTextsOptions {
                case_sensitive: true,
                ..Default::default()
            },
        );
        assert_eq!(
            matches_of(&strict),
            vec![SearchMatch {
                path: "a.md".into(),
                line: 1,
                from: 6,
                to: 11,
                preview: text.into(),
                preview_from: 6,
                preview_to: 11,
            }]
        );

        // word 透传：ASCII 词边界
        let text = "concatenate cat";
        let word = run(
            &[md_file("a.md", text)],
            "cat",
            ScanTextsOptions {
                word: true,
                ..Default::default()
            },
        );
        assert_eq!(
            matches_of(&word),
            vec![SearchMatch {
                path: "a.md".into(),
                line: 1,
                from: 12,
                to: 15,
                preview: text.into(),
                preview_from: 12,
                preview_to: 15,
            }]
        );
        let plain = run(&[md_file("a.md", text)], "cat", ScanTextsOptions::default());
        assert_eq!(
            matches_of(&plain)
                .iter()
                .map(|m| m.from)
                .collect::<Vec<_>>(),
            vec![3, 12]
        );

        // regex 透传：^ 锚按行生效（零宽锚 + '#' 组成 1 字符命中）
        let events = run(
            &[md_file("a.md", "# title\ntext # x")],
            "^#",
            ScanTextsOptions {
                regex: true,
                ..Default::default()
            },
        );
        assert_eq!(
            matches_of(&events),
            vec![SearchMatch {
                path: "a.md".into(),
                line: 1,
                from: 0,
                to: 1,
                preview: "# title".into(),
                preview_from: 0,
                preview_to: 1,
            }]
        );

        // 非法正则 → 无命中、不读任何文件、正常 done
        let reads = Rc::new(Cell::new(0));
        let files = vec![counting_file("a.md", "(", Rc::clone(&reads))];
        let events = run(
            &files,
            "(",
            ScanTextsOptions {
                regex: true,
                ..Default::default()
            },
        );
        assert_eq!(
            events,
            vec![SearchEvent::Done {
                match_count: 0,
                file_count: 0,
                truncated: false,
                generation: None,
            }]
        );
        assert_eq!(reads.get(), 0);
    }

    #[test]
    fn batches_split_by_size_and_never_cross_files() {
        // 单文件 120 命中 → 50/50/20
        let text = (0..120).map(|_| "hit").collect::<Vec<_>>().join("\n");
        let events = run(
            &[md_file("a.md", &text)],
            "hit",
            ScanTextsOptions {
                batch_size: 50,
                ..Default::default()
            },
        );
        let sizes: Vec<usize> = events
            .iter()
            .filter_map(|event| match event {
                SearchEvent::Batch { matches, .. } => Some(matches.len()),
                _ => None,
            })
            .collect();
        assert_eq!(sizes, vec![50, 50, 20]);
        // 文件边界 flush：一批不跨文件
        let events = run(
            &[
                md_file("a.md", "hit\nhit"),
                md_file("b.md", "hit\nhit\nhit"),
            ],
            "hit",
            ScanTextsOptions::default(),
        );
        let paths: Vec<Vec<String>> = events
            .iter()
            .filter_map(|event| match event {
                SearchEvent::Batch { matches, .. } => {
                    Some(matches.iter().map(|m| m.path.clone()).collect())
                }
                _ => None,
            })
            .collect();
        assert_eq!(
            paths,
            vec![
                vec!["a.md".to_string(), "a.md".to_string()],
                vec!["b.md".to_string(), "b.md".to_string(), "b.md".to_string()],
            ]
        );
    }

    #[test]
    fn progress_reports_every_n_files_including_skipped() {
        let files = vec![
            md_file("a.md", "needle"),
            md_file("bin.md", "a\0bneedle"), // NUL → 引擎跳过，scanned 照计
            md_file("c.md", "x needle y"),
            md_file("d.md", "needle"),
            md_file("e.md", "needle"),
        ];
        let events = run(
            &files,
            "needle",
            ScanTextsOptions {
                progress_every: 2,
                ..Default::default()
            },
        );
        let progress: Vec<(u64, u64)> = events
            .iter()
            .filter_map(|event| match event {
                SearchEvent::Progress { scanned, total, .. } => Some((*scanned, *total)),
                _ => None,
            })
            .collect();
        assert_eq!(progress, vec![(2, 5), (4, 5)]);
        assert_eq!(
            done_event(&events),
            &SearchEvent::Done {
                match_count: 4,
                file_count: 4,
                truncated: false,
                generation: None,
            }
        );
    }

    #[test]
    fn cancellation_is_a_real_stop_and_terminal() {
        // shouldContinue=false → cancelled{scanned} 是终态：无 done、无后续事件；已出两批仍在
        let reads = Rc::new(Cell::new(0));
        let files = (1..=3)
            .map(|i| counting_file(&format!("f{i}.md"), "hit", Rc::clone(&reads)))
            .collect::<Vec<_>>();
        let reads_probe = Rc::clone(&reads);
        let events = run(
            &files,
            "hit",
            ScanTextsOptions {
                should_continue: Some(Box::new(move || reads_probe.get() < 2)),
                ..Default::default()
            },
        );
        assert_eq!(types_of(&events), vec!["batch", "batch", "cancelled"]);
        assert_eq!(
            done_event(&events),
            &SearchEvent::Cancelled {
                scanned: 2,
                generation: None,
            }
        );
        assert_eq!(
            events
                .iter()
                .filter(|event| matches!(event, SearchEvent::Batch { .. }))
                .count(),
            2
        );
        // 开扫前即取消：cancelled{scanned:0}，一个文件都不读
        let reads = Rc::new(Cell::new(0));
        let files = vec![counting_file("a.md", "hit", Rc::clone(&reads))];
        let events = run(
            &files,
            "hit",
            ScanTextsOptions {
                should_continue: Some(Box::new(|| false)),
                ..Default::default()
            },
        );
        assert_eq!(
            events,
            vec![SearchEvent::Cancelled {
                scanned: 0,
                generation: None,
            }]
        );
        assert_eq!(reads.get(), 0);
    }

    #[test]
    fn hit_and_match_file_caps_truncate() {
        // maxHits 截断：5 命中 cap 3 → 3 条 + truncated
        let text = (0..5).map(|_| "hit").collect::<Vec<_>>().join("\n");
        let events = run(
            &[md_file("a.md", &text)],
            "hit",
            ScanTextsOptions {
                max_hits: 3,
                ..Default::default()
            },
        );
        assert_eq!(matches_of(&events).len(), 3);
        assert_eq!(
            done_event(&events),
            &SearchEvent::Done {
                match_count: 3,
                file_count: 1,
                truncated: true,
                generation: None,
            }
        );
        // 默认 1000：1001 命中 → 恰 1000 条 + truncated
        let text = (0..1001).map(|_| "hit").collect::<Vec<_>>().join("\n");
        let events = run(
            &[md_file("a.md", &text)],
            "hit",
            ScanTextsOptions::default(),
        );
        assert_eq!(matches_of(&events).len(), 1000);
        assert_eq!(
            done_event(&events),
            &SearchEvent::Done {
                match_count: 1000,
                file_count: 1,
                truncated: true,
                generation: None,
            }
        );
        // maxMatchFiles 截断：第 3 个匹配文件不再产出，truncated
        let files = vec![
            md_file("a.md", "hit"),
            md_file("b.md", "hit"),
            md_file("c.md", "hit"),
        ];
        let events = run(
            &files,
            "hit",
            ScanTextsOptions {
                max_match_files: 2,
                ..Default::default()
            },
        );
        assert_eq!(
            matches_of(&events)
                .iter()
                .map(|m| m.path.as_str())
                .collect::<Vec<_>>(),
            vec!["a.md", "b.md"]
        );
        assert_eq!(
            done_event(&events),
            &SearchEvent::Done {
                match_count: 2,
                file_count: 2,
                truncated: true,
                generation: None,
            }
        );
    }

    #[test]
    fn binary_sniff_and_oversize_skips_are_engine_owned() {
        // 前 8K 含 NUL → 跳过
        let events = run(
            &[md_file("a.md", "a\0bneedle")],
            "needle",
            ScanTextsOptions::default(),
        );
        assert_eq!(
            done_event(&events),
            &SearchEvent::Done {
                match_count: 0,
                file_count: 0,
                truncated: false,
                generation: None,
            }
        );
        // NUL 恰在窗口末位（index = 8K-1）→ 跳过
        let text = format!("{}\0needle", "a".repeat(SEARCH_BINARY_SNIFF_CHARS - 1));
        assert!(
            matches_of(&run(
                &[md_file("a.md", &text)],
                "needle",
                ScanTextsOptions::default()
            ))
            .is_empty()
        );
        // NUL 在窗口之外（index = 8K）→ 正常搜索
        let text = format!("{}\0needle", "a".repeat(SEARCH_BINARY_SNIFF_CHARS));
        let matches = matches_of(&run(
            &[md_file("a.md", &text)],
            "needle",
            ScanTextsOptions::default(),
        ));
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].from, SEARCH_BINARY_SNIFF_CHARS as u32 + 1);

        // size 已知超阈 → 短路，read 不被调用
        let reads = Rc::new(Cell::new(0));
        let reads_probe = Rc::clone(&reads);
        let files = vec![
            SearchFileInput::new("a.md", move || {
                reads_probe.set(reads_probe.get() + 1);
                Ok("needle".to_string())
            })
            .with_size(SEARCH_MAX_FILE_CHARS as u64 + 1),
        ];
        let events = run(&files, "needle", ScanTextsOptions::default());
        assert_eq!(reads.get(), 0);
        assert_eq!(
            done_event(&events),
            &SearchEvent::Done {
                match_count: 0,
                file_count: 0,
                truncated: false,
                generation: None,
            }
        );
        // size 恰在阈值上 → 不短路，正常搜索
        let files = vec![
            SearchFileInput::new("a.md", || Ok("needle".to_string()))
                .with_size(SEARCH_MAX_FILE_CHARS as u64),
        ];
        assert_eq!(
            matches_of(&run(&files, "needle", ScanTextsOptions::default())).len(),
            1
        );
        // 无 size 兜底按 text.length：超阈读进来即弃（字节/字符双轨，v1 接受的边界差）
        let reads = Rc::new(Cell::new(0));
        let reads_probe = Rc::clone(&reads);
        let huge = format!("{}needle", "a".repeat(SEARCH_MAX_FILE_CHARS + 1));
        let files = vec![SearchFileInput::new("a.md", move || {
            reads_probe.set(reads_probe.get() + 1);
            Ok(huge.clone())
        })];
        let events = run(&files, "needle", ScanTextsOptions::default());
        assert_eq!(reads.get(), 1);
        assert_eq!(
            done_event(&events),
            &SearchEvent::Done {
                match_count: 0,
                file_count: 0,
                truncated: false,
                generation: None,
            }
        );
        // read 失败 → 跳过该文件，搜索不中断
        let files = vec![
            md_file("a.md", "needle"),
            SearchFileInput::new("bad.md", || Err("EACCES".to_string())),
            md_file("c.md", "needle"),
        ];
        let events = run(&files, "needle", ScanTextsOptions::default());
        assert_eq!(
            matches_of(&events)
                .iter()
                .map(|m| m.path.as_str())
                .collect::<Vec<_>>(),
            vec!["a.md", "c.md"]
        );
        assert_eq!(
            done_event(&events),
            &SearchEvent::Done {
                match_count: 2,
                file_count: 2,
                truncated: false,
                generation: None,
            }
        );
    }

    #[test]
    fn ordering_follows_file_table_and_lines_ascend() {
        let files = vec![md_file("b.md", "hit\nx\nhit"), md_file("a.md", "hit")];
        let matches = matches_of(&run(&files, "hit", ScanTextsOptions::default()));
        assert_eq!(
            matches.iter().map(|m| m.path.as_str()).collect::<Vec<_>>(),
            vec!["b.md", "b.md", "a.md"]
        );
        assert_eq!(
            matches.iter().map(|m| m.line).collect::<Vec<_>>(),
            vec![1, 3, 1]
        );
    }

    fn utf16_slice(text: &str, from: usize, to: usize) -> String {
        let units: Vec<u16> = text.encode_utf16().collect();
        let end = to.min(units.len());
        let start = from.min(end);
        String::from_utf16_lossy(&units[start..end])
    }

    #[test]
    fn preview_clipping_keeps_absolute_offsets() {
        // 超长行截窗：preview ≤ 500，previewFrom/To 指向窗内高亮；from/to 是行内绝对偏移
        let line = format!("{}needle{}", "x".repeat(400), "y".repeat(402));
        let matches = matches_of(&run(
            &[md_file("a.md", &line)],
            "needle",
            ScanTextsOptions::default(),
        ));
        let m = &matches[0];
        assert!(m.preview.encode_utf16().count() <= SEARCH_MAX_PREVIEW_CHARS);
        assert_eq!(
            utf16_slice(&m.preview, m.preview_from as usize, m.preview_to as usize),
            "needle"
        );
        assert_eq!((m.from, m.to, m.line), (400, 406, 1));
        // QA e2e 跳转场景：906 字符行 needle@[600,606) 截窗后绝对偏移不变
        let line = format!("{}needle{}", "z".repeat(600), "w".repeat(300));
        assert_eq!(line.encode_utf16().count(), 906);
        let m = matches_of(&run(
            &[md_file("a.md", &line)],
            "needle",
            ScanTextsOptions::default(),
        ))[0]
            .clone();
        assert_eq!((m.from, m.to), (600, 606));
        assert!(m.preview.encode_utf16().count() < line.encode_utf16().count());
        assert_eq!(
            utf16_slice(&m.preview, m.preview_from as usize, m.preview_to as usize),
            "needle"
        );
        // 命中本身超窗：preview 取命中前段铺满窗口，绝对偏移仍是真实命中范围
        let line = format!("{}{}{}", "a".repeat(10), "b".repeat(600), "c".repeat(10));
        let m = matches_of(&run(
            &[md_file("a.md", &line)],
            "b{600}",
            ScanTextsOptions {
                regex: true,
                ..Default::default()
            },
        ))[0]
            .clone();
        assert_eq!((m.from, m.to), (10, 610));
        assert_eq!(m.preview, "b".repeat(SEARCH_MAX_PREVIEW_CHARS));
        assert_eq!(
            (m.preview_from, m.preview_to),
            (0, SEARCH_MAX_PREVIEW_CHARS as u32)
        );
        // 短行不截窗：preview = 整行，previewFrom/To === from/to
        let m = matches_of(&run(
            &[md_file("a.md", "a needle b")],
            "needle",
            ScanTextsOptions::default(),
        ))[0]
            .clone();
        assert_eq!(m.preview, "a needle b");
        assert_eq!((m.from, m.to, m.preview_from, m.preview_to), (2, 8, 2, 8));
        // 星外字符：from/to 仍是 UTF-16 偏移；preview 窗内高亮按 UTF-16 切片命中
        let line = format!("{}needle{}", "😀".repeat(300), "y".repeat(300));
        let m = matches_of(&run(
            &[md_file("a.md", &line)],
            "needle",
            ScanTextsOptions::default(),
        ))[0]
            .clone();
        assert_eq!(m.from, 600);
        assert_eq!(m.to, 606);
        assert_eq!(
            utf16_slice(&m.preview, m.preview_from as usize, m.preview_to as usize),
            "needle"
        );
    }

    #[test]
    fn generation_echoes_on_every_event_or_is_absent() {
        let files = vec![md_file("a.md", "hit")];
        let with = run(
            &files,
            "hit",
            ScanTextsOptions {
                generation: Some(7),
                ..Default::default()
            },
        );
        assert!(!with.is_empty());
        assert!(with.iter().all(|event| match event {
            SearchEvent::Batch { generation, .. }
            | SearchEvent::Progress { generation, .. }
            | SearchEvent::InvalidQuery { generation, .. }
            | SearchEvent::Cancelled { generation, .. }
            | SearchEvent::Done { generation, .. } => *generation == Some(7),
        }));
        let without = run(&files, "hit", ScanTextsOptions::default());
        assert!(without.iter().all(|event| match event {
            SearchEvent::Batch { generation, .. }
            | SearchEvent::Progress { generation, .. }
            | SearchEvent::InvalidQuery { generation, .. }
            | SearchEvent::Cancelled { generation, .. }
            | SearchEvent::Done { generation, .. } => generation.is_none(),
        }));
    }

    #[test]
    fn terminal_event_is_last() {
        let events = run(
            &[md_file("a.md", "hit")],
            "hit",
            ScanTextsOptions::default(),
        );
        assert_eq!(types_of(&events).last(), Some(&"done"));
        let events = run(&[md_file("a.md", "hit")], "", ScanTextsOptions::default());
        assert_eq!(events.len(), 1);
        assert_eq!(types_of(&events), vec!["invalid-query"]);
    }

    #[test]
    fn zero_width_regex_does_not_loop_or_emit() {
        // `a*` 在 "bbb" 上全是零宽匹配：跳过、不产出、不死循环
        let events = run(
            &[md_file("a.md", "bbb")],
            "a*",
            ScanTextsOptions {
                regex: true,
                ..Default::default()
            },
        );
        assert!(matches_of(&events).is_empty());
        assert_eq!(
            done_event(&events),
            &SearchEvent::Done {
                match_count: 0,
                file_count: 0,
                truncated: false,
                generation: None,
            }
        );
        // `a*` 在 "baaac" 上只产出 "aaa"（零宽跳过）
        let m = matches_of(&run(
            &[md_file("a.md", "baaac")],
            "a*",
            ScanTextsOptions {
                regex: true,
                ..Default::default()
            },
        ));
        assert_eq!(m.len(), 1);
        assert_eq!((m[0].from, m[0].to), (1, 4));
    }

    #[test]
    fn literal_queries_are_not_treated_as_regex() {
        // 字面量 `.` 只匹配真点，不当通配符
        let m = matches_of(&run(
            &[md_file("a.md", "a.b axb")],
            "a.b",
            ScanTextsOptions::default(),
        ));
        assert_eq!(m.len(), 1);
        assert_eq!((m[0].from, m[0].to), (0, 3));
    }

    // ---- M0 最小 API 兼容（search_text / search_file） ----

    #[test]
    fn literal_search_is_case_insensitive_by_default() {
        let matches = search_text("a.md", "Foo foo\nFOO", &SearchQuery::new("foo")).unwrap();
        assert_eq!(texts(&matches), vec![(1, 0, 3), (1, 4, 7), (2, 0, 3)]);
        assert_eq!(matches[0].preview, "Foo foo");
        assert_eq!((matches[0].preview_from, matches[0].preview_to), (0, 3));
    }

    #[test]
    fn case_sensitive_and_word_options_apply() {
        let sensitive = search_text(
            "a.md",
            "Foo foo",
            &SearchQuery::new("foo").case_sensitive(true),
        )
        .unwrap();
        assert_eq!(texts(&sensitive), vec![(1, 4, 7)]);
        let word = search_text(
            "a.md",
            "cat scatter cat.",
            &SearchQuery::new("cat").word(true),
        )
        .unwrap();
        assert_eq!(texts(&word), vec![(1, 0, 3), (1, 12, 15)]);
    }

    #[test]
    fn regex_query_and_invalid_regex() {
        let matches = search_text("a.md", "a1 b22", &SearchQuery::new(r"\d+").regex(true)).unwrap();
        assert_eq!(texts(&matches), vec![(1, 1, 2), (1, 4, 6)]);
        let error = search_text("a.md", "x", &SearchQuery::new("(").regex(true)).unwrap_err();
        assert!(matches!(error, SearchError::InvalidRegex(_)));
    }

    #[test]
    fn empty_and_newline_queries_are_rejected() {
        assert_eq!(
            search_text("a.md", "x", &SearchQuery::new("   ")).unwrap_err(),
            SearchError::EmptyQuery
        );
        assert_eq!(
            search_text("a.md", "x", &SearchQuery::new("a\nb")).unwrap_err(),
            SearchError::NewlineInQuery
        );
        // 换行优先于空（旧 scanTexts 口径）
        assert_eq!(
            search_text("a.md", "x", &SearchQuery::new("\n")).unwrap_err(),
            SearchError::NewlineInQuery
        );
    }

    #[test]
    fn offsets_are_utf16_code_units_not_bytes() {
        // "😀" 占 2 个 UTF-16 码元、4 个 UTF-8 字节；"foo" 在 UTF-16 下从 3 开始。
        let matches = search_text("a.md", "😀 foo", &SearchQuery::new("foo")).unwrap();
        assert_eq!(texts(&matches), vec![(1, 3, 6)]);
        let matches = search_text("a.md", "中foo", &SearchQuery::new("foo")).unwrap();
        assert_eq!(texts(&matches), vec![(1, 1, 4)]);
    }

    #[test]
    fn crlf_lines_are_split_without_carriage_return_in_preview() {
        let matches = search_text("a.md", "one\r\ntwo\r\n", &SearchQuery::new("two")).unwrap();
        assert_eq!(texts(&matches), vec![(2, 0, 3)]);
        assert_eq!(matches[0].preview, "two");
    }

    #[test]
    fn search_file_reads_disk_and_reports_missing_file() {
        let dir = TempDir::new("search-file");
        let path = dir.path().join("a.md");
        std::fs::write(&path, "hello\nworld\n").unwrap();
        let matches = search_file(&path, "a.md", &SearchQuery::new("world")).unwrap();
        assert_eq!(texts(&matches), vec![(2, 0, 5)]);
        let error = search_file(
            &dir.path().join("missing.md"),
            "missing.md",
            &SearchQuery::new("x"),
        )
        .unwrap_err();
        assert!(matches!(error, SearchError::Host(HostError::NotFound(_))));
    }

    #[test]
    fn word_matching_handles_overlapping_candidates() {
        // "aa" 在 "xaaa"：位置 1 的候选左边界是 'x'（词字符）不成立；位置 2 的候选左边界是 'a' 也不成立。
        let matches = search_text("a.md", "xaaa", &SearchQuery::new("aa").word(true)).unwrap();
        assert!(matches.is_empty());
        // "aa" 在 "-aa-"：位置 1 左右都是非词字符 → 命中。
        let matches = search_text("a.md", "-aa-", &SearchQuery::new("aa").word(true)).unwrap();
        assert_eq!(texts(&matches), vec![(1, 1, 3)]);
    }

    // ---- 读盘层（旧 search-node 语义）+ 组合入口 ----

    #[test]
    fn markdown_file_filter_matches_old_rules() {
        for name in ["a.md", "a.MD", "a.markdown", "a.Markdown"] {
            assert!(is_markdown_file(name), "{name}");
        }
        for name in ["a.mdx", "a.txt", "a.md.bak", "md", "a.markdown2"] {
            assert!(!is_markdown_file(name), "{name}");
        }
    }

    #[test]
    fn collect_search_files_walks_ignores_and_filters() {
        let dir = TempDir::new("search-collect");
        let root = dir.path();
        std::fs::create_dir_all(root.join("sub")).unwrap();
        std::fs::create_dir_all(root.join("node_modules")).unwrap();
        std::fs::create_dir_all(root.join("target")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::write(root.join("a.md"), "needle a").unwrap();
        std::fs::write(root.join("sub").join("b.markdown"), "needle b").unwrap();
        std::fs::write(root.join("c.txt"), "needle c").unwrap();
        std::fs::write(root.join("node_modules").join("x.md"), "needle x").unwrap();
        std::fs::write(root.join("target").join("y.md"), "needle y").unwrap();
        std::fs::write(root.join(".git").join("z.md"), "needle z").unwrap();

        let files = collect_search_files(&root.to_string_lossy());
        let mut paths: Vec<&str> = files.iter().map(|file| file.path.as_str()).collect();
        paths.sort_unstable();
        assert_eq!(paths, vec!["a.md", "sub/b.markdown"]);
        // stat 带 size；read 惰性可读
        let a = files.iter().find(|file| file.path == "a.md").unwrap();
        assert_eq!(a.size, Some("needle a".len() as u64));
        assert_eq!((a.read)().unwrap(), "needle a");
        // 读不了的根 → 空表（不是错误）
        assert!(collect_search_files(&root.join("missing").to_string_lossy()).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn collect_search_files_skips_symlinks() {
        let dir = TempDir::new("search-symlink");
        let root = dir.path();
        std::fs::create_dir_all(root.join("real")).unwrap();
        std::fs::write(root.join("real").join("a.md"), "needle").unwrap();
        std::os::unix::fs::symlink(root.join("real"), root.join("link-dir")).unwrap();
        std::os::unix::fs::symlink(root.join("real").join("a.md"), root.join("link-file.md"))
            .unwrap();
        let files = collect_search_files(&root.to_string_lossy());
        assert_eq!(
            files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(),
            vec!["real/a.md"]
        );
    }

    #[test]
    fn collect_search_files_respects_depth_limit() {
        let dir = TempDir::new("search-depth");
        let root = dir.path();
        let mut current = root.to_path_buf();
        for index in 1..=13 {
            current = current.join(format!("d{index}"));
        }
        std::fs::create_dir_all(&current).unwrap();
        // 深度 13 的目录（root 下 13 层）不在搜索范围；深度 12 的文件在。
        std::fs::write(current.join("too-deep.md"), "needle").unwrap();
        let depth12_dir = root.join(
            (1..=12)
                .map(|i| format!("d{i}"))
                .collect::<Vec<_>>()
                .join("/"),
        );
        std::fs::write(depth12_dir.join("ok.md"), "needle").unwrap();
        let files = collect_search_files(&root.to_string_lossy());
        let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert!(
            paths.contains(&"d1/d2/d3/d4/d5/d6/d7/d8/d9/d10/d11/d12/ok.md"),
            "{paths:?}"
        );
        assert!(
            !paths.iter().any(|path| path.ends_with("too-deep.md")),
            "{paths:?}"
        );
    }

    #[test]
    fn scan_workspace_end_to_end_on_temp_dir() {
        let dir = TempDir::new("search-workspace");
        let root = dir.path();
        std::fs::create_dir_all(root.join("notes")).unwrap();
        std::fs::write(root.join("a.md"), "first line\nfind me here\n").unwrap();
        std::fs::write(root.join("notes").join("b.md"), "also find\n").unwrap();
        std::fs::write(root.join("skip.txt"), "find in txt").unwrap();
        let mut events = Vec::new();
        let options = ScanTextsOptions {
            generation: Some(11),
            ..Default::default()
        };
        scan_workspace(&root.to_string_lossy(), "find", &options, |event| {
            events.push(event)
        });
        let matches = matches_of(&events);
        let mut found: Vec<(String, u32, u32, u32)> = matches
            .iter()
            .map(|m| (m.path.clone(), m.line, m.from, m.to))
            .collect();
        found.sort();
        assert_eq!(
            found,
            vec![
                ("a.md".to_string(), 2, 0, 4),
                ("notes/b.md".to_string(), 1, 5, 9),
            ]
        );
        assert!(events.iter().all(|event| match event {
            SearchEvent::Batch { generation, .. } | SearchEvent::Done { generation, .. } => {
                *generation == Some(11)
            }
            _ => true,
        }));
        assert!(matches!(
            done_event(&events),
            SearchEvent::Done {
                match_count: 2,
                file_count: 2,
                truncated: false,
                ..
            }
        ));
    }
}
