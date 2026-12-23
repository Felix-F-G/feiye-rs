//! 关窗确认的纯逻辑面（R4-1c；对齐旧 `main/close-confirm.ts`，M1-25 / M1-152）。
//!
//! 单一所有者：Tauri 运行时只在 `WindowEvent::CloseRequested` 里走 [`CloseController`]（渲染层不再
//! 注册 beforeunload）。「不保存，直接关闭」是用户对丢弃的显式授权：清脏计数 + 清 journal，真关。
//!
//! 三选一（自绘弹窗）：`cancel` / `discard` / `save-all`；`save-all` 只由渲染层在保存序列**全部成功**
//! 之后发出。未知回话一律按 `cancel`（方向与数据丢失红线同向：宁可多问一次，不可误丢内容）。
//! 单飞：弹窗在途时再点关闭不叠加第二个弹窗；超时（10s）按取消；迟到回话静默丢弃。

/// 旧两按钮对话框的取消索引（`CANCEL_CHOICE`）。
pub const CANCEL_CHOICE: u32 = 0;
/// 旧两按钮对话框的「不保存，直接关闭」索引（`DISCARD_CHOICE`）。
pub const DISCARD_CHOICE: u32 = 1;
/// 渲染层不响应时的兜底时长（旧 `CLOSE_PROMPT_TIMEOUT_MS`；只走假时钟单测，真机不复测）。
pub const CLOSE_PROMPT_TIMEOUT_MS: f64 = 10_000.0;

/// 旧 `shouldConfirmClose`：有未保存标签才需要确认。
pub fn should_confirm_close(unsaved: u32) -> bool {
    unsaved > 0
}

/// 旧两按钮对话框文案（`UnsavedDialogCopy`）；main 侧只补 `type: 'warning'`。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnsavedDialogCopy {
    pub buttons: Vec<String>,
    pub cancel_id: u32,
    pub default_id: u32,
    pub title: String,
    pub message: String,
    pub detail: String,
}

/// 旧 `unsavedDialogCopy`：数量进正文（多 tab 不被「这篇文档」单数误导）。
pub fn unsaved_dialog_copy(unsaved: u32) -> UnsavedDialogCopy {
    UnsavedDialogCopy {
        buttons: vec!["取消".to_string(), "不保存，直接关闭".to_string()],
        cancel_id: CANCEL_CHOICE,
        default_id: CANCEL_CHOICE,
        title: "有未保存的修改".to_string(),
        message: format!("有 {unsaved} 个标签还有未保存的修改"),
        detail: "不保存直接关闭会丢掉这些修改；要保留请先按 Ctrl+S 保存。".to_string(),
    }
}

/// 旧两按钮判定（`decideClose`）：只有 `DISCARD_CHOICE` 才是 discard，其余一律 cancel。
pub fn decide_close(choice: u32) -> &'static str {
    if choice == DISCARD_CHOICE {
        "discard"
    } else {
        "cancel"
    }
}

/// `host:files:set-dirty` 载荷净化（旧 `sanitizeDirtyCount`）：非负整数才收，坏值按「有脏」当 1。
///
/// 跨进程载荷没有运行期类型保证；坏值若当 0 就是静默放行关窗（与数据丢失红线相反），
/// 当 1 的最坏代价是多弹一次确认框。Tauri 命令侧 `count: u32` 反序列化已拒绝坏值（不置 0）。
pub fn sanitize_dirty_count(value: Option<f64>) -> u32 {
    match value {
        Some(number) if number.is_finite() && number >= 0.0 && number.fract() == 0.0 => {
            if number > u32::MAX as f64 {
                u32::MAX
            } else {
                number as u32
            }
        }
        _ => 1,
    }
}

/// 自绘关窗弹窗的三条出路（旧 `ClosePromptChoice`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClosePromptChoice {
    Cancel,
    Discard,
    SaveAll,
}

