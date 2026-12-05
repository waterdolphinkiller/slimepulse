use crate::evidence::{self, EvidenceInfo};
use crate::AgentEventPayload;
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tracing::info;

/// Passively scans local AI coding agent session logs (Claude Code, Codex CLI, OpenCode)
/// without requiring API keys or manual `/usage` scripts.
/// Uses incremental `SeekFrom::Start` byte reads + `from_utf8_lossy` so large `.jsonl`
/// session files are never re-read from byte 0 and multi-byte UTF-8 characters (CJK/Emoji)
/// can NEVER cause a string-slicing panic on log truncation or rotation.
fn candidate_log_roots() -> Vec<(&'static str, PathBuf)> {
    let Some(home) = dirs::home_dir() else {
        return vec![];
    };
    vec![
        ("claude-code", home.join(".claude").join("projects")),
        ("codex", home.join(".codex").join("sessions")),
        ("opencode", home.join(".local").join("share").join("opencode")),
    ]
}

fn collect_recent_jsonl(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth == 0 || !dir.exists() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_recent_jsonl(&path, depth - 1, out);
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("jsonl"))
            .unwrap_or(false)
        {
            out.push(path);
        }
    }
}

/// Model- and prompt-cache-aware USD cost estimate so Token Stomach tracks real `/cost` closely.
fn estimate_cost_usd(
    input_tokens: u64,
    output_tokens: u64,
    cache_read_tokens: u64,
    cache_creation_tokens: u64,
    model: Option<&str>,
) -> f64 {
    let m = model.unwrap_or("").to_lowercase();
    let (in_rate, out_rate, cache_read_rate, cache_write_rate) = if m.contains("opus") {
        (15.0, 75.0, 1.5, 18.75)
    } else if m.contains("haiku") {
        (0.8, 4.0, 0.08, 1.0)
    } else if m.contains("mini") || m.contains("flash") {
        (0.15, 0.6, 0.04, 0.15)
    } else {
        (3.0, 15.0, 0.3, 3.75)
    };
    let raw = (input_tokens as f64 / 1_000_000.0) * in_rate
        + (output_tokens as f64 / 1_000_000.0) * out_rate
        + (cache_read_tokens as f64 / 1_000_000.0) * cache_read_rate
        + (cache_creation_tokens as f64 / 1_000_000.0) * cache_write_rate;
    (raw * 10_000.0).round() / 10_000.0
}

