//! M0 解析器：文本 → [`Document`]（旧仓 `packages/markdown-core/src/parse.ts` 的骨架对应）。
//!
//! M0 只覆盖 `MdNode` 白名单（image / math-inline / math-block / mermaid / html / table）
//! 之外的**文档骨架**所需子集：文首 front matter、ATX / setext 标题、围栏代码块、
//! 分隔线、段落（含行内代码/强调/加粗/公式/链接/图片/行内 HTML/软硬换行/转义）。
//!
//! 列表、引用、表格、缩进代码、HTML 块、引用式链接/脚注 AST 节点不在 M0 范围——
//! R2-1 起换 pulldown-cmark（已实测可拉取 0.13.6）并与旧 TS 逐夹具差分对齐。
//!
//! 每个块带 [`BlockInfo`]（[`ParsedDocument::blocks`]），口径同旧仓 `blocks.ts`。

use crate::ast::{
    Block, Break, CodeBlock, Document, Emphasis, Heading, Image, Inline, InlineCode, InlineHtml,
    InlineMath, Link, Paragraph, Span, Strong, Text, ThematicBreak,
};
use crate::blocks::{BlockAttrs, BlockInfo, BlockKind};
use crate::frontmatter::parse_front_matter;
use crate::text::{Offset, byte_to_utf16, fence_close, fence_info_lang, fence_open, lines};

/// 解析结果（旧仓 `ParsedDocument` 的 M0 子集）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedDocument {
    /// 只读 AST。
    pub ast: Document,
    /// 块模型（文档顺序，`from` 升序；M0 只有顶层块，`depth` 恒为 0）。
    pub blocks: Vec<BlockInfo>,
    /// 原文。
    pub text: String,
}

