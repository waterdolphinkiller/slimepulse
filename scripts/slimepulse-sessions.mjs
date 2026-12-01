#!/usr/bin/env node
/**
 * Multi-session view: every Claude Code, Codex CLI and Gemini CLI session that reported to
 * SlimePulse, newest first, with what it is doing right now.
 *
 *   npm run sessions                 # one snapshot
 *   npm run sessions -- --watch      # refresh every 2 s
 *   npm run sessions -- --json       # machine-readable
 *   npm run sessions -- --all        # include finished and stale sessions
 *
 * Sessions are recorded by hooks/relay-event.mjs (install it with `node hooks/install.mjs`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessionsDir } from '../hooks/relay-event.mjs';

const STALE_MS = 30 * 60 * 1000;
const DROP_MS = 24 * 60 * 60 * 1000;
const ICON = { needs_approval: '!', error: 'x', working: '>', thinking: '~', idle: '.', done: '+', ended: '-' };
const PRIORITY = { needs_approval: 0, error: 1, working: 2, thinking: 3, idle: 4, done: 5, ended: 6 };

export function loadSessions({ env = process.env, now = Date.now(), all = false } = {}) {
  const dir = sessionsDir(env);
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const out = [];
  for (const f of files) {
    const full = path.join(dir, f);
    let rec;
    try {
      rec = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch {
      continue;
    }
    const age = now - Date.parse(rec.updatedAt || 0);
    if (age > DROP_MS) {
      try {
        fs.unlinkSync(full); // tidy up sessions nobody has heard from in a day
      } catch {
        /* ignore */
      }
      continue;
    }
    const stale = age > STALE_MS;
    const finished = rec.state === 'ended' || rec.state === 'done';
    if (!all && (stale || rec.state === 'ended')) continue;
    out.push({ ...rec, ageMs: age, stale, finished });
  }
  return out.sort((a, b) => (PRIORITY[a.state] ?? 9) - (PRIORITY[b.state] ?? 9) || a.ageMs - b.ageMs);
}

function ago(ms) {
  if (ms < 60_000) return `${Math.max(0, Math.round(ms / 1000))}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  return `${Math.round(ms / 3_600_000)}h`;
}

export function renderTable(sessions) {
  if (sessions.length === 0) {
    return 'No active agent sessions. Install the event hook with `node hooks/install.mjs --agent <claude|codex|gemini> --events --write`.';
  }
  const rows = sessions.map((s) => [
    `${ICON[s.state] || '?'} ${s.state.replace('_', ' ')}`,
    s.agent,
    s.project || '-',
    ago(s.ageMs),
    (s.label || '').replace(/\s+/g, ' '),
    s.sessionId.slice(0, 8),
  ]);
  const head = ['STATE', 'AGENT', 'PROJECT', 'AGO', 'NOW', 'SESSION'];
  const widths = head.map((h, i) => Math.min(i === 4 ? 60 : 24, Math.max(h.length, ...rows.map((r) => r[i].length))));
  const fmt = (r) => r.map((c, i) => (c.length > widths[i] ? c.slice(0, widths[i] - 1) + '…' : c.padEnd(widths[i]))).join('  ').trimEnd();
  const waiting = sessions.filter((s) => s.state === 'needs_approval').length;
  const summary = `${sessions.length} session(s)` + (waiting ? `, ${waiting} waiting for your approval` : '');
  return [fmt(head), ...rows.map(fmt), '', summary].join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const show = () => {
    const sessions = loadSessions({ all: args.includes('--all') });
    if (args.includes('--json')) return JSON.stringify(sessions, null, 2);
    return renderTable(sessions);
  };
  if (args.includes('--watch')) {
    const tick = () => {
      process.stdout.write('\x1b[2J\x1b[H' + `SlimePulse sessions  ${new Date().toLocaleTimeString()}  (Ctrl+C to quit)\n\n` + show() + '\n');
    };
    tick();
    setInterval(tick, 2000);
  } else {
    console.log(show());
  }
}
