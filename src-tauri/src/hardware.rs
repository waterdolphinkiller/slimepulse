use crate::{quiet_command, slime_home_dir, HardwareMetrics};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use sysinfo::{ProcessesToUpdate, System};
use tauri::{AppHandle, Emitter};

static CREATOR_MODE: AtomicBool = AtomicBool::new(true);

fn creator_settings_path() -> Option<PathBuf> {
    slime_home_dir().map(|dir| dir.join("settings.json"))
}

fn load_creator_mode_from(path: &Path) -> bool {
    let _guard = crate::settings_io_lock()
        .lock()
        .unwrap_or_else(|p| p.into_inner());
    let Ok(raw) = std::fs::read_to_string(path) else {
        return true;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return true;
    };
    val.get("creatorMode")
        .and_then(|v| v.as_bool())
        .unwrap_or(true)
}

fn save_creator_mode_to(path: &Path, enabled: bool) -> Result<(), String> {
    let _guard = crate::settings_io_lock()
        .lock()
        .unwrap_or_else(|p| p.into_inner());
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Failed to create settings directory: {e}"))?;
    }
    let mut map: Map<String, Value> = std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    map.insert("creatorMode".to_string(), Value::Bool(enabled));
    let formatted = serde_json::to_string_pretty(&Value::Object(map))
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    std::fs::write(path, format!("{formatted}\n"))
        .map_err(|e| format!("Failed to write settings.json: {e}"))?;
    Ok(())
}

pub fn init_creator_mode() -> bool {
    let enabled = creator_settings_path()
        .map(|p| load_creator_mode_from(&p))
        .unwrap_or(true);
    CREATOR_MODE.store(enabled, Ordering::Relaxed);
    enabled
}

pub fn is_creator_mode() -> bool {
    CREATOR_MODE.load(Ordering::Relaxed)
}

pub fn set_creator_mode_persisted(enabled: bool) -> Result<bool, String> {
    CREATOR_MODE.store(enabled, Ordering::Relaxed);
    if let Some(path) = creator_settings_path() {
        save_creator_mode_to(&path, enabled)?;
    }
    Ok(enabled)
}

