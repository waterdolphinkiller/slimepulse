use crate::evidence::{self, EvidenceInfo};
use crate::AgentEventPayload;
use axum::{
    extract::State,
    http::{header, HeaderValue, Method, StatusCode},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::{info, warn};

#[derive(Clone)]
struct AppState {
    app: AppHandle,
    pending_git_actions: Arc<Mutex<HashMap<String, &'static str>>>,
}

#[derive(Debug, Deserialize)]
struct ClaudeHookPayload {
    #[serde(default)]
    hook_event_name: Option<String>,
    #[serde(default)]
    event: Option<String>,
    #[serde(default)]
    session_id: Option<String>,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    tool_name: Option<String>,
    #[serde(default, alias = "filePath")]
    file_path: Option<String>,
    #[serde(default)]
    tool_input: Option<Value>,
    #[serde(default)]
    command: Option<String>,
    #[serde(default)]
    label: Option<String>,
    #[serde(default, alias = "gitAction")]
    git_action: Option<String>,
    #[serde(default, alias = "tokensUsed")]
    tokens_used: Option<u64>,
    #[serde(default, alias = "contextTokens")]
    context_tokens: Option<u64>,
    #[serde(default, alias = "costUsd")]
    cost_usd: Option<f64>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default, alias = "cacheReadInputTokens", alias = "cacheReadTokens")]
    cache_read_input_tokens: Option<u64>,
    #[serde(default, alias = "cacheCreationInputTokens", alias = "cacheCreationTokens")]
    cache_creation_input_tokens: Option<u64>,
    #[serde(default)]
    notification_type: Option<String>,
    #[serde(default)]
    message: Option<String>,
    #[serde(default)]
    agent: Option<String>,
    #[serde(default)]
    exit_code: Option<i32>,
    #[serde(default)]
    is_error: Option<bool>,
    #[serde(default)]
    tool_response: Option<Value>,
    #[serde(default)]
    tool_output: Option<Value>,
    #[serde(default)]
    evidence: Option<EvidenceInfo>,
}

#[derive(Debug, Deserialize)]
struct UsagePayload {
    #[serde(default, alias = "tokensUsed")]
    tokens_used: u64,
    #[serde(default, alias = "contextTokens")]
    context_tokens: Option<u64>,
    #[serde(default, alias = "costUsd")]
    cost_usd: f64,
    #[serde(default, alias = "sessionId")]
    session_id: Option<String>,
    #[serde(default, alias = "projectName")]
    project_name: Option<String>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default, alias = "cacheReadInputTokens", alias = "cacheReadTokens")]
    cache_read_input_tokens: Option<u64>,
    #[serde(default, alias = "cacheCreationInputTokens", alias = "cacheCreationTokens")]
    cache_creation_input_tokens: Option<u64>,
}

/// Detects high-risk shell/SQL commands so SlimePulse immediately flashes a red DANGER alert.
/// This only alerts. To actually stop a command, install hooks/guard-dangerous-command.mjs
/// as a Claude Code PreToolUse hook (see README), which parses flags instead of matching text.
fn detect_dangerous_command(text: &str) -> Option<&'static str> {
    let lower = text.to_lowercase();
    const PATTERNS: &[(&str, &str)] = &[
        ("rm -rf", "rm -rf"),
        ("rm -fr", "rm -rf"),
        ("rm -r -f", "rm -rf"),
        ("rm -f -r", "rm -rf"),
        ("rm --recursive --force", "rm -rf"),
        ("rm --force --recursive", "rm -rf"),
        ("remove-item -recurse", "Remove-Item -Recurse"),
        ("rd /s /q", "rd /s /q"),
        ("rmdir /s /q", "rmdir /s /q"),
        ("git push --force", "git push --force"),
        ("git push origin +", "git push --force"),
        ("git clean -fd", "git clean -fd"),
        ("truncate table", "TRUNCATE TABLE"),
        ("mkfs", "mkfs"),
        ("git push -f", "git push -f"),
        ("git reset --hard", "git reset --hard"),
        ("drop table", "DROP TABLE"),
        ("drop database", "DROP DATABASE"),
        ("chmod 777", "chmod 777"),
        ("sudo rm", "sudo rm"),
    ];
    for &(needle, label) in PATTERNS {
        if lower.contains(needle) {
            return Some(label);
        }
    }
    None
}

