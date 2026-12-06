mod autostart;
mod claude_hooks;
mod cost_cap;
mod evidence;
mod hardware;
mod hit_test;
mod input_monitor;
mod log_watcher;
mod screen_color;
mod webhook;

use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent, Wry,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentEventPayload {
    pub state: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub project_name: Option<String>,
    #[serde(default)]
    pub tool_name: Option<String>,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub tokens_used: Option<u64>,
    #[serde(default)]
    pub context_tokens: Option<u64>,
    #[serde(default)]
    pub cost_usd: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(
        default,
        alias = "cache_read_input_tokens",
        alias = "cacheReadTokens",
        skip_serializing_if = "Option::is_none"
    )]
    pub cache_read_input_tokens: Option<u64>,
    #[serde(
        default,
        alias = "cache_creation_input_tokens",
        alias = "cacheCreationTokens",
        skip_serializing_if = "Option::is_none"
    )]
    pub cache_creation_input_tokens: Option<u64>,
    #[serde(
        default,
        alias = "hook_event_name",
        alias = "event",
        skip_serializing_if = "Option::is_none"
    )]
    pub hook_event: Option<String>,
    #[serde(
        default,
        alias = "git_action",
        skip_serializing_if = "Option::is_none"
    )]
    pub git_action: Option<String>,
    #[serde(default)]
    pub subagent_delta: Option<i32>,
    #[serde(default)]
    pub duration_ms: Option<u64>,
    #[serde(default)]
    pub evidence: Option<evidence::EvidenceInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareMetrics {
    pub cpu_percent: f32,
    pub memory_percent: f32,
    pub gpu_percent: Option<f32>,
    pub meeting_stealth: bool,
    #[serde(default)]
    pub creator_mode: bool,
    #[serde(default)]
    pub recording_active: bool,
    #[serde(default)]
    pub battery_percent: Option<f32>,
    #[serde(default)]
    pub is_charging: Option<bool>,
}

pub(crate) fn slime_home_dir() -> Option<PathBuf> {
    if let Some(custom) = std::env::var_os("SLIMEPULSE_HOME") {
        let p = PathBuf::from(custom);
        if !p.as_os_str().is_empty() {
            return Some(p);
        }
    }
    dirs::home_dir().map(|h| h.join(".slimepulse"))
}

static SETTINGS_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

pub(crate) fn settings_io_lock() -> &'static Mutex<()> {
    SETTINGS_IO_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedAgent {
    pub id: &'static str,
    pub name: &'static str,
    pub detected: bool,
    pub config_hint: String,
}

/// Builds a `Command` for a helper program. On Windows the release build is a GUI app
/// (`windows_subsystem = "windows"`), so a plain `Command` would pop up a console window
/// every time it runs `nvidia-smi` or PowerShell. `CREATE_NO_WINDOW` keeps it hidden.
pub(crate) fn quiet_command<S: AsRef<OsStr>>(program: S) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

#[tauri::command]
fn detect_installed_agents() -> Vec<DetectedAgent> {
    let home = dirs::home_dir();
    let check = |rel: &str| -> bool {
        home.as_ref().map(|h| h.join(rel).exists()).unwrap_or(false)
    };
    vec![
        DetectedAgent {
            id: "claude-code",
            name: "Claude Code",
            detected: check(".claude"),
            config_hint: "~/.claude/settings.json".into(),
        },
        DetectedAgent {
            id: "codex",
            name: "OpenAI Codex CLI",
            detected: check(".codex"),
            config_hint: "~/.codex/sessions/ (auto-watched)".into(),
        },
        DetectedAgent {
            id: "opencode",
            name: "OpenCode",
            detected: check(".config/opencode") || check(".local/share/opencode"),
            config_hint: "~/.local/share/opencode (auto-watched + MCP)".into(),
        },
        DetectedAgent {
            id: "gemini-cli",
            name: "Gemini CLI",
            detected: check(".gemini"),
            config_hint: "~/.gemini/settings.json (MCP)".into(),
        },
        DetectedAgent {
            id: "cursor",
            name: "Cursor",
            detected: check(".cursor"),
            config_hint: "~/.cursor/mcp.json (MCP)".into(),
        },
        DetectedAgent {
            id: "windsurf",
            name: "Windsurf",
            detected: check(".codeium/windsurf") || check(".codeium"),
            config_hint: "~/.codeium/windsurf/mcp_config.json (MCP)".into(),
        },
        DetectedAgent {
            id: "antigravity",
            name: "Antigravity",
            detected: check(".gemini/antigravity") || check(".gemini/config"),
            config_hint: "~/.gemini/config/mcp_config.json (MCP)".into(),
        },
        DetectedAgent {
            id: "cline",
            name: "Cline",
            detected: dirs::config_dir()
                .map(|c| c.join("Code").join("User").join("globalStorage").join("saoudrizwan.claude-dev").exists())
                .unwrap_or(false),
            config_hint: "VS Code globalStorage/.../cline_mcp_settings.json (MCP)".into(),
        },
    ]
}


