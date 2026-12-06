use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

pub const ENV_MAX_USD: &str = "SLIMEPULSE_MAX_USD";
pub const MAX_SESSION_USD_KEY: &str = "maxSessionUsd";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CostCapEvent {
    pub max_session_usd: f64,
    pub persisted_max_usd: f64,
    pub env_override: bool,
    pub session_id: Option<String>,
    pub session_cost_usd: f64,
    pub exceeded: bool,
}

static PERSISTED_CAP_BITS: AtomicU64 = AtomicU64::new(0);
static CAP_INITIALIZED: AtomicBool = AtomicBool::new(false);

pub fn round_usd(val: f64) -> f64 {
    if !val.is_finite() || val <= 0.0 {
        0.0
    } else {
        (val * 10_000.0).round() / 10_000.0
    }
}

fn settings_path() -> Option<PathBuf> {
    crate::slime_home_dir().map(|dir| dir.join("settings.json"))
}

pub fn load_max_session_usd_from(path: &Path) -> f64 {
    let _guard = crate::settings_io_lock()
        .lock()
        .unwrap_or_else(|p| p.into_inner());
    let Ok(raw) = std::fs::read_to_string(path) else {
        return 0.0;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return 0.0;
    };
    val.get(MAX_SESSION_USD_KEY)
        .and_then(|v| v.as_f64())
        .map(round_usd)
        .unwrap_or(0.0)
}

pub fn save_max_session_usd_to(path: &Path, max_usd: f64) -> Result<f64, String> {
    if !max_usd.is_finite() {
        return Err("maxSessionUsd must be a finite number".into());
    }
    let clean = round_usd(max_usd);
    let _guard = crate::settings_io_lock()
        .lock()
        .unwrap_or_else(|p| p.into_inner());
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create settings directory: {e}"))?;
    }
    let mut map: Map<String, Value> = std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    map.insert(MAX_SESSION_USD_KEY.to_string(), Value::from(clean));
    let formatted = serde_json::to_string_pretty(&Value::Object(map))
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    std::fs::write(path, format!("{formatted}\n"))
        .map_err(|e| format!("Failed to write settings.json: {e}"))?;
    Ok(clean)
}

pub fn effective_cap_with_env(persisted: f64, env_raw: Option<&str>) -> (f64, bool) {
    if let Some(raw) = env_raw {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            if let Ok(parsed) = trimmed.parse::<f64>() {
                if parsed.is_finite() && parsed >= 0.0 {
                    return (round_usd(parsed), true);
                }
            }
        }
    }
    (round_usd(persisted), false)
}

pub fn init_cost_cap() -> f64 {
    let persisted = settings_path()
        .map(|p| load_max_session_usd_from(&p))
        .unwrap_or(0.0);
    PERSISTED_CAP_BITS.store(persisted.to_bits(), Ordering::Relaxed);
    CAP_INITIALIZED.store(true, Ordering::Release);
    effective_cap_usd().0
}

pub fn persisted_cap_usd() -> f64 {
    if !CAP_INITIALIZED.load(Ordering::Acquire) {
        let _ = init_cost_cap();
    }
    f64::from_bits(PERSISTED_CAP_BITS.load(Ordering::Relaxed))
}

/// Returns `(effective_cap_usd, persisted_cap_usd, env_override_active)`.
pub fn effective_cap_usd() -> (f64, f64, bool) {
    let persisted = persisted_cap_usd();
    let env_val = std::env::var(ENV_MAX_USD).ok();
    let (effective, env_override) = effective_cap_with_env(persisted, env_val.as_deref());
    (effective, persisted, env_override)
}

pub fn set_persisted_cap_usd(max_usd: f64) -> Result<(f64, f64, bool), String> {
    if !max_usd.is_finite() {
        return Err("maxSessionUsd must be a finite number".into());
    }
    let clean = round_usd(max_usd);
    if let Some(path) = settings_path() {
        save_max_session_usd_to(&path, clean)?;
    }
    PERSISTED_CAP_BITS.store(clean.to_bits(), Ordering::Relaxed);
    CAP_INITIALIZED.store(true, Ordering::Release);
    Ok(effective_cap_usd())
}

pub fn format_tray_label(max_usd: f64, tripped_spend: Option<f64>) -> String {
    if max_usd > 0.0 {
        if let Some(spend) = tripped_spend {
            if spend > max_usd {
                return format!("Cost Cap: TRIPPED (${spend:.2} / ${max_usd:.2})");
            }
        }
        format!("Cost Cap: ${max_usd:.2}/session")
    } else {
        "Cost Cap: Off".to_string()
    }
}

pub struct CostTracker {
    sessions: Mutex<HashMap<String, f64>>,
    alerted_caps: Mutex<HashMap<String, u64>>,
}

