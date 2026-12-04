use serde::Serialize;

/// The colour of the screen pixel under the mouse cursor, for the slime's colour pick.
#[derive(Debug, Clone, Serialize)]
pub struct ScreenColor {
    /// "#RRGGBB"
    pub hex: String,
    /// Cursor position in physical screen pixels (the page uses it to tell when the cursor rests).
    pub x: i32,
    pub y: i32,
}

#[cfg(target_os = "windows")]
mod imp {
    use std::ffi::c_void;

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetCursorPos(point: *mut Point) -> i32;
        fn GetDC(hwnd: *mut c_void) -> *mut c_void;
        fn ReleaseDC(hwnd: *mut c_void, hdc: *mut c_void) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn GetPixel(hdc: *mut c_void, x: i32, y: i32) -> u32;
    }

    const CLR_INVALID: u32 = 0xFFFF_FFFF;

    pub fn pixel_under_cursor() -> Result<(i32, i32, [u8; 3]), String> {
        // SAFETY: plain Win32 calls with a stack POINT and the screen DC, which is released
        // before returning. The app is per-monitor DPI aware, so the cursor position and the
        // screen DC both use physical pixels.
        unsafe {
            let mut p = Point { x: 0, y: 0 };
            if GetCursorPos(&mut p) == 0 {
                return Err("Could not read the cursor position".into());
            }
            let dc = GetDC(std::ptr::null_mut());
            if dc.is_null() {
                return Err("Could not read the screen".into());
            }
            let c = GetPixel(dc, p.x, p.y);
            ReleaseDC(std::ptr::null_mut(), dc);
            if c == CLR_INVALID {
                return Err("Could not read that pixel".into());
            }
            // COLORREF is 0x00BBGGRR
            Ok((p.x, p.y, [(c & 0xFF) as u8, ((c >> 8) & 0xFF) as u8, ((c >> 16) & 0xFF) as u8]))
        }
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use crate::quiet_command;
    use std::fs;

    fn cursor_point() -> Result<(i32, i32), String> {
        let out = quiet_command("/usr/bin/osascript")
            .args([
                "-l",
                "JavaScript",
                "-e",
                "ObjC.import('CoreGraphics'); var p = $.CGEventGetLocation($.CGEventCreate(null)); Math.round(p.x) + ',' + Math.round(p.y);",
            ])
            .output()
            .map_err(|e| format!("Could not read cursor position: {e}"))?;
        if !out.status.success() {
            return Err("Could not read cursor position on macOS".into());
        }
        let text = String::from_utf8_lossy(&out.stdout);
        let mut parts = text.trim().split(',');
        let x = parts
            .next()
            .and_then(|s| s.trim().parse::<i32>().ok())
            .ok_or_else(|| "Invalid cursor X coordinate".to_string())?;
        let y = parts
            .next()
            .and_then(|s| s.trim().parse::<i32>().ok())
            .ok_or_else(|| "Invalid cursor Y coordinate".to_string())?;
        Ok((x, y))
    }

    pub fn pixel_under_cursor() -> Result<(i32, i32, [u8; 3]), String> {
        let (x, y) = cursor_point()?;
        let tmp = std::env::temp_dir().join(format!("slimepulse-pick-{}.bmp", std::process::id()));
        let rect = format!("{x},{y},1,1");
        let out = quiet_command("/usr/sbin/screencapture")
            .args(["-x", "-t", "bmp", "-R", &rect])
            .arg(&tmp)
            .output()
            .map_err(|e| format!("Could not capture pixel: {e}"))?;
        if !out.status.success() {
            let _ = fs::remove_file(&tmp);
            return Err("Grant Screen Recording permission in System Settings → Privacy & Security".into());
        }
        let bytes = fs::read(&tmp).map_err(|e| format!("Could not read captured pixel: {e}"));
        let _ = fs::remove_file(&tmp);
        let bytes = bytes?;
        if bytes.len() < 58 || &bytes[0..2] != b"BM" {
            return Err("Unexpected screen capture format".into());
        }
        let off = u32::from_le_bytes([bytes[10], bytes[11], bytes[12], bytes[13]]) as usize;
        if off + 3 > bytes.len() {
            return Err("Truncated pixel capture".into());
        }
        // BMP stores pixels in BGR order.
        Ok((x, y, [bytes[off + 2], bytes[off + 1], bytes[off]]))
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
mod imp {
    pub fn pixel_under_cursor() -> Result<(i32, i32, [u8; 3]), String> {
        Err("Colour picking works on Windows and macOS for now".into())
    }
}

pub fn at_cursor() -> Result<ScreenColor, String> {
    let (x, y, [r, g, b]) = imp::pixel_under_cursor()?;
    Ok(ScreenColor {
        hex: format!("#{r:02X}{g:02X}{b:02X}"),
        x,
        y,
    })
}