/// 解析 Markdown 文本为文档快照。
///
/// 同步、纯函数、无全局状态；不做换行归一化、不剥 BOM（由 Host 负责）。
pub fn parse_document(markdown: &str) -> ParsedDocument {
    let ls = lines(markdown);
    let mut blocks: Vec<Block> = Vec::new();
    let mut infos: Vec<BlockInfo> = Vec::new();
    let mut i = 0usize;

    if let Some(fm) = parse_front_matter(markdown) {
        let fm_end_byte = crate::text::utf16_to_byte(markdown, fm.to).unwrap_or(markdown.len());
        let consumed = ls
            .iter()
            .take_while(|line| line.start < fm_end_byte)
            .count();
        infos.push(BlockInfo::top(
            BlockKind::Frontmatter,
            fm.from,
            fm.to,
            BlockAttrs::default(),
        ));
        blocks.push(Block::FrontMatter(fm));
        i = consumed;
    }

    while i < ls.len() {
        let line = &ls[i];
        if line.content.trim().is_empty() {
            i += 1;
            continue;
        }

        // 围栏代码块（含缩进的围栏）。
        if let Some((ch, len)) = fence_open(line.content) {
            let start = i;
            let indent = line.content.bytes().take_while(|&b| b == b' ').count();
            let mut j = i + 1;
            while j < ls.len() && !fence_close(ls[j].content, ch, len) {
                j += 1;
            }
            let last = if j < ls.len() { j } else { ls.len() - 1 };
            let inner_end = if j < ls.len() { j } else { ls.len() };
            let mut value = String::new();
            for (k, inner) in ls[start + 1..inner_end].iter().enumerate() {
                if k > 0 {
                    value.push('\n');
                }
                value.push_str(strip_indent(inner.content, indent));
            }
            let lang = fence_info_lang(line.content);
            let span = Span::new(
                line.start_u16,
                ls[last].content_end_u16(),
                (start + 1) as u32,
            );
            let attrs = BlockAttrs {
                lang: Some(lang.clone()),
                fenced: Some(true),
                ..BlockAttrs::default()
            };
            infos.push(BlockInfo::top(BlockKind::Code, span.from, span.to, attrs));
            blocks.push(Block::Code(CodeBlock {
                lang,
                value,
                fenced: true,
                span,
            }));
            i = if j < ls.len() { j + 1 } else { ls.len() };
            continue;
        }

        // ATX 标题。
        if let Some((level, marker_end)) = atx_heading(line.content) {
            let rest = &line.content[marker_end..];
            let lead = leading_ws(rest);
            let content = rest.trim();
            let children = parse_inlines(content, line.u16_at(marker_end + lead));
            let span = Span::new(line.start_u16, line.content_end_u16(), (i + 1) as u32);
            let attrs = BlockAttrs {
                level: Some(level),
                ..BlockAttrs::default()
            };
            infos.push(BlockInfo::top(
                BlockKind::Heading,
                span.from,
                span.to,
                attrs,
            ));
            blocks.push(Block::Heading(Heading {
                level,
                children,
                span,
            }));
            i += 1;
            continue;
        }

        // 分隔线（setext 下划线在段落分支里判）。
        if is_thematic_break(line.content) {
            let span = Span::new(line.start_u16, line.content_end_u16(), (i + 1) as u32);
            infos.push(BlockInfo::top(
                BlockKind::ThematicBreak,
                span.from,
                span.to,
                BlockAttrs::default(),
            ));
            blocks.push(Block::ThematicBreak(ThematicBreak { span }));
            i += 1;
            continue;
        }

        // 段落：连续非空、非块起始行；后一行是 setext 下划线则转标题。
        let start = i;
        let mut end = i;
        let mut setext: Option<u8> = None;
        let mut j = i + 1;
        while j < ls.len() {
            let next = &ls[j];
            if next.content.trim().is_empty() {
                break;
            }
            if let Some(level) = setext_underline(next.content) {
                setext = Some(level);
                j += 1;
                break;
            }
            if fence_open(next.content).is_some()
                || atx_heading(next.content).is_some()
                || is_thematic_break(next.content)
            {
                break;
            }
            end = j;
            j += 1;
        }
        if let Some(level) = setext {
            let underline = j - 1;
            let children = parse_block_inlines(&ls[start..underline], markdown);
            let span = Span::new(
                ls[start].start_u16,
                ls[underline].content_end_u16(),
                (start + 1) as u32,
            );
            infos.push(BlockInfo::top(
                BlockKind::Heading,
                span.from,
                span.to,
                BlockAttrs {
                    level: Some(level),
                    ..BlockAttrs::default()
                },
            ));
            blocks.push(Block::Heading(Heading {
                level,
                children,
                span,
            }));
            i = j;
            continue;
        }
        let children = parse_block_inlines(&ls[start..=end], markdown);
        let span = Span::new(
            ls[start].start_u16,
            ls[end].content_end_u16(),
            (start + 1) as u32,
        );
        infos.push(BlockInfo::top(
            BlockKind::Paragraph,
            span.from,
            span.to,
            BlockAttrs::default(),
        ));
        blocks.push(Block::Paragraph(Paragraph { children, span }));
        i = j;
    }

    ParsedDocument {
        ast: Document { children: blocks },
        blocks: infos,
        text: markdown.to_string(),
    }
}

/// 解析单个片段（M0：按段落行内规则解析，不建块）。
pub fn parse_fragment(markdown: &str) -> Inline {
    let ls = lines(markdown);
    let children = parse_block_inlines(&ls, markdown);
    match children.len() {
        1 => children.into_iter().next().expect("len 1"),
        _ => Inline::Emphasis(Emphasis {
            children,
            span: Span::new(0, byte_to_utf16(markdown, markdown.len()), 1),
        }),
    }
}

fn leading_ws(s: &str) -> usize {
    s.bytes().take_while(|&b| b == b' ').count()
}

fn strip_indent(line: &str, indent: usize) -> &str {
    line.get(..indent)
        .filter(|p| p.bytes().all(|b| b == b' '))
        .map_or(line, |_| &line[indent..])
}