impl Default for CostTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl CostTracker {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            alerted_caps: Mutex::new(HashMap::new()),
        }
    }

    fn clean_key(session_key: &str) -> String {
        let trimmed = session_key.trim();
        if trimmed.is_empty() {
            "default".to_string()
        } else {
            trimmed.to_string()
        }
    }

    fn bare_fallback_key(key: &str) -> Option<&str> {
        let (prefix, bare) = key.split_once(':')?;
        if !bare.is_empty()
            && matches!(
                prefix,
                "claude" | "claude-code" | "codex" | "gemini" | "opencode"
            )
        {
            Some(bare)
        } else {
            None
        }
    }

    pub fn add_spend(&self, session_key: &str, delta_usd: f64) -> f64 {
        if !delta_usd.is_finite() || delta_usd <= 0.0 {
            return self.session_spend(session_key);
        }
        let key = Self::clean_key(session_key);
        let mut map = self.sessions.lock().unwrap_or_else(|p| p.into_inner());
        if map.len() > 256 {
            map.retain(|_, v| *v > 0.0);
            if map.len() > 256 {
                map.clear();
            }
        }
        let entry = map.entry(key).or_insert(0.0);
        *entry = round_usd(*entry + delta_usd);
        *entry
    }

    pub fn session_spend(&self, session_key: &str) -> f64 {
        let key = Self::clean_key(session_key);
        let map = self.sessions.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(&v) = map.get(&key) {
            return v;
        }
        if let Some(bare) = Self::bare_fallback_key(&key) {
            if let Some(&v) = map.get(bare) {
                return v;
            }
        }
        0.0
    }

    pub fn check_exceeded(&self, session_key: &str, max_usd: f64) -> (bool, f64) {
        let spend = self.session_spend(session_key);
        (max_usd > 0.0 && spend > max_usd, spend)
    }

    pub fn mark_alerted(&self, session_key: &str, max_usd: f64) -> bool {
        if max_usd <= 0.0 {
            return false;
        }
        let key = Self::clean_key(session_key);
        let bits = round_usd(max_usd).to_bits();
        let mut alerted = self.alerted_caps.lock().unwrap_or_else(|p| p.into_inner());
        if alerted.len() > 256 {
            alerted.clear();
        }
        if alerted.get(&key).copied() == Some(bits) {
            false
        } else {
            alerted.insert(key, bits);
            true
        }
    }
}

static COST_TRACKER: OnceLock<CostTracker> = OnceLock::new();

pub fn global_tracker() -> &'static CostTracker {
    COST_TRACKER.get_or_init(CostTracker::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cost_cap_persists_preserving_other_settings() {
        let dir = std::env::temp_dir().join(format!("slimepulse-cap-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("settings.json");

        assert_eq!(load_max_session_usd_from(&path), 0.0);

        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&path, r#"{"creatorMode": false, "customFlag": 9}"#).unwrap();

        let saved = save_max_session_usd_to(&path, 3.5).unwrap();
        assert_eq!(saved, 3.5);
        assert_eq!(load_max_session_usd_from(&path), 3.5);

        let raw: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(raw["creatorMode"], false);
        assert_eq!(raw["customFlag"], 9);
        assert_eq!(raw["maxSessionUsd"], 3.5);

        assert_eq!(save_max_session_usd_to(&path, -4.0).unwrap(), 0.0);
        assert!(save_max_session_usd_to(&path, f64::NAN).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn env_override_takes_precedence_when_valid() {
        assert_eq!(effective_cap_with_env(2.0, Some("0.75")), (0.75, true));
        assert_eq!(effective_cap_with_env(2.0, Some("0")), (0.0, true));
        assert_eq!(effective_cap_with_env(2.0, Some("bad")), (2.0, false));
        assert_eq!(effective_cap_with_env(2.0, Some("-1.0")), (2.0, false));
        assert_eq!(effective_cap_with_env(2.0, None), (2.0, false));
    }

    #[test]
    fn session_spend_accumulates_and_trips_only_above_cap() {
        let tracker = CostTracker::new();
        assert_eq!(tracker.add_spend("s1", 0.1), 0.1);
        assert_eq!(tracker.add_spend("s1", 0.2), 0.3);
        assert_eq!(tracker.check_exceeded("s1", 0.3), (false, 0.3));
        assert_eq!(tracker.check_exceeded("s1", 0.0), (false, 0.3));

        assert_eq!(tracker.add_spend("s1", 0.01), 0.31);
        assert_eq!(tracker.check_exceeded("s1", 0.3), (true, 0.31));
        assert!(tracker.mark_alerted("s1", 0.3));
        assert!(!tracker.mark_alerted("s1", 0.3));
        assert!(tracker.mark_alerted("s1", 0.25));

        // Log-watcher bare stem matches prefixed hook session_id without leaking across agents
        tracker.add_spend("uuid-abc", 1.25);
        assert_eq!(tracker.session_spend("claude:uuid-abc"), 1.25);
        tracker.add_spend("claude:s2", 0.5);
        assert_eq!(tracker.session_spend("codex:s2"), 0.0);
    }
}
