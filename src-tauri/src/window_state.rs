use serde::{Deserialize, Serialize};
use std::sync::Mutex;

pub const COMPACT_LOGICAL_WIDTH: f64 = 260.0;
pub const COMPACT_LOGICAL_HEIGHT: f64 = 295.0;
pub const DEFAULT_CORNER_MARGIN_LOGICAL: f64 = 24.0;
pub const WATCHDOG_GRACE_MS: u64 = 2_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PhysicalRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct LogicalPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MonitorWorkArea {
    pub origin_x: i32,
    pub origin_y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
}

impl MonitorWorkArea {
    pub fn as_rect(&self) -> PhysicalRect {
        PhysicalRect {
            x: self.origin_x,
            y: self.origin_y,
            width: self.width,
            height: self.height,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WindowMode {
    Compact,
    Takeover,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowModeRequest {
    pub run_id: u64,
    pub entry_id: u64,
    pub expected_shell_revision: u64,
    pub mode: WindowMode,
    pub remaining_ms: u64,
    pub anchor_logical_x: Option<f64>,
    pub anchor_logical_y: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellStateSnapshot {
    pub shell_revision: u64,
    pub visible: bool,
    pub mode: WindowMode,
    pub click_through: bool,
    pub reason: String,
    pub run_id: u64,
    pub entry_id: u64,
    pub shortcut_available: bool,
    pub now_ms: u64,
    pub hidden_total_ms: u64,
    pub hidden_since_ms: Option<u64>,
    pub last_hide_revision: u64,
    pub cancel_revision: u64,
    pub scale_factor: f64,
    pub work_area: Option<PhysicalRect>,
    pub compact_rect: Option<PhysicalRect>,
    pub takeover_origin: Option<LogicalPoint>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WatchdogSpec {
    pub run_id: u64,
    pub entry_id: u64,
    pub timeout_ms: u64,
}

/// Abstract window operations trait so `WindowCoordinator` can be exhaustively
/// unit-tested with deterministic / failable fake windows without a live GUI.
pub trait MainWindowOps {
    fn outer_rect(&self) -> Result<PhysicalRect, String>;
    fn set_physical_rect(&self, rect: PhysicalRect) -> Result<(), String>;
    fn set_ignore_cursor_events(&self, ignore: bool) -> Result<(), String>;
    fn set_always_on_top(&self, on_top: bool) -> Result<(), String>;
    fn show_main(&self) -> Result<(), String>;
    fn hide_main(&self) -> Result<(), String>;
    fn hide_studio(&self) -> Result<(), String>;
}

/// Computes compact physical dimensions by multiplying logical size once by scale factor.
pub fn compact_physical_size(scale_factor: f64) -> (u32, u32) {
    let scale = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };
    (
        (COMPACT_LOGICAL_WIDTH * scale).round().max(120.0) as u32,
        (COMPACT_LOGICAL_HEIGHT * scale).round().max(140.0) as u32,
    )
}

/// Places the compact window inside `work_area` at bottom-right with logical margin (default 24px).
/// Supports negative monitor origins and taskbars on any edge.
pub fn compute_bottom_right_rect(
    work_area: &MonitorWorkArea,
    margin_logical: f64,
) -> PhysicalRect {
    let scale = if work_area.scale_factor.is_finite() && work_area.scale_factor > 0.0 {
        work_area.scale_factor
    } else {
        1.0
    };
    let (w, h) = compact_physical_size(scale);
    let margin_phys = (margin_logical * scale).round() as i32;

    let max_x = work_area.origin_x + work_area.width as i32 - w as i32 - margin_phys;
    let max_y = work_area.origin_y + work_area.height as i32 - h as i32 - margin_phys;

    PhysicalRect {
        x: max_x.max(work_area.origin_x),
        y: max_y.max(work_area.origin_y),
        width: w,
        height: h,
    }
}

/// Clamps a physical rectangle so it stays completely visible within `work_area`
/// (e.g. after a secondary monitor is unplugged).
pub fn clamp_rect_to_work_area(
    rect: PhysicalRect,
    work_area: &MonitorWorkArea,
) -> PhysicalRect {
    let max_x = work_area.origin_x + (work_area.width as i32 - rect.width as i32).max(0);
    let max_y = work_area.origin_y + (work_area.height as i32 - rect.height as i32).max(0);
    PhysicalRect {
        x: rect.x.clamp(work_area.origin_x, max_x),
        y: rect.y.clamp(work_area.origin_y, max_y),
        width: rect.width.min(work_area.width.max(1)),
        height: rect.height.min(work_area.height.max(1)),
    }
}

/// Converts the pet foot anchor inside the saved compact window to logical coordinates
/// inside the target takeover work area. If the compact window came from a different
/// monitor, starts near the edge of the target work area closest to the old position.
pub fn compute_takeover_origin_logical(
    compact_rect: PhysicalRect,
    compact_scale: f64,
    anchor_logical: LogicalPoint,
    target_work_area: &MonitorWorkArea,
) -> LogicalPoint {
    let target_scale =
        if target_work_area.scale_factor.is_finite() && target_work_area.scale_factor > 0.0 {
            target_work_area.scale_factor
        } else {
            1.0
        };
    let src_scale = if compact_scale.is_finite() && compact_scale > 0.0 {
        compact_scale
    } else {
        target_scale
    };

    let anchor_phys_x = compact_rect.x as f64 + anchor_logical.x * src_scale;
    let anchor_phys_y = compact_rect.y as f64 + anchor_logical.y * src_scale;

    let rel_x = (anchor_phys_x - target_work_area.origin_x as f64) / target_scale;
    let rel_y = (anchor_phys_y - target_work_area.origin_y as f64) / target_scale;

    let logical_w = target_work_area.width as f64 / target_scale;
    let logical_h = target_work_area.height as f64 / target_scale;

    LogicalPoint {
        x: rel_x.clamp(32.0, (logical_w - 32.0).max(32.0)),
        y: rel_y.clamp(48.0, (logical_h - 48.0).max(48.0)),
    }
}

#[derive(Debug, Clone)]
struct CoordinatorInner {
    shell_revision: u64,
    initial_revealed: bool,
    visible: bool,
    mode: WindowMode,
    click_through: bool,
    shortcut_available: bool,
    active_run_id: u64,
    active_entry_id: u64,
    hidden_total_ms: u64,
    hidden_since_ms: Option<u64>,
    last_hide_revision: u64,
    cancel_revision: u64,
    saved_compact_rect: Option<PhysicalRect>,
    saved_compact_scale: f64,
    saved_click_through: Option<bool>,
    last_work_area: Option<MonitorWorkArea>,
    takeover_origin: Option<LogicalPoint>,
}

impl Default for CoordinatorInner {
    fn default() -> Self {
        Self {
            shell_revision: 1,
            initial_revealed: false,
            visible: false,
            mode: WindowMode::Compact,
            click_through: false,
            shortcut_available: true,
            active_run_id: 0,
            active_entry_id: 0,
            hidden_total_ms: 0,
            hidden_since_ms: None,
            last_hide_revision: 0,
            cancel_revision: 0,
            saved_compact_rect: None,
            saved_compact_scale: 1.0,
            saved_click_through: None,
            last_work_area: None,
            takeover_origin: None,
        }
    }
}

/// Thread-safe native window state coordinator.
/// Lock discipline: never holds the inner mutex while executing OS/WebView operations.
pub struct WindowCoordinator {
    inner: Mutex<CoordinatorInner>,
}

impl Default for WindowCoordinator {
    fn default() -> Self {
        Self {
            inner: Mutex::new(CoordinatorInner::default()),
        }
    }
}

impl WindowCoordinator {
    pub fn set_shortcut_available(&self, available: bool) {
        if let Ok(mut g) = self.inner.lock() {
            g.shortcut_available = available;
        }
    }

    pub fn is_visible(&self) -> bool {
        self.inner.lock().map(|g| g.visible).unwrap_or(false)
    }

    pub fn is_click_through(&self) -> bool {
        self.inner.lock().map(|g| g.click_through).unwrap_or(false)
    }

    pub fn snapshot(
        &self,
        now_ms: u64,
        work_area: Option<MonitorWorkArea>,
        compact_rect: Option<PhysicalRect>,
        reason: &str,
    ) -> ShellStateSnapshot {
        let g = self.inner.lock().expect("window coordinator lock poisoned");
        let area = work_area.or(g.last_work_area);
        ShellStateSnapshot {
            shell_revision: g.shell_revision,
            visible: g.visible,
            mode: g.mode,
            click_through: g.click_through,
            reason: reason.to_string(),
            run_id: g.active_run_id,
            entry_id: g.active_entry_id,
            shortcut_available: g.shortcut_available,
            now_ms,
            hidden_total_ms: g.hidden_total_ms,
            hidden_since_ms: g.hidden_since_ms,
            last_hide_revision: g.last_hide_revision,
            cancel_revision: g.cancel_revision,
            scale_factor: area.map(|a| a.scale_factor).unwrap_or(1.0),
            work_area: area.map(|a| a.as_rect()),
            compact_rect: g.saved_compact_rect.or(compact_rect),
            takeover_origin: g.takeover_origin,
        }
    }

    /// Reveals the main window after first frame has been painted (Section 7.1).
    /// Hidden time prior to first reveal does NOT count toward `hidden_total_ms`.
    pub fn reveal_initial(
        &self,
        ops: &dyn MainWindowOps,
        now_ms: u64,
        work_area: MonitorWorkArea,
    ) -> Result<ShellStateSnapshot, String> {
        let already_revealed = {
            let g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
            g.initial_revealed
        };
        if already_revealed {
            let rect = ops.outer_rect().ok();
            return Ok(self.snapshot(now_ms, Some(work_area), rect, "already_revealed"));
        }

        let target = compute_bottom_right_rect(&work_area, DEFAULT_CORNER_MARGIN_LOGICAL);
        ops.set_physical_rect(target)?;
        ops.show_main()?;

        {
            let mut g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
            g.initial_revealed = true;
            g.visible = true;
            g.hidden_since_ms = None;
            g.last_work_area = Some(work_area);
            g.shell_revision += 1;
        }

        Ok(self.snapshot(now_ms, Some(work_area), Some(target), "initial_reveal"))
    }

    /// Toggles user click-through preference on main window.
    pub fn set_click_through(
        &self,
        ops: &dyn MainWindowOps,
        enabled: bool,
        now_ms: u64,
        work_area: Option<MonitorWorkArea>,
    ) -> Result<ShellStateSnapshot, String> {
        let in_takeover = {
            let g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
            g.mode == WindowMode::Takeover
        };

        // During takeover, remember the user preference without re-enabling pass-through until exit.
        if !in_takeover {
            ops.set_ignore_cursor_events(enabled)?;
        }

        {
            let mut g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
            g.click_through = enabled;
            if in_takeover {
                g.saved_click_through = Some(enabled);
            }
            g.shell_revision += 1;
        }

        let rect = ops.outer_rect().ok();
        Ok(self.snapshot(now_ms, work_area, rect, "click_through"))
    }

    /// Transitions main window into takeover mode using target monitor's physical work area.
    /// Rolls back immediately if any OS operation fails; never calls `set_focus`.
    pub fn enter_takeover(
        &self,
        ops: &dyn MainWindowOps,
        req: &WindowModeRequest,
        now_ms: u64,
        target_work_area: MonitorWorkArea,
        compact_monitor_scale: f64,
    ) -> Result<(ShellStateSnapshot, WatchdogSpec), String> {
        let (prev_mode, prev_saved_rect, prev_click_through, current_rev, visible) = {
            let g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
            (
                g.mode,
                g.saved_compact_rect,
                g.click_through,
                g.shell_revision,
                g.visible,
            )
        };

        if req.expected_shell_revision != current_rev {
            return Err(format!(
                "stale_revision: expected {} but shell is at {}",
                req.expected_shell_revision, current_rev
            ));
        }

        if !visible {
            return Err("window_hidden: cannot expand while hidden".to_string());
        }

        // Capture compact rect ONLY before the first takeover entry; never overwrite on repeat.
        let compact_rect = match prev_saved_rect {
            Some(existing) if prev_mode == WindowMode::Takeover => existing,
            _ => ops
                .outer_rect()
                .unwrap_or_else(|_| compute_bottom_right_rect(&target_work_area, DEFAULT_CORNER_MARGIN_LOGICAL)),
        };

        let anchor = LogicalPoint {
            x: req.anchor_logical_x.unwrap_or(COMPACT_LOGICAL_WIDTH / 2.0),
            y: req.anchor_logical_y.unwrap_or(240.0),
        };
        let origin = compute_takeover_origin_logical(
            compact_rect,
            compact_monitor_scale,
            anchor,
            &target_work_area,
        );

        let target_rect = target_work_area.as_rect();

        // Execute OS operations outside mutex, rolling back on any failure.
        let apply_result = (|| -> Result<(), String> {
            ops.set_ignore_cursor_events(false)?;
            ops.set_always_on_top(true)?;
            ops.set_physical_rect(target_rect)?;
            ops.show_main()?;
            Ok(())
        })();

        if let Err(err) = apply_result {
            // Rollback immediately to original compact rect and click-through preference
            let _ = ops.set_physical_rect(compact_rect);
            let _ = ops.set_ignore_cursor_events(prev_click_through);
            return Err(format!("takeover_failed: {err}"));
        }

        let watchdog = WatchdogSpec {
            run_id: req.run_id,
            entry_id: req.entry_id,
            timeout_ms: req.remaining_ms.saturating_add(WATCHDOG_GRACE_MS),
        };

        {
            let mut g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
            if prev_mode != WindowMode::Takeover {
                g.saved_compact_rect = Some(compact_rect);
                g.saved_compact_scale = compact_monitor_scale;
                g.saved_click_through = Some(prev_click_through);
            }
            g.mode = WindowMode::Takeover;
            g.active_run_id = req.run_id;
            g.active_entry_id = req.entry_id;
            g.last_work_area = Some(target_work_area);
            g.takeover_origin = Some(origin);
            g.shell_revision += 1;
        }

        Ok((
            self.snapshot(now_ms, Some(target_work_area), Some(compact_rect), "mode:takeover"),
            watchdog,
        ))
    }

    /// Unified compact restoration shared by snooze, normal end, reset, hide, emergency exit, and watchdog.
    pub fn restore_compact(
        &self,
        ops: &dyn MainWindowOps,
        now_ms: u64,
        expected_entry: Option<(u64, u64)>,
        fallback_work_area: Option<MonitorWorkArea>,
        keep_visible: Option<bool>,
        mark_cancel: bool,
        reason: &str,
    ) -> Result<Option<ShellStateSnapshot>, String> {
        let (mode, active_run, active_entry, saved_rect, saved_ct, current_visible, current_ct, last_area) = {
            let g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
            (
                g.mode,
                g.active_run_id,
                g.active_entry_id,
                g.saved_compact_rect,
                g.saved_click_through,
                g.visible,
                g.click_through,
                g.last_work_area,
            )
        };

        if let Some((exp_run, exp_entry)) = expected_entry {
            if mode != WindowMode::Takeover || active_run != exp_run || active_entry != exp_entry {
                // Stale watchdog or outdated exit request: safely ignore!
                return Ok(None);
            }
        }

        let area = fallback_work_area.or(last_area);
        let target_rect = match (saved_rect, area) {
            (Some(rect), Some(wa)) => clamp_rect_to_work_area(rect, &wa),
            (Some(rect), None) => rect,
            (None, Some(wa)) => compute_bottom_right_rect(&wa, DEFAULT_CORNER_MARGIN_LOGICAL),
            (None, None) => PhysicalRect {
                x: 40,
                y: 40,
                width: COMPACT_LOGICAL_WIDTH as u32,
                height: COMPACT_LOGICAL_HEIGHT as u32,
            },
        };

        let restore_ct = saved_ct.unwrap_or(current_ct);
        let should_show = keep_visible.unwrap_or(current_visible);

        if mode == WindowMode::Takeover || saved_rect.is_some() {
            if let Err(err) = ops.set_physical_rect(target_rect) {
                // If restoring geometry fails, hide takeover window immediately so user is never blocked.
                let _ = ops.hide_main();
                let mut g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
                g.mode = WindowMode::Compact;
                g.visible = false;
                g.saved_compact_rect = None;
                g.saved_click_through = None;
                g.takeover_origin = None;
                if mark_cancel {
                    g.cancel_revision += 1;
                }
                g.shell_revision += 1;
                return Err(format!("restore_failed_hidden: {err}"));
            }
            let _ = ops.set_ignore_cursor_events(restore_ct);
            if should_show {
                let _ = ops.show_main();
            } else {
                let _ = ops.hide_main();
            }
        }

        {
            let mut g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
            g.mode = WindowMode::Compact;
            g.visible = should_show;
            g.click_through = restore_ct;
            g.saved_compact_rect = None;
            g.saved_click_through = None;
            g.takeover_origin = None;
            if mark_cancel {
                g.cancel_revision += 1;
            }
            g.shell_revision += 1;
        }

        Ok(Some(self.snapshot(now_ms, area, Some(target_rect), reason)))
    }

    /// Preemptive hide / explicit show (Section 7.2.4).
    /// Duplicate hide or show is a safe no-op.
    pub fn set_visibility(
        &self,
        ops: &dyn MainWindowOps,
        target_visible: bool,
        now_ms: u64,
        fallback_work_area: Option<MonitorWorkArea>,
        reason: &str,
    ) -> Result<ShellStateSnapshot, String> {
        let (current_visible, mode, initial_revealed) = {
            let g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
            (g.visible, g.mode, g.initial_revealed)
        };

        if target_visible == current_visible {
            let rect = ops.outer_rect().ok();
            return Ok(self.snapshot(now_ms, fallback_work_area, rect, "visibility_noop"));
        }

        if !target_visible {
            // Preemptively hide both windows and exit takeover immediately.
            let _ = ops.hide_studio();
            if mode == WindowMode::Takeover {
                let _ = self.restore_compact(
                    ops,
                    now_ms,
                    None,
                    fallback_work_area,
                    Some(false),
                    false,
                    reason,
                );
            } else {
                ops.hide_main()?;
            }

            {
                let mut g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
                g.visible = false;
                if initial_revealed && g.hidden_since_ms.is_none() {
                    g.hidden_since_ms = Some(now_ms);
                }
                g.last_hide_revision += 1;
                g.shell_revision += 1;
            }
        } else {
            ops.show_main()?;
            {
                let mut g = self.inner.lock().map_err(|_| "lock poisoned".to_string())?;
                if let Some(since) = g.hidden_since_ms.take() {
                    g.hidden_total_ms = g.hidden_total_ms.saturating_add(now_ms.saturating_sub(since));
                }
                g.visible = true;
                g.initial_revealed = true;
                g.shell_revision += 1;
            }
        }

        let rect = ops.outer_rect().ok();
        Ok(self.snapshot(now_ms, fallback_work_area, rect, reason))
    }

    /// Independent emergency exit (from tray or watchdog) that restores compact window
    /// even if the frontend WebView is unresponsive.
    pub fn emergency_exit(
        &self,
        ops: &dyn MainWindowOps,
        now_ms: u64,
        fallback_work_area: Option<MonitorWorkArea>,
        reason: &str,
    ) -> Result<ShellStateSnapshot, String> {
        let was_visible = self.is_visible();
        let snap = self.restore_compact(
            ops,
            now_ms,
            None,
            fallback_work_area,
            Some(was_visible || true),
            true,
            reason,
        )?;
        Ok(snap.unwrap_or_else(|| self.snapshot(now_ms, fallback_work_area, None, reason)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    struct FakeWindow {
        rect: RefCell<PhysicalRect>,
        click_through: RefCell<bool>,
        visible: RefCell<bool>,
        studio_hidden: RefCell<bool>,
        fail_next_set_rect: RefCell<bool>,
        ops_log: RefCell<Vec<String>>,
    }

    impl FakeWindow {
        fn new(rect: PhysicalRect) -> Self {
            Self {
                rect: RefCell::new(rect),
                click_through: RefCell::new(false),
                visible: RefCell::new(false),
                studio_hidden: RefCell::new(false),
                fail_next_set_rect: RefCell::new(false),
                ops_log: RefCell::new(Vec::new()),
            }
        }
    }

    impl MainWindowOps for FakeWindow {
        fn outer_rect(&self) -> Result<PhysicalRect, String> {
            Ok(*self.rect.borrow())
        }
        fn set_physical_rect(&self, rect: PhysicalRect) -> Result<(), String> {
            self.ops_log.borrow_mut().push(format!("set_rect:{:?}", rect));
            if *self.fail_next_set_rect.borrow() {
                *self.fail_next_set_rect.borrow_mut() = false;
                return Err("simulated move failure".to_string());
            }
            *self.rect.borrow_mut() = rect;
            Ok(())
        }
        fn set_ignore_cursor_events(&self, ignore: bool) -> Result<(), String> {
            self.ops_log.borrow_mut().push(format!("click_through:{ignore}"));
            *self.click_through.borrow_mut() = ignore;
            Ok(())
        }
        fn set_always_on_top(&self, on_top: bool) -> Result<(), String> {
            self.ops_log.borrow_mut().push(format!("top:{on_top}"));
            Ok(())
        }
        fn show_main(&self) -> Result<(), String> {
            self.ops_log.borrow_mut().push("show_main".to_string());
            *self.visible.borrow_mut() = true;
            Ok(())
        }
        fn hide_main(&self) -> Result<(), String> {
            self.ops_log.borrow_mut().push("hide_main".to_string());
            *self.visible.borrow_mut() = false;
            Ok(())
        }
        fn hide_studio(&self) -> Result<(), String> {
            self.ops_log.borrow_mut().push("hide_studio".to_string());
            *self.studio_hidden.borrow_mut() = true;
            Ok(())
        }
    }

    #[test]
    fn tc_win_05_negative_origin_left_taskbar_and_dpi_scaling() {
        // Secondary monitor to the left (-1920, 0), taskbar on left (+80px), 125% DPI
        let work_area = MonitorWorkArea {
            origin_x: -1840,
            origin_y: 0,
            width: 1840,
            height: 1080,
            scale_factor: 1.25,
        };
        let rect = compute_bottom_right_rect(&work_area, 24.0);
        // 260 * 1.25 = 325, 295 * 1.25 = 369, margin 24 * 1.25 = 30
        assert_eq!(rect.width, 325);
        assert_eq!(rect.height, 369);
        assert_eq!(rect.x, -1840 + 1840 - 325 - 30);
        assert_eq!(rect.y, 1080 - 369 - 30);

        // Bottom taskbar on 150% DPI primary monitor (1920x1020 work area)
        let primary_150 = MonitorWorkArea {
            origin_x: 0,
            origin_y: 0,
            width: 1920,
            height: 1020,
            scale_factor: 1.5,
        };
        let r150 = compute_bottom_right_rect(&primary_150, 24.0);
        assert_eq!(r150.width, 390);
        assert_eq!(r150.height, 443);
        assert_eq!(r150.x, 1920 - 390 - 36);
        assert_eq!(r150.y, 1020 - 443 - 36);
    }

    #[test]
    fn repeated_takeover_preserves_original_compact_rect_and_restores_click_through() {
        let wa = MonitorWorkArea {
            origin_x: 0,
            origin_y: 0,
            width: 1920,
            height: 1040,
            scale_factor: 1.0,
        };
        let dragged_pos = PhysicalRect {
            x: 210,
            y: 160,
            width: 260,
            height: 295,
        };
        let fake = FakeWindow::new(dragged_pos);
        let coord = WindowCoordinator::default();
        let rev1 = coord.reveal_initial(&fake, 100, wa).unwrap();
        // Simulate user dragging pet to custom position and enabling click-through
        *fake.rect.borrow_mut() = dragged_pos;
        let rev2 = coord.set_click_through(&fake, true, 200, Some(wa)).unwrap();
        assert_eq!(rev2.shell_revision, rev1.shell_revision + 1);
        assert!(*fake.click_through.borrow());

        // Enter takeover #1
        let (snap1, wd1) = coord
            .enter_takeover(
                &fake,
                &WindowModeRequest {
                    run_id: 1,
                    entry_id: 1,
                    expected_shell_revision: rev2.shell_revision,
                    mode: WindowMode::Takeover,
                    remaining_ms: 5000,
                    anchor_logical_x: Some(130.0),
                    anchor_logical_y: Some(240.0),
                },
                300,
                wa,
                1.0,
            )
            .unwrap();
        assert_eq!(wd1.timeout_ms, 7000);
        assert!(!*fake.click_through.borrow()); // paused during takeover!
        assert_eq!(*fake.rect.borrow(), wa.as_rect());

        // Repeated takeover while already in takeover must NOT overwrite saved dragged_pos
        let (snap2, _) = coord
            .enter_takeover(
                &fake,
                &WindowModeRequest {
                    run_id: 1,
                    entry_id: 2,
                    expected_shell_revision: snap1.shell_revision,
                    mode: WindowMode::Takeover,
                    remaining_ms: 5000,
                    anchor_logical_x: None,
                    anchor_logical_y: None,
                },
                400,
                wa,
                1.0,
            )
            .unwrap();
        assert_eq!(snap2.compact_rect, Some(dragged_pos));

        // Late watchdog for entry_id=1 must be ignored because entry_id=2 is active
        let stale_wd = coord
            .restore_compact(&fake, 7300, Some((1, 1)), Some(wa), None, true, "watchdog")
            .unwrap();
        assert!(stale_wd.is_none());
        assert_eq!(*fake.rect.borrow(), wa.as_rect());

        // Valid restore for entry_id=2 returns exact dragged_pos and restores click-through
        let restored = coord
            .restore_compact(&fake, 7400, Some((1, 2)), Some(wa), None, false, "complete")
            .unwrap()
            .unwrap();
        assert_eq!(restored.mode, WindowMode::Compact);
        assert_eq!(*fake.rect.borrow(), dragged_pos);
        assert!(*fake.click_through.borrow());
    }

    #[test]
    fn takeover_failure_rolls_back_and_stale_revision_is_rejected() {
        let wa = MonitorWorkArea {
            origin_x: 0,
            origin_y: 0,
            width: 1280,
            height: 720,
            scale_factor: 1.0,
        };
        let fake = FakeWindow::new(PhysicalRect {
            x: 100,
            y: 120,
            width: 260,
            height: 295,
        });
        let coord = WindowCoordinator::default();
        let init = coord.reveal_initial(&fake, 0, wa).unwrap();
        let initial_rect = *fake.rect.borrow();

        // Stale expected_shell_revision rejected immediately
        let stale_err = coord.enter_takeover(
            &fake,
            &WindowModeRequest {
                run_id: 1,
                entry_id: 1,
                expected_shell_revision: init.shell_revision - 1,
                mode: WindowMode::Takeover,
                remaining_ms: 5000,
                anchor_logical_x: None,
                anchor_logical_y: None,
            },
            100,
            wa,
            1.0,
        );
        assert!(stale_err.unwrap_err().contains("stale_revision"));

        // Simulated resize failure rolls back cleanly without committing takeover
        *fake.fail_next_set_rect.borrow_mut() = true;
        let fail_err = coord.enter_takeover(
            &fake,
            &WindowModeRequest {
                run_id: 1,
                entry_id: 1,
                expected_shell_revision: init.shell_revision,
                mode: WindowMode::Takeover,
                remaining_ms: 5000,
                anchor_logical_x: None,
                anchor_logical_y: None,
            },
            200,
            wa,
            1.0,
        );
        assert!(fail_err.is_err());
        assert_eq!(*fake.rect.borrow(), initial_rect);
        assert_eq!(coord.snapshot(200, Some(wa), None, "check").mode, WindowMode::Compact);
    }

    #[test]
    fn hide_show_accumulates_hidden_ms_and_unplugged_monitor_clamps_rect() {
        let primary = MonitorWorkArea {
            origin_x: 0,
            origin_y: 0,
            width: 1280,
            height: 720,
            scale_factor: 1.0,
        };
        let fake = FakeWindow::new(PhysicalRect {
            x: 0,
            y: 0,
            width: 260,
            height: 295,
        });
        let coord = WindowCoordinator::default();
        coord.reveal_initial(&fake, 1000, primary).unwrap();

        // Hide at t=2000 for 10s, duplicate hide is noop
        let h1 = coord.set_visibility(&fake, false, 2000, Some(primary), "boss").unwrap();
        assert_eq!(h1.last_hide_revision, 1);
        assert_eq!(h1.hidden_since_ms, Some(2000));
        assert!(*fake.studio_hidden.borrow());

        let h2 = coord.set_visibility(&fake, false, 5000, Some(primary), "boss").unwrap();
        assert_eq!(h2.last_hide_revision, 1); // unchanged

        // Show at t=12000 -> hidden_total_ms = 10000
        let s1 = coord.set_visibility(&fake, true, 12_000, Some(primary), "boss").unwrap();
        assert_eq!(s1.hidden_total_ms, 10_000);
        assert_eq!(s1.hidden_since_ms, None);

        // Unplugged secondary monitor clamp test
        let offscreen = PhysicalRect {
            x: -1600,
            y: 900,
            width: 260,
            height: 295,
        };
        let clamped = clamp_rect_to_work_area(offscreen, &primary);
        assert_eq!(clamped.x, 0);
        assert_eq!(clamped.y, 720 - 295);
    }
}