/// ATX 标题：0–3 空格 + 1–6 个 `#` + 空格/Tab 或行尾；返回 `(level, 内容起始字节)`。
fn atx_heading(content: &str) -> Option<(u8, usize)> {
    let bytes = content.as_bytes();
    let indent = bytes.iter().take_while(|&&b| b == b' ').count();
    if indent > 3 {
        return None;
    }
    let rest = &bytes[indent..];
    let hashes = rest.iter().take_while(|&&b| b == b'#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let after = indent + hashes;
    match bytes.get(after) {
        None => Some((hashes as u8, after)),
        Some(b' ') | Some(b'\t') => Some((hashes as u8, after)),
        _ => None,
    }
}

/// 分隔线：0–3 空格 + 至少 3 个同字符（`-`、`_`、`*`），中间可有空白。
fn is_thematic_break(content: &str) -> bool {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return false;
    }
    let indent = content.bytes().take_while(|&b| b == b' ').count();
    if indent > 3 {
        return false;
    }
    let ch = trimmed.as_bytes()[0];
    if ch != b'-' && ch != b'_' && ch != b'*' {
        return false;
    }
    let mut count = 0usize;
    for b in trimmed.bytes() {
        if b == ch {
            count += 1;
        } else if b != b' ' && b != b'\t' {
            return false;
        }
    }
    count >= 3
}

/// setext 下划线：0–3 空格 + 至少 1 个 `=`（h1）或 `-`（h2）+ 行尾空白。
fn setext_underline(content: &str) -> Option<u8> {
    let indent = content.bytes().take_while(|&b| b == b' ').count();
    if indent > 3 {
        return None;
    }
    let trimmed = content.trim_end();
    let rest = &trimmed[indent..];
    if rest.is_empty() {
        return None;
    }
    let ch = rest.as_bytes()[0];
    if (ch == b'=' || ch == b'-') && rest.bytes().all(|b| b == ch) {
        return Some(if ch == b'=' { 1 } else { 2 });
    }
    None
}

/// 多行（段落/标题文本行）的行内解析：行间插入软/硬换行节点。
fn parse_block_inlines(ls: &[crate::text::Line<'_>], _markdown: &str) -> Vec<Inline> {
    let mut children = Vec::new();
    for (idx, line) in ls.iter().enumerate() {
        let trimmed_end = line.content.trim_end_matches([' ', '\t', '\r']);
        let content = trimmed_end.trim_start_matches([' ', '\t']);
        let rel = line.content.len() - content.len();
        let base = line.u16_at(rel);
        let mut inlines = parse_inlines(content, base);
        let hard = line.content.ends_with("  ") || trimmed_end.ends_with('\\');
        if hard
            && let Some(Inline::Text(text)) = inlines.last_mut()
            && let Some(stripped) = text.value.strip_suffix('\\')
        {
            text.value = stripped.to_string();
        }
        children.append(&mut inlines);
        if idx + 1 < ls.len() {
            let brk = Break {
                span: Span::new(
                    line.content_end_u16(),
                    line.content_end_u16(),
                    (idx + 1) as u32,
                ),
            };
            children.push(if hard {
                Inline::HardBreak(brk)
            } else {
                Inline::SoftBreak(brk)
            });
        }
    }
    children
}

/// 行内解析（递归下降，M0 子集）。
fn parse_inlines(text: &str, base: Offset) -> Vec<Inline> {
    let mut parser = InlineParser {
        text,
        bytes: text.as_bytes(),
        pos: 0,
        base,
    };
    parser.run(None)
}

struct InlineParser<'a> {
    text: &'a str,
    bytes: &'a [u8],
    pos: usize,
    base: Offset,
}

impl<'a> InlineParser<'a> {
    fn span(&self, from: usize, to: usize) -> Span {
        Span::new(
            self.base + byte_to_utf16(self.text, from),
            self.base + byte_to_utf16(self.text, to),
            0,
        )
    }