/// 三选一的跨进程载荷净化（旧 `decideCloseChoice`）：只认 `discard`/`save-all`，其余一律 cancel。
pub fn decide_close_choice(choice: Option<&str>) -> ClosePromptChoice {
    match choice {
        Some("discard") => ClosePromptChoice::Discard,
        Some("save-all") => ClosePromptChoice::SaveAll,
        _ => ClosePromptChoice::Cancel,
    }
}

/// 回话结果（旧 `createClosePrompt` 的 promise 落定值）：取消 → 留窗；discard/save-all → 放行关窗。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloseAnswerOutcome {
    /// 没有在途请求（超时后的迟到回话）或未知回话 → 静默丢弃。
    Ignored,
    /// 用户取消（或未知值按取消）：窗口保留。
    Stay,
    /// 放行关窗（discard / save-all）：由调用方清计数/清 journal/发 close-discarded 后 destroy。
    Close,
}

#[derive(Debug)]
struct ClosePending {
    unsaved: u32,
    request_id: u64,
    started_ms: f64,
}

/// 关窗请求的单飞控制器（旧 `createClosePrompt` 的同步 Rust 对应；时间由调用方传 `now_ms`，便于假时钟单测）。
#[derive(Debug, Default)]
pub struct CloseController {
    pending: Option<ClosePending>,
    next_request_id: u64,
}

impl CloseController {
    /// 空控制器（可作 `Mutex` 静态初值）。
    pub const fn new() -> Self {
        Self {
            pending: None,
            next_request_id: 0,
        }
    }

    /// 是否有在途请求（旧 `pending`；main 拿它当重入闸）。
    pub fn pending(&self) -> bool {
        self.pending.is_some()
    }

    /// 在途请求的未保存数（诊断用）。
    pub fn pending_unsaved(&self) -> Option<u32> {
        self.pending.as_ref().map(|pending| pending.unsaved)
    }

    /// 开一次关窗请求（旧 `begin`）：已有在途请求返回 `None`（单飞，不叠加第二个弹窗）；
    /// 否则登记并返回 `Some(request_id)`（调用方据此发 `host://close/prompt` 并安排超时）。
    pub fn begin(&mut self, unsaved: u32, now_ms: f64) -> Option<u64> {
        if self.pending.is_some() {
            return None;
        }
        self.next_request_id += 1;
        let request_id = self.next_request_id;
        self.pending = Some(ClosePending {
            unsaved,
            request_id,
            started_ms: now_ms,
        });
        Some(request_id)
    }

    /// 回话（旧 `answer`）：无在途请求 → `Ignored`；`cancel` → `Stay`；`discard`/`save-all` → `Close`。
    pub fn answer(&mut self, choice: ClosePromptChoice) -> CloseAnswerOutcome {
        if self.pending.take().is_none() {
            return CloseAnswerOutcome::Ignored;
        }
        match choice {
            ClosePromptChoice::Cancel => CloseAnswerOutcome::Stay,
            ClosePromptChoice::Discard | ClosePromptChoice::SaveAll => CloseAnswerOutcome::Close,
        }
    }