/// Absolute path of a file bundled with the app (`bundle.resources` in tauri.conf.json), without
/// the `\\?\` prefix Windows adds, or None when it is not there (a repo checkout run with `vite`).
fn resource_path(app: &AppHandle, rel: &str) -> Option<String> {
    app.path()
        .resolve(rel, tauri::path::BaseDirectory::Resource)
        .ok()
        .filter(|p| p.exists())
        .map(|p| {
            let s = p.display().to_string();
            s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
        })
}

const BUNDLED_RUNTIME_FILES: &[&str] = &[
    "mcp-server/index.mjs",
    "hooks/install.mjs",
    "hooks/agents.mjs",
    "hooks/guard-dangerous-command.mjs",
    "hooks/dangerous-commands.mjs",
    "hooks/relay-event.mjs",
    "hooks/lazy-check.mjs",
    "hooks/lazy-rules.mjs",
];

/// Mirrors bundled Node hooks & MCP server into `~/.slimepulse/runtime/` so paths written into
/// `~/.claude/settings.json`, `~/.codex/hooks.json`, `~/.gemini/settings.json`, and
/// `~/.cursor/mcp.json` remain valid after Linux AppImage unmounts (`/tmp/.mount_*`) or app upgrades.
fn ensure_stable_runtime(app: &AppHandle) -> Option<PathBuf> {
    if resource_path(app, "hooks/install.mjs").is_none() {
        return None;
    }
    let runtime_dir = dirs::home_dir()?.join(".slimepulse").join("runtime");
    let version_file = runtime_dir.join(".version");
    let current_ver = env!("CARGO_PKG_VERSION");

    let version_matches = std::fs::read_to_string(&version_file)
        .map(|s| s.trim() == current_ver)
        .unwrap_or(false);
    let all_present = BUNDLED_RUNTIME_FILES
        .iter()
        .all(|rel| runtime_dir.join(rel).exists());

    if !version_matches || !all_present {
        for rel in BUNDLED_RUNTIME_FILES {
            let Some(src) = resource_path(app, rel) else {
                continue;
            };
            let dst = runtime_dir.join(rel);
            if let Some(parent) = dst.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let _ = std::fs::copy(&src, &dst);
        }
        let _ = std::fs::write(&version_file, format!("{current_ver}\n"));
    }

    Some(runtime_dir)
}

fn stable_resource_path(app: &AppHandle, rel: &str) -> Option<String> {
    if let Some(dir) = ensure_stable_runtime(app) {
        let candidate = dir.join(rel);
        if candidate.exists() {
            return Some(candidate.display().to_string());
        }
    }
    resource_path(app, rel)
}

#[tauri::command]
fn install_mcp_for_agent(app: AppHandle, agent: String, mcp_script_path: String) -> Result<String, String> {
    // Installed builds mirror the MCP server into ~/.slimepulse/runtime/ so paths survive
    // AppImage exits and app updates.
    let script = stable_resource_path(&app, "mcp-server/index.mjs").unwrap_or(mcp_script_path);
    claude_hooks::install_mcp_for_agent(&agent, &script).map_err(|e| e.to_string())
}

/// Where the bundled MCP server is, so Slime Lab can show and copy a config that works as is.
#[tauri::command]
fn mcp_server_path(app: AppHandle) -> Option<String> {
    stable_resource_path(&app, "mcp-server/index.mjs")
}