    fn run(&mut self, stop: Option<char>) -> Vec<Inline> {
        let mut out: Vec<Inline> = Vec::new();
        let mut text_start = self.pos;
        let flush = |out: &mut Vec<Inline>, start: usize, end: usize, parser: &Self| {
            if end > start {
                out.push(Inline::Text(Text {
                    value: parser.text[start..end].to_string(),
                    span: parser.span(start, end),
                }));
            }
        };
        while self.pos < self.bytes.len() {
            let b = self.bytes[self.pos];
            if let Some(close) = stop {
                if let Some((end_len, _)) = self.match_close(close) {
                    flush(&mut out, text_start, self.pos, self);
                    self.pos += end_len;
                    return out;
                }
            }
            match b {
                b'\\' if self.pos + 1 < self.bytes.len() => {
                    let next = self.bytes[self.pos + 1];
                    if next.is_ascii_punctuation() {
                        flush(&mut out, text_start, self.pos, self);
                        let ch = next as char;
                        let start = self.pos;
                        self.pos += 2;
                        out.push(Inline::Text(Text {
                            value: ch.to_string(),
                            span: self.span(start, self.pos),
                        }));
                        text_start = self.pos;
                        continue;
                    }
                    self.pos += 1;
                }
                b'`' => {
                    let run = self.bytes[self.pos..]
                        .iter()
                        .take_while(|&&c| c == b'`')
                        .count();
                    let open_start = self.pos;
                    let mut j = self.pos + run;
                    let mut found = None;
                    while j < self.bytes.len() {
                        if self.bytes[j] == b'`' {
                            let close_run =
                                self.bytes[j..].iter().take_while(|&&c| c == b'`').count();
                            if close_run == run {
                                found = Some(j);
                                break;
                            }
                            j += close_run;
                        } else {
                            j += 1;
                        }
                    }
                    if let Some(close) = found {
                        flush(&mut out, text_start, open_start, self);
                        let raw = &self.text[open_start + run..close];
                        let value = if raw.starts_with(' ')
                            && raw.ends_with(' ')
                            && raw.len() >= 2
                            && raw.trim() != ""
                        {
                            &raw[1..raw.len() - 1]
                        } else {
                            raw
                        };
                        self.pos = close + run;
                        out.push(Inline::Code(InlineCode {
                            value: value.to_string(),
                            span: self.span(open_start, self.pos),
                        }));
                        text_start = self.pos;
                    } else {
                        self.pos += run;
                    }
                }
                b'$' => {
                    let run = self.bytes[self.pos..]
                        .iter()
                        .take_while(|&&c| c == b'$')
                        .count();
                    let open_start = self.pos;
                    let delim = if run >= 2 { "$$" } else { "$" };
                    if let Some(rel) = self.text[open_start + delim.len()..].find(delim) {
                        let close = open_start + delim.len() + rel;
                        let inner = &self.text[open_start + delim.len()..close];
                        if !(delim == "$"
                            && (inner.is_empty()
                                || inner.starts_with(' ')
                                || inner.ends_with(' ')
                                || inner.contains('$')))
                        {
                            flush(&mut out, text_start, open_start, self);
                            self.pos = close + delim.len();
                            out.push(Inline::InlineMath(InlineMath {
                                value: inner.to_string(),
                                span: self.span(open_start, self.pos),
                            }));
                            text_start = self.pos;
                            continue;
                        }
                    }
                    self.pos += run;
                }
                b'*' | b'_' => {
                    let ch = b as char;
                    let run = self.bytes[self.pos..]
                        .iter()
                        .take_while(|&&c| c == b)
                        .count();
                    let marker_len = if run >= 2 { 2 } else { 1 };
                    let open_start = self.pos;
                    if let Some(content_start) = self.find_emphasis_close(ch, marker_len) {
                        flush(&mut out, text_start, open_start, self);
                        let inner_text = &self.text[open_start + marker_len..content_start];
                        let mut inner = InlineParser {
                            text: inner_text,
                            bytes: inner_text.as_bytes(),
                            pos: 0,
                            base: self.base + byte_to_utf16(self.text, open_start + marker_len),
                        };
                        let children = inner.run(None);
                        self.pos = content_start + marker_len;
                        let span = self.span(open_start, self.pos);
                        if marker_len == 2 {
                            out.push(Inline::Strong(Strong { children, span }));
                        } else {
                            out.push(Inline::Emphasis(Emphasis { children, span }));
                        }
                        text_start = self.pos;
                        continue;
                    }
                    self.pos += run;
                }
                b'!' if self.bytes.get(self.pos + 1) == Some(&b'[') => {
                    let open_start = self.pos;
                    if let Some((url, title, label_start, label_end, end)) =
                        self.parse_link_parts(open_start + 1)
                    {
                        flush(&mut out, text_start, open_start, self);
                        let alt = self.text[label_start..label_end].to_string();
                        self.pos = end;
                        out.push(Inline::Image(Image {
                            url,
                            title,
                            alt,
                            span: self.span(open_start, self.pos),
                        }));
                        text_start = self.pos;
                        continue;
                    }
                    self.pos += 1;
                }
                b'[' => {
                    let open_start = self.pos;
                    if let Some((url, title, label_start, label_end, end)) =
                        self.parse_link_parts(open_start)
                    {
                        flush(&mut out, text_start, open_start, self);
                        let inner_text = &self.text[label_start..label_end];
                        let mut inner = InlineParser {
                            text: inner_text,
                            bytes: inner_text.as_bytes(),
                            pos: 0,
                            base: self.base + byte_to_utf16(self.text, label_start),
                        };
                        let children = inner.run(None);
                        self.pos = end;
                        out.push(Inline::Link(Link {
                            url,
                            title,
                            children,
                            span: self.span(open_start, self.pos),
                        }));
                        text_start = self.pos;
                        continue;
                    }
                    self.pos += 1;
                }
                b'<' => {
                    let open_start = self.pos;
                    if let Some(end) = self.match_inline_html(open_start) {
                        flush(&mut out, text_start, open_start, self);
                        self.pos = end;
                        out.push(Inline::Html(InlineHtml {
                            value: self.text[open_start..end].to_string(),
                            span: self.span(open_start, end),
                        }));
                        text_start = self.pos;
                        continue;
                    }
                    self.pos += 1;
                }
                _ => self.pos += 1,
            }
        }
        flush(&mut out, text_start, self.pos, self);
        out
    }

