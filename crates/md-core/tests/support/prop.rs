//! 确定性伪随机生成器（R2-5 属性测试用；无外部依赖）。
//!
//! 不引入 `proptest`/`quickcheck` 等重依赖：固定种子 + xorshift64* 足够做可复现的属性测试，
//! 失败时按 `seed` 复现（每个属性打印 seed 范围）。生成器只产**文档文本**，不依赖被测实现细节。

#![allow(dead_code)]

/// xorshift64* 伪随机数发生器（确定性；固定种子可复现）。
pub struct Rng {
    state: u64,
}

impl Rng {
    /// 新建（seed 0 映射为 1，避免全零状态）。
    pub fn new(seed: u64) -> Self {
        Self { state: seed.max(1) }
    }

    /// 下一个 64 位随机数。
    pub fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    /// `[0, n)` 的随机下标（`n == 0` 时返回 0）。
    pub fn below(&mut self, n: usize) -> usize {
        if n == 0 {
            0
        } else {
            (self.next_u64() % n as u64) as usize
        }
    }

    /// `percent`% 概率为真。
    pub fn chance(&mut self, percent: u64) -> bool {
        self.next_u64() % 100 < percent
    }

    /// 从切片里随机取一个元素（空切片 panic）。
    pub fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        &items[self.below(items.len())]
    }
}

/// 行尾风格。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Eol {
    /// 全 LF。
    Lf,
    /// 全 CRLF。
    Crlf,
    /// 逐行混合 `\n` / `\r\n` / `\r`。
    Mixed,
}

/// 生成选项。
#[derive(Debug, Clone, Copy)]
pub struct GenOptions {
    /// 行尾风格。
    pub eol: Eol,
    /// 是否加 UTF-8 BOM（仅在无 front matter 时用；有 front matter 的 BOM 由显式夹具覆盖）。
    pub bom: bool,
    /// 是否生成文首 front matter。
    pub frontmatter: bool,
}

impl Default for GenOptions {
    fn default() -> Self {
        Self {
            eol: Eol::Lf,
            bom: false,
            frontmatter: false,
        }
    }
}

fn join(lines: &[String], eol: Eol, rng: &mut Rng) -> String {
    let mut out = String::new();
    for (index, line) in lines.iter().enumerate() {
        out.push_str(line);
        if index + 1 < lines.len() || !lines.is_empty() {
            match eol {
                Eol::Lf => out.push('\n'),
                Eol::Crlf => out.push_str("\r\n"),
                Eol::Mixed => match rng.below(3) {
                    0 => out.push('\n'),
                    1 => out.push_str("\r\n"),
                    _ => out.push('\r'),
                },
            }
        }
    }
    out
}

const WORDS: &[&str] = &[
    "alpha", "beta", "gamma", "delta", "hello", "world", "code", "markdown", "foo", "bar",
];
const CJK_WORDS: &[&str] = &[
    "中文", "标题", "段落", "脚注", "表格", "链接", "高亮", "粗体",
];
const EMOJIS: &[&str] = &["😀", "🚀", "✨", "🧪"];

fn word(rng: &mut Rng) -> String {
    match rng.below(4) {
        0 => (*rng.pick(CJK_WORDS)).to_string(),
        1 => (*rng.pick(EMOJIS)).to_string(),
        _ => (*rng.pick(WORDS)).to_string(),
    }
}

/// 行内片段（避免生成行内 HTML 里嵌脚注等会让「AST 路线 vs 文本路线」口径分叉的组合）。
fn inline(rng: &mut Rng) -> String {
    let pieces = 1 + rng.below(4);
    let mut out = String::new();
    for _ in 0..pieces {
        if !out.is_empty() {
            out.push(' ');
        }
        let fragment = match rng.below(18) {
            0 => word(rng),
            1 => format!("**{}**", word(rng)),
            2 => format!("*{}*", word(rng)),
            3 => format!("`{}`", word(rng)),
            4 => format!("[{}](https://example.com/{})", word(rng), word(rng)),
            5 => format!("![{}](img.png)", word(rng)),
            6 => format!("![{}](img.png ={})", word(rng), 100 + rng.below(400)),
            7 => format!("${}$", word(rng)),
            8 => format!("=={}== ", word(rng)).trim_end().to_string(),
            9 => format!("H~{}~O", 2 + rng.below(3)),
            10 => format!("x^{}^", 2 + rng.below(3)),
            11 => format!("<kbd>{}</kbd>", word(rng)),
            12 => "<!-- 注释 -->".to_string(),
            13 => "\\*转义\\*".to_string(),
            14 => "&amp; &#x1F600; &nope;".to_string(),
            15 => "[^fn1]".to_string(),
            16 => "[ref][lbl]".to_string(),
            _ => word(rng),
        };
        out.push_str(&fragment);
    }
    out
}