/// Node.js runs the agent hooks (guard, lazy check, events for Codex and Gemini) and the MCP
/// server. Apps started from the macOS Finder get a minimal PATH, so also look where Homebrew,
/// nvm and Volta put it.
fn find_node() -> Option<PathBuf> {
    #[allow(unused_mut)]
    let mut candidates: Vec<PathBuf> = vec![PathBuf::from("node")];
    #[cfg(target_os = "windows")]
    {
        if let Some(pf) = std::env::var_os("ProgramFiles") {
            candidates.push(PathBuf::from(pf).join("nodejs").join("node.exe"));
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        for p in ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"] {
            candidates.push(PathBuf::from(p));
        }
        if let Some(home) = dirs::home_dir() {
            candidates.push(home.join(".volta").join("bin").join("node"));
            if let Ok(dir) = std::fs::read_dir(home.join(".nvm").join("versions").join("node")) {
                let mut found: Vec<PathBuf> = dir
                    .flatten()
                    .map(|e| e.path().join("bin").join("node"))
                    .filter(|p| p.exists())
                    .collect();
                found.sort();
                if let Some(newest) = found.pop() {
                    candidates.push(newest);
                }
            }
        }
    }
    candidates.into_iter().find(|c| {
        quiet_command(c)
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    })
}

/// "v22.11.0", or None when Node.js is not installed.
#[tauri::command]
async fn node_version() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        let node = find_node()?;
        let out = quiet_command(&node).arg("--version").output().ok()?;
        Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
    })
    .await
    .ok()
    .flatten()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallerRun {
    pub ok: bool,
    pub stdout: String,
    pub stderr: String,
}

/// The only options Slime Lab may pass to hooks/install.mjs.
const INSTALLER_ARGS: &[&str] = &[
    "--agent", "claude", "codex", "gemini", "cursor", "windsurf", "antigravity", "cline",
    "--events", "--guard", "--lazy", "--block", "--mcp", "--status", "--remove", "--write", "--json",
];

/// Runs the bundled hook installer (hooks/install.mjs) with Node.js: connect, disconnect or read
/// the status of one agent. Errors: "node-missing", or a message for the user.
#[tauri::command]
async fn run_agent_installer(app: AppHandle, args: Vec<String>) -> Result<InstallerRun, String> {
    if let Some(bad) = args.iter().find(|a| !INSTALLER_ARGS.contains(&a.as_str())) {
        return Err(format!("Unsupported installer option: {bad}"));
    }
    let script = stable_resource_path(&app, "hooks/install.mjs")
        .ok_or_else(|| "The bundled hook installer is missing. Reinstall SlimePulse.".to_string())?;
    let joined = tauri::async_runtime::spawn_blocking(move || -> Result<InstallerRun, String> {
        let node = find_node().ok_or_else(|| "node-missing".to_string())?;
        let out = quiet_command(&node)
            .arg(&script)
            .args(&args)
            .output()
            .map_err(|e| format!("Could not run Node.js: {e}"))?;
        Ok(InstallerRun {
            ok: out.status.success(),
            stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
        })
    })
    .await;
    joined.map_err(|e| e.to_string())?
}

/// The colour under the mouse cursor (Windows; other systems return an error).
#[tauri::command]
async fn screen_color_at_cursor() -> Result<screen_color::ScreenColor, String> {
    screen_color::at_cursor()
}

#[tauri::command]
fn save_window_position(app: AppHandle) -> Result<(), String> {
    let Some(win) = app.get_webview_window("main") else { return Ok(()); };
    let Ok(pos) = win.outer_position() else { return Ok(()); };
    if let Some(home) = dirs::home_dir() {
        let path = home.join(".slimepulse_pos.json");
        let data = serde_json::json!({ "x": pos.x, "y": pos.y });
        let _ = std::fs::write(path, data.to_string());
    }
    Ok(())
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u32 = 0;
    for b in input.bytes() {
        if b.is_ascii_whitespace() {
            continue;
        }
        if b == b'=' {
            break;
        }
        let val = match b {
            b'A'..=b'Z' => (b - b'A') as u32,
            b'a'..=b'z' => (b - b'a' + 26) as u32,
            b'0'..=b'9' => (b - b'0' + 52) as u32,
            b'+' => 62,
            b'/' => 63,
            _ => return Err("Invalid base64 image payload".into()),
        };
        buf = (buf << 6) | val;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

/// Saves a rendered PNG card directly to the user's Downloads folder on Windows, macOS, and Linux,
/// avoiding silent `<a download>` data-URL drops in WKWebView / WebKitGTK.
#[tauri::command]
fn save_card_png(filename: String, base64_png: String) -> Result<String, String> {
    let clean: String = filename
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .take(64)
        .collect();
    let base = clean.trim_start_matches('.');
    let final_name = if base.is_empty() {
        "slimepulse-card.png".to_string()
    } else if base.ends_with(".png") {
        base.to_string()
    } else {
        format!("{base}.png")
    };
    let encoded = base64_png
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(&base64_png);
    let bytes = decode_base64(encoded)?;
    if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("Payload is not a valid PNG image".into());
    }
    let dir = dirs::download_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| "Could not locate Downloads folder".to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let target = dir.join(final_name);
    std::fs::write(&target, &bytes).map_err(|e| e.to_string())?;
    Ok(target.display().to_string())
}

const MAX_CLIP_BYTES: usize = 8 * 1024 * 1024;
const MAX_CLIP_BASE64_CHARS: usize = 11_200_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ClipKind {
    Gif,
    Webm,
}

fn validate_clip_filename(raw: &str) -> Result<(String, ClipKind), String> {
    if raw.is_empty() || raw.len() > 96 {
        return Err("Clip filename must be between 1 and 96 characters".into());
    }
    if raw.starts_with('.') || raw.contains("..") {
        return Err("Invalid clip filename".into());
    }
    if !raw
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err("Clip filename may only contain a-z, A-Z, 0-9, '.', '_', and '-'".into());
    }
    let lower = raw.to_ascii_lowercase();
    if lower.ends_with(".gif") && raw.len() > 4 {
        Ok((raw.to_string(), ClipKind::Gif))
    } else if lower.ends_with(".webm") && raw.len() > 5 {
        Ok((raw.to_string(), ClipKind::Webm))
    } else {
        Err("Only .gif or .webm clip extensions are allowed".into())
    }
}

