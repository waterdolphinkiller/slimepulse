// Tests for Codex CLI / Gemini CLI support: guard hook, event relay, multi-session view, installer.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectAgent, normalizeEvent } from '../hooks/agents.mjs';
import { configPath, mergeHooks, plan, apply } from '../hooks/install.mjs';
import { loadSessions, renderTable } from './slimepulse-sessions.mjs';

const GUARD = fileURLToPath(new URL('../hooks/guard-dangerous-command.mjs', import.meta.url));
const RELAY = fileURLToPath(new URL('../hooks/relay-event.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slimepulse-test-'));

const codexPayload = (command, extra = {}) => ({
  session_id: 'c0ffee12-3456', transcript_path: '/home/u/.codex/sessions/rollout.jsonl', cwd: '/home/u/shop-api',
  hook_event_name: 'PreToolUse', model: 'gpt-5-codex', turn_id: 'turn-7', tool_name: 'Bash', tool_use_id: 'call_1',
  tool_input: { command }, permission_mode: 'default', ...extra,
});
const geminiPayload = (command, extra = {}) => ({
  session_id: 'g-42', transcript_path: '/home/u/.gemini/tmp/x/chats/s.json', cwd: '/home/u/site', hook_event_name: 'BeforeTool',
  timestamp: '2026-12-01T10:00:00Z', tool_name: 'run_shell_command', tool_input: { command }, ...extra,
});
const run = (file, payload, env = {}, args = []) =>
  spawnSync(process.execPath, [file, ...args], { input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, ...env } });

// 1. Agent detection
assert.equal(detectAgent(codexPayload('ls'), []), 'codex');
assert.equal(detectAgent(geminiPayload('ls'), []), 'gemini');
assert.equal(detectAgent({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }, [], {}), 'claude');
assert.equal(detectAgent(codexPayload('ls'), ['node', 'x', '--agent', 'gemini']), 'gemini', '--agent wins');

