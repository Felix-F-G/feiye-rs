//! R2-5 属性测试（export 侧，确定性种子）：生成随机 Markdown → `export_html` 必须成功，
//! 且产物满足零脚本/CSP/结构不变量（不依赖实现细节，不重复 oracle 逐字段断言）。

#[path = "../../md-core/tests/support/prop.rs"]
mod prop;

use fye_export::{EXPORT_CSP, ExportOptions, ExportResult, export_html};
use prop::{Eol, GenOptions, Rng, generate_markdown};

#[test]
fn property_export_html_zero_script_and_csp() {
    let eols = [Eol::Lf, Eol::Crlf, Eol::Mixed];
    let mut checked = 0usize;
    for seed in 1..=80u64 {
        let eol = eols[(seed as usize) % eols.len()];
        let options = GenOptions {
            eol,
            bom: seed % 13 == 0,
            frontmatter: seed % 9 == 0,
        };
        let source = generate_markdown(&mut Rng::new(seed), &options);
        let mut export_options = ExportOptions::oracle_base();
        export_options.print = seed % 5 == 0;
        let result = export_html(&source, &export_options);
        let artifact = match result {
            ExportResult::Ok { value, .. } => value,
            ExportResult::Err { code, message, .. } => {
                panic!("seed {seed}: export_html 不应失败（{code:?}: {message}）")
            }
        };
        let html = &artifact.html;
        assert!(
            html.starts_with("<!doctype html>"),
            "seed {seed}: 缺 doctype"
        );
        assert!(
            html.contains(&format!(
                "content=\"{}\"",
                fye_export::escape_html(EXPORT_CSP)
            )),
            "seed {seed}: CSP 不是逐字常量"
        );
        assert!(
            !html.contains("<script") && !html.contains("</script"),
            "seed {seed}: 导出 HTML 必须零脚本"
        );
        assert!(!artifact.title.is_empty(), "seed {seed}: title 不应为空");
        assert!(
            html.contains("<html") && html.contains("</html>"),
            "seed {seed}: 不是完整 HTML 文档"
        );
        checked += 1;
    }
    assert_eq!(checked, 80);
}
