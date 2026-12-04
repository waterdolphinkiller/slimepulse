use crate::{quiet_command, HardwareMetrics};
use std::time::Duration;
use sysinfo::{ProcessesToUpdate, System};
use tauri::{AppHandle, Emitter};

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

/// Auto-Stealth Meeting & Screen-Share Detector (zero new dependencies, reuses `sysinfo`).
/// Distinguishes dedicated recording/screen-share processes (always trigger) from tray-resident
/// conferencing apps like Zoom / Microsoft Teams / Loom (only trigger when actively encoding
/// media/video above an idle CPU threshold, so background tray icons never melt the slime all day).
fn detect_meeting_or_recording(sys: &mut System) -> bool {
    sys.refresh_processes(ProcessesToUpdate::All, true);
    // Dedicated screen-share / recording processes: trigger immediately when running.
    const ALWAYS_STEALTH_PROCS: &[&str] = &[
        "cpthost",
        "obs",
        "obs64",
        "obs32",
        "screenstudio",
        "screen studio",
    ];
    // Conferencing apps that frequently idle in the system tray all day: only trigger when active.
    const TRAY_MEETING_PROCS: &[&str] = &[
        "zoom.us",
        "zoom",
        "microsoft teams",
        "ms-teams",
        "loom",
        "webex",
    ];
    const ACTIVE_CALL_CPU_THRESHOLD: f32 = 6.0;

    for proc_info in sys.processes().values() {
        let name = proc_info.name().to_string_lossy().to_lowercase();
        if ALWAYS_STEALTH_PROCS
            .iter()
            .any(|&p| name == p || name.starts_with(p))
        {
            return true;
        }
        if TRAY_MEETING_PROCS
            .iter()
            .any(|&p| name == p || name.starts_with(p))
            && proc_info.cpu_usage() >= ACTIVE_CALL_CPU_THRESHOLD
        {
            return true;
        }
    }
    false
}

pub async fn start_hardware_monitor(app: AppHandle) {
    let mut sys = System::new_all();
    let nvidia_available = has_nvidia_smi();
    let mut smoothed_cpu: f32 = 0.0;
    let mut tick: u32 = 0;
    let mut last_gpu: Option<f32> = None;
    let mut meeting_stealth = false;
    let mut stealth_hold_checks: u8 = 0;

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

        // Throttle GPU subprocess probing (~25s) so hybrid laptops do not constantly wake discrete GPUs.
        if tick % 14 == 0 {
            last_gpu = probe_gpu_percent(nvidia_available);
        }

        if tick % 3 == 0 {
            if detect_meeting_or_recording(&mut sys) {
                meeting_stealth = true;
                stealth_hold_checks = 2;
            } else if stealth_hold_checks > 0 {
                stealth_hold_checks -= 1;
            } else {
                meeting_stealth = false;
            }
        }
        tick = tick.wrapping_add(1);

        let metrics = HardwareMetrics {
            cpu_percent: (smoothed_cpu * 10.0).round() / 10.0,
            memory_percent: (memory_percent * 10.0).round() / 10.0,
            gpu_percent: last_gpu,
            meeting_stealth,
        };

        let _ = app.emit("slimepulse://hardware-metrics", metrics);
        tokio::time::sleep(Duration::from_millis(1800)).await;
    }
}