    /// 超时兜底（旧 `setTimeout(finish('cancel'))`）：只清掉匹配 `request_id` 的在途请求（窗口保留）。
    /// 返回是否真的清了（迟到的旧定时器不误伤新一轮）。
    pub fn expire(&mut self, request_id: u64, now_ms: f64) -> bool {
        let Some(pending) = &self.pending else {
            return false;
        };
        if pending.request_id != request_id {
            return false;
        }
        if now_ms - pending.started_ms < CLOSE_PROMPT_TIMEOUT_MS {
            return false;
        }
        self.pending = None;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dirty_count_and_dialog_copy_match_old() {
        assert!(!should_confirm_close(0));
        assert!(should_confirm_close(1));
        assert!(should_confirm_close(3));
        let copy = unsaved_dialog_copy(3);
        assert_eq!(copy.buttons, vec!["取消", "不保存，直接关闭"]);
        assert_eq!((copy.cancel_id, copy.default_id), (0, 0));
        assert_eq!(copy.title, "有未保存的修改");
        assert_eq!(copy.message, "有 3 个标签还有未保存的修改");
        assert!(copy.detail.contains("Ctrl+S"));
        assert_eq!(decide_close(CANCEL_CHOICE), "cancel");
        assert_eq!(decide_close(DISCARD_CHOICE), "discard");
        assert_eq!(decide_close(99), "cancel");
    }

    #[test]
    fn dirty_count_sanitize_treats_bad_values_as_dirty() {
        assert_eq!(sanitize_dirty_count(Some(0.0)), 0);
        assert_eq!(sanitize_dirty_count(Some(3.0)), 3);
        // 坏值一律按「有脏」当 1（不能当 0 静默放行）
        for bad in [
            None,
            Some(-1.0),
            Some(1.5),
            Some(f64::NAN),
            Some(f64::INFINITY),
        ] {
            assert_eq!(sanitize_dirty_count(bad), 1, "bad={bad:?}");
        }
    }

    #[test]
    fn close_choice_sanitize_unknown_is_cancel() {
        assert_eq!(
            decide_close_choice(Some("discard")),
            ClosePromptChoice::Discard
        );
        assert_eq!(
            decide_close_choice(Some("save-all")),
            ClosePromptChoice::SaveAll
        );
        for bad in [None, Some(""), Some("DISCARD"), Some("save"), Some("close")] {
            assert_eq!(
                decide_close_choice(bad),
                ClosePromptChoice::Cancel,
                "bad={bad:?}"
            );
        }
    }

    #[test]
    fn prompt_is_single_flight_and_unknown_or_late_answer_is_ignored() {
        let mut controller = CloseController::new();
        assert!(!controller.pending());
        // 没有在途请求时的回话：静默丢弃
        assert_eq!(
            controller.answer(ClosePromptChoice::Discard),
            CloseAnswerOutcome::Ignored
        );
        // 首次请求：登记并返回 request_id
        let _first = controller.begin(2, 1_000.0).expect("首次应登记");
        assert!(controller.pending());
        assert_eq!(controller.pending_unsaved(), Some(2));
        // 弹窗期间再点关闭：单飞，不叠加第二个请求
        assert_eq!(controller.begin(5, 1_100.0), None);
        // 取消：留窗，清在途
        assert_eq!(
            controller.answer(ClosePromptChoice::Cancel),
            CloseAnswerOutcome::Stay
        );
        assert!(!controller.pending());
        // 超时后的迟到回话：静默丢弃
        assert_eq!(
            controller.answer(ClosePromptChoice::SaveAll),
            CloseAnswerOutcome::Ignored
        );
        // 新一次请求：discard 放行
        let second = controller.begin(1, 2_000.0).expect("新请求应登记");
        assert_eq!(
            controller.answer(ClosePromptChoice::Discard),
            CloseAnswerOutcome::Close
        );
        assert!(!controller.pending());
        // save-all 放行
        let third = controller.begin(1, 3_000.0).expect("新请求应登记");
        assert_eq!(
            controller.answer(ClosePromptChoice::SaveAll),
            CloseAnswerOutcome::Close
        );
        assert!(!controller.pending());
        assert!(third > second);
    }

    #[test]
    fn prompt_timeout_is_cancel_and_late_timer_does_not_hit_new_request() {
        let mut controller = CloseController::new();
        let first = controller.begin(4, 1_000.0).expect("登记");
        // 未到 10s：不超时
        assert!(!controller.expire(first, 10_999.0));
        assert!(controller.pending());
        // 到 10s：超时按取消（清在途、窗口保留）
        assert!(controller.expire(first, 11_000.0));
        assert!(!controller.pending());
        // 旧定时器迟到：不误伤新一轮
        let second = controller.begin(4, 20_000.0).expect("登记");
        assert!(!controller.expire(first, 30_000.0));
        assert!(controller.pending());
        assert!(controller.expire(second, 30_000.0));
        assert!(!controller.pending());
    }
}
