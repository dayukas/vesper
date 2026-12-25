#[cfg(all(desktop, target_os = "windows"))]
mod win_impl {
    use std::ffi::c_void;
    use std::ptr::null_mut;
    use std::sync::atomic::{AtomicIsize, Ordering};
    use tauri::{AppHandle, Manager, WebviewWindow};

    const GWL_EXSTYLE: i32 = -20;
    const GWLP_WNDPROC: i32 = -4;

    const WS_EX_TOOLWINDOW: isize = 0x0000_0080;
    const WS_EX_APPWINDOW: isize = 0x0004_0000;
    const WS_EX_NOACTIVATE: isize = 0x0800_0000;

    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;

    const GA_ROOT: u32 = 2;
    const WM_DESTROY: u32 = 0x0002;
    const WM_ACTIVATE: u32 = 0x0006;
    const WM_MOUSEACTIVATE: u32 = 0x0021;
    const MA_NOACTIVATE: isize = 3;
    const ASFW_ANY: u32 = u32::MAX;

    static MINI_HWND: AtomicIsize = AtomicIsize::new(0);
    static PREV_WNDPROC: AtomicIsize = AtomicIsize::new(0);
    static LAST_RETURN_HWND: AtomicIsize = AtomicIsize::new(0);

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> isize;
        fn SetForegroundWindow(hwnd: isize) -> i32;
        fn IsWindow(hwnd: isize) -> i32;
        fn IsWindowVisible(hwnd: isize) -> i32;
        fn GetAncestor(hwnd: isize, ga_flags: u32) -> isize;
        fn GetWindowThreadProcessId(hwnd: isize, process_id: *mut u32) -> u32;
        fn AttachThreadInput(id_attach: u32, id_attach_to: u32, attach: i32) -> i32;
        fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
        fn CallWindowProcW(
            lp_prev_wnd_func: isize,
            hwnd: isize,
            msg: u32,
            wparam: usize,
            lparam: isize,
        ) -> isize;
        fn SetWindowPos(
            hwnd: isize,
            hwnd_insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
        #[cfg(target_pointer_width = "64")]
        fn GetWindowLongPtrW(hwnd: isize, index: i32) -> isize;
        #[cfg(target_pointer_width = "64")]
        fn SetWindowLongPtrW(hwnd: isize, index: i32, new_long: isize) -> isize;
        #[cfg(not(target_pointer_width = "64"))]
        fn GetWindowLongW(hwnd: isize, index: i32) -> isize;
        #[cfg(not(target_pointer_width = "64"))]
        fn SetWindowLongW(hwnd: isize, index: i32, new_long: isize) -> isize;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
        fn GetCurrentProcessId() -> u32;
    }

    #[inline]
    unsafe fn get_window_long_ptr(hwnd: isize, index: i32) -> isize {
        #[cfg(target_pointer_width = "64")]
        {
            GetWindowLongPtrW(hwnd, index)
        }
        #[cfg(not(target_pointer_width = "64"))]
        {
            GetWindowLongW(hwnd, index)
        }
    }

    #[inline]
    unsafe fn set_window_long_ptr(hwnd: isize, index: i32, value: isize) -> isize {
        #[cfg(target_pointer_width = "64")]
        {
            SetWindowLongPtrW(hwnd, index, value)
        }
        #[cfg(not(target_pointer_width = "64"))]
        {
            SetWindowLongW(hwnd, index, value)
        }
    }

    #[inline]
    fn root_hwnd(hwnd: isize) -> isize {
        if hwnd == 0 {
            return 0;
        }
        unsafe {
            let root = GetAncestor(hwnd, GA_ROOT);
            if root != 0 {
                root
            } else {
                hwnd
            }
        }
    }

    #[inline]
    fn is_valid_return_candidate(candidate: isize, mini_hwnd: isize) -> bool {
        if candidate == 0 || candidate == mini_hwnd {
            return false;
        }
        unsafe { IsWindow(candidate) != 0 && IsWindowVisible(candidate) != 0 }
    }

    fn capture_current_foreground(mini_hwnd: isize) {
        unsafe {
            let fg = GetForegroundWindow();
            let fg_root = root_hwnd(fg);
            if is_valid_return_candidate(fg_root, mini_hwnd) {
                LAST_RETURN_HWND.store(fg_root, Ordering::SeqCst);
            }
        }
    }

    fn force_foreground_hwnd(target: isize) {
        unsafe {
            if IsWindow(target) == 0 || IsWindowVisible(target) == 0 {
                return;
            }
            let fg = GetForegroundWindow();
            let fg_root = root_hwnd(fg);
            if fg_root == target {
                return;
            }

            let _ = AllowSetForegroundWindow(ASFW_ANY);

            let current_tid = GetCurrentThreadId();
            let fg_tid = if fg != 0 {
                GetWindowThreadProcessId(fg, null_mut())
            } else {
                0
            };
            let target_tid = GetWindowThreadProcessId(target, null_mut());

            let attached_fg =
                fg_tid != 0 && fg_tid != current_tid && AttachThreadInput(current_tid, fg_tid, 1) != 0;
            let attached_target = target_tid != 0
                && target_tid != current_tid
                && target_tid != fg_tid
                && AttachThreadInput(current_tid, target_tid, 1) != 0;

            let _ = SetForegroundWindow(target);

            if attached_target {
                let _ = AttachThreadInput(current_tid, target_tid, 0);
            }
            if attached_fg {
                let _ = AttachThreadInput(current_tid, fg_tid, 0);
            }
        }
    }