fn extract_project_name(cwd: &Option<String>) -> Option<String> {
    cwd.as_deref()
        .and_then(|p| Path::new(p).file_name())
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
}

fn normalize_git_action(raw: Option<&str>) -> Option<&'static str> {
    let clean = raw?.trim().to_ascii_lowercase();
    match clean.as_str() {
        "commit" => Some("commit"),
        "push" => Some("push"),
        "pr" | "pull_request" | "pull-request" => Some("pr"),
        _ => None,
    }
}

fn split_shell_segments(command: &str) -> Vec<String> {
    let mut segments = Vec::new();
    let mut cur = String::new();
    let mut in_single = false;
    let mut in_double = false;
    let mut escaped = false;
    let chars: Vec<char> = command.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if escaped {
            cur.push(c);
            escaped = false;
            i += 1;
            continue;
        }
        if c == '\\' && !in_single {
            escaped = true;
            cur.push(c);
            i += 1;
            continue;
        }
        if c == '\'' && !in_double {
            in_single = !in_single;
            cur.push(c);
            i += 1;
            continue;
        }
        if c == '"' && !in_single {
            in_double = !in_double;
            cur.push(c);
            i += 1;
            continue;
        }
        if !in_single && !in_double {
            if c == ';' || c == '\n' || c == '|' || c == '&' {
                if !cur.trim().is_empty() {
                    segments.push(cur.trim().to_string());
                }
                cur.clear();
                if i + 1 < chars.len() && ((c == '&' && chars[i + 1] == '&') || (c == '|' && chars[i + 1] == '|')) {
                    i += 2;
                } else {
                    i += 1;
                }
                continue;
            }
        }
        cur.push(c);
        i += 1;
    }
    if !cur.trim().is_empty() {
        segments.push(cur.trim().to_string());
    }
    segments
}

fn tokenize_segment(seg: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut cur = String::new();
    let mut in_single = false;
    let mut in_double = false;
    let mut escaped = false;
    for c in seg.chars() {
        if escaped {
            cur.push(c);
            escaped = false;
            continue;
        }
        if c == '\\' && !in_single {
            escaped = true;
            continue;
        }
        if c == '\'' && !in_double {
            in_single = !in_single;
            continue;
        }
        if c == '"' && !in_single {
            in_double = !in_double;
            continue;
        }
        if !in_single && !in_double && c.is_ascii_whitespace() {
            if !cur.is_empty() {
                tokens.push(std::mem::take(&mut cur));
            }
        } else {
            cur.push(c);
        }
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    tokens
}

fn git_action_rank(action: &str) -> u8 {
    match action {
        "pr" => 3,
        "push" => 2,
        "commit" => 1,
        _ => 0,
    }
}

fn detect_git_action(command: &str) -> Option<&'static str> {
    let mut best: Option<&'static str> = None;
    for seg in split_shell_segments(command) {
        let tokens = tokenize_segment(&seg);
        let mut idx = 0;
        while idx < tokens.len() {
            let t = tokens[idx].as_str();
            if t.contains('=') && !t.starts_with('-') {
                idx += 1;
                continue;
            }
            if matches!(t, "sudo" | "env" | "command" | "nohup" | "rtk") {
                idx += 1;
                continue;
            }
            break;
        }
        let Some(raw_bin) = tokens.get(idx) else { continue };
        let bin = Path::new(raw_bin)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(raw_bin)
            .to_ascii_lowercase();
        let bin = bin.strip_suffix(".exe").unwrap_or(&bin);
        let rest = &tokens[idx + 1..];

        let candidate = match bin {
            "git" => {
                let mut i = 0;
                let mut sub: Option<&str> = None;
                while i < rest.len() {
                    let arg = rest[i].as_str();
                    if matches!(
                        arg,
                        "-C" | "-c" | "--git-dir" | "--work-tree" | "--namespace" | "--super-prefix"
                    ) {
                        i += 2;
                        continue;
                    }
                    if arg.starts_with('-') {
                        i += 1;
                        continue;
                    }
                    sub = Some(arg);
                    break;
                }
                let tail = if i < rest.len() { &rest[i + 1..] } else { &[] };
                let is_dry_run = tail.iter().any(|a| a == "--dry-run" || a == "-n");
                if is_dry_run {
                    None
                } else {
                    match sub {
                        Some("commit") => Some("commit"),
                        Some("push") => Some("push"),
                        _ => None,
                    }
                }
            }
            "gh" => {
                if rest.first().map(|s| s.as_str()) == Some("pr")
                    && matches!(rest.get(1).map(|s| s.as_str()), Some("create" | "merge" | "ready"))
                {
                    Some("pr")
                } else {
                    None
                }
            }
            "glab" => {
                if rest.first().map(|s| s.as_str()) == Some("mr")
                    && matches!(rest.get(1).map(|s| s.as_str()), Some("create" | "merge"))
                {
                    Some("pr")
                } else {
                    None
                }
            }
            _ => None,
        };

        if let Some(cand) = candidate {
            if best.map(|b| git_action_rank(cand) > git_action_rank(b)).unwrap_or(true) {
                best = Some(cand);
            }
        }
    }
    best
}