fn parse_usage_line(line: &str) -> Option<(u64, u64, f64, Option<String>)> {
    let val: Value = serde_json::from_str(line).ok()?;
    let usage = val
        .get("usage")
        .or_else(|| val.get("message").and_then(|m| m.get("usage")))
        .or_else(|| val.get("payload").and_then(|p| p.get("usage")));

    let raw_input_toks = usage
        .and_then(|u| u.get("input_tokens").or_else(|| u.get("prompt_tokens")))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let output_toks = usage
        .and_then(|u| u.get("output_tokens").or_else(|| u.get("completion_tokens")))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    // Anthropic logs cache_read_input_tokens / cache_creation_input_tokens separately from input_tokens.
    let anthropic_cache_read = usage
        .and_then(|u| u.get("cache_read_input_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let cache_creation_toks = usage
        .and_then(|u| u.get("cache_creation_input_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    // OpenAI / Codex nests cached_tokens as a subset of input_tokens / prompt_tokens.
    let openai_cached = usage
        .and_then(|u| {
            u.get("input_tokens_details")
                .or_else(|| u.get("prompt_tokens_details"))
        })
        .and_then(|d| d.get("cached_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);

    let billable_input = raw_input_toks.saturating_sub(openai_cached);
    let cache_read_toks = anthropic_cache_read.saturating_add(openai_cached);
    let context_toks = billable_input + cache_read_toks + cache_creation_toks;
    let total_toks = context_toks + output_toks;

    let model = val
        .get("model")
        .or_else(|| val.get("message").and_then(|m| m.get("model")))
        .or_else(|| val.get("payload").and_then(|p| p.get("model")))
        .and_then(|v| v.as_str());

    let explicit_cost = val
        .get("costUSD")
        .or_else(|| val.get("cost_usd"))
        .and_then(|v| v.as_f64());

    let file_path = val
        .get("file_path")
        .or_else(|| val.get("filePath"))
        .or_else(|| val.get("tool_input").and_then(|ti| ti.get("file_path")))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    if total_toks == 0 && explicit_cost.is_none() && file_path.is_none() {
        return None;
    }

    let cost = explicit_cost.unwrap_or_else(|| {
        estimate_cost_usd(
            billable_input,
            output_toks,
            cache_read_toks,
            cache_creation_toks,
            model,
        )
    });
    Some((total_toks, context_toks, cost, file_path))
}

fn read_incremental_bytes(path: &Path, start: u64, len: u64) -> std::io::Result<Vec<u8>> {
    let mut f = File::open(path)?;
    f.seek(SeekFrom::Start(start))?;
    let expected = len.saturating_sub(start).min(4 * 1024 * 1024) as usize;
    let mut buf = Vec::with_capacity(expected);
    f.read_to_end(&mut buf)?;
    Ok(buf)
}

pub async fn start_passive_log_watcher(app: AppHandle) {
    let mut offsets: HashMap<PathBuf, u64> = HashMap::new();
    let mut initialized = false;

    loop {
        let roots = candidate_log_roots();
        for (agent_name, root) in roots {
            let mut files = Vec::new();
            // Depth 5 covers nested layouts like ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl.
            collect_recent_jsonl(&root, 5, &mut files);

            for file in files {
                let Ok(meta) = fs::metadata(&file) else {
                    continue;
                };
                let len = meta.len();

                if !initialized {
                    offsets.insert(file, len);
                    continue;
                }

                let prev = *offsets.get(&file).unwrap_or(&0);
                if len == prev {
                    continue;
                }
                // Handle log truncation / rotation gracefully by rewinding to byte 0.
                let start = if len < prev { 0 } else { prev };

                // Incremental UTF-8 safe byte read: never reloads entire file or panics on multi-byte boundaries.
                if let Ok(bytes) = read_incremental_bytes(&file, start, len) {
                    let slice = String::from_utf8_lossy(&bytes);
                    let mut sum_tokens: u64 = 0;
                    let mut latest_context: u64 = 0;
                    let mut sum_cost: f64 = 0.0;
                    let mut latest_file: Option<String> = None;
                    let mut latest_evidence: Option<EvidenceInfo> = None;
                    let session_key = file
                        .file_stem()
                        .map(|s| s.to_string_lossy().to_string())
                        .unwrap_or_else(|| agent_name.to_string());

                    for line in slice.lines() {
                        if let Some((toks, ctx_toks, cost, fp)) = parse_usage_line(line) {
                            sum_tokens += toks;
                            if ctx_toks > 0 {
                                latest_context = ctx_toks;
                            }
                            sum_cost += cost;
                            if fp.is_some() {
                                latest_file = fp;
                            }
                        }
                        if let Ok(val) = serde_json::from_str::<Value>(line) {
                            let lower_line = line.to_lowercase();
                            if lower_line.contains("\"apply_patch\"") || lower_line.contains("\"edit\"") || lower_line.contains("\"write\"") {
                                latest_evidence = Some(evidence::global_tracker().record_passive_edit(&session_key));
                            } else if let Some(cmd) = val
                                .get("payload")
                                .and_then(|p| p.get("arguments"))
                                .and_then(|v| v.as_str())
                            {
                                if evidence::is_test_command(cmd) {
                                    latest_evidence = Some(evidence::global_tracker().record_passive_test(
                                        &session_key,
                                        evidence::is_masked_shell(cmd),
                                        false,
                                        None,
                                    ));
                                }
                            }
                        }
                    }

                    if sum_tokens > 0 || sum_cost > 0.0 || latest_file.is_some() || latest_evidence.is_some() {
                        let _ = app.emit(
                            "slimepulse://agent-event",
                            AgentEventPayload {
                                state: "AI_WORKING".into(),
                                label: None,
                                source: Some(format!("log-watcher:{agent_name}")),
                                session_id: Some(session_key),
                                project_name: Some(agent_name.into()),
                                tool_name: None,
                                file_path: latest_file,
                                tokens_used: if sum_tokens > 0 { Some(sum_tokens) } else { None },
                                context_tokens: if latest_context > 0 { Some(latest_context) } else { None },
                                cost_usd: if sum_cost > 0.0 {
                                    Some((sum_cost * 10_000.0).round() / 10_000.0)
                                } else {
                                    None
                                },
                                subagent_delta: None,
                                duration_ms: Some(3_500),
                                evidence: latest_evidence,
                            },
                        );
                    }
                }
                offsets.insert(file, len);
            }
        }

        if !initialized {
            initialized = true;
            info!("SlimePulse passive log watcher initialized ({} session logs tracked)", offsets.len());
        }

        tokio::time::sleep(Duration::from_secs(4)).await;
    }
}
