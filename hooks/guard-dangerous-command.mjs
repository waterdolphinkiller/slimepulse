#!/usr/bin/env node
/**
 * Pre-tool guard hook for Claude Code, OpenAI Codex CLI and Gemini CLI:
 *   1. Enforces optional Cost Circuit-Breaker (SLIMEPULSE_MAX_USD or ~/.slimepulse/settings.json maxSessionUsd).
 *   2. Stops destructive shell/SQL/remote-pipe commands before they run.
 *   3. Audits newly added hunks on Write/Edit/MultiEdit/apply_patch with SECRET_RULES (redacted class only).
 *
 * Reads the hook payload on stdin. When blocked it exits with code 2 and writes the reason to
 * stderr. All three agents treat that as "cancel this tool call and tell the agent why".
 * Pass `--agent claude|codex|gemini` in the hook command to be explicit; otherwise the agent is
 * detected from the payload.
 *
 * SLIMEPULSE_GUARD_MODE=ask asks you to approve dangerous commands / secret writes on Claude Code
 * instead of refusing them (Cost Circuit-Breaker always blocks with exit 2). Codex and Gemini fall
 * back to blocking, and the reason says so.
 *
 * Any problem reading the payload lets the command through (exit 0), so a broken hook never
 * locks up your agent.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectAgent, shellCommand } from './agents.mjs';
import { detectDangerousCommand } from './dangerous-commands.mjs';
import {
  auditSessionText,
  detectSecretLeaksInLines,
  extractEditStepsFromTool,
  isCodePath,
  parseJsonl,
  claudeTurns,
  codexTurns,
} from './lazy-rules.mjs';

function slimeHome(env = process.env) {
  return env.SLIMEPULSE_HOME || path.join(env.HOME || env.USERPROFILE || os.homedir(), '.slimepulse');
}

function readTail(file, maxBytes = 4 * 1024 * 1024) {
  const size = fs.statSync(file).size;
  if (size <= maxBytes) return fs.readFileSync(file, 'utf8');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(maxBytes);
    fs.readSync(fd, buf, 0, maxBytes, size - maxBytes);
    const text = buf.toString('utf8');
    return text.slice(text.indexOf('\n') + 1);
  } finally {
    fs.closeSync(fd);
  }
}

/** Resolve effective session USD cap: SLIMEPULSE_MAX_USD env overrides ~/.slimepulse/settings.json maxSessionUsd. */
export function resolveMaxSessionUsd(env = process.env) {
  const rawEnv = env.SLIMEPULSE_MAX_USD;
  if (rawEnv !== undefined && String(rawEnv).trim() !== '') {
    const n = Number(rawEnv);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  try {
    const file = path.join(slimeHome(env), 'settings.json');
    if (!fs.existsSync(file)) return 0;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const n = Number(data?.maxSessionUsd);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function detectTranscriptDoomLoop(text) {
  const records = parseJsonl(text);
  const codex = records.some((r) => r.type === 'response_item' || r.type === 'session_meta');
  const turns = codex ? codexTurns(records) : claudeTurns(records);
  if (!turns.length) return false;
  const recentSteps = turns.slice(-3).flatMap((t) => t.steps || []);
  const fileCounts = new Map();
  let runOrErr = 0;
  let consecutiveErrors = 0;
  for (const s of recentSteps) {
    if (s.kind === 'edit' && s.path) {
      const name = String(s.path).replace(/\\/g, '/').split('/').pop() || '';
      if (name) fileCounts.set(name, (fileCounts.get(name) || 0) + 1);
    }
    if (s.isError === true || (typeof s.exitCode === 'number' && s.exitCode !== 0)) {
      runOrErr += 1;
      consecutiveErrors += 1;
    } else if (s.kind === 'command') {
      runOrErr += 1;
      consecutiveErrors = 0;
    }
  }
  const maxFileEdits = Math.max(0, ...fileCounts.values());
  return (maxFileEdits >= 3 && runOrErr >= 2) || consecutiveErrors >= 4;
}

/** Compute local session USD (plus SLIMEPULSE_SESSION_USD test hook / transcript / session file) & doom-loop status. */
export function evaluateCostCircuitBreaker(payload = {}, { agent = 'claude', env = process.env } = {}) {
  const maxUsd = resolveMaxSessionUsd(env);
  if (!(maxUsd > 0)) return { tripped: false, maxUsd: 0, sessionUsd: 0, doomLoop: false };

  let sessionUsd = 0;
  let doomLoop = String(env.SLIMEPULSE_DOOM_LOOP || '').toLowerCase() === '1'
    || String(env.SLIMEPULSE_DOOM_LOOP || '').toLowerCase() === 'true';

  const envCost = env.SLIMEPULSE_SESSION_USD;
  if (envCost !== undefined && String(envCost).trim() !== '') {
    const n = Number(envCost);
    if (Number.isFinite(n) && n >= 0) sessionUsd = Math.max(sessionUsd, n);
  }

  const payloadCost = Number(payload.cost_usd ?? payload.costUsd);
  if (Number.isFinite(payloadCost) && payloadCost > 0) {
    sessionUsd = Math.max(sessionUsd, payloadCost);
  }

  const tp = typeof payload.transcript_path === 'string'
    ? payload.transcript_path.replace(/^~(?=[\\/])/, env.HOME || env.USERPROFILE || os.homedir())
    : '';
  if (tp && fs.existsSync(tp)) {
    try {
      const text = readTail(tp);
      const audited = auditSessionText(text);
      if (audited.usage.hasUsageData && audited.usage.estimatedCostUsd > 0) {
        sessionUsd = Math.max(sessionUsd, audited.usage.estimatedCostUsd);
      }
      if (!doomLoop && detectTranscriptDoomLoop(text)) doomLoop = true;
    } catch {
      /* best effort */
    }
  }

  const sid = String(payload.session_id || '');
  if (sid) {
    try {
      const safe = `${agent}-${sid}`.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
      const recFile = path.join(slimeHome(env), 'sessions', `${safe}.json`);
      if (fs.existsSync(recFile)) {
        const rec = JSON.parse(fs.readFileSync(recFile, 'utf8'));
        const recCost = Number(rec?.sessionCostUsd ?? rec?.costUsd);
        if (Number.isFinite(recCost) && recCost > 0) sessionUsd = Math.max(sessionUsd, recCost);
      }
    } catch {
      /* best effort */
    }
  }

  const tripped = sessionUsd >= maxUsd || (doomLoop && sessionUsd >= maxUsd * 0.8);
  const reason = tripped
    ? `SlimePulse Cost Circuit-Breaker stopped this tool call: session spend ($${sessionUsd.toFixed(2)}) reached cap ($${maxUsd.toFixed(2)})${doomLoop ? ' with an active doom loop' : ''}. Raise SLIMEPULSE_MAX_USD or ~/.slimepulse/settings.json maxSessionUsd to continue.`
    : '';
  return { tripped, maxUsd, sessionUsd, doomLoop, reason };
}

/** Inspect newly added hunks on Write/Edit/MultiEdit/apply_patch with SECRET_RULES (never echoes raw secrets). */
export function inspectPreToolEditSecrets(payload = {}) {
  const toolName = String(payload.tool_name || payload.toolName || '');
  const input = payload.tool_input && typeof payload.tool_input === 'object'
    ? payload.tool_input
    : typeof payload.tool_input === 'string'
      ? payload.tool_input
      : {};

  let beforeContent = null;
  if (input && typeof input === 'object' && typeof input.content === 'string' && typeof input.old_string !== 'string' && !Array.isArray(input.edits)) {
    const rawPath = input.file_path ?? input.filePath ?? input.path ?? input.TargetFile ?? input.target_file ?? '';
    if (typeof rawPath === 'string' && rawPath.trim()) {
      const resolved = path.isAbsolute(rawPath) ? rawPath : (payload.cwd ? path.resolve(payload.cwd, rawPath) : path.resolve(rawPath));
      try {
        const st = fs.statSync(resolved);
        if (st.isFile() && st.size <= 2 * 1024 * 1024) {
          beforeContent = fs.readFileSync(resolved, 'utf8');
        }
      } catch {
        /* new file */
      }
    }
  }

  const steps = extractEditStepsFromTool(toolName, input, beforeContent);
  const matches = [];
  for (const s of steps) {
    if (s.kind !== 'edit' || !s.path || !isCodePath(s.path)) continue;
    matches.push(...detectSecretLeaksInLines(s.added || [], s.removed || [], s.path));
  }
  if (!matches.length) return null;
  const classes = [...new Set(matches.map((m) => m.description))];
  const rules = [...new Set(matches.map((m) => m.rule))];
  return {
    count: matches.length,
    rules,
    classes,
    reason: `SlimePulse guard stopped "secret_leak" (${classes.slice(0, 3).join(', ')}): newly added code contains a hardcoded credential literal. Remove it and load from an environment variable instead.`,
  };
}

/** Evaluate all PreToolUse guard rules without performing process.exit. */
export function evaluatePreToolGuard(payload = {}, { agent = detectAgent(payload), env = process.env } = {}) {
  const cost = evaluateCostCircuitBreaker(payload, { agent, env });
  if (cost.tripped) {
    return { blocked: true, allowAsk: false, kind: 'cost_cap', reason: cost.reason };
  }

  const cmdHit = detectDangerousCommand(shellCommand(payload));
  if (cmdHit) {
    return {
      blocked: true,
      allowAsk: true,
      kind: 'dangerous_command',
      label: cmdHit.label,
      reason: `SlimePulse guard stopped "${cmdHit.label}": it can destroy files or history. If this is really intended, ask the user to run it themselves.`,
    };
  }

  const secretHit = inspectPreToolEditSecrets(payload);
  if (secretHit) {
    return {
      blocked: true,
      allowAsk: true,
      kind: 'secret_leak',
      rules: secretHit.rules,
      classes: secretHit.classes,
      reason: secretHit.reason,
    };
  }

  return { blocked: false };
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;

  let payload;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    process.exit(0);
  }

  const agent = detectAgent(payload);
  const pass = () => {
    // Gemini parses stdout as JSON; an empty object means "no decision", so its own confirmation flow still runs.
    if (agent === 'gemini') process.stdout.write('{}\n');
    process.exit(0);
  };

  const verdict = evaluatePreToolGuard(payload, { agent, env: process.env });
  if (!verdict.blocked) pass();

  let reason = verdict.reason;
  const wantsAsk = (process.env.SLIMEPULSE_GUARD_MODE || '').toLowerCase() === 'ask';

  if (wantsAsk && verdict.allowAsk && agent === 'claude') {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason },
      }) + '\n',
    );
    process.exit(0);
  }
  if (wantsAsk && verdict.allowAsk) {
    reason += ` (${agent === 'codex' ? 'Codex' : 'Gemini CLI'} hooks cannot ask for approval, so the command was blocked.)`;
  }

  process.stderr.write(reason + '\n');
  process.exit(2);
}

const isMain = Boolean(process.argv[1]) && (() => {
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
})();

if (isMain) {
  main().catch(() => process.exit(0));
}