    /// 在 `stop` 字符处判闭合（当前 `self.pos` 指向该字符）：单个字符。
    fn match_close(&self, close: char) -> Option<(usize, usize)> {
        if self.bytes.get(self.pos) == Some(&(close as u8)) {
            return Some((1, self.pos));
        }
        None
    }

    /// 找强调闭合标记：返回闭合标记起点（字节），须跳过转义与行内代码。
    fn find_emphasis_close(&self, ch: char, marker_len: usize) -> Option<usize> {
        let mut i = self.pos + marker_len;
        let bytes = self.bytes;
        while i < bytes.len() {
            if bytes[i] == b'\\' {
                i += 2;
                continue;
            }
            if bytes[i] == b'`' {
                let run = bytes[i..].iter().take_while(|&&c| c == b'`').count();
                let mut j = i + run;
                let mut closed = None;
                while j < bytes.len() {
                    if bytes[j] == b'`' {
                        let close_run = bytes[j..].iter().take_while(|&&c| c == b'`').count();
                        if close_run == run {
                            closed = Some(j);
                            break;
                        }
                        j += close_run;
                    } else {
                        j += 1;
                    }
                }
                i = closed.map_or(i + run, |close| close + run);
                continue;
            }
            if bytes[i] == ch as u8 {
                let run = bytes[i..].iter().take_while(|&&c| c == ch as u8).count();
                if run == marker_len {
                    if i == self.pos + marker_len {
                        return None; // 空内容不成立
                    }
                    return Some(i);
                }
                i += run;
                continue;
            }
            i += 1;
        }
        None
    }