fn has_nvidia_smi() -> bool {
    #[cfg(target_os = "macos")]
    {
        false
    }
    #[cfg(not(target_os = "macos"))]
    {
        quiet_command("nvidia-smi")
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
}

fn probe_nvidia_gpu_percent() -> Option<f32> {
    let output = quiet_command("nvidia-smi")
        .args([
            "--query-gpu=utilization.gpu",
            "--format=csv,noheader,nounits",
        ])
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout.lines().next()?.trim().parse::<f32>().ok()
}

/// Lightweight macOS Apple Silicon / Metal GPU utilization probe via `ioreg` (no sudo required).
#[cfg(target_os = "macos")]
fn probe_macos_gpu_percent() -> Option<f32> {
    let output = quiet_command("ioreg")
        .args(["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    for key in ["\"Device Utilization %\"=", "\"Renderer Utilization %\"="] {
        if let Some(idx) = text.find(key) {
            let rest = &text[idx + key.len()..];
            let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            if let Ok(val) = digits.parse::<f32>() {
                return Some(val.clamp(0.0, 100.0));
            }
        }
    }
    None
}

fn probe_gpu_percent(nvidia_available: bool) -> Option<f32> {
    #[cfg(target_os = "macos")]
    {
        let _ = nvidia_available;
        return probe_macos_gpu_percent();
    }
    #[cfg(not(target_os = "macos"))]
    {
        if !nvidia_available {
            return None;
        }
        probe_nvidia_gpu_percent()
    }
}

/// Zero-dependency cross-platform battery level + AC status probe.
/// On Windows, calls Win32 `GetSystemPowerStatus` directly (zero child processes).
#[allow(dead_code)]
fn parse_pmset_battery(text: &str) -> Option<(f32, bool)> {
    let pct_idx = text.find('%')?;
    let prefix = &text[..pct_idx];
    let digits: String = prefix
        .chars()
        .rev()
        .take_while(|c| c.is_ascii_digit())
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    let pct = digits.parse::<f32>().ok()?.clamp(0.0, 100.0);
    let lower = text.to_lowercase();
    let charging = lower.contains("ac power")
        || (lower.contains("charging") && !lower.contains("discharging"))
        || lower.contains("charged");
    Some((pct, charging))
}

fn probe_battery_status() -> (Option<f32>, Option<bool>) {
    #[cfg(target_os = "windows")]
    {
        #[repr(C)]
        struct SystemPowerStatus {
            ac_line_status: u8,
            battery_flag: u8,
            battery_life_percent: u8,
            system_status_flag: u8,
            battery_life_time: u32,
            battery_full_life_time: u32,
        }
        extern "system" {
            fn GetSystemPowerStatus(lp_system_power_status: *mut SystemPowerStatus) -> i32;
        }
        let mut status = SystemPowerStatus {
            ac_line_status: 255,
            battery_flag: 0,
            battery_life_percent: 255,
            system_status_flag: 0,
            battery_life_time: 0,
            battery_full_life_time: 0,
        };
        let ok = unsafe { GetSystemPowerStatus(&mut status as *mut SystemPowerStatus) };
        if ok != 0 && (status.battery_flag & 128) == 0 && status.battery_life_percent <= 100 {
            let charging = if status.ac_line_status == 1 {
                Some(true)
            } else if status.ac_line_status == 0 {
                Some(false)
            } else {
                None
            };
            return (Some(status.battery_life_percent as f32), charging);
        }
        return (None, None);
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = quiet_command("pmset").args(["-g", "batt"]).output() {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout);
                if let Some((pct, chg)) = parse_pmset_battery(&text) {
                    return (Some(pct), Some(chg));
                }
            }
        }
        return (None, None);
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(entries) = std::fs::read_dir("/sys/class/power_supply") {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with("BAT") {
                    let cap = std::fs::read_to_string(entry.path().join("capacity"))
                        .ok()
                        .and_then(|s| s.trim().parse::<f32>().ok());
                    let chg = std::fs::read_to_string(entry.path().join("status"))
                        .ok()
                        .map(|s| !s.trim().eq_ignore_ascii_case("Discharging"));
                    if let Some(c) = cap {
                        return (Some(c.clamp(0.0, 100.0)), chg);
                    }
                }
            }
        }
        (None, None)
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct ProcessStealthStatus {
    meeting_active: bool,
    recording_active: bool,
}

fn matches_proc_name(raw_name: &str, patterns: &[&str]) -> bool {
    let lower = raw_name.trim().to_ascii_lowercase();
    let stem = lower
        .strip_suffix(".exe")
        .or_else(|| lower.strip_suffix(".app"))
        .or_else(|| lower.strip_suffix(".bin"))
        .unwrap_or(&lower);
    patterns.iter().any(|&p| {
        if stem == p {
            return true;
        }
        if let Some(rest) = stem.strip_prefix(p) {
            return rest.starts_with('-')
                || rest.starts_with('_')
                || rest.starts_with(' ')
                || rest.starts_with('.');
        }
        false
    })
}

/// Classifies running processes into conferencing vs creator recording/streaming tools.
/// Conferencing apps always trigger meeting stealth; creator recording apps only trigger
/// meeting stealth when Creator Mode is disabled.
fn classify_processes<'a, I>(procs: I) -> ProcessStealthStatus
where
    I: IntoIterator<Item = (&'a str, f32)>,
{
    // Active screen-share / conferencing host processes: trigger immediately when running.
    const ALWAYS_MEETING_PROCS: &[&str] = &["cpthost"];
    // Conferencing apps that frequently idle in the system tray all day: only trigger when active.
    const TRAY_MEETING_PROCS: &[&str] = &[
        "zoom.us",
        "zoom",
        "microsoft teams",
        "ms-teams",
        "loom",
        "webex",
        "webexhost",
    ];
    // Video-recording & live-streaming software: kept visible when Creator Mode is enabled (default).
    const CREATOR_RECORDING_PROCS: &[&str] = &[
        "obs",
        "obs64",
        "obs32",
        "streamlabs",
        "screenstudio",
        "screen studio",
        "xsplit",
        "camtasia",
    ];
    const ACTIVE_CALL_CPU_THRESHOLD: f32 = 6.0;

    let mut status = ProcessStealthStatus::default();
    for (proc_name, cpu) in procs {
        if matches_proc_name(proc_name, ALWAYS_MEETING_PROCS)
            || (matches_proc_name(proc_name, TRAY_MEETING_PROCS) && cpu >= ACTIVE_CALL_CPU_THRESHOLD)
        {
            status.meeting_active = true;
        }
        if matches_proc_name(proc_name, CREATOR_RECORDING_PROCS) {
            status.recording_active = true;
        }
        if status.meeting_active && status.recording_active {
            break;
        }
    }
    status
}

/// Auto-Stealth Meeting & Screen-Share Detector (zero new dependencies, reuses `sysinfo`).
fn detect_meeting_or_recording(sys: &mut System) -> ProcessStealthStatus {
    sys.refresh_processes(ProcessesToUpdate::All, true);
    classify_processes(
        sys.processes()
            .values()
            .map(|p| (p.name().to_str().unwrap_or(""), p.cpu_usage())),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_pmset_battery_sample() {
        let sample = "Now drawing from 'Battery Power'\n -InternalBattery-0\t72%; discharging; 3:10 remaining";
        assert_eq!(parse_pmset_battery(sample), Some((72.0, false)));
        let ac = "Now drawing from 'AC Power'\n -InternalBattery-0\t19%; charging; 1:20 remaining";
        assert_eq!(parse_pmset_battery(ac), Some((19.0, true)));
    }

    #[test]
    fn splits_creator_recording_from_meeting_stealth() {
        let obs_only = classify_processes([("obs64.exe", 18.0), ("obsidian.exe", 5.0)]);
        assert_eq!(
            obs_only,
            ProcessStealthStatus {
                meeting_active: false,
                recording_active: true,
            }
        );

        let screen_studio = classify_processes([("Screen Studio", 22.0)]);
        assert_eq!(
            screen_studio,
            ProcessStealthStatus {
                meeting_active: false,
                recording_active: true,
            }
        );

        let obsidian_only = classify_processes([("Obsidian.exe", 15.0)]);
        assert_eq!(
            obsidian_only,
            ProcessStealthStatus {
                meeting_active: false,
                recording_active: false,
            }
        );

        let idle_zoom = classify_processes([("zoom.us", 0.5)]);
        assert!(!idle_zoom.meeting_active);

        let active_zoom = classify_processes([("zoom.us", 14.0)]);
        assert!(active_zoom.meeting_active);
        assert!(!active_zoom.recording_active);
    }

    #[test]
    fn creator_mode_persists_and_defaults_to_true() {
        let dir = std::env::temp_dir().join(format!("slimepulse-hw-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("settings.json");

        assert!(load_creator_mode_from(&path));

        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&path, r#"{"customFlag": 42}"#).unwrap();
        save_creator_mode_to(&path, false).unwrap();
        assert!(!load_creator_mode_from(&path));

        let saved: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(saved["customFlag"], 42);
        assert_eq!(saved["creatorMode"], false);

        save_creator_mode_to(&path, true).unwrap();
        assert!(load_creator_mode_from(&path));

        let _ = std::fs::remove_dir_all(&dir);
    }
}

pub async fn start_hardware_monitor(app: AppHandle) {
    init_creator_mode();
    let mut sys = System::new_all();
    let nvidia_available = has_nvidia_smi();
    let mut smoothed_cpu: f32 = 0.0;
    let mut tick: u32 = 0;
    let mut last_gpu: Option<f32> = None;
    let mut last_battery: (Option<f32>, Option<bool>) = (None, None);
    let mut meeting_active = false;
    let mut meeting_hold_checks: u8 = 0;
    let mut recording_active = false;
    let mut recording_hold_checks: u8 = 0;

    loop {
        sys.refresh_cpu_usage();
        sys.refresh_memory();

        let raw_cpu = sys.global_cpu_usage();
        smoothed_cpu = if smoothed_cpu == 0.0 {
            raw_cpu
        } else {
            smoothed_cpu * 0.65 + raw_cpu * 0.35
        };

        let total_mem = sys.total_memory().max(1) as f32;
        let used_mem = sys.used_memory() as f32;
        let memory_percent = (used_mem / total_mem) * 100.0;

        // Throttle GPU & battery polling (~25s) so hybrid laptops do not constantly wake discrete GPUs.
        if tick % 14 == 0 {
            last_gpu = probe_gpu_percent(nvidia_available);
            last_battery = probe_battery_status();
        }

        if tick % 3 == 0 {
            let detected = detect_meeting_or_recording(&mut sys);
            if detected.meeting_active {
                meeting_active = true;
                meeting_hold_checks = 2;
            } else if meeting_hold_checks > 0 {
                meeting_hold_checks -= 1;
            } else {
                meeting_active = false;
            }

            if detected.recording_active {
                recording_active = true;
                recording_hold_checks = 2;
            } else if recording_hold_checks > 0 {
                recording_hold_checks -= 1;
            } else {
                recording_active = false;
            }
        }
        tick = tick.wrapping_add(1);

        let creator_mode = is_creator_mode();
        let meeting_stealth = meeting_active || (!creator_mode && recording_active);

        let metrics = HardwareMetrics {
            cpu_percent: (smoothed_cpu * 10.0).round() / 10.0,
            memory_percent: (memory_percent * 10.0).round() / 10.0,
            gpu_percent: last_gpu,
            meeting_stealth,
            creator_mode,
            recording_active,
            battery_percent: last_battery.0,
            is_charging: last_battery.1,
        };

        let _ = app.emit("slimepulse://hardware-metrics", metrics);
        tokio::time::sleep(Duration::from_millis(1800)).await;
    }
}
