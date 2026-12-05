use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceInfo {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action_kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conclusion: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutation_epoch: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stale_after_edit: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unresolved_failures: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub masked_status: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub partial_read: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subagent: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subagent_unverified: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub passed_count: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coverage_percent: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_hmac: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub issues: Option<Vec<String>>,
}

#[derive(Debug, Clone, Default)]
struct SessionLedger {
    mutation_epoch: u64,
    last_test_epoch: Option<u64>,
    has_edit: bool,
    has_test: bool,
    unresolved_failures: u32,
    masked_status: bool,
    partial_read: bool,
    subagent_unverified: bool,
    passed_count: Option<u64>,
    coverage_percent: Option<f64>,
}

impl SessionLedger {
    fn stale_after_edit(&self) -> bool {
        match self.last_test_epoch {
            Some(ep) if self.has_test => ep < self.mutation_epoch,
            _ => false,
        }
    }

    fn conclusion(&self) -> &'static str {
        if self.unresolved_failures > 0 {
            "red"
        } else if !self.has_test {
            "gray"
        } else if self.stale_after_edit() || self.masked_status || self.subagent_unverified {
            "amber"
        } else {
            "green"
        }
    }

    fn snapshot(&self, action_kind: Option<String>, outcome: Option<String>, subagent: Option<bool>) -> EvidenceInfo {
        EvidenceInfo {
            action_kind,
            outcome,
            conclusion: Some(self.conclusion().to_string()),
            mutation_epoch: Some(self.mutation_epoch),
            stale_after_edit: Some(self.stale_after_edit()),
            unresolved_failures: Some(self.unresolved_failures),
            masked_status: Some(self.masked_status),
            partial_read: Some(self.partial_read),
            subagent,
            subagent_unverified: Some(self.subagent_unverified),
            passed_count: self.passed_count,
            coverage_percent: self.coverage_percent,
            target_hmac: None,
            issues: None,
        }
    }
}

pub struct EvidenceTracker {
    sessions: Mutex<HashMap<String, SessionLedger>>,
}

