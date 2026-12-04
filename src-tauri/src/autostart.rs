//! Native cross-platform Launch-at-Login management (Windows Registry, macOS LaunchAgent,
//! Linux XDG autostart `.desktop` with AppImage path support). Zero extra dependencies.

#[cfg(target_os = "windows")]
mod imp {
    use crate::quiet_command;

    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    const VALUE_NAME: &str = "SlimePulse";

    pub fn is_enabled() -> bool {
        quiet_command("reg")
            .args(["query", RUN_KEY, "/v", VALUE_NAME])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    pub fn set_enabled(enabled: bool) -> Result<(), String> {
        if enabled {
            let exe = std::env::current_exe().map_err(|e| format!("Could not locate executable: {e}"))?;
            let quoted = format!("\"{}\"", exe.display());
            let out = quiet_command("reg")
                .args(["add", RUN_KEY, "/v", VALUE_NAME, "/t", "REG_SZ", "/d", &quoted, "/f"])
                .output()
                .map_err(|e| format!("Could not update Windows startup entry: {e}"))?;
            if !out.status.success() {
                return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
            }
        } else {
            let _ = quiet_command("reg")
                .args(["delete", RUN_KEY, "/v", VALUE_NAME, "/f"])
                .output();
        }
        Ok(())
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use std::fs;
    use std::path::PathBuf;

    fn plist_path() -> Option<PathBuf> {
        Some(
            dirs::home_dir()?
                .join("Library")
                .join("LaunchAgents")
                .join("dev.slimepulse.app.plist"),
        )
    }

    fn xml_escape(s: &str) -> String {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('"', "&quot;")
            .replace('\'', "&apos;")
    }

    pub fn is_enabled() -> bool {
        plist_path().map(|p| p.exists()).unwrap_or(false)
    }

    pub fn set_enabled(enabled: bool) -> Result<(), String> {
        let path = plist_path().ok_or_else(|| "Could not locate ~/Library/LaunchAgents".to_string())?;
        if enabled {
            let exe = std::env::current_exe().map_err(|e| format!("Could not locate executable: {e}"))?;
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let escaped = xml_escape(&exe.display().to_string());
            let plist = format!(
                r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>dev.slimepulse.app</string>
  <key>ProgramArguments</key>
  <array>
    <string>{escaped}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
"#
            );
            fs::write(&path, plist).map_err(|e| e.to_string())?;
        } else if path.exists() {
            fs::remove_file(&path).map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

#[cfg(target_os = "linux")]
mod imp {
    use std::fs;
    use std::path::PathBuf;

    fn desktop_path() -> Option<PathBuf> {
        Some(
            dirs::home_dir()?
                .join(".config")
                .join("autostart")
                .join("slimepulse.desktop"),
        )
    }

    pub fn is_enabled() -> bool {
        desktop_path().map(|p| p.exists()).unwrap_or(false)
    }

    pub fn set_enabled(enabled: bool) -> Result<(), String> {
        let path = desktop_path().ok_or_else(|| "Could not locate ~/.config/autostart".to_string())?;
        if enabled {
            // Prefer the permanent AppImage path when launched from an AppImage instead of ephemeral /tmp/.mount_*.
            let exec_path = std::env::var("APPIMAGE")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .or_else(|| std::env::current_exe().ok().map(|p| p.display().to_string()))
                .ok_or_else(|| "Could not locate executable".to_string())?;
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let entry = format!(
                "[Desktop Entry]\nType=Application\nName=SlimePulse\nComment=3D slime desktop pet for AI coding agents\nExec=\"{exec_path}\"\nX-GNOME-Autostart-enabled=true\n"
            );
            fs::write(&path, entry).map_err(|e| e.to_string())?;
        } else if path.exists() {
            fs::remove_file(&path).map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

pub fn is_enabled() -> bool {
    imp::is_enabled()
}

pub fn set_enabled(enabled: bool) -> Result<(), String> {
    imp::set_enabled(enabled)
}
