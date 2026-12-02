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

#[cfg(not(target_os = "windows"))]
mod imp {
    pub fn pixel_under_cursor() -> Result<(i32, i32, [u8; 3]), String> {
        Err("Colour picking works on Windows for now".into())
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