fn strip_clip_data_url(input: &str, kind: ClipKind) -> Result<&str, String> {
    let trimmed = input.trim();
    if trimmed.get(..5).map(|p| p.eq_ignore_ascii_case("data:")).unwrap_or(false) {
        let Some((meta, b64)) = trimmed.split_once(";base64,") else {
            return Err("Invalid base64 data URL for clip".into());
        };
        let meta_lower = meta.to_ascii_lowercase();
        let ok_mime = match kind {
            ClipKind::Gif => meta_lower == "data:image/gif",
            ClipKind::Webm => {
                meta_lower == "data:video/webm" || meta_lower.starts_with("data:video/webm;")
            }
        };
        if !ok_mime {
            return Err("Data URL MIME type does not match clip extension".into());
        }
        Ok(b64)
    } else {
        Ok(trimmed)
    }
}

fn decode_and_verify_clip(filename: &str, base64_data: &str) -> Result<(String, Vec<u8>), String> {
    let (clean_name, kind) = validate_clip_filename(filename)?;
    let encoded = strip_clip_data_url(base64_data, kind)?;
    if encoded.is_empty() {
        return Err("Clip payload is empty".into());
    }
    if encoded.len() > MAX_CLIP_BASE64_CHARS {
        return Err("Clip payload exceeds maximum allowed base64 size".into());
    }
    let bytes = decode_base64(encoded)?;
    if bytes.is_empty() || bytes.len() > MAX_CLIP_BYTES {
        return Err("Decoded clip exceeds maximum allowed size (8 MiB)".into());
    }
    match kind {
        ClipKind::Gif => {
            if bytes.len() < 6 || (&bytes[..6] != b"GIF89a" && &bytes[..6] != b"GIF87a") {
                return Err("Payload is not a valid GIF clip".into());
            }
        }
        ClipKind::Webm => {
            if bytes.len() < 4 || bytes[..4] != [0x1A, 0x45, 0xDF, 0xA3] {
                return Err("Payload is not a valid WebM clip".into());
            }
        }
    }
    Ok((clean_name, bytes))
}