    /// 解析 `[label](url "title")`：从 `open`（`[`）开始；返回
    /// `(url, title, label_start, label_end, 结束位置)`。
    fn parse_link_parts(
        &self,
        open: usize,
    ) -> Option<(String, Option<String>, usize, usize, usize)> {
        let bytes = self.bytes;
        if bytes.get(open) != Some(&b'[') {
            return None;
        }
        let label_start = open + 1;
        let mut i = label_start;
        let mut depth = 0usize;
        let mut label_end = None;
        while i < bytes.len() {
            match bytes[i] {
                b'\\' => i += 2,
                b'[' => {
                    depth += 1;
                    i += 1;
                }
                b']' => {
                    if depth == 0 {
                        label_end = Some(i);
                        break;
                    }
                    depth -= 1;
                    i += 1;
                }
                _ => i += 1,
            }
        }
        let label_end = label_end?;
        if bytes.get(label_end + 1) != Some(&b'(') {
            return None;
        }
        let dest_start = label_end + 2;
        let close = self.text[dest_start..].find(')')? + dest_start;
        let inside = &self.text[dest_start..close];
        let inside_trim = inside.trim();
        if inside_trim.is_empty() {
            return Some((String::new(), None, label_start, label_end, close + 1));
        }
        let (url_part, title_part) = split_destination(inside_trim);
        Some((url_part, title_part, label_start, label_end, close + 1))
    }

    /// 行内 HTML：注释 / 开标签 / 闭标签 / 自闭合。
    fn match_inline_html(&self, open: usize) -> Option<usize> {
        let rest = &self.text[open..];
        if let Some(stripped) = rest.strip_prefix("<!--") {
            let end = stripped.find("-->")?;
            return Some(open + 4 + end + 3);
        }
        let bytes = self.bytes;
        let next = *bytes.get(open + 1)?;
        if next == b'!' || next == b'?' {
            let end = rest.find('>')?;
            return Some(open + end + 1);
        }
        let closing = next == b'/';
        let name_start = open + if closing { 2 } else { 1 };
        let first = *bytes.get(name_start)?;
        if !first.is_ascii_alphabetic() {
            return None;
        }
        let mut i = name_start;
        while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'-') {
            i += 1;
        }
        if closing {
            while i < bytes.len() && bytes[i] == b' ' {
                i += 1;
            }
            return (bytes.get(i) == Some(&b'>')).then_some(i + 1);
        }
        // 开标签：到 `>` 为止（属性里不处理引号内的 `>`，M0 够用）。
        while i < bytes.len() {
            if bytes[i] == b'>' {
                return Some(i + 1);
            }
            i += 1;
        }
        None
    }
}

/// 拆分链接目标与可选标题：`url "title"` / `<url> 'title'` / `(url)`。
fn split_destination(inside: &str) -> (String, Option<String>) {
    let trimmed = inside.trim();
    if trimmed.starts_with('<') {
        if let Some(close) = trimmed.find('>') {
            let url = trimmed[1..close].to_string();
            let rest = trimmed[close + 1..].trim();
            return (url, parse_title(rest));
        }
    }
    let mut parts = trimmed.splitn(2, char::is_whitespace);
    let url = parts.next().unwrap_or("").to_string();
    let title = parts.next().map(str::trim).and_then(parse_title);
    (url, title)
}

