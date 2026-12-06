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
    #[serde(default, alias = "masked", skip_serializing_if = "Option::is_none")]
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
        let home = crate::slime_home_dir();
        self.record_hook_with_hmac_dir(
            session_key,
            event_name,
            tool_name,
            command,
            file_path,
            output_text,
            exit_code,
            explicit_fail,
            incoming,
            home.as_deref(),
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn record_hook_with_hmac_dir(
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
        hmac_dir: Option<&Path>,
    ) -> EvidenceInfo {
        let mut map = match self.sessions.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        if map.len() > 64 {
            map.clear();
        }
        let ledger = map.entry(session_key.to_string()).or_default();

        let computed_hmac = file_path.and_then(|fp| compute_target_hmac_in(fp, hmac_dir));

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
            snap.target_hmac = ev
                .target_hmac
                .filter(|s| !s.trim().is_empty())
                .or(computed_hmac);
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
            "PreCompact" => {
                action_kind = Some("compact".to_string());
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

        let mut snap = ledger.snapshot(action_kind, outcome, subagent_flag);
        snap.target_hmac = computed_hmac;
        snap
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

fn normalize_target_path(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let stripped = trimmed
        .strip_prefix(r"\\?\")
        .or_else(|| trimmed.strip_prefix("//?/"))
        .unwrap_or(trimmed);
    let unified = stripped.replace('\\', "/");
    let is_rooted = unified.starts_with('/');
    let mut parts: Vec<&str> = Vec::new();
    let mut drive_prefix: Option<String> = None;
    let mut iter = unified.split('/');
    if !is_rooted {
        if let Some(first) = iter.next() {
            let bytes = first.as_bytes();
            if bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
                drive_prefix = Some(first.to_ascii_lowercase());
            } else if first == ".." {
                parts.push(first);
            } else if !first.is_empty() && first != "." {
                parts.push(first);
            }
        }
    }
    for seg in iter {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            if let Some(last) = parts.last().copied() {
                if last != ".." {
                    parts.pop();
                    continue;
                }
            }
            if !is_rooted && drive_prefix.is_none() {
                parts.push("..");
            }
        } else {
            parts.push(seg);
        }
    }
    #[allow(unused_mut)]
    let mut out = if let Some(drive) = drive_prefix {
        if parts.is_empty() {
            format!("{drive}/")
        } else {
            format!("{drive}/{}", parts.join("/"))
        }
    } else if is_rooted {
        format!("/{}", parts.join("/"))
    } else {
        parts.join("/")
    };
    #[cfg(target_os = "windows")]
    {
        out = out.to_ascii_lowercase();
    }
    out
}

fn sha256(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut state: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = data.to_vec();
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for block in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (i, word) in block.chunks_exact(4).enumerate() {
            w[i] = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        let next = [a, b, c, d, e, f, g, h];
        for i in 0..8 {
            state[i] = state[i].wrapping_add(next[i]);
        }
    }

    let mut out = [0u8; 32];
    for (i, word) in state.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let hashed_key;
    let effective_key = if key.len() > 64 {
        hashed_key = sha256(key);
        &hashed_key[..]
    } else {
        key
    };
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for (i, &b) in effective_key.iter().enumerate() {
        ipad[i] ^= b;
        opad[i] ^= b;
    }

    let mut inner_input = Vec::with_capacity(64 + data.len());
    inner_input.extend_from_slice(&ipad);
    inner_input.extend_from_slice(data);
    let inner_hash = sha256(&inner_input);

    let mut outer_input = Vec::with_capacity(64 + 32);
    outer_input.extend_from_slice(&opad);
    outer_input.extend_from_slice(&inner_hash);
    sha256(&outer_input)
}

fn fill_random_32() -> [u8; 32] {
    let mut buf = [0u8; 32];
    #[cfg(target_os = "windows")]
    {
        #[link(name = "bcrypt")]
        extern "system" {
            fn BCryptGenRandom(
                h_algorithm: *mut std::ffi::c_void,
                pb_buffer: *mut u8,
                cb_buffer: u32,
                dw_flags: u32,
            ) -> i32;
        }
        const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;
        let status = unsafe {
            BCryptGenRandom(
                std::ptr::null_mut(),
                buf.as_mut_ptr(),
                buf.len() as u32,
                BCRYPT_USE_SYSTEM_PREFERRED_RNG,
            )
        };
        if status >= 0 {
            return buf;
        }
    }
    #[cfg(unix)]
    {
        use std::io::Read;
        if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
            if f.read_exact(&mut buf).is_ok() {
                return buf;
            }
        }
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seed = format!(
        "slimepulse-{}-{}-{}",
        std::process::id(),
        nanos,
        (&buf as *const [u8; 32]) as usize
    );
    sha256(seed.as_bytes())
}

fn get_or_create_hmac_key_in(dir: Option<&Path>) -> Vec<u8> {
    if let Some(home) = dir {
        let key_path = home.join("object_hmac.key");
        if let Ok(existing) = std::fs::read(&key_path) {
            if !existing.is_empty() {
                return existing;
            }
        }
        if std::fs::create_dir_all(home).is_ok() {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(home, std::fs::Permissions::from_mode(0o700));
            }
            let key = fill_random_32();
            if std::fs::write(&key_path, &key).is_ok() {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = std::fs::set_permissions(&key_path, std::fs::Permissions::from_mode(0o600));
                }
                return key.to_vec();
            }
        }
    }
    let host = std::env::var("HOSTNAME")
        .or_else(|_| std::env::var("COMPUTERNAME"))
        .unwrap_or_else(|_| "slimepulse".to_string());
    sha256(host.as_bytes()).to_vec()
}