fn detect_git_action_from_label(label: Option<&str>) -> Option<&'static str> {
    let raw = label?.trim();
    if raw.is_empty() {
        return None;
    }
    if let Some(exact) = normalize_git_action(Some(raw)) {
        return Some(exact);
    }
    let lower = raw.to_ascii_lowercase();
    if lower.contains("gh pr") || lower.contains("glab mr") || lower.contains("git pr") {
        Some("pr")
    } else if lower.contains("git push") {
        Some("push")
    } else if lower.contains("git commit") {
        Some("commit")
    } else {
        None
    }
}

fn git_post_label(action: &str) -> String {
    match action {
        "pr" => "Git PR ✓".into(),
        "push" => "Git push ✓".into(),
        _ => "Git commit ✓".into(),
    }
}

fn extract_command_text(payload: &ClaudeHookPayload) -> String {
    let from_input = payload.tool_input.as_ref().and_then(|ti| {
        let v = ti.get("command").or_else(|| ti.get("cmd"))?;
        if let Some(s) = v.as_str() {
            Some(s.to_string())
        } else if let Some(arr) = v.as_array() {
            let parts: Vec<&str> = arr.iter().filter_map(|x| x.as_str()).collect();
            if parts.is_empty() { None } else { Some(parts.join(" ")) }
        } else {
            None
        }
    });
    from_input
        .or_else(|| payload.command.clone())
        .unwrap_or_default()
}

async fn health() -> Json<Value> {
    Json(json!({
        "status": "ok",
        "service": "slimepulse-webhook",
        "version": env!("CARGO_PKG_VERSION")
    }))
}

async fn handle_generic_event(
    State(state): State<AppState>,
    Json(payload): Json<AgentEventPayload>,
) -> StatusCode {
    if let Some(src) = payload.source.as_deref() {
        evidence::record_heartbeat(src, "event");
    }
    if let Err(err) = state.app.emit("slimepulse://agent-event", payload) {
        warn!("Failed to emit agent event: {err}");
        return StatusCode::INTERNAL_SERVER_ERROR;
    }
    StatusCode::OK
}