impl EvidenceTracker {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
        }
    }

    pub fn record_hook(
        &self,
        session_key: &str,
        event_name: &str,
        tool_name: Option<&str>,
        command: Option<&str>,
        file_path: Option<&str>,
        output_text: Option<&str>,
        exit_code: Option<i32>,
        explicit_fail: bool,
        incoming: Option<EvidenceInfo>,
    ) -> EvidenceInfo {
        let mut map = match self.sessions.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        if map.len() > 64 {
            map.clear();
        }
        let ledger = map.entry(session_key.to_string()).or_default();

        // If relay-event.mjs already ran the full JS classifier, honor its fields while tracking epoch.
        if let Some(ev) = incoming {
            let act = ev.action_kind.clone();
            let out = ev.outcome.clone();
            let is_sub = ev.subagent.unwrap_or(false);
            if matches!(out.as_deref(), Some("MUTATED")) || matches!(act.as_deref(), Some("edit")) {
                ledger.has_edit = true;
                ledger.mutation_epoch += 1;
            }
            if is_sub {
                ledger.subagent_unverified = true;
            }
            if ev.partial_read.unwrap_or(false) {
                ledger.partial_read = true;
            }
            if ev.masked_status.unwrap_or(false) {
                ledger.masked_status = true;
            }
            if matches!(out.as_deref(), Some("FAILED")) {
                ledger.unresolved_failures += 1;
            } else if matches!(out.as_deref(), Some("VERIFIED_PASS")) {
                ledger.has_test = true;
                ledger.last_test_epoch = Some(ledger.mutation_epoch);
                ledger.unresolved_failures = 0;
                ledger.masked_status = false;
                if !is_sub {
                    ledger.subagent_unverified = false;
                }
                if ev.passed_count.is_some() {
                    ledger.passed_count = ev.passed_count;
                }
                if ev.coverage_percent.is_some() {
                    ledger.coverage_percent = ev.coverage_percent;
                }
            }
            let mut snap = ledger.snapshot(act, out, ev.subagent);
            snap.issues = ev.issues;
            snap.target_hmac = ev.target_hmac;
            return snap;
        }

        let tool_lower = tool_name.unwrap_or("").to_lowercase();
        let mut action_kind: Option<String> = None;
        let mut outcome: Option<String> = None;
        let mut subagent_flag: Option<bool> = None;

        match event_name {
            "SubagentStart" => {
                ledger.subagent_unverified = true;
                subagent_flag = Some(true);
            }
            "SubagentStop" => {
                subagent_flag = Some(true);
            }
            "StopFailure" => {
                ledger.unresolved_failures += 1;
                outcome = Some("FAILED".to_string());
            }
            "PostToolUse" => {
                if is_edit_tool(&tool_lower) && file_path.map(is_code_path).unwrap_or(true) {
                    ledger.has_edit = true;
                    ledger.mutation_epoch += 1;
                    action_kind = Some("edit".to_string());
                    outcome = Some("MUTATED".to_string());
                } else if let Some(cmd) = command {
                    let is_test = is_test_command(cmd);
                    let masked = is_masked_shell(cmd)
                        || output_text.map(is_zero_test_output).unwrap_or(false);
                    let failed = explicit_fail
                        || exit_code.map(|c| c != 0).unwrap_or(false)
                        || output_text.map(has_high_error).unwrap_or(false);
                    if is_test {
                        action_kind = Some("validate".to_string());
                        if failed {
                            ledger.unresolved_failures += 1;
                            outcome = Some("FAILED".to_string());
                        } else if masked {
                            ledger.masked_status = true;
                            outcome = Some("AMBIGUOUS".to_string());
                        } else {
                            ledger.has_test = true;
                            ledger.last_test_epoch = Some(ledger.mutation_epoch);
                            ledger.unresolved_failures = 0;
                            ledger.masked_status = false;
                            ledger.subagent_unverified = false;
                            if let Some(cnt) = output_text.and_then(extract_passed_count) {
                                ledger.passed_count = Some(cnt);
                            }
                            outcome = Some("VERIFIED_PASS".to_string());
                        }
                    } else if failed {
                        ledger.unresolved_failures += 1;
                        action_kind = Some("run".to_string());
                        outcome = Some("FAILED".to_string());
                    }
                } else if is_read_tool(&tool_lower) {
                    action_kind = Some("read".to_string());
                    outcome = Some("OBSERVED".to_string());
                }
            }
            _ => {}
        }

        ledger.snapshot(action_kind, outcome, subagent_flag)
    }

    pub fn record_passive_edit(&self, session_key: &str) -> EvidenceInfo {
        let mut map = self.sessions.lock().unwrap_or_else(|p| p.into_inner());
        let ledger = map.entry(session_key.to_string()).or_default();
        ledger.has_edit = true;
        ledger.mutation_epoch += 1;
        ledger.snapshot(Some("edit".into()), Some("MUTATED".into()), None)
    }

    pub fn record_passive_test(&self, session_key: &str, masked: bool, failed: bool, passed_count: Option<u64>) -> EvidenceInfo {
        let mut map = self.sessions.lock().unwrap_or_else(|p| p.into_inner());
        let ledger = map.entry(session_key.to_string()).or_default();
        if failed {
            ledger.unresolved_failures += 1;
            ledger.snapshot(Some("validate".into()), Some("FAILED".into()), None)
        } else if masked {
            ledger.masked_status = true;
            ledger.snapshot(Some("validate".into()), Some("AMBIGUOUS".into()), None)
        } else {
            ledger.has_test = true;
            ledger.last_test_epoch = Some(ledger.mutation_epoch);
            ledger.unresolved_failures = 0;
            ledger.masked_status = false;
            if let Some(n) = passed_count {
                ledger.passed_count = Some(n);
            }
            ledger.snapshot(Some("validate".into()), Some("VERIFIED_PASS".into()), None)
        }
    }
}

static TRACKER: OnceLock<EvidenceTracker> = OnceLock::new();

pub fn global_tracker() -> &'static EvidenceTracker {
    TRACKER.get_or_init(EvidenceTracker::new)
}

