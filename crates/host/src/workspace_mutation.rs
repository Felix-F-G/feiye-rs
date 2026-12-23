//! 文件树写操作的规则单源（R4-1b2；对齐旧 `packages/host/src/workspace-mutation.ts`，M1-189 / ADR-0025 裁决③④）。
//!
//! 硬约束：**纯函数、不碰 fs**。存在性与目录列表由调用方（`workspace.rs` 执行器）注入；本模块
//! 只做命名校验 / 同名判定 / 唯一命名 / 根内判定，可脱离文件系统单测。
//!
//! - 非法名：非空、八个非法字符 `\ / : * ? " < > |`、控制字符、不以空格/句点结尾、不是 `.`/`..`、
//!   不是 Windows 保留设备名（`con`/`prn`/`aux`/`nul`/`com1`..`com9`/`lpt1`..`lpt9`；不分大小写、
//!   带不带扩展名都算；`COM0`/`LPT10`/`conifer.md` 放行）；**不 trim**（`" a.md"` 合法）。
//! - 同名：Win32 大小写不敏感（`Readme.md` ≡ `readme.md`）；跨类型同命名空间（同名文件夹挡文件）。
//! - 唯一命名：`未命名.md` → `未命名 2.md`（序号在扩展名前）；无扩展名 `notes` → `notes 2`；
//!   `.md` 这类隐藏名整段当主干。
//! - 根内判定：按段解析（吃 `.`/`..`、长路径前缀、UNC）；`C:\docs` 不是 `C:\docs2` 的前缀；
//!   大小写按 `case_fold`（缺省 true＝Win32；mac/Linux 执行器传 false，`/Users` 与 `/users` 是两个目录）。
//!   根自身算「在根内」——「不许删/改根自己」由执行器单独拦。

/// Windows 文件名里不允许出现的八个字符（ADR-0025 裁决③）。
pub const INVALID_NAME_CHARS: &str = "\\/:*?\"<>|";

/// Windows 保留设备名（小写；带不带扩展名都算）。
const RESERVED_DEVICE_NAMES: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

fn name_stem(name: &str) -> &str {
    let stem = match name.find('.') {
        Some(dot) => &name[..dot],
        None => name,
    };
    stem.trim_end()
}

/// 校验条目名（旧 `validateEntryName`）：合法返回 `None`，非法返回**给用户看的原因**
/// （直接进 `invalid-name.reason`）。不改大小写、不做 trim。
pub fn validate_entry_name(name: &str) -> Option<String> {
    if name.is_empty() {
        return Some("名字不能为空".to_string());
    }
    if name.chars().any(|c| (c as u32) <= 0x1f) {
        return Some("名字不能包含控制字符".to_string());
    }
    if INVALID_NAME_CHARS.chars().any(|c| name.contains(c)) {
        let joined = INVALID_NAME_CHARS
            .chars()
            .map(String::from)
            .collect::<Vec<_>>()
            .join(" ");
        return Some(format!("名字不能包含以下字符：{joined}"));
    }
    if name == "." || name == ".." {
        return Some("名字不能是 . 或 ..".to_string());
    }
    if name.ends_with(' ') || name.ends_with('.') {
        return Some("名字不能以空格或句点结尾".to_string());
    }
    let stem = name_stem(name);
    if RESERVED_DEVICE_NAMES.contains(&stem.to_lowercase().as_str()) {
        return Some(format!("「{stem}」是 Windows 保留设备名，不能用作文件名"));
    }
    None
}

/// 同目录下是否已有同名条目（旧 `hasEntryName`；Win32 大小写不敏感，按小写折叠比较）。
pub fn has_entry_name(existing: &[String], name: &str) -> bool {
    let key = name.to_lowercase();
    existing.iter().any(|entry| entry.to_lowercase() == key)
}