    unsafe extern "system" fn mini_overlay_wnd_proc(
        hwnd: isize,
        msg: u32,
        wparam: usize,
        lparam: isize,
    ) -> isize {
        match msg {
            WM_MOUSEACTIVATE => {
                capture_current_foreground(hwnd);
                return MA_NOACTIVATE;
            }
            WM_ACTIVATE => {
                let state = (wparam & 0xFFFF) as u32;
                if state != 0 && lparam != 0 {
                    let prev_root = root_hwnd(lparam);
                    if is_valid_return_candidate(prev_root, hwnd) {
                        LAST_RETURN_HWND.store(prev_root, Ordering::SeqCst);
                    }
                }
            }
            WM_DESTROY => {
                let prev = PREV_WNDPROC.swap(0, Ordering::SeqCst);
                MINI_HWND.store(0, Ordering::SeqCst);
                LAST_RETURN_HWND.store(0, Ordering::SeqCst);
                if prev != 0 {
                    let _ = set_window_long_ptr(hwnd, GWLP_WNDPROC, prev);
                    return CallWindowProcW(prev, hwnd, msg, wparam, lparam);
                }
            }
            _ => {}
        }

        let prev = PREV_WNDPROC.load(Ordering::SeqCst);
        if prev != 0 {
            CallWindowProcW(prev, hwnd, msg, wparam, lparam)
        } else {
            0
        }
    }

    pub fn install_overlay_behavior(window: &WebviewWindow) {
        let Ok(raw) = window.hwnd() else {
            return;
        };
        let hwnd = raw.0 as isize;
        if hwnd == 0 {
            return;
        }

        capture_current_foreground(hwnd);

        let prev_mini = MINI_HWND.swap(hwnd, Ordering::SeqCst);
        unsafe {
            let ex_style = get_window_long_ptr(hwnd, GWL_EXSTYLE);
            let next_style = (ex_style | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW) & !WS_EX_APPWINDOW;
            if next_style != ex_style {
                let _ = set_window_long_ptr(hwnd, GWL_EXSTYLE, next_style);
                let _ = SetWindowPos(
                    hwnd,
                    0,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }

            if prev_mini != hwnd || PREV_WNDPROC.load(Ordering::SeqCst) == 0 {
                let old_proc = set_window_long_ptr(
                    hwnd,
                    GWLP_WNDPROC,
                    mini_overlay_wnd_proc as *const c_void as isize,
                );
                if old_proc != 0 && old_proc != mini_overlay_wnd_proc as *const c_void as isize {
                    PREV_WNDPROC.store(old_proc, Ordering::SeqCst);
                }
            }
        }
    }

    pub fn capture_return_target(app: &AppHandle) {
        let mini_hwnd = app
            .get_webview_window("miniplayer")
            .and_then(|w| w.hwnd().ok())
            .map(|h| h.0 as isize)
            .unwrap_or_else(|| MINI_HWND.load(Ordering::SeqCst));
        capture_current_foreground(mini_hwnd);
    }

    pub fn restore_return_target(app: &AppHandle) {
        let mini_hwnd = app
            .get_webview_window("miniplayer")
            .and_then(|w| w.hwnd().ok())
            .map(|h| h.0 as isize)
            .unwrap_or_else(|| MINI_HWND.load(Ordering::SeqCst));

        let target = LAST_RETURN_HWND.load(Ordering::SeqCst);
        if !is_valid_return_candidate(target, mini_hwnd) {
            return;
        }

        let main_hwnd = app
            .get_webview_window("main")
            .and_then(|w| w.hwnd().ok())
            .map(|h| root_hwnd(h.0 as isize))
            .unwrap_or(0);

        unsafe {
            let fg = GetForegroundWindow();
            let fg_root = root_hwnd(fg);
            let mut fg_pid: u32 = 0;
            if fg != 0 {
                let _ = GetWindowThreadProcessId(fg, &mut fg_pid);
            }
            let our_pid = GetCurrentProcessId();

            let mini_has_fg = mini_hwnd != 0 && fg_root == mini_hwnd;
            let process_stole_fg_away_from_main =
                fg_pid == our_pid && fg_root != main_hwnd && fg_root != target;

            if mini_has_fg || process_stole_fg_away_from_main {
                force_foreground_hwnd(target);
            }
        }
    }

    pub fn handle_mini_window_focused(app: &AppHandle) {
        restore_return_target(app);
    }

    pub fn mark_allow_main_focus() {
        LAST_RETURN_HWND.store(0, Ordering::SeqCst);
    }

    pub fn clear_overlay_state() {
        MINI_HWND.store(0, Ordering::SeqCst);
        PREV_WNDPROC.store(0, Ordering::SeqCst);
        LAST_RETURN_HWND.store(0, Ordering::SeqCst);
    }
}

#[cfg(all(desktop, target_os = "windows"))]
pub use win_impl::{
    capture_return_target, clear_overlay_state, handle_mini_window_focused,
    install_overlay_behavior, mark_allow_main_focus, restore_return_target,
};

#[cfg(all(desktop, not(target_os = "windows")))]
pub fn install_overlay_behavior(_window: &tauri::WebviewWindow) {}

#[cfg(all(desktop, not(target_os = "windows")))]
pub fn capture_return_target(_app: &tauri::AppHandle) {}

#[cfg(all(desktop, not(target_os = "windows")))]
pub fn restore_return_target(_app: &tauri::AppHandle) {}

#[cfg(all(desktop, not(target_os = "windows")))]
pub fn handle_mini_window_focused(_app: &tauri::AppHandle) {}

#[cfg(all(desktop, not(target_os = "windows")))]
pub fn mark_allow_main_focus() {}

#[cfg(all(desktop, not(target_os = "windows")))]
pub fn clear_overlay_state() {}