/// Innovation 1 endpoint: accepts live Token / API cost updates from Claude Code statusline or scripts.
async fn handle_usage(
    State(state): State<AppState>,
    Json(payload): Json<UsagePayload>,
) -> StatusCode {
    let mapped = AgentEventPayload {
        state: "AI_WORKING".into(),
        label: None,
        source: Some("usage".into()),
        session_id: payload.session_id,
        project_name: payload.project_name,
        tool_name: None,
        file_path: None,
        tokens_used: Some(payload.tokens_used),
        context_tokens: payload.context_tokens,
        cost_usd: Some(payload.cost_usd),
        model: payload.model.filter(|s| !s.trim().is_empty()),
        cache_read_input_tokens: payload.cache_read_input_tokens,
        cache_creation_input_tokens: payload.cache_creation_input_tokens,
        hook_event: None,
        git_action: None,
        subagent_delta: None,
        duration_ms: Some(3_000),
        evidence: None,
    };
    if let Err(err) = state.app.emit("slimepulse://agent-event", mapped) {
        warn!("Failed to emit usage event: {err}");
        return StatusCode::INTERNAL_SERVER_ERROR;
    }
    StatusCode::OK
}

async fn handle_claude_hook(
    State(state): State<AppState>,
    Json(payload): Json<ClaudeHookPayload>,
) -> StatusCode {
    let mapped = build_claude_hook_event(&state.pending_git_actions, payload, true);
    if let Err(err) = state.app.emit("slimepulse://agent-event", mapped) {
        warn!("Failed to emit Claude hook event: {err}");
        return StatusCode::INTERNAL_SERVER_ERROR;
    }
    StatusCode::OK
}