/// 撞名时定序号（旧 `uniqueEntryName`）：`未命名.md` → `未命名 2.md` → `未命名 3.md`
/// （序号在扩展名前）；无扩展名的目录 `notes` → `notes 2`。不撞名原样返回。
pub fn unique_entry_name(base: &str, existing: &[String]) -> String {
    if !has_entry_name(existing, base) {
        return base.to_string();
    }
    let dot = base.rfind('.');
    // dot == 0 是 `.md` 这类隐藏名，整段当主干，不加扩展名
    let (stem, extension) = match dot {
        Some(index) if index > 0 => (&base[..index], &base[index..]),
        _ => (base, ""),
    };
    let mut index = 2usize;
    loop {
        let candidate = format!("{stem} {index}{extension}");
        if !has_entry_name(existing, &candidate) {
            return candidate;
        }
        index += 1;
    }
}

/// 路径拆成锚 + 段（旧 `splitPath`）：`anchor` 是不可再往上退的锚（`c:` / `\\server\share` / `\`），
/// `parts` 是锚之后的段。相对路径返回 `None`。正斜杠也按分隔符处理（容器单测用 POSIX 临时目录）。
fn split_path(path: &str) -> Option<(String, Vec<String>)> {
    let (prefix, unqualified) = crate::asset_url::split_long_prefix(path);
    // `\\?\UNC\server\share` 还原成 `\\server\share` 再拆，否则锚会丢
    let restored = if prefix == "\\\\?\\UNC\\" {
        format!("\\\\{unqualified}")
    } else {
        unqualified.to_string()
    };
    let normalized = restored.replace('/', "\\");
    if let Some(rest) = normalized.strip_prefix("\\\\") {
        let segments: Vec<&str> = rest.split('\\').filter(|s| !s.is_empty()).collect();
        // UNC 根至少要有 server + share 两段，少一段不是合法绝对路径
        if segments.len() < 2 {
            return None;
        }
        return Some((
            format!("\\\\{}\\{}", segments[0], segments[1]),
            segments[2..].iter().map(|s| (*s).to_string()).collect(),
        ));
    }
    let bytes = normalized.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let anchor = normalized[..2].to_string();
        let parts = normalized[2..]
            .split('\\')
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect();
        return Some((anchor, parts));
    }
    if let Some(rest) = normalized.strip_prefix('\\') {
        let parts = rest
            .split('\\')
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect();
        return Some(("\\".to_string(), parts));
    }
    None
}

/// 吃掉 `.`、解掉 `..`；`..` 退到锚外面即判出（返回 `None`）。
fn resolve_parts(parts: &[String], case_fold: bool) -> Option<Vec<String>> {
    let mut resolved: Vec<String> = Vec::new();
    for part in parts {
        if part == "." {
            continue;
        }
        if part == ".." {
            if resolved.is_empty() {
                return None;
            }
            resolved.pop();
            continue;
        }
        resolved.push(if case_fold {
            part.to_lowercase()
        } else {
            part.clone()
        });
    }
    Some(resolved)
}

/// `target` 相对 `root` 的剩余段；判不出（相对路径、盘/UNC 锚不同、跳出锚）返回 `None`。
/// 走段解析而不是字符串前缀比较——`C:\docs` 不是 `C:\docs2` 的前缀，中段 `..` 要真解析。
fn relative_to_root(root: &str, target: &str, case_fold: bool) -> Option<Vec<String>> {
    let (root_anchor, root_parts) = split_path(root)?;
    let (target_anchor, target_parts) = split_path(target)?;
    let root_anchor = if case_fold {
        root_anchor.to_lowercase()
    } else {
        root_anchor
    };
    let target_anchor = if case_fold {
        target_anchor.to_lowercase()
    } else {
        target_anchor
    };
    if root_anchor != target_anchor {
        return None;
    }
    let root_tail = resolve_parts(&root_parts, case_fold)?;
    let target_tail = resolve_parts(&target_parts, case_fold)?;
    if target_tail.len() < root_tail.len() {
        return None;
    }
    for (index, root_part) in root_tail.iter().enumerate() {
        if target_tail[index] != *root_part {
            return None;
        }
    }
    Some(target_tail[root_tail.len()..].to_vec())
}

