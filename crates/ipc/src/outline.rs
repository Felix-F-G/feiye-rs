//! 大纲构建分组（旧 `outline.build` / `host:outline:build`）。
//!
//! 返回形状就是旧 host 引擎的 `OutlineData`（键已按 `tabId:id` 打好）。

use serde::{Deserialize, Serialize};

/// `host_outline_build` 入参（旧 `{ tabId, text }`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutlineBuildInput {
    pub tab_id: String,
    pub text: String,
}

/// 空态（旧 `OutlineEmptyState`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OutlineEmptyState {
    DocumentEmpty,
    NoHeadings,
    Ready,
    Loading,
}

/// 大纲节点（旧 `OutlineEntry`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutlineEntry {
    /// `tabId:id`——React key、高亮比较、DOM data 属性都用它。
    pub key: String,
    /// 文档内唯一的 GitHub 锚点（与导出 `<h* id>` 同源）。
    pub id: String,
    pub level: u32,
    pub text: String,
    /// 标题起点，跳转只喂这个给 `goToBlock`。
    pub from: u32,
    pub to: u32,
    /// 树深（0 起），缩进用。
    pub depth: u32,
    pub children: Vec<OutlineEntry>,
}

/// 大纲数据（旧 `OutlineData`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutlineData {
    pub tab_id: String,
    pub roots: Vec<OutlineEntry>,
    /// 文档顺序的扁平表：找「当前标题」只遍历这一个。
    pub flat: Vec<OutlineEntry>,
    pub empty: OutlineEmptyState,
}

/// `host_outline_build` 响应（旧 `OutlineData`）。
pub type OutlineBuildResponse = OutlineData;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn outline_data_is_recursive_and_camel_case() {
        let leaf = OutlineEntry {
            key: "t1:h2".into(),
            id: "h2".into(),
            level: 2,
            text: "小节".into(),
            from: 10,
            to: 14,
            depth: 1,
            children: vec![],
        };
        let data = OutlineData {
            tab_id: "t1".into(),
            roots: vec![OutlineEntry {
                key: "t1:h1".into(),
                id: "h1".into(),
                level: 1,
                text: "标题".into(),
                from: 0,
                to: 5,
                depth: 0,
                children: vec![leaf.clone()],
            }],
            flat: vec![leaf],
            empty: OutlineEmptyState::Ready,
        };
        let value = serde_json::to_value(&data).unwrap();
        assert_eq!(value["tabId"], "t1");
        assert_eq!(value["empty"], "ready");
        assert_eq!(value["roots"][0]["children"][0]["key"], "t1:h2");
        assert_eq!(value["flat"][0]["text"], "小节");
        let back: OutlineData = serde_json::from_value(value).unwrap();
        assert_eq!(back, data);
    }

    #[test]
    fn empty_states_are_kebab_case() {
        for (state, text) in [
            (OutlineEmptyState::DocumentEmpty, "document-empty"),
            (OutlineEmptyState::NoHeadings, "no-headings"),
            (OutlineEmptyState::Ready, "ready"),
            (OutlineEmptyState::Loading, "loading"),
        ] {
            assert_eq!(serde_json::to_value(state).unwrap(), json!(text));
        }
    }
}