fn build_claude_hook_event(
    pending_git_actions: &Mutex<HashMap<String, &'static str>>,
    payload: ClaudeHookPayload,
    record_hb: bool,
) -> AgentEventPayload {
    let event_name = payload
        .hook_event_name
        .clone()
        .or(payload.event.clone())
        .unwrap_or_default();
    let project_name = extract_project_name(&payload.cwd);
    let session_id = payload.session_id.clone().or_else(|| project_name.clone());
    let session_key = session_id.clone().unwrap_or_else(|| "default".into());
    let tool_name = payload.tool_name.clone();

    // Extract file_path or command from nested tool_input if top-level file_path is absent
    let nested_file_path = payload
        .tool_input
        .as_ref()
        .and_then(|ti| {
            ti.get("file_path")
                .or_else(|| ti.get("path"))
                .or_else(|| ti.get("filePath"))
                .or_else(|| ti.get("notebook_path"))
                .or_else(|| ti.get("target_file"))
                .or_else(|| ti.get("TargetFile"))
        })
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let command_text = extract_command_text(&payload);
    let combined_check = format!(
        "{} {}",
        command_text,
        payload.message.as_deref().unwrap_or("")
    );
    let danger = detect_dangerous_command(&combined_check);

    let exit_code = payload.exit_code.or_else(|| {
        payload
            .tool_response
            .as_ref()
            .or(payload.tool_output.as_ref())
            .and_then(|v| {
                v.get("exit_code")
                    .or_else(|| v.get("exitCode"))
                    .and_then(|c| c.as_i64())
                    .map(|c| c as i32)
            })
    });
    let explicit_fail = payload.is_error.unwrap_or(false)
        || exit_code.map(|c| c != 0).unwrap_or(false)
        || payload
            .tool_response
            .as_ref()
            .and_then(|v| {
                v.get("success")
                    .and_then(|b| b.as_bool())
                    .map(|b| !b)
                    .or_else(|| v.get("isError").and_then(|b| b.as_bool()))
                    .or_else(|| v.get("is_error").and_then(|b| b.as_bool()))
            })
            .unwrap_or(false);

    let explicit_git = normalize_git_action(payload.git_action.as_deref())
        .or_else(|| detect_git_action(&command_text))
        .or_else(|| detect_git_action_from_label(payload.label.as_deref()));

    let mut emitted_git_action: Option<String> = None;

    let (st, label, delta, dur) = if let Some(rule) = danger {
        let prefix = project_name
            .as_ref()
            .map(|p| format!("[{p}] "))
            .unwrap_or_default();
        (
            "NEED_APPROVAL",
            Some(format!("⚠️ DANGER {prefix}{rule}")),
            None,
            None,
        )
    } else {
        match event_name.as_str() {
            "UserPromptSubmit" => {
                if let Ok(mut map) = pending_git_actions.lock() {
                    map.remove(&session_key);
                }
                ("AI_THINKING", Some("Thinking...".into()), None, Some(15_000))
            }
            "PreToolUse" => {
                let lbl = tool_name
                    .as_ref()
                    .map(|t| format!("Running {t}..."))
                    .unwrap_or_else(|| "Coding...".into());
                ("AI_WORKING", Some(lbl), None, Some(12_000))
            }
            "PostToolUse" => {
                if !explicit_fail {
                    if let Some(act) = explicit_git {
                        if let Ok(mut map) = pending_git_actions.lock() {
                            if map.len() > 128 {
                                map.clear();
                            }
                            map.insert(session_key.clone(), act);
                        }
                        emitted_git_action = Some(act.to_string());
                        ("AI_THINKING", Some(git_post_label(act)), None, Some(6_000))
                    } else {
                        ("AI_THINKING", Some("Reviewing output...".into()), None, Some(6_000))
                    }
                } else {
                    ("AI_THINKING", Some("Reviewing output...".into()), None, Some(6_000))
                }
            }
            "PreCompact" => (
                "AI_THINKING",
                Some(
                    payload
                        .message
                        .clone()
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| "Compacting context...".into()),
                ),
                None,
                Some(6_000),
            ),
            "SubagentStart" => ("AI_JUGGLING", Some("Subagent spawned!".into()), Some(1), None),
            "SubagentStop" => ("AI_WORKING", Some("Subagent done".into()), Some(-1), Some(4_000)),
            "Notification" => {
                let ntype = payload.notification_type.clone().unwrap_or_default();
                if ntype == "permission_prompt" {
                    let prefix = project_name
                        .as_ref()
                        .map(|p| format!("[{p}] "))
                        .unwrap_or_default();
                    let msg = payload
                        .message
                        .clone()
                        .or_else(|| tool_name.as_ref().map(|t| format!("Allow {t}?")))
                        .unwrap_or_else(|| "Needs approval!".into());
                    ("NEED_APPROVAL", Some(format!("{prefix}{msg}")), None, None)
                } else {
                    ("IDLE", payload.message.clone(), None, Some(3_000))
                }
            }
            "Stop" => {
                let pending = pending_git_actions
                    .lock()
                    .ok()
                    .and_then(|mut map| map.remove(&session_key))
                    .or(explicit_git);
                if let Some(act) = pending {
                    emitted_git_action = Some(act.to_string());
                    (
                        "TASK_DONE",
                        Some(format!("Done ({act})! +40 XP")),
                        Some(-99),
                        Some(5_000),
                    )
                } else {
                    ("TASK_DONE", Some("Done! +15 XP".into()), Some(-99), Some(5_000))
                }
            }
            "StopFailure" => {
                if let Ok(mut map) = pending_git_actions.lock() {
                    map.remove(&session_key);
                }
                (
                    "TASK_ERROR",
                    payload
                        .message
                        .clone()
                        .or_else(|| Some("Build / tool failed!".into())),
                    Some(-99),
                    Some(6_000),
                )
            }
            _ => ("AI_WORKING", Some(format!("Event: {event_name}")), None, Some(4_000)),
        }
    };

    let output_text = payload
        .tool_output
        .as_ref()
        .or(payload.tool_response.as_ref())
        .and_then(|v| {
            v.as_str().map(|s| s.to_string()).or_else(|| {
                v.get("output")
                    .or_else(|| v.get("stdout"))
                    .or_else(|| v.get("text"))
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_string())
            })
        });
    let source_agent = payload.agent.clone().unwrap_or_else(|| "claude-code".into());
    if record_hb {
        evidence::record_heartbeat(&source_agent, "hook");
    }
    let resolved_file_path = payload
        .file_path
        .or(nested_file_path)
        .map(|fp| {
            let trimmed = fp.trim();
            let is_abs = trimmed.starts_with('/')
                || trimmed.starts_with('\\')
                || (trimmed.as_bytes().len() >= 3
                    && trimmed.as_bytes()[0].is_ascii_alphabetic()
                    && trimmed.as_bytes()[1] == b':'
                    && matches!(trimmed.as_bytes()[2], b'/' | b'\\'));
            if !is_abs {
                if let Some(cwd) = payload.cwd.as_deref().map(str::trim).filter(|c| !c.is_empty()) {
                    return format!("{}/{trimmed}", cwd.trim_end_matches(['/', '\\']));
                }
            }
            trimmed.to_string()
        })
        .filter(|s| !s.is_empty());
    let evidence_info = if record_hb {
        evidence::global_tracker().record_hook(
            &session_key,
            &event_name,
            tool_name.as_deref(),
            if command_text.is_empty() { None } else { Some(&command_text) },
            resolved_file_path.as_deref(),
            output_text.as_deref(),
            exit_code,
            explicit_fail,
            payload.evidence,
        )
    } else {
        evidence::global_tracker().record_hook_with_hmac_dir(
            &session_key,
            &event_name,
            tool_name.as_deref(),
            if command_text.is_empty() { None } else { Some(&command_text) },
            resolved_file_path.as_deref(),
            output_text.as_deref(),
            exit_code,
            explicit_fail,
            payload.evidence,
            None,
        )
    };

    AgentEventPayload {
        state: st.into(),
        label,
        source: Some(source_agent),
        session_id,
        project_name,
        tool_name,
        file_path: resolved_file_path,
        tokens_used: payload.tokens_used,
        context_tokens: payload.context_tokens,
        cost_usd: payload.cost_usd,
        model: payload.model.filter(|s| !s.trim().is_empty()),
        cache_read_input_tokens: payload.cache_read_input_tokens,
        cache_creation_input_tokens: payload.cache_creation_input_tokens,
        hook_event: (!event_name.is_empty()).then_some(event_name),
        git_action: emitted_git_action,
        subagent_delta: delta,
        duration_ms: dur,
        evidence: Some(evidence_info),
    }
}

