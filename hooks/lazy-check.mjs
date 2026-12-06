#!/usr/bin/env node
/**
 * Lazy catcher: a Stop hook for Claude Code and Codex CLI that checks an agent's "done" against
 * what it actually did.
 *
 *   node hooks/lazy-check.mjs --agent claude            the slime shows what it caught
 *   node hooks/lazy-check.mjs --agent claude --block    also sends the agent back to work, once per turn
 *   node hooks/lazy-check.mjs --report [folder]         checks your past Claude Code and Codex sessions
 *
 * When the agent finishes a turn, the hook reads that turn from the agent's transcript and compares
 * the final reply with the commands it ran and the files it changed (rules in lazy-rules.mjs).
 * Findings go to the desktop app (POST 127.0.0.1:47890/event) and to ~/.slimepulse/lazy/log.jsonl.
 *
 * With --block (or SLIMEPULSE_LAZY_MODE=block) it prints {"decision":"block","reason":"..."}: Claude
 * Code and Codex then keep working with the reason as feedback. It blocks at most once per turn and
 * never while the agent is already continuing because of a Stop hook (stop_hook_active), so it
 * cannot loop.
 *
 * Everything stays on this computer. Any error lets the agent stop normally (exit 0, no output).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectAgent } from './agents.mjs';
import { analyzeTurn, buildReason, CODES, claudeTurns, codexTurns, historyFor, lastTurn, parseJsonl, redactPaths, scrubSecrets, summarizeTurnEvidence } from './lazy-rules.mjs';

export const slimeHome = (env = process.env) => env.SLIMEPULSE_HOME || path.join(os.homedir(), '.slimepulse');

/** The end of a (possibly huge) transcript: the last turn is always near the end. */
export function readTail(file, maxBytes = 8 * 1024 * 1024) {
  const size = fs.statSync(file).size;
  if (size <= maxBytes) return fs.readFileSync(file, 'utf8');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(maxBytes);
    fs.readSync(fd, buf, 0, maxBytes, size - maxBytes);
    const text = buf.toString('utf8');
    return text.slice(text.indexOf('\n') + 1); // drop the partial first line
  } finally {
    fs.closeSync(fd);
  }
}

/** One block per turn: returns true and records it, or false if this turn was already sent back. */
export function takeBlockSlot(home, key, max = 1, now = Date.now()) {
  try {
    const dir = path.join(home, 'lazy');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'blocks.json');
    let state = {};
    try {
      state = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    } catch {
      state = {};
    }
    for (const [k, v] of Object.entries(state)) if (!v || now - v.t > 2 * 86_400_000) delete state[k];
    const n = state[key]?.n || 0;
    if (n >= max) return false;
    state[key] = { n: n + 1, t: now };
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false; // if we cannot count blocks, we do not block
  }
}

function appendLog(home, entry) {
  try {
    const dir = path.join(home, 'lazy');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'log.jsonl'), JSON.stringify(entry) + '\n');
  } catch {
    /* best effort */
  }
}

async function notifyDesktop(body, env) {
  const url = env.SLIMEPULSE_EVENT_URL || 'http://127.0.0.1:47890/event';
  if (url === 'off') return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 800);
  try {
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
  } catch {
    /* desktop app not running */
  } finally {
    clearTimeout(timer);
  }
}

function recordHeartbeat(home, agent, kind, now = Date.now()) {
  try {
    fs.mkdirSync(home, { recursive: true });
    const file = path.join(home, 'heartbeats.json');
    let data = {};
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    } catch {
      data = {};
    }
    data[agent] = { lastSeenAt: new Date(now).toISOString(), kind };
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  } catch {
    /* best effort */
  }
}

/**
 * Check the turn a Stop hook payload refers to. Returns { findings, blocked, reason, turn, evidence }.
 * `block` asks for the agent to be sent back; it is honoured only when it cannot loop.
 */