fn parse_title(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.len() < 2 {
        return None;
    }
    let bytes = raw.as_bytes();
    let (open, close) = (bytes[0], bytes[raw.len() - 1]);
    let ok = matches!((open, close), (b'"', b'"') | (b'\'', b'\'') | (b'(', b')'));
    ok.then(|| raw[1..raw.len() - 1].to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::blocks::BlockKind;

    #[test]
    fn empty_and_whitespace_documents_have_no_blocks() {
        assert!(parse_document("").blocks.is_empty());
        assert!(parse_document("   \n\n\t\n").blocks.is_empty());
        assert!(parse_document("").ast.children.is_empty());
    }

    #[test]
    fn headings_and_paragraphs_with_block_offsets() {
        let md = "# Title\n\nintro\n\n## Second\n";
        let doc = parse_document(md);
        let kinds: Vec<BlockKind> = doc.blocks.iter().map(|b| b.kind).collect();
        assert_eq!(
            kinds,
            vec![BlockKind::Heading, BlockKind::Paragraph, BlockKind::Heading]
        );
        assert_eq!((doc.blocks[0].from, doc.blocks[0].to), (0, 7));
        assert_eq!(doc.blocks[0].attrs.level, Some(1));
        assert_eq!((doc.blocks[1].from, doc.blocks[1].to), (9, 14));
        assert_eq!((doc.blocks[2].from, doc.blocks[2].to), (16, 25));
        assert_eq!(crate::text::slice_utf16(md, 0, 7), Some("# Title"));
    }

    #[test]
    fn fenced_code_block_lang_and_value() {
        let md = "before\n\n```rust\nfn main() {}\nlet x = 1;\n```\n\nafter\n";
        let doc = parse_document(md);
        let code = doc
            .ast
            .children
            .iter()
            .find_map(|b| match b {
                Block::Code(c) => Some(c),
                _ => None,
            })
            .expect("code block");
        assert_eq!(code.lang, "rust");
        assert!(code.fenced);
        assert_eq!(code.value, "fn main() {}\nlet x = 1;");
        let info = doc
            .blocks
            .iter()
            .find(|b| b.kind == BlockKind::Code)
            .expect("code info");
        assert_eq!(info.attrs.lang.as_deref(), Some("rust"));
        assert_eq!(info.attrs.fenced, Some(true));
        assert_eq!(
            crate::text::slice_utf16(md, info.from, info.to),
            Some("```rust\nfn main() {}\nlet x = 1;\n```")
        );
    }

    #[test]
    fn unclosed_fence_runs_to_end_and_tilde_fence() {
        let doc = parse_document("~~~\ncode\n");
        assert_eq!(doc.blocks.len(), 1);
        assert_eq!(doc.blocks[0].kind, BlockKind::Code);
        let Block::Code(code) = &doc.ast.children[0] else {
            panic!("expected code");
        };
        assert_eq!(code.value, "code");
    }

    #[test]
    fn thematic_break_vs_setext() {
        let hr = parse_document("---\n");
        assert_eq!(
            hr.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
            vec![BlockKind::ThematicBreak]
        );
        let setext = parse_document("Title\n---\n");
        assert_eq!(
            setext.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
            vec![BlockKind::Heading]
        );
        assert_eq!(setext.blocks[0].attrs.level, Some(2));
        let h1 = parse_document("Alpha\n=====\n");
        assert_eq!(h1.blocks[0].attrs.level, Some(1));
    }

    #[test]
    fn front_matter_is_a_block_and_not_a_heading() {
        let md = "---\ntitle: x\ntags: [a, b]\n---\n\n# H1\n\npara\n";
        let doc = parse_document(md);
        assert_eq!(
            doc.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
            vec![
                BlockKind::Frontmatter,
                BlockKind::Heading,
                BlockKind::Paragraph
            ]
        );
        assert_eq!((doc.blocks[0].from, doc.blocks[0].to), (0, 29));
        assert_eq!(
            crate::text::slice_utf16(md, 0, 29),
            Some("---\ntitle: x\ntags: [a, b]\n---")
        );
        assert_eq!(
            crate::text::slice_utf16(md, doc.blocks[1].from, doc.blocks[1].to),
            Some("# H1")
        );
    }

    #[test]
    fn start_hr_and_setext_like_line_are_not_front_matter() {
        let doc = parse_document("---\n\n# H1\n");
        assert_eq!(
            doc.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
            vec![BlockKind::ThematicBreak, BlockKind::Heading]
        );
        let doc = parse_document("---\ntitle: x\n");
        assert_eq!(
            doc.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
            vec![BlockKind::ThematicBreak, BlockKind::Paragraph]
        );
    }

    #[test]
    fn crlf_offsets_match_original_text() {
        let md = "# H1\r\n\r\npara\r\nline2\r\n";
        let doc = parse_document(md);
        assert_eq!((doc.blocks[0].from, doc.blocks[0].to), (0, 4));
        assert_eq!(crate::text::slice_utf16(md, 0, 4), Some("# H1"));
        assert_eq!(
            crate::text::slice_utf16(md, doc.blocks[1].from, doc.blocks[1].to),
            Some("para\r\nline2")
        );
        let Block::Paragraph(p) = &doc.ast.children[1] else {
            panic!("paragraph");
        };
        assert!(p.children.iter().any(|c| matches!(c, Inline::SoftBreak(_))));
    }

    #[test]
    fn inline_markup_is_parsed_into_nodes() {
        let md =
            "**bold** and *em* and `code` and [x](https://a.b \"T\") and ![alt](i.png) and $x+1$\n";
        let doc = parse_document(md);
        let Block::Paragraph(p) = &doc.ast.children[0] else {
            panic!("paragraph");
        };
        assert!(matches!(p.children[0], Inline::Strong(_)));
        assert!(p.children.iter().any(|c| matches!(c, Inline::Emphasis(_))));
        assert!(
            p.children
                .iter()
                .any(|c| matches!(c, Inline::Code(code) if code.value == "code"))
        );
        assert!(p.children.iter().any(|c| matches!(c, Inline::Link(link) if link.url == "https://a.b" && link.title.as_deref() == Some("T"))));
        assert!(
            p.children
                .iter()
                .any(|c| matches!(c, Inline::Image(img) if img.url == "i.png" && img.alt == "alt"))
        );
        assert!(
            p.children
                .iter()
                .any(|c| matches!(c, Inline::InlineMath(m) if m.value == "x+1"))
        );
    }

    #[test]
    fn escaped_characters_are_decoded() {
        let doc = parse_document("a \\*not em\\* b\n");
        let Block::Paragraph(p) = &doc.ast.children[0] else {
            panic!("paragraph");
        };
        assert!(p.children.iter().all(|c| !matches!(c, Inline::Emphasis(_))));
        let text: String = p
            .children
            .iter()
            .filter_map(|c| match c {
                Inline::Text(t) => Some(t.value.as_str()),
                _ => None,
            })
            .collect();
        assert_eq!(text, "a *not em* b");
    }

    #[test]
    fn inline_html_is_kept_as_node() {
        let doc = parse_document("# a <b>bold</b> c\n");
        let Block::Heading(h) = &doc.ast.children[0] else {
            panic!("heading");
        };
        assert!(
            h.children
                .iter()
                .any(|c| matches!(c, Inline::Html(html) if html.value == "<b>"))
        );
        assert!(
            h.children
                .iter()
                .any(|c| matches!(c, Inline::Html(html) if html.value == "</b>"))
        );
    }

    #[test]
    fn blocks_do_not_overlap_and_slices_are_valid() {
        let md = "# A\n\npara one\npara two\n\n> quote\n\n- item\n\n```\ncode\n```\n";
        let doc = parse_document(md);
        let mut prev_to = 0u32;
        for block in &doc.blocks {
            assert!(block.to >= block.from);
            assert!(
                block.from >= prev_to || block.kind == BlockKind::Paragraph,
                "overlap on {block:?}"
            );
            prev_to = block.to;
            assert!(crate::text::slice_utf16(md, block.from, block.to).is_some());
        }
    }
}