pub async fn start_webhook_server(app: AppHandle, port: u16) {
    // Restrict browser CORS to the Tauri webview & local Vite dev server so arbitrary websites
    // cannot forge desktop pet events on 127.0.0.1. Non-browser clients (curl/Node hooks) are unaffected.
    let allowed_origins = AllowOrigin::list([
        HeaderValue::from_static("tauri://localhost"),
        HeaderValue::from_static("http://tauri.localhost"),
        HeaderValue::from_static("https://tauri.localhost"),
        HeaderValue::from_static("http://localhost:1420"),
        HeaderValue::from_static("http://127.0.0.1:1420"),
    ]);
    let cors = CorsLayer::new()
        .allow_origin(allowed_origins)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE]);

    let router = Router::new()
        .route("/health", get(health))
        .route("/event", post(handle_generic_event))
        .route("/usage", post(handle_usage))
        .route("/claude-hook", post(handle_claude_hook))
        .layer(cors)
        .with_state(AppState {
            app,
            pending_git_actions: Arc::new(Mutex::new(HashMap::new())),
        });

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    match tokio::net::TcpListener::bind(addr).await {
        Ok(listener) => {
            info!("SlimePulse v{} webhook server listening on http://{addr}", env!("CARGO_PKG_VERSION"));
            if let Err(err) = axum::serve(listener, router).await {
                warn!("Webhook server exited: {err}");
            }
        }
        Err(err) => {
            warn!("Could not bind local webhook server on {addr}: {err}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_git_actions_without_false_positives() {
        assert_eq!(detect_git_action("git commit -m \"feat: ship\""), Some("commit"));
        assert_eq!(detect_git_action("git -C /repo add . && git -C /repo commit -m 'ok'"), Some("commit"));
        assert_eq!(detect_git_action("git add -A && git commit -m 'x' && git push origin main"), Some("push"));
        assert_eq!(detect_git_action("gh pr create --title 'fix' --body 'ok'"), Some("pr"));
        assert_eq!(detect_git_action("git status"), None);
        assert_eq!(detect_git_action("echo 'git commit'"), None);
        assert_eq!(detect_git_action("git commit --dry-run"), None);
    }

    #[test]
    fn claude_hook_handles_precompact_and_git_stop_xp() {
        let pending = Mutex::new(HashMap::new());

        let compact: ClaudeHookPayload = serde_json::from_str(
            r#"{"hook_event_name":"PreCompact","session_id":"s-compact","cwd":"/tmp/demo"}"#,
        )
        .unwrap();
        let compact_ev = build_claude_hook_event(&pending, compact, false);
        assert_eq!(compact_ev.state, "AI_THINKING");
        assert_eq!(compact_ev.hook_event.as_deref(), Some("PreCompact"));
        assert_eq!(
            compact_ev.evidence.as_ref().and_then(|e| e.action_kind.as_deref()),
            Some("compact")
        );

        let post_commit: ClaudeHookPayload = serde_json::from_str(
            r#"{"hook_event_name":"PostToolUse","session_id":"s-git","tool_name":"Bash","tool_input":{"command":"git commit -m \"feat\""},"exit_code":0}"#,
        )
        .unwrap();
        let post_ev = build_claude_hook_event(&pending, post_commit, false);
        assert_eq!(post_ev.git_action.as_deref(), Some("commit"));
        assert!(post_ev.label.as_deref().unwrap_or("").to_lowercase().contains("commit"));

        let stop: ClaudeHookPayload = serde_json::from_str(
            r#"{"hook_event_name":"Stop","session_id":"s-git"}"#,
        )
        .unwrap();
        let stop_ev = build_claude_hook_event(&pending, stop, false);
        assert_eq!(stop_ev.state, "TASK_DONE");
        assert_eq!(stop_ev.git_action.as_deref(), Some("commit"));
        assert!(stop_ev.label.as_deref().unwrap_or("").contains("commit"));

        // Subsequent Stop without another git action reverts to normal +15 XP
        let stop2: ClaudeHookPayload = serde_json::from_str(
            r#"{"hook_event_name":"Stop","session_id":"s-git"}"#,
        )
        .unwrap();
        let stop2_ev = build_claude_hook_event(&pending, stop2, false);
        assert_eq!(stop2_ev.git_action, None);
        assert_eq!(stop2_ev.label.as_deref(), Some("Done! +15 XP"));
    }

    #[test]
    fn usage_payload_preserves_model_and_cache_tokens() {
        let p: UsagePayload = serde_json::from_str(
            r#"{"tokensUsed":1200,"contextTokens":900,"costUsd":0.015,"model":"claude-sonnet-4-5","cache_read_input_tokens":750,"cache_creation_input_tokens":150}"#,
        )
        .unwrap();
        assert_eq!(p.model.as_deref(), Some("claude-sonnet-4-5"));
        assert_eq!(p.cache_read_input_tokens, Some(750));
        assert_eq!(p.cache_creation_input_tokens, Some(150));

        let camel: UsagePayload = serde_json::from_str(
            r#"{"tokens_used":500,"cost_usd":0.01,"model":"gpt-5-codex","cacheReadInputTokens":300,"cacheCreationInputTokens":50}"#,
        )
        .unwrap();
        assert_eq!(camel.cache_read_input_tokens, Some(300));
        assert_eq!(camel.cache_creation_input_tokens, Some(50));
    }
}