fn save_clip_to_dirs(
    clean_name: &str,
    bytes: &[u8],
    desktop: Option<PathBuf>,
    fallback: Option<PathBuf>,
) -> Result<PathBuf, String> {
    if let Some(dir) = desktop.filter(|d| d.is_dir()) {
        let target = dir.join(clean_name);
        if std::fs::write(&target, bytes).is_ok() {
            return Ok(target);
        }
    }
    let dir = fallback.ok_or_else(|| "Could not locate clip export directory".to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let target = dir.join(clean_name);
    std::fs::write(&target, bytes).map_err(|e| e.to_string())?;
    Ok(target)
}

/// Saves a rendered 8-second `.gif` or `.webm` bust clip safely to the user's Desktop
/// (falling back to `~/.slimepulse/exports/`), enforcing strict filename, MIME, magic-header,
/// and 8 MiB payload limits without ever accepting caller-supplied directory paths.
#[tauri::command]
fn save_clip_file(filename: String, base64_data: String) -> Result<String, String> {
    let (clean_name, bytes) = decode_and_verify_clip(&filename, &base64_data)?;
    let fallback = slime_home_dir().map(|h| h.join("exports"));
    let target = save_clip_to_dirs(&clean_name, &bytes, dirs::desktop_dir(), fallback)?;
    Ok(target.display().to_string())
}

fn restore_window_position(app: &tauri::App) {
    let Some(win) = app.get_webview_window("main") else { return; };
    let Some(home) = dirs::home_dir() else { return; };
    let path = home.join(".slimepulse_pos.json");
    let Ok(raw) = std::fs::read_to_string(path) else { return; };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else { return; };
    let (Some(x), Some(y)) = (val.get("x").and_then(|v| v.as_i64()), val.get("y").and_then(|v| v.as_i64())) else { return; };
    let xi = x as i32;
    let yi = y as i32;
    // Multi-monitor safe: preserve exact position on any connected monitor (including negative
    // coordinates on left/top displays); only clamp to the primary monitor if a display was unplugged.
    if let Ok(monitors) = win.available_monitors() {
        for mon in monitors {
            let mp = mon.position();
            let ms = mon.size();
            let max_x = mp.x + ms.width as i32;
            let max_y = mp.y + ms.height as i32;
            if xi >= mp.x - 140 && xi <= max_x - 60 && yi >= mp.y - 40 && yi <= max_y - 60 {
                let cx = xi.clamp(mp.x, (max_x - 160).max(mp.x));
                let cy = yi.clamp(mp.y, (max_y - 160).max(mp.y));
                let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(cx, cy)));
                return;
            }
        }
    }
    if let Ok(Some(mon)) = win.current_monitor() {
        let mp = mon.position();
        let sz = mon.size();
        let clamped_x = xi.clamp(mp.x, (mp.x + sz.width as i32 - 280).max(mp.x));
        let clamped_y = yi.clamp(mp.y, (mp.y + sz.height as i32 - 280).max(mp.y));
        let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(clamped_x, clamped_y)));
    }
}

#[tauri::command]
fn install_claude_code_hooks(port: Option<u16>) -> Result<claude_hooks::HookInstallResult, String> {
    claude_hooks::install_hooks(port.unwrap_or(47890)).map_err(|e| e.to_string())
}

#[tauri::command]
fn uninstall_claude_code_hooks() -> Result<String, String> {
    claude_hooks::uninstall_hooks().map_err(|e| e.to_string())
}

#[tauri::command]
fn check_claude_code_hooks() -> Result<bool, String> {
    claude_hooks::is_installed().map_err(|e| e.to_string())
}

#[tauri::command]
fn open_settings_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        win.show().map_err(|e| e.to_string())?;
        win.unminimize().map_err(|e| e.to_string())?;
        win.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn set_click_through(app: AppHandle, ignore: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.set_ignore_cursor_events(ignore)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn toggle_zen_hide(app: AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(true);
        if visible {
            win.hide().map_err(|e| e.to_string())?;
            return Ok(false);
        } else {
            win.show().map_err(|e| e.to_string())?;
            return Ok(true);
        }
    }
    Ok(false)
}