fn compute_target_hmac_in(file_path: &str, dir: Option<&Path>) -> Option<String> {
    use std::fmt::Write;
    let normalized = normalize_target_path(file_path);
    if normalized.is_empty() {
        return None;
    }
    let key = get_or_create_hmac_key_in(dir);
    let digest = hmac_sha256(&key, normalized.as_bytes());
    let mut hex = String::with_capacity(24);
    for byte in &digest[..12] {
        let _ = write!(&mut hex, "{byte:02x}");
    }
    Some(hex)
}

pub fn record_heartbeat(agent: &str, kind: &str) {
    let Some(dir) = crate::slime_home_dir() else { return };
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

    #[test]
    fn hmac_sha256_matches_rfc4231_and_populates_target_hmac() {
        // RFC 4231 Test Case 2: key = "Jefe", data = "what do ya want for nothing?"
        let mac = hmac_sha256(b"Jefe", b"what do ya want for nothing?");
        let hex: String = mac.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex,
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );

        let dir = std::env::temp_dir().join(format!("slimepulse-hmac-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let h1 = compute_target_hmac_in("src\\core\\./main.rs", Some(&dir)).unwrap();
        let h2 = compute_target_hmac_in("src/core/main.rs", Some(&dir)).unwrap();
        assert_eq!(h1.len(), 24);
        assert_eq!(h1, h2);
        assert!(dir.join("object_hmac.key").exists());

        // record_hook populates target_hmac even when incoming EvidenceInfo had target_hmac: None
        let tracker = EvidenceTracker::new();
        let incoming = EvidenceInfo {
            action_kind: Some("edit".into()),
            outcome: Some("MUTATED".into()),
            ..Default::default()
        };
        let snap = tracker.record_hook_with_hmac_dir(
            "s1",
            "PostToolUse",
            Some("Edit"),
            None,
            Some("src/core/main.rs"),
            None,
            None,
            false,
            Some(incoming),
            Some(&dir),
        );
        assert_eq!(snap.target_hmac.as_deref(), Some(h1.as_str()));

        let compact = tracker.record_hook_with_hmac_dir(
            "s1",
            "PreCompact",
            None,
            None,
            None,
            None,
            None,
            false,
            None,
            Some(&dir),
        );
        assert_eq!(compact.action_kind.as_deref(), Some("compact"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