/// 生成一个 Markdown 文档（多块；覆盖标题/段落/代码/分隔线/引用/列表/表格/脚注/链接定义/HTML/
/// front matter；行内覆盖强调/代码/链接/图片宽度/公式/高亮/上下标/HTML/转义/实体/脚注引用/引用式链接）。
pub fn generate_markdown(rng: &mut Rng, options: &GenOptions) -> String {
    let mut lines: Vec<String> = Vec::new();
    if options.frontmatter {
        lines.push("---".to_string());
        lines.push(format!("title: {}", word(rng)));
        lines.push("tags:".to_string());
        lines.push(format!("  - {}", (*rng.pick(WORDS))));
        lines.push(format!("  - {}", (*rng.pick(WORDS))));
        lines.push(format!("draft: {}", rng.chance(50)));
        lines.push("---".to_string());
        lines.push(String::new());
    }
    let blocks = 2 + rng.below(6);
    for _ in 0..blocks {
        match rng.below(12) {
            0 => {
                let level = 1 + rng.below(6);
                lines.push(format!("{} {}", "#".repeat(level), inline(rng)));
                lines.push(String::new());
            }
            1 => {
                let count = 1 + rng.below(3);
                for index in 0..count {
                    let mut line = inline(rng);
                    if index + 1 < count && rng.chance(25) {
                        line.push_str("  "); // 硬换行（行尾两空格）
                    }
                    lines.push(line);
                }
                lines.push(String::new());
            }
            2 => {
                let lang = (*rng.pick(&["js", "rust", "md", "text", ""])).to_string();
                lines.push(format!("```{lang}"));
                for _ in 0..1 + rng.below(3) {
                    lines.push(format!("{} // {}", word(rng), word(rng)));
                }
                lines.push("```".to_string());
                lines.push(String::new());
            }
            3 => {
                lines.push((*rng.pick(&["---", "***", "___"])).to_string());
                lines.push(String::new());
            }
            4 => {
                lines.push(format!("> {}", inline(rng)));
                if rng.chance(50) {
                    lines.push(">".to_string());
                    lines.push(format!("> > {}", inline(rng)));
                }
                lines.push(String::new());
            }
            5 => {
                let ordered = rng.chance(50);
                let items = 2 + rng.below(3);
                for index in 0..items {
                    let marker = if ordered {
                        format!("{}.", index + 1)
                    } else {
                        "-".to_string()
                    };
                    let task = if !ordered && rng.chance(30) {
                        if rng.chance(50) {
                            "[x] ".to_string()
                        } else {
                            "[ ] ".to_string()
                        }
                    } else {
                        String::new()
                    };
                    lines.push(format!("{marker} {task}{}", inline(rng)));
                    if rng.chance(35) {
                        lines.push(format!("  - {}", inline(rng)));
                    }
                }
                lines.push(String::new());
            }
            6 => {
                let align =
                    (*rng.pick(&[":--- | ---:", "--- | :---: | ---", ":--- | ---"])).to_string();
                let columns = align.matches('|').count() + 1;
                let header: Vec<String> = (0..columns).map(|_| word(rng)).collect();
                lines.push(format!("| {} |", header.join(" | ")));
                lines.push(format!("| {align} |"));
                for _ in 0..1 + rng.below(2) {
                    let cells: Vec<String> = (0..columns)
                        .map(|_| {
                            if rng.chance(20) {
                                "a \\| b".to_string()
                            } else {
                                word(rng)
                            }
                        })
                        .collect();
                    lines.push(format!("| {} |", cells.join(" | ")));
                }
                lines.push(String::new());
            }
            7 => {
                lines.push(format!("[^fn1]: {}", inline(rng)));
                lines.push(String::new());
            }
            8 => {
                lines.push(format!(
                    "[lbl]: https://example.com/{} \"标题 {}\"",
                    word(rng),
                    word(rng)
                ));
                lines.push(String::new());
            }
            9 => {
                lines.push(format!(
                    "<details>\n<summary>{}</summary>\n\n{}\n\n</details>",
                    word(rng),
                    inline(rng)
                ));
                lines.push(String::new());
            }
            10 => {
                lines.push(format!("<div class=\"callout\">{}</div>", inline(rng)));
                lines.push(String::new());
            }
            _ => {
                lines.push(inline(rng));
                lines.push(String::new());
            }
        }
    }
    let mut text = join(&lines, options.eol, rng);
    // 去掉末尾多余的空行（保留一个结尾换行；空文档允许无换行）。
    while text.ends_with("\n\n") || text.ends_with("\r\n\r\n") || text.ends_with("\r\r") {
        let trim = if text.ends_with("\r\n\r\n") { 4 } else { 2 };
        text.truncate(text.len() - trim);
    }
    if options.bom {
        text.insert(0, '\u{FEFF}');
    }
    text
}

/// 生成一份大文档（约 `sections` 节，每节标题 + 段落 + 列表 + 围栏；用于规模/不变量测试，不进快照）。
pub fn generate_large_markdown(sections: usize) -> String {
    let mut out = String::with_capacity(sections * 64);
    for index in 0..sections {
        out.push_str(&format!("## 第 {index} 节\n\n"));
        out.push_str("正文一行，含 **粗体** 与 `行内代码`。\n");
        out.push_str("更多正文。\n\n");
        out.push_str("- 列表项一\n- 列表项二\n\n");
        out.push_str("```js\nconst x = 1;\n```\n\n");
    }
    out
}
