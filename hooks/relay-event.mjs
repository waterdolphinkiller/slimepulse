#!/usr/bin/env node
/**
 * Event hook for Claude Code, Codex CLI and Gemini CLI that feeds SlimePulse.
 *
 *   node hooks/relay-event.mjs --agent codex     (in ~/.codex/hooks.json)
 *   node hooks/relay-event.mjs --agent gemini    (in ~/.gemini/settings.json)
 *   node hooks/relay-event.mjs --agent claude    (in ~/.claude/settings.json)
 *
 * For every hook event it:
 *   1. records the session's latest state in ~/.slimepulse/sessions/ (read by
 *      `npm run sessions`, the multi-session view), and
 *   2. forwards the event, with Gemini event names translated to Claude Code ones and the
 *      session id prefixed by the agent, to the desktop app at 127.0.0.1:47890/claude-hook, so
 *      each Codex and Gemini session gets its own slime too.
 *
 * It never blocks or slows the agent: errors are swallowed, the HTTP call gives up after 800 ms,
 * and it always exits 0 (Gemini also gets the "{}" it expects on stdout).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectAgent, normalizeEvent, shellCommand } from './agents.mjs';
import { classifyToolEvent, detectGitAction, extractNormalizedFilePath, gitActionLabel } from './lazy-rules.mjs';

export function sessionsDir(env = process.env) {
  return path.join(env.SLIMEPULSE_HOME || path.join(os.homedir(), '.slimepulse'), 'sessions');
}

function sessionFilePath(agent, sessionId, env = process.env) {
  const safe = `${agent}-${sessionId}`.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
  return path.join(sessionsDir(env), `${safe}.json`);
}

export function readSessionRecord(agent, sessionId, env = process.env) {
  try {
    return JSON.parse(fs.readFileSync(sessionFilePath(agent, sessionId, env), 'utf8'));
  } catch {
    return null;
  }
}

function writeHeartbeat(agent, kind, env = process.env) {
  try {
    const home = env.SLIMEPULSE_HOME || path.join(os.homedir(), '.slimepulse');
    fs.mkdirSync(home, { recursive: true });
    const file = path.join(home, 'heartbeats.json');
    let data = {};
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    } catch {
      data = {};
    }
    data[agent] = { lastSeenAt: new Date().toISOString(), kind };
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  } catch {
    /* best effort */
  }
}

export function writeSessionRecord(record, env = process.env) {
  const dir = sessionsDir(env);
  fs.mkdirSync(dir, { recursive: true });
  const file = sessionFilePath(record.agent, record.sessionId, env);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(record));
  fs.renameSync(tmp, file); // atomic, so concurrent hooks never leave a half-written file
  return file;
}

/** Build the webhook-ready `forward` payload + local `record` aligning with `webhook.rs` contracts. */
export function buildRelayEnvelope(agent, payload = {}, prior = null) {
  const { forward, record } = normalizeEvent(agent, payload);
  const evName = forward.hook_event_name;
  const cmd = shellCommand(payload) || (typeof payload.command === 'string' ? payload.command : null);
  if (cmd && !forward.command) forward.command = cmd;

  const normalizedFilePath = extractNormalizedFilePath(payload);
  if (normalizedFilePath) {
    forward.file_path = normalizedFilePath;
    if (forward.tool_input && typeof forward.tool_input === 'object') {
      forward.tool_input = { ...forward.tool_input, file_path: normalizedFilePath };
    }
    record.filePath = normalizedFilePath;
  }

  if (evName === 'UserPromptSubmit') {
    record.gitAction = null;
  } else if (evName === 'PostToolUse') {
    const evidence = classifyToolEvent(payload);
    forward.evidence = evidence;
    const failed = evidence.outcome === 'FAILED'
      || payload.is_error === true
      || (typeof payload.exit_code === 'number' && payload.exit_code !== 0);
    const gitAction = !failed && cmd ? detectGitAction(cmd) : null;
    if (gitAction) {
      const gitLabel = gitActionLabel(gitAction);
      forward.gitAction = gitAction;
      forward.label = gitLabel;
      record.gitAction = gitAction;
      record.label = gitLabel;
    } else if (prior?.gitAction) {
      record.gitAction = prior.gitAction;
    }
  } else if (evName === 'Stop') {
    if (prior?.gitAction) {
      forward.gitAction = prior.gitAction;
      forward.label = `Done (${prior.gitAction})! +40 XP`;
      record.label = forward.label;
    }
    record.gitAction = null;
  } else if (prior?.gitAction && evName !== 'SessionEnd') {
    record.gitAction = prior.gitAction;
  }

  return { forward, record };
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let payload = {};
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    payload = {};
  }
  const agent = detectAgent(payload);
  try {
    const base = normalizeEvent(agent, payload);
    const prior = readSessionRecord(agent, base.record.sessionId);
    const { forward, record } = buildRelayEnvelope(agent, payload, prior);
    try {
      writeSessionRecord(record);
      writeHeartbeat(agent, 'events');
    } catch {
      /* the view is best effort */
    }
    const url = process.env.SLIMEPULSE_URL || 'http://127.0.0.1:47890/claude-hook';
    if (url !== 'off') {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 800);
      try {
        await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(forward), signal: ctrl.signal });
      } catch {
        /* desktop app not running */
      } finally {
        clearTimeout(timer);
      }
    }
  } finally {
    if (agent === 'gemini') process.stdout.write('{}\n');
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().finally(() => process.exit(0));