// 2. Guard: blocks on all three agents with exit 2 + stderr
const codexBlocked = run(GUARD, codexPayload('git push --force origin main'));
assert.equal(codexBlocked.status, 2);
assert.match(codexBlocked.stderr, /SlimePulse guard stopped "git push --force"/);
const geminiBlocked = run(GUARD, geminiPayload('rm -rf ./dist'));
assert.equal(geminiBlocked.status, 2);
assert.match(geminiBlocked.stderr, /rm -rf/);
const geminiSafe = run(GUARD, geminiPayload('npm test'));
assert.equal(geminiSafe.status, 0);
assert.equal(geminiSafe.stdout.trim(), '{}', 'Gemini gets an empty JSON object, never an "allow" that would skip its own confirmation');
const codexSafe = run(GUARD, codexPayload('npm test'));
assert.equal(codexSafe.status, 0);
assert.equal(codexSafe.stdout, '');
const codexAsk = run(GUARD, codexPayload('git reset --hard HEAD~2'), { SLIMEPULSE_GUARD_MODE: 'ask' });
assert.equal(codexAsk.status, 2, 'Codex cannot ask, so ask mode still blocks');
assert.match(codexAsk.stderr, /Codex hooks cannot ask/);
const claudeAsk = run(GUARD, { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git reset --hard' } }, { SLIMEPULSE_GUARD_MODE: 'ask' });
assert.equal(JSON.parse(claudeAsk.stdout).hookSpecificOutput.permissionDecision, 'ask');
const flagged = run(GUARD, { tool_input: { command: 'rm -rf /' } }, {}, ['--agent', 'gemini']);
assert.equal(flagged.status, 2);

// 3. Event normalisation
const g = normalizeEvent('gemini', geminiPayload('npm run build'));
assert.equal(g.forward.hook_event_name, 'PreToolUse');
assert.equal(g.forward.session_id, 'gemini:g-42');
assert.deepEqual([g.record.state, g.record.label, g.record.project], ['working', '$ npm run build', 'site']);
assert.equal(normalizeEvent('gemini', { hook_event_name: 'AfterAgent', session_id: 's' }).record.state, 'done');
assert.equal(normalizeEvent('gemini', { hook_event_name: 'Notification', notification_type: 'ToolPermission', message: 'Allow run_shell_command?' }).record.state, 'needs_approval');
assert.equal(normalizeEvent('claude', { hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' }).record.state, 'needs_approval');
assert.equal(normalizeEvent('codex', codexPayload('ls', { hook_event_name: 'UserPromptSubmit' })).record.state, 'thinking');

// 4. Relay: records the session and forwards a Claude-shaped event to the desktop app
const received = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    received.push(JSON.parse(body));
    res.end('ok');
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/claude-hook`;
const home = path.join(tmp, 'home');
const runRelay = (payload, args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [RELAY, ...args], { env: { ...process.env, SLIMEPULSE_HOME: home, SLIMEPULSE_URL: url } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(JSON.stringify(payload));
  });
const r1 = await runRelay(geminiPayload('npm run build'), ['--agent', 'gemini']);
assert.equal(r1.code, 0);
assert.equal(r1.out.trim(), '{}');
const r2 = await runRelay(codexPayload('cargo test', { hook_event_name: 'PreToolUse' }), ['--agent', 'codex']);
assert.equal(r2.code, 0);
server.close();
assert.equal(received.length, 2);
assert.equal(received[0].hook_event_name, 'PreToolUse');
assert.equal(received[0].session_id, 'gemini:g-42');
assert.equal(received[1].session_id, 'codex:c0ffee12-3456');
const offline = spawnSync(process.execPath, [RELAY, '--agent', 'codex'], { input: JSON.stringify(codexPayload('ls')), encoding: 'utf8', env: { ...process.env, SLIMEPULSE_HOME: home, SLIMEPULSE_URL: 'http://127.0.0.1:9/claude-hook' }, timeout: 5000 });
assert.equal(offline.status, 0, 'relay must exit 0 when the desktop app is not running');

// 5. Multi-session view
const sessions = loadSessions({ env: { SLIMEPULSE_HOME: home } });
assert.deepEqual(sessions.map((s) => s.agent).sort(), ['codex', 'gemini']);
const dir = path.join(home, 'sessions');
const write = (name, rec) => fs.writeFileSync(path.join(dir, name), JSON.stringify(rec));
const now = Date.now();
write('claude-a.json', { agent: 'claude', sessionId: 'aaaa1111', project: 'blog', state: 'needs_approval', label: 'Claude needs your permission to use Bash', updatedAt: new Date(now - 5_000).toISOString() });
write('claude-old.json', { agent: 'claude', sessionId: 'old', project: 'x', state: 'working', label: 'x', updatedAt: new Date(now - 2 * 3600_000).toISOString() });
write('codex-gone.json', { agent: 'codex', sessionId: 'gone', project: 'y', state: 'working', label: 'y', updatedAt: new Date(now - 30 * 3600_000).toISOString() });
const live = loadSessions({ env: { SLIMEPULSE_HOME: home }, now });
assert.equal(live[0].state, 'needs_approval', 'sessions waiting for approval come first');
assert.ok(!live.some((s) => s.sessionId === 'old'), 'stale sessions are hidden by default');
assert.ok(loadSessions({ env: { SLIMEPULSE_HOME: home }, now, all: true }).some((s) => s.sessionId === 'old'));
assert.ok(!fs.existsSync(path.join(dir, 'codex-gone.json')), 'sessions silent for a day are removed');
const table = renderTable(live);
assert.match(table, /STATE\s+AGENT\s+PROJECT/);
assert.match(table, /3 session\(s\), 1 waiting for your approval/);
assert.match(renderTable([]), /No active agent sessions/);

// 6. Installer
const env = { HOME: path.join(tmp, 'u'), USERPROFILE: path.join(tmp, 'u'), CODEX_HOME: path.join(tmp, 'u', 'codexhome') };
assert.equal(configPath('codex', { env }), path.join(tmp, 'u', 'codexhome', 'hooks.json'));
assert.equal(configPath('gemini', { project: true, cwd: '/p', env }), path.join('/p', '.gemini', 'settings.json'));
const codexFile = configPath('codex', { env });
fs.mkdirSync(path.dirname(codexFile), { recursive: true });
fs.writeFileSync(codexFile, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify-send done' }] }] } }));
const p1 = plan('codex', { guard: true, events: true, env });
assert.ok(p1.added.includes('PreToolUse') && p1.added.includes('Stop'));
assert.equal(JSON.parse(fs.readFileSync(codexFile, 'utf8')).hooks.PreToolUse, undefined, 'plan alone writes nothing');
const backup = apply(p1);
assert.ok(backup && fs.existsSync(backup));
const written = JSON.parse(fs.readFileSync(codexFile, 'utf8'));
assert.equal(written.hooks.Stop.length, 2, 'existing hooks are kept');
assert.equal(written.hooks.PreToolUse[0].matcher, '^Bash$');
assert.match(written.hooks.PreToolUse[0].hooks[0].command, /guard-dangerous-command\.mjs" --agent codex$/);
assert.equal(written.hooks.PreToolUse[0].hooks[0].timeout, 10, 'Codex timeouts are seconds');
assert.equal(plan('codex', { guard: true, events: true, env }).added.length, 0, 'running twice adds nothing');
const gem = plan('gemini', { guard: true, env });
assert.equal(gem.settings.hooks.BeforeTool[0].matcher, 'run_shell_command');
assert.equal(gem.settings.hooks.BeforeTool[0].hooks[0].timeout, 10000, 'Gemini timeouts are milliseconds');
assert.deepEqual(mergeHooks({ theme: 'dark' }, {}).settings, { theme: 'dark', hooks: {} });

fs.rmSync(tmp, { recursive: true, force: true });
console.log('✓ Multi-agent support: detection, guard on Claude/Codex/Gemini, event relay, multi-session view and installer passed.');