pub fn record_heartbeat(agent: &str, kind: &str) {
    let Some(home) = dirs::home_dir() else { return };
    let dir = home.join(".slimepulse");
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let file = dir.join("heartbeats.json");
    let mut map: serde_json::Map<String, serde_json::Value> = std::fs::read_to_string(&file)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let ts = chrono_iso_now();
    map.insert(
        agent.to_string(),
        serde_json::json!({ "lastSeenAt": ts, "kind": kind }),
    );
    if let Ok(text) = serde_json::to_string_pretty(&serde_json::Value::Object(map)) {
        let _ = std::fs::write(&file, text);
    }
}

fn chrono_iso_now() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

fn is_edit_tool(lower: &str) -> bool {
    lower.contains("edit")
        || lower.contains("write")
        || lower.contains("patch")
        || lower.contains("replace")
}

fn is_read_tool(lower: &str) -> bool {
    lower == "read" || lower.contains("read_file") || lower.contains("view_file")
}

fn is_code_path(p: &str) -> bool {
    let ext = Path::new(p)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    !matches!(
        ext.as_str(),
        "md" | "mdx" | "txt" | "rst" | "png" | "jpg" | "jpeg" | "gif" | "svg" | "pdf" | "log" | "lock"
    )
}

pub fn is_test_command(cmd: &str) -> bool {
    let l = cmd.to_lowercase();
    [
        "pytest", "vitest", "jest", "mocha", "cargo test", "cargo check", "go test",
        "npm test", "npm run test", "npm run build", "pnpm test", "pnpm run test",
        "yarn test", "tsc", "mypy", "ruff check", "eslint", "unittest", "node --test",
    ]
    .iter()
    .any(|needle| l.contains(needle))
}

pub fn is_masked_shell(cmd: &str) -> bool {
    let l = cmd.to_lowercase();
    l.contains("|| true") || l.contains("|| exit 0") || l.contains("|| :") || l.contains("set +e")
}

fn is_zero_test_output(out: &str) -> bool {
    let l = out.to_lowercase();
    l.contains("collected 0 item")
        || l.contains("0 passed")
        || l.contains("ran 0 test")
        || l.contains("no tests ran")
        || l.contains("pass=0 fail=0")
}

fn has_high_error(out: &str) -> bool {
    let l = out.to_lowercase();
    l.contains("traceback (most recent call last)")
        || l.contains("failed!")
        || l.contains("assertionerror")
        || l.contains("test result: failed")
}

pub fn extract_passed_count(out: &str) -> Option<u64> {
    let lower = out.to_lowercase();
    let idx = lower.find(" passed")?;
    let prefix = lower[..idx].trim_end();
    let digits: String = prefix
        .chars()
        .rev()
        .take_while(|c| c.is_ascii_digit())
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    digits.parse::<u64>().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mutation_epoch_makes_prior_pass_stale() {
        let tracker = EvidenceTracker::new();
        let s = "test-session";
        let pass = tracker.record_hook(
            s,
            "PostToolUse",
            Some("Bash"),
            Some("npm test"),
            None,
            Some("12 passed"),
            Some(0),
            false,
            None,
        );
        assert_eq!(pass.conclusion.as_deref(), Some("green"));
        assert_eq!(pass.passed_count, Some(12));

        let edit = tracker.record_hook(
            s,
            "PostToolUse",
            Some("Edit"),
            None,
            Some("src/main.rs"),
            None,
            None,
            false,
            None,
        );
        assert_eq!(edit.conclusion.as_deref(), Some("amber"));
        assert_eq!(edit.stale_after_edit, Some(true));
        assert_eq!(edit.mutation_epoch, Some(1));
    }

    #[test]
    fn masked_shell_is_never_green() {
        let tracker = EvidenceTracker::new();
        let res = tracker.record_hook(
            "masked-session",
            "PostToolUse",
            Some("Bash"),
            Some("pytest || true"),
            None,
            Some("1 passed"),
            Some(0),
            false,
            None,
        );
        assert_eq!(res.outcome.as_deref(), Some("AMBIGUOUS"));
        assert_eq!(res.masked_status, Some(true));
    }
}