/// `target` 是否在 `root` 内（含根自身；旧 `isWithinRoot`）。`case_fold` 缺省 Win32 口径由调用方传。
///
/// 根自身也算「在根内」——「不许删/改根自己」由执行器单独拦，别在这里混成一件事。
pub fn is_within_root(root: &str, target: &str, case_fold: bool) -> bool {
    relative_to_root(root, target, case_fold).is_some()
}

/// `target` 是否就是工作区根（`C:\docs` 与 `c:\DOCS\` 同真；口径同 `isWithinRoot`；旧 `isWorkspaceRoot`）。
pub fn is_workspace_root(root: &str, target: &str, case_fold: bool) -> bool {
    relative_to_root(root, target, case_fold).is_some_and(|relative| relative.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| (*item).to_string()).collect()
    }

    #[test]
    fn invalid_names_match_old_rules() {
        // 八个非法字符逐个判 invalid（每种都给出原因）
        for ch in INVALID_NAME_CHARS.chars() {
            let reason = validate_entry_name(&format!("a{ch}b.md"));
            assert!(reason.is_some(), "字符 {ch} 应判非法");
        }
        assert_eq!(INVALID_NAME_CHARS, "\\/:*?\"<>|");
        // 空名、纯空白名、结尾句点、结尾空格、./.. 都非法
        for name in ["", "   ", "note.", "note ", ".", ".."] {
            assert!(validate_entry_name(name).is_some(), "{name:?}");
        }
        // Windows 保留设备名不分大小写、无论有无扩展名
        for name in [
            "CON",
            "con.txt",
            "Com1",
            "LPT9",
            "nul",
            "AUX.md",
            "com9.tar.gz",
        ] {
            assert!(validate_entry_name(name).is_some(), "{name}");
        }
        // 合法近邻名放行
        for name in [
            "COM0",
            "LPT10",
            "conifer.md",
            "笔记.md",
            "未命名.md",
            "a b.md",
            ".md",
        ] {
            assert_eq!(validate_entry_name(name), None, "{name}");
        }
        // 原因文案（抽样）
        assert_eq!(validate_entry_name("").as_deref(), Some("名字不能为空"));
        assert_eq!(
            validate_entry_name("a\nb").as_deref(),
            Some("名字不能包含控制字符")
        );
        assert_eq!(
            validate_entry_name("a:b.md").as_deref(),
            Some("名字不能包含以下字符：\\ / : * ? \" < > |")
        );
        assert_eq!(
            validate_entry_name("con.txt").as_deref(),
            Some("「con」是 Windows 保留设备名，不能用作文件名")
        );
    }

    #[test]
    fn entry_name_lookup_is_case_insensitive() {
        assert!(has_entry_name(&names(&["Readme.md"]), "readme.md"));
        assert!(has_entry_name(&names(&["readme.md"]), "README.MD"));
        assert!(!has_entry_name(&names(&["notes"]), "notes.md"));
    }

    #[test]
    fn unique_entry_name_increments_before_extension() {
        assert_eq!(unique_entry_name("未命名.md", &names(&[])), "未命名.md");
        assert_eq!(
            unique_entry_name("未命名.md", &names(&["别的.md"])),
            "未命名.md"
        );
        assert_eq!(
            unique_entry_name("未命名.md", &names(&["未命名.md"])),
            "未命名 2.md"
        );
        assert_eq!(
            unique_entry_name("未命名.md", &names(&["未命名.md", "未命名 2.md"])),
            "未命名 3.md"
        );
        assert_eq!(unique_entry_name("a.b.md", &names(&["a.b.md"])), "a.b 2.md");
        assert_eq!(unique_entry_name("notes", &names(&["notes"])), "notes 2");
        assert_eq!(unique_entry_name("notes", &names(&["NOTES"])), "notes 2");
        // `.md` 这类隐藏名整段当主干
        assert_eq!(unique_entry_name(".md", &names(&[".md"])), ".md 2");
    }

    #[test]
    fn root_predicates_match_old_vectors() {
        // 根内放行；根自身也算根内（删根由执行器单独拦）
        assert!(is_within_root("C:\\docs", "C:\\docs\\a.md", true));
        assert!(is_within_root("C:\\docs", "C:\\docs\\sub\\a.md", true));
        assert!(is_within_root("C:\\docs", "C:\\docs", true));
        // 中段 `..` 逃逸必须判出
        assert!(!is_within_root(
            "C:\\docs",
            "C:\\docs\\dir\\..\\..\\x.md",
            true
        ));
        assert!(!is_within_root("C:\\docs", "C:\\docs\\..\\x.md", true));
        assert!(is_within_root("C:\\docs", "C:\\docs\\sub\\..\\a.md", true));
        // 绝对路径跳出、盘符跳转、相对路径都拒
        assert!(!is_within_root("C:\\docs", "C:\\other\\a.md", true));
        assert!(!is_within_root("C:\\docs", "D:\\docs\\a.md", true));
        assert!(!is_within_root("C:\\docs", "a.md", true));
        assert!(!is_within_root("C:\\docs", "..\\a.md", true));
        // 大小写不敏感（Win32）
        assert!(is_within_root("C:\\Docs", "c:\\docs\\a.md", true));
        // 长路径前缀剥离后参与比较；UNC 前缀合法
        assert!(is_within_root("C:\\docs", "\\\\?\\C:\\docs\\a.md", true));
        assert!(is_within_root(
            "\\\\server\\share\\docs",
            "\\\\?\\UNC\\server\\share\\docs\\a.md",
            true
        ));
        assert!(is_within_root(
            "\\\\server\\share\\docs",
            "\\\\server\\share\\docs\\sub\\a.md",
            true
        ));
        assert!(!is_within_root(
            "\\\\server\\share\\docs",
            "\\\\server\\share\\other\\a.md",
            true
        ));
        // 前后缀相似不算根内
        assert!(!is_within_root("C:\\docs", "C:\\docs2\\a.md", true));
        // isWorkspaceRoot 只在完全相同（含大小写折叠）时为真
        assert!(is_workspace_root("C:\\docs", "c:\\DOCS", true));
        assert!(is_workspace_root("C:\\docs\\", "C:\\docs", true));
        assert!(!is_workspace_root("C:\\docs", "C:\\docs\\a.md", true));
    }

    #[test]
    fn strict_compare_for_non_windows_platforms() {
        // 非 Windows 严格比较：`/Users` 与 `/users` 是两个目录
        assert!(!is_within_root(
            "/Users/me/docs",
            "/users/me/docs/a.md",
            false
        ));
        assert!(is_within_root(
            "/Users/me/docs",
            "/Users/me/docs/a.md",
            false
        ));
        assert!(!is_workspace_root(
            "/Users/me/docs",
            "/users/me/docs",
            false
        ));
        assert!(is_workspace_root(
            "/Users/me/docs",
            "/Users/me/docs/",
            false
        ));
        // 严格口径下中段 `..` 仍要真解析、跳出仍判出
        assert!(is_within_root(
            "/Users/me/docs",
            "/Users/me/docs/sub/../a.md",
            false
        ));
        assert!(!is_within_root(
            "/Users/me/docs",
            "/Users/me/docs/../other/a.md",
            false
        ));
        // 缺省（Win32 口径）仍大小写不敏感
        assert!(is_within_root(
            "/Users/me/docs",
            "/users/me/docs/a.md",
            true
        ));
        assert!(is_workspace_root("/Users/me/docs", "/users/me/docs", true));
    }
}