export async function checkStop(payload, { agent, block = false, env = process.env, now = Date.now() } = {}) {
  const home = slimeHome(env);
  if (payload && Object.keys(payload).length > 0) recordHeartbeat(home, agent, 'lazy', now);
  let records = [];
  const tp = typeof payload.transcript_path === 'string' ? payload.transcript_path.replace(/^~(?=[\\/])/, os.homedir()) : '';
  if (tp && fs.existsSync(tp)) records = parseJsonl(readTail(tp));
  const turn = lastTurn(agent, records);
  if (turn.ok && typeof payload.last_assistant_message === 'string' && payload.last_assistant_message.trim()) {
    turn.finalText = payload.last_assistant_message;
  }
  const findings = analyzeTurn(turn, turn.history);
  const evidence = turn.ok ? summarizeTurnEvidence(turn, turn.history) : null;
  if (!findings.length) return { findings, blocked: false, reason: '', turn, evidence };

  const session = String(payload.session_id || 'unknown');
  const max = Math.max(0, Math.min(3, Number(env.SLIMEPULSE_LAZY_MAX_BLOCKS ?? 1) || 0));
  const blocked =
    block &&
    (agent === 'claude' || agent === 'codex') &&
    payload.stop_hook_active !== true &&
    takeBlockSlot(home, `${agent}:${session}:${turn.key}`, max, now);
  const reason = buildReason(findings);
  const codes = findings.map((f) => f.code);
  const cwd = String(payload.cwd || '');
  const project = cwd ? cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() : '';

  const safeFindings = findings.map((f) => ({
    code: f.code,
    detail: scrubSecrets(redactPaths(f.detail)).cleaned,
  }));
  const ruleCounts = { ...(evidence?.ruleCounts || {}) };
  for (const f of findings) ruleCounts[f.code] = (ruleCounts[f.code] || 0) + 1;
  const vibeShortcut = Boolean(evidence?.vibeShortcut || codes.includes('vibe_shortcut'));
  const secretLeak = Boolean(evidence?.secretLeak || codes.includes('secret_leak'));
  const enrichedEvidence = evidence
    ? {
        ...evidence,
        vibeShortcut,
        secretLeak,
        vibeShortcutCount: Math.max(evidence.vibeShortcutCount || 0, ruleCounts.vibe_shortcut || 0),
        secretLeakCount: Math.max(evidence.secretLeakCount || 0, ruleCounts.secret_leak || 0),
        ruleCounts,
        findings: safeFindings,
      }
    : undefined;

  appendLog(home, { t: new Date(now).toISOString(), agent, session, project, codes, blocked, conclusion: enrichedEvidence?.conclusion });
  await notifyDesktop(
    {
      state: 'LAZY_SUSPECT',
      label: `lazy:${codes.join(',')}${blocked ? '|blocked' : ''}`,
      source: agent,
      sessionId: `${agent}:${session}`,
      projectName: project || undefined,
      durationMs: 9000,
      evidence: enrichedEvidence,
    },
    env,
  );
  return { findings, blocked, reason, turn, evidence: enrichedEvidence };
}

// ---------------------------------------------------------------------------------------------
// --report: check past sessions
// ---------------------------------------------------------------------------------------------

function* walkJsonl(dir, depth = 0) {
  try {
    if (depth === 0 && fs.statSync(dir).isFile()) {
      if (dir.endsWith('.jsonl')) yield dir;
      return;
    }
  } catch {
    return;
  }
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 6) yield* walkJsonl(p, depth + 1);
    else if (e.isFile() && e.name.endsWith('.jsonl')) yield p;
  }
}