#[tauri::command]
fn focus_terminal_window(hint: Option<String>) -> Result<String, String> {
    let target = hint.unwrap_or_default();
    let clean_hint: String = target
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ' '))
        .take(64)
        .collect();
    let clean_hint = clean_hint.trim();

    #[cfg(target_os = "macos")]
    {
        // Support direct URL scheme deep-links for Codex / Claude desktop apps if hinted
        if target.eq_ignore_ascii_case("codex") {
            if quiet_command("open").arg("codex://launch").status().map(|s| s.success()).unwrap_or(false) {
                return Ok("Opened codex://launch".into());
            }
        }
        let candidates = ["Cursor", "Windsurf", "Antigravity", "Visual Studio Code", "Ghostty", "Warp", "iTerm2", "Terminal"];
        // First try to raise the specific terminal/IDE window whose title matches the project hint.
        if !clean_hint.is_empty() {
            let match_script = r#"
on run argv
  set hintText to item 1 of argv
  set apps to {"Cursor", "Windsurf", "Antigravity", "Visual Studio Code", "Ghostty", "Warp", "iTerm2", "Terminal"}
  tell application "System Events"
    repeat with appName in apps
      if exists (process appName) then
        tell process appName
          repeat with w in windows
            try
              if (name of w) contains hintText then
                perform action "AXRaise" of w
                set frontmost to true
                return appName
              end if
            end try
          end repeat
        end tell
      end if
    end repeat
  end tell
  return ""
end run
"#;
            if let Ok(out) = quiet_command("osascript")
                .args(["-e", match_script, "--", clean_hint])
                .output()
            {
                let matched = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if out.status.success() && !matched.is_empty() {
                    return Ok(format!("Activated {matched} ({clean_hint})"));
                }
            }
        }
        for app_name in candidates {
            let script = format!(
                "tell application \"System Events\" to if exists (process \"{app_name}\") then tell application \"{app_name}\" to activate"
            );
            if let Ok(out) = quiet_command("osascript").args(["-e", &script]).output() {
                if out.status.success() {
                    return Ok(format!("Activated {app_name} ({target})"));
                }
            }
        }
        return Ok("No running terminal app matched".into());
    }

    #[cfg(target_os = "windows")]
    {
        let ps = r#"
$wshell = New-Object -ComObject WScript.Shell
$hint = $env:SLIMEPULSE_HINT
if ($hint) {
  $match = Get-Process | Where-Object {
    $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and
    $_.MainWindowTitle.IndexOf($hint, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
  } | Select-Object -First 1
  if ($match -and $wshell.AppActivate($match.Id)) {
    Write-Output $match.MainWindowTitle
    exit 0
  }
}
foreach ($t in @("Cursor", "Windsurf", "Antigravity", "Visual Studio Code", "Windows Terminal", "PowerShell", "cmd")) {
  if ($wshell.AppActivate($t)) { Write-Output $t; exit 0 }
}
"#;
        let _ = quiet_command("powershell")
            .env("SLIMEPULSE_HINT", clean_hint)
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", ps])
            .output();
        return Ok(format!("Focused terminal ({target})"));
    }

    #[cfg(target_os = "linux")]
    {
        if !clean_hint.is_empty()
            && quiet_command("wmctrl")
                .args(["-a", clean_hint])
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        {
            return Ok(format!("Activated window ({clean_hint})"));
        }
        for wm_target in ["Cursor", "Windsurf", "Antigravity", "Visual Studio Code", "Terminal", "kitty", "Alacritty"] {
            if quiet_command("wmctrl").args(["-a", wm_target]).status().map(|s| s.success()).unwrap_or(false) {
                return Ok(format!("Activated {wm_target} ({target})"));
            }
        }
        return Ok("Focus attempted".into());
    }
}

#[tauri::command]
fn get_autostart_enabled() -> bool {
    autostart::is_enabled()
}

#[tauri::command]
fn set_autostart_enabled(enabled: bool) -> Result<bool, String> {
    autostart::set_enabled(enabled)?;
    Ok(autostart::is_enabled())
}

static CREATOR_MENU_ITEM: OnceLock<Mutex<Option<CheckMenuItem<Wry>>>> = OnceLock::new();
static COST_CAP_MENU_ITEM: OnceLock<Mutex<Option<MenuItem<Wry>>>> = OnceLock::new();

pub(crate) fn update_cost_cap_tray(_app: &AppHandle, max_usd: f64, tripped_spend: Option<f64>) {
    if let Some(lock) = COST_CAP_MENU_ITEM.get() {
        if let Ok(guard) = lock.lock() {
            if let Some(item) = guard.as_ref() {
                let _ = item.set_text(cost_cap::format_tray_label(max_usd, tripped_spend));
            }
        }
    }
}

#[tauri::command]
fn get_cost_cap_usd() -> f64 {
    cost_cap::effective_cap_usd().0
}

#[tauri::command]
fn set_cost_cap_usd(app: AppHandle, max_usd: f64) -> Result<f64, String> {
    let (effective, persisted, env_override) = cost_cap::set_persisted_cap_usd(max_usd)?;
    update_cost_cap_tray(&app, effective, None);
    let _ = app.emit(
        "slimepulse://cost-cap",
        cost_cap::CostCapEvent {
            max_session_usd: effective,
            persisted_max_usd: persisted,
            env_override,
            session_id: None,
            session_cost_usd: 0.0,
            exceeded: false,
        },
    );
    Ok(effective)
}

