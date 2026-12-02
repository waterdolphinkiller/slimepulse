// One-click connect: what Slime Lab runs through hooks/install.mjs (status, connect, disconnect,
// MCP) for each agent, against a throwaway home folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MCP_SCRIPT, addMcp, removeParts, status } from '../hooks/install.mjs';

const INSTALL = fileURLToPath(new URL('../hooks/install.mjs', import.meta.url));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'slimepulse-connect-'));
const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex') };
const opts = { env };

/** Runs the installer the way the desktop app does and returns its one JSON line. */
const cli = (...args) => {
  const r = spawnSync(process.execPath, [INSTALL, ...args, '--json'], { env, encoding: 'utf8' });
  assert.equal(r.stderr, '', `no stderr in --json mode: ${r.stderr}`);
  const lines = r.stdout.trim().split('\n');
  assert.equal(lines.length, 1, `one JSON line: ${r.stdout}`);
  return { code: r.status, out: JSON.parse(lines[0]) };
};

// Nothing connected yet.
let s = cli('--agent', 'codex', '--status');
assert.equal(s.code, 0);
assert.deepEqual([s.out.ok, s.out.exists, s.out.events, s.out.guard, s.out.lazy, s.out.mcp], [true, false, false, false, false, false]);

// Connect Codex: events + guard + lazy with --block, in one call.
let r = cli('--agent', 'codex', '--events', '--guard', '--lazy', '--block', '--write');
assert.equal(r.code, 0);
assert.equal(r.out.ok, true);
assert.equal(r.out.changed, true);
assert.equal(r.out.backup, null, 'no backup for a file that did not exist');
assert.match(r.out.next, /\/hooks/, 'Codex needs the hooks trusted in /hooks');
s = status('codex', opts);
assert.deepEqual([s.events, s.guard, s.lazy, s.lazyBlock, s.stale.length], [true, true, true, true, 0]);

// Running it again changes nothing.
r = cli('--agent', 'codex', '--events', '--guard', '--lazy', '--block', '--write');
assert.equal(r.out.changed, false);

// Turn the lazy check off only; the rest stays and a backup is written.
r = cli('--agent', 'codex', '--remove', '--lazy', '--write');
assert.equal(r.out.changed, true);
assert.ok(r.out.backup && fs.existsSync(r.out.backup));
s = status('codex', opts);
assert.deepEqual([s.events, s.guard, s.lazy], [true, true, false]);

// Disconnect everything: the hooks object goes, other settings stay.
const codexFile = s.file;
const kept = JSON.parse(fs.readFileSync(codexFile, 'utf8'));
kept.theirs = { keep: true };
fs.writeFileSync(codexFile, JSON.stringify(kept));
r = cli('--agent', 'codex', '--remove', '--write');
assert.equal(r.out.changed, true);
assert.deepEqual(JSON.parse(fs.readFileSync(codexFile, 'utf8')), { theirs: { keep: true } });

// Claude Code: the desktop app's own curl hooks count as events, and the relay is not added on top.
const claudeFile = path.join(home, '.claude', 'settings.json');
fs.mkdirSync(path.dirname(claudeFile), { recursive: true });
const curl = { type: 'command', command: 'curl -sS --max-time 0.8 -X POST http://127.0.0.1:47890/claude-hook --data-binary @-', async: true };
fs.writeFileSync(claudeFile, '﻿' + JSON.stringify({ model: 'x', hooks: { Stop: [{ matcher: '*', hooks: [curl] }] } }));
assert.equal(status('claude', opts).events, true, 'curl hooks count as events (and a BOM is fine)');
r = cli('--agent', 'claude', '--events', '--guard', '--write');
assert.equal(r.out.changed, true);
const claude = JSON.parse(fs.readFileSync(claudeFile, 'utf8'));
assert.ok(!JSON.stringify(claude).includes('relay-event.mjs'), 'no relay next to the curl hooks');
assert.ok(JSON.stringify(claude).includes('guard-dangerous-command.mjs'));
r = cli('--agent', 'claude', '--remove', '--events', '--write');
assert.ok(!fs.readFileSync(claudeFile, 'utf8').includes('/claude-hook'), 'disconnect removes the curl hooks too');
assert.equal(status('claude', opts).guard, true);

// Cursor and Gemini take the MCP server; the path is the bundled server next to hooks/.
r = cli('--agent', 'cursor', '--mcp', '--write');
assert.equal(r.out.changed, true);
const cursor = JSON.parse(fs.readFileSync(path.join(home, '.cursor', 'mcp.json'), 'utf8'));
assert.deepEqual(cursor, { mcpServers: { slimepulse: { command: 'node', args: [MCP_SCRIPT] } } }, 'no empty hooks object in mcp.json');
assert.ok(fs.existsSync(MCP_SCRIPT), 'the MCP server is where the installer points');
assert.equal(status('cursor', opts).mcp, true);
r = cli('--agent', 'gemini', '--mcp', '--guard', '--write');
s = status('gemini', opts);
assert.deepEqual([s.mcp, s.guard, s.events], [true, true, false]);
r = cli('--agent', 'gemini', '--remove', '--mcp', '--write');
assert.equal(status('gemini', opts).mcp, false);

// Scripts that moved show up as stale, so the card can offer to reconnect.
const moved = path.join(home, 'gone', 'guard-dangerous-command.mjs');
fs.writeFileSync(claudeFile, JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `node "${moved}"` }] }] } }));
assert.deepEqual(status('claude', opts).stale, [moved]);

// Errors come back as JSON with ok:false.
r = cli('--agent', 'cursor', '--guard');
assert.equal(r.code, 1);
assert.equal(r.out.ok, false);
assert.match(r.out.error, /MCP server only/);
r = cli('--agent', 'nope', '--status');
assert.equal(r.out.ok, false);
fs.writeFileSync(claudeFile, '{ broken');
r = cli('--agent', 'claude', '--guard', '--write');
assert.equal(r.out.ok, false);
assert.match(r.out.error, /Fix the JSON first/);

// Pure helpers.
assert.deepEqual(addMcp({}, '/x.mjs').added, ['mcpServers.slimepulse']);
assert.deepEqual(addMcp({ mcpServers: { slimepulse: { command: 'node', args: ['/x.mjs'] } } }, '/x.mjs').added, []);
assert.deepEqual(removeParts({ hooks: {} }).settings, { hooks: {} }, 'an empty hooks object the user had stays');

fs.rmSync(home, { recursive: true, force: true });
console.log('test-connect: ok');