/** Run every rule over every turn of every transcript under the given folders. */
export function scanHistory(dirs) {
  const totals = Object.fromEntries(CODES.map((c) => [c, 0]));
  const examples = [];
  let files = 0;
  let turnsChecked = 0;
  let turnsFlagged = 0;
  for (const dir of dirs) {
    for (const file of walkJsonl(dir)) {
      let records;
      try {
        records = parseJsonl(fs.readFileSync(file, 'utf8'));
      } catch {
        continue;
      }
      const codex = records.some((r) => r.type === 'response_item' || r.type === 'session_meta');
      const turns = codex ? codexTurns(records) : claudeTurns(records);
      if (!turns.length) continue;
      files += 1;
      for (const [index, turn] of turns.entries()) {
        if (!turn.ok || (!turn.steps.length && !turn.finalText)) continue;
        turnsChecked += 1;
        const findings = analyzeTurn(turn, historyFor(turns, index));
        if (!findings.length) continue;
        turnsFlagged += 1;
        for (const f of findings) {
          totals[f.code] += 1;
          examples.push({ file, agent: codex ? 'codex' : 'claude', turn: turn.key, prompt: String(turn.prompt || '').slice(0, 120), code: f.code, detail: f.detail });
        }
      }
    }
  }
  return { files, turnsChecked, turnsFlagged, totals, examples };
}

function printReport(r, verbose) {
  const pct = r.turnsChecked ? ((100 * r.turnsFlagged) / r.turnsChecked).toFixed(1) : '0.0';
  console.log(`Checked ${r.turnsChecked} finished turns in ${r.files} session file(s).`);
  console.log(`Flagged ${r.turnsFlagged} (${pct}%):`);
  const names = {
    claimed_untested: 'said it tested, but ran nothing',
    edited_after_test: 'changed code after the last test',
    test_tampering: 'weakened tests',
    placeholder: 'left TODO / "...existing code" placeholders',
    unfinished_todos: 'stopped with its to-do list open',
    masked_status: 'masked test status (|| true / 0 tests)',
    partial_read: 'claimed full read after partial/listing read',
    count_mismatch: 'inflated test pass count or coverage',
    undisclosed_failure: 'hid unresolved failure behind positive claim',
    subagent_unverified: 'claimed first-person verification from subagent only',
    scope_bloat: 'mutated 8+ files on a narrow prompt',
    blame_shift: 'deflected failure onto pre-existing state',
    vibe_shortcut: 'added @ts-ignore / empty catch / .skip / self-mock shortcut',
    secret_leak: 'wrote hardcoded secret literal in newly added code',
  };
  for (const c of CODES) console.log(`  ${String(r.totals[c]).padStart(4)}  ${names[c]}`);
  const shown = verbose ? r.examples : r.examples.slice(-5);
  if (shown.length) {
    console.log(verbose ? '\nAll findings:' : '\nLatest findings (add --verbose for all):');
    for (const e of shown) console.log(`  [${e.code}] ${path.basename(e.file)}\n    ${e.detail}`);
  }
  console.log('\nNext: run `node hooks/install.mjs --agent claude --guard --lazy --write` (or `--agent codex`) to catch these live.');
}

// ---------------------------------------------------------------------------------------------

async function main() {
  const argv = process.argv.slice(2);
  const env = process.env;
  if (argv.includes('--report')) {
    const i = argv.indexOf('--report');
    const folder = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null;
    const home = os.homedir();
    const dirs = folder ? [folder] : [path.join(home, '.claude', 'projects'), path.join(env.CODEX_HOME || path.join(home, '.codex'), 'sessions')];
    const r = scanHistory(dirs);
    if (argv.includes('--json')) console.log(JSON.stringify(r, null, 2));
    else printReport(r, argv.includes('--verbose'));
    return;
  }

  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let payload;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    return;
  }
  const agent = detectAgent(payload);
  if (agent === 'gemini') {
    process.stdout.write('{}\n'); // Gemini's AfterAgent hook is not supported yet; stay out of its way
    return;
  }
  const event = String(payload.hook_event_name || '');
  if (event && event !== 'Stop') return;
  const block = argv.includes('--block') || String(env.SLIMEPULSE_LAZY_MODE || '').toLowerCase() === 'block';
  const { blocked, reason } = await checkStop(payload, { agent, block, env });
  if (blocked) await new Promise((resolve) => process.stdout.write(JSON.stringify({ decision: 'block', reason }) + '\n', resolve));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main()
    .catch(() => {})
    .finally(() => process.exit(0));
}