fn apply_creator_mode(app: &AppHandle, enabled: bool) -> Result<bool, String> {
    let saved = hardware::set_creator_mode_persisted(enabled)?;
    if let Some(lock) = CREATOR_MENU_ITEM.get() {
        if let Ok(guard) = lock.lock() {
            if let Some(item) = guard.as_ref() {
                let _ = item.set_checked(saved);
            }
        }
    }
    let _ = app.emit("slimepulse://creator-mode", saved);
    Ok(saved)
}

#[tauri::command]
fn get_creator_mode() -> bool {
    hardware::is_creator_mode()
}

#[tauri::command]
fn set_creator_mode(app: AppHandle, enabled: bool) -> Result<bool, String> {
    apply_creator_mode(&app, enabled)
}

#[tauri::command]
fn update_tray_tooltip(app: AppHandle, text: String) -> Result<(), String> {
    if let Some(tray) = app.tray_by_id("slimepulse-tray") {
        let trimmed: String = text.chars().take(128).collect();
        tray.set_tooltip(Some(trimmed)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let initial_creator_mode = hardware::init_creator_mode();
    let initial_cost_cap = cost_cap::init_cost_cap();
    let show_item = MenuItem::with_id(app, "toggle_pet", "Zen Mode: Show / Hide Slime (Ctrl/Cmd+Shift+S)", true, None::<&str>)?;
    let creator_item = CheckMenuItem::with_id(
        app,
        "toggle_creator_mode",
        "Creator Mode (Visible in OBS / Screen Studio)",
        true,
        initial_creator_mode,
        None::<&str>,
    )?;
    let _ = CREATOR_MENU_ITEM.set(Mutex::new(Some(creator_item.clone())));
    let cost_cap_item = MenuItem::with_id(
        app,
        "cost_cap_status",
        cost_cap::format_tray_label(initial_cost_cap, None),
        true,
        None::<&str>,
    )?;
    let _ = COST_CAP_MENU_ITEM.set(Mutex::new(Some(cost_cap_item.clone())));
    let mute_item = MenuItem::with_id(app, "toggle_mute", "Mute / Unmute Sound Effects", true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "settings", "Slime Lab (Settings)", true, None::<&str>)?;
    let hook_item = MenuItem::with_id(app, "install_hooks", "Connect Agents...", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit SlimePulse", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &creator_item,
            &cost_cap_item,
            &mute_item,
            &settings_item,
            &hook_item,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("slimepulse-tray")
        .menu(&menu)
        .tooltip(format!("SlimePulse v{} — AI agent desktop pet", env!("CARGO_PKG_VERSION")));

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle_pet" => { let _ = toggle_zen_hide(app.clone()); }
            "toggle_creator_mode" => {
                let next = !hardware::is_creator_mode();
                let _ = apply_creator_mode(app, next);
            }
            "cost_cap_status" => {
                if let Some(win) = app.get_webview_window("settings") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
                let _ = app.emit("slimepulse://lab-tab", serde_json::json!({ "tab": "habits" }));
            }
            "toggle_mute" => { let _ = app.emit("slimepulse://toggle-mute", true); }
            "settings" => {
                if let Some(win) = app.get_webview_window("settings") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
            }
            "install_hooks" => {
                // Open Slime Lab on its Connect tab, where each agent's card says what it changes.
                if let Some(win) = app.get_webview_window("settings") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
                let _ = app.emit("slimepulse://lab-tab", serde_json::json!({ "tab": "connect" }));
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
        })
        .build(app)?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt::init();

    tauri::Builder::default()
        // Must be registered first. Launching SlimePulse again (a second click on the
        // shortcut, or the installer's "run after install") brings back the running pet
        // instead of starting a second copy that fights over port 47890 and the tray.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
            }
        }))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .on_window_event(|window, event| {
            if window.label() == "settings" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            setup_tray(app)?;
            restore_window_position(app);

            // System-wide Zen Show/Hide shortcut (non-fatal if another app already owns it or on Wayland).
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{Builder as ShortcutBuilder, ShortcutState};
                let shortcut_plugin = ShortcutBuilder::new()
                    .with_shortcuts(["CommandOrControl+Shift+S"])
                    .map(|b| {
                        b.with_handler(|app, _shortcut, event| {
                            if event.state == ShortcutState::Pressed {
                                let _ = toggle_zen_hide(app.clone());
                            }
                        })
                        .build()
                    });
                match shortcut_plugin {
                    Ok(plugin) => {
                        if let Err(err) = app.handle().plugin(plugin) {
                            tracing::warn!("Global shortcut unavailable (non-fatal): {err}");
                        }
                    }
                    Err(err) => {
                        tracing::warn!("Could not register global shortcut Ctrl/Cmd+Shift+S (non-fatal): {err}");
                    }
                }
            }

            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                webhook::start_webhook_server(handle, 47890).await;
            });

            let hw_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                hardware::start_hardware_monitor(hw_handle).await;
            });

            let log_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                log_watcher::start_passive_log_watcher(log_handle).await;
            });

            let input_handle = app.handle().clone();
            input_monitor::start_privacy_safe_input_monitor(input_handle);

            let hit_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                hit_test::start_cursor_position_emitter(hit_handle).await;
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            detect_installed_agents,
            install_mcp_for_agent,
            mcp_server_path,
            node_version,
            run_agent_installer,
            screen_color_at_cursor,
            save_card_png,
            save_clip_file,
            get_autostart_enabled,
            set_autostart_enabled,
            get_creator_mode,
            set_creator_mode,
            get_cost_cap_usd,
            set_cost_cap_usd,
            update_tray_tooltip,
            save_window_position,
            install_claude_code_hooks,
            uninstall_claude_code_hooks,
            check_claude_code_hooks,
            open_settings_window,
            set_click_through,
            toggle_zen_hide,
            focus_terminal_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SlimePulse");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_clip_validation_enforces_ext_charset_magic_and_size() {
        assert_eq!(
            validate_clip_filename("slimepulse-bust_01.gif"),
            Ok(("slimepulse-bust_01.gif".to_string(), ClipKind::Gif))
        );
        assert_eq!(
            validate_clip_filename("bust-clip.WEBM"),
            Ok(("bust-clip.WEBM".to_string(), ClipKind::Webm))
        );
        assert!(validate_clip_filename("").is_err());
        assert!(validate_clip_filename(".hidden.gif").is_err());
        assert!(validate_clip_filename("../escape.gif").is_err());
        assert!(validate_clip_filename("dir/clip.gif").is_err());
        assert!(validate_clip_filename("dir\\clip.webm").is_err());
        assert!(validate_clip_filename("clip.png").is_err());
        assert!(validate_clip_filename("clip.exe").is_err());
        assert!(validate_clip_filename(".gif").is_err());
        assert!(validate_clip_filename("bad space.gif").is_err());

        // Valid GIF89a payload (base64 of "GIF89a\x01\x00\x01\x00\x00\x00\x00;")
        let gif_b64 = "data:image/gif;base64,R0lGODlhAQABAAAAAAA7";
        let (gif_name, gif_bytes) = decode_and_verify_clip("bust.gif", gif_b64).unwrap();
        assert_eq!(gif_name, "bust.gif");
        assert_eq!(&gif_bytes[..6], b"GIF89a");

        // Valid WebM EBML header (base64 of 0x1A 0x45 0xDF 0xA3 0x9F 0x42)
        let webm_b64 = "data:video/webm;codecs=vp8;base64,GkXfo59C";
        let (webm_name, webm_bytes) = decode_and_verify_clip("bust.webm", webm_b64).unwrap();
        assert_eq!(webm_name, "bust.webm");
        assert_eq!(&webm_bytes[..4], &[0x1A, 0x45, 0xDF, 0xA3]);

        // Mismatched MIME or magic bytes rejected
        assert!(decode_and_verify_clip("bust.gif", "data:image/png;base64,R0lGODlhAQABAAAAAAA7").is_err());
        assert!(decode_and_verify_clip("bust.gif", "GkXfo59C").is_err());
        assert!(decode_and_verify_clip("bust.webm", "R0lGODlhAQABAAAAAAA7").is_err());

        // Writes to Desktop when present, else falls back to ~/.slimepulse/exports/
        let base = std::env::temp_dir().join(format!("slimepulse-clip-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let desktop = base.join("Desktop");
        let exports = base.join("exports");
        let saved_fallback = save_clip_to_dirs("bust.gif", &gif_bytes, Some(desktop.clone()), Some(exports.clone())).unwrap();
        assert_eq!(saved_fallback, exports.join("bust.gif"));
        assert!(saved_fallback.exists());

        std::fs::create_dir_all(&desktop).unwrap();
        let saved_desktop = save_clip_to_dirs("bust.webm", &webm_bytes, Some(desktop.clone()), Some(exports)).unwrap();
        assert_eq!(saved_desktop, desktop.join("bust.webm"));
        assert!(saved_desktop.exists());

        let _ = std::fs::remove_dir_all(&base);
    }
}
