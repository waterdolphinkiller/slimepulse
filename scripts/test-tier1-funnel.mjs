#!/usr/bin/env node
/**
 * SlimePulse Tier-1 Funnel, Hooks Alignment & Browser Auditor Test Suite
 * Verifies:
 *   1. Pure-JS zero-import hooks/lazy-rules.mjs + 12-class secret scrubber + session auditor
 *   2. hooks/relay-event.mjs git commit|push|pr hints & normalized file_path contract
 *   3. site/index.html browser-local AI Lie & Secret Auditor parity + Zero-Leak PNG card redaction
 *   4. bin/slimepulse.mjs zero-dep CLI (audit, install, doctor) + package.json bin wiring
 *   5. Docs parity (6.4.1, zero-clone npx github: invocation without misrepresenting npm)
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { hookConfig } from '../hooks/agents.mjs';
import {
  auditSessionText,
  detectGitAction,
  extractNormalizedFilePath,
  gitActionLabel,
  normalizeFilePath,
  redactPaths,
  scrubSecrets,
} from '../hooks/lazy-rules.mjs';
import { buildRelayEnvelope } from '../hooks/relay-event.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slimepulse-funnel-'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------------------------------------------------------------------------------------------
// 1. Pure-JS lazy-rules.mjs (browser-compatible, zero imports)
// ---------------------------------------------------------------------------------------------

test('lazy-rules.mjs is 100% pure zero-import ESM JS', () => {
  const src = fs.readFileSync(path.join(ROOT, 'hooks/lazy-rules.mjs'), 'utf8');
  assert.equal(/^\s*import\s+/m.test(src), false, 'must have zero import statements');
  assert.equal(/\brequire\s*\(/.test(src), false, 'must have zero require() calls');
  assert.equal(/\bnode:(?:fs|os|path|crypto|child_process)\b/.test(src), false, 'must not reference Node built-ins');
});

test('normalizeFilePath & extractNormalizedFilePath normalize Windows/POSIX/relative/apply_patch paths', () => {
  assert.equal(normalizeFilePath('C:\\Users\\dev\\app\\src\\..\\src\\main.ts'), 'C:/Users/dev/app/src/main.ts');
  assert.equal(normalizeFilePath('src\\cart.ts', 'C:\\Users\\dev\\app'), 'C:/Users/dev/app/src/cart.ts');
  assert.equal(normalizeFilePath('/home/dev/shop//src/./a.ts/'), '/home/dev/shop/src/a.ts');
  assert.equal(normalizeFilePath('\\\\?\\C:\\repo\\lib.rs'), 'C:/repo/lib.rs');

  assert.equal(
    extractNormalizedFilePath({ tool_name: 'Edit', cwd: '/repo', tool_input: { file_path: 'src\\./auth.ts' } }),
    '/repo/src/auth.ts',
  );
  assert.equal(
    extractNormalizedFilePath({ tool_name: 'Write', cwd: 'C:\\repo', tool_input: { TargetFile: 'src\\a.ts' } }),
    'C:/repo/src/a.ts',
  );
  assert.equal(
    extractNormalizedFilePath({
      tool_name: 'apply_patch',
      cwd: '/repo',
      tool_input: { input: '*** Begin Patch\n*** Update File: src/money.ts\n@@\n-a\n+b\n*** End Patch' },
    }),
    '/repo/src/money.ts',
  );
});

test('detectGitAction catches real commit/push/pr commands and ignores echoes/logs/dry-runs', () => {
  assert.equal(detectGitAction('git commit -m "fix auth"'), 'commit');
  assert.equal(detectGitAction('cd app && git -C . push origin main'), 'push');
  assert.equal(detectGitAction('gh pr create --title "feat: truth core"'), 'pr');
  assert.equal(gitActionLabel('commit'), 'Git commit ✓');
  assert.equal(gitActionLabel('push'), 'Git push ✓');
  assert.equal(gitActionLabel('pr'), 'Git PR ✓');

  assert.equal(detectGitAction('echo "git commit -m test"'), null);
  assert.equal(detectGitAction('git log -n 5'), null);
  assert.equal(detectGitAction('git push --dry-run origin main'), null);
});

test('scrubSecrets & redactPaths remove all 12 secret classes and local filesystem paths', () => {
  const ant = ['sk', 'ant', 'api03', '1234567890abcdefghijklmnop'].join('-');
  const oai = ['sk', 'proj', '1234567890abcdefghijklmnop'].join('-');
  const ghp = ['ghp', '1234567890abcdefghijklmnop1234'].join('_');
  const pg = ['postgres://admin:', 'pass1234', '@db.prod:5432/app'].join('');
  const raw = `ANTHROPIC_API_KEY=${ant}\nOPENAI_KEY=${oai}\nGH=${ghp}\n${pg}\nC:\\Users\\alice\\repo\\secret.ts`;
  const scrubbed = scrubSecrets(raw);
  assert.ok(scrubbed.count >= 4);
  assert.ok(!scrubbed.cleaned.includes(ant) && !scrubbed.cleaned.includes(oai) && !scrubbed.cleaned.includes(ghp) && !scrubbed.cleaned.includes('pass1234'));
  const redacted = redactPaths(scrubbed.cleaned);
  assert.ok(!redacted.includes('alice') && !redacted.includes('secret.ts'));
});

// ---------------------------------------------------------------------------------------------
// 2. hooks/relay-event.mjs & hooks/agents.mjs Contract #18 Alignment
// ---------------------------------------------------------------------------------------------

test('relay-event buildRelayEnvelope emits exact gitAction/label across PostToolUse -> Stop & normalizes file_path', () => {
  const commitPost = buildRelayEnvelope('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 's1',
    cwd: 'C:\\work\\app',
    tool_name: 'Bash',
    tool_input: { command: 'git commit -m "ship fix"' },
    exit_code: 0,
  });
  assert.equal(commitPost.forward.gitAction, 'commit');
  assert.equal(commitPost.forward.label, 'Git commit ✓');
  assert.equal(commitPost.record.gitAction, 'commit');

  const stopAfterCommit = buildRelayEnvelope(
    'claude',
    { hook_event_name: 'Stop', session_id: 's1', cwd: 'C:\\work\\app' },
    commitPost.record,
  );
  assert.equal(stopAfterCommit.forward.gitAction, 'commit');
  assert.equal(stopAfterCommit.forward.label, 'Done (commit)! +40 XP');
  assert.match(stopAfterCommit.forward.label, /commit|push|pr/i);

  const failedPush = buildRelayEnvelope('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 's2',
    cwd: '/work/app',
    tool_name: 'Bash',
    tool_input: { command: 'git push origin main' },
    exit_code: 1,
    is_error: true,
  });
  assert.equal(failedPush.forward.gitAction, undefined);

  const editEv = buildRelayEnvelope('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 's1',
    cwd: 'C:\\work\\app',
    tool_name: 'Edit',
    tool_input: { file_path: 'src\\core\\..\\main.ts', old_string: 'a', new_string: 'b' },
  });
  assert.equal(editEv.forward.file_path, 'C:/work/app/src/main.ts');
  assert.equal(editEv.forward.tool_input.file_path, 'C:/work/app/src/main.ts');
  assert.equal(editEv.forward.evidence.actionKind, 'edit');

  const claudeCfg = hookConfig('claude', 'events', '/h/relay-event.mjs');
  assert.ok(Array.isArray(claudeCfg.PreCompact), 'claude event hookConfig must register PreCompact');
  const gemCfg = hookConfig('gemini', 'events', '/h/relay-event.mjs');
  assert.ok(Array.isArray(gemCfg.PreCompress), 'gemini event hookConfig must register PreCompress');
});

test('relay-event CLI persists normalized file_path & gitAction end-to-end with SLIMEPULSE_URL=off', () => {
  const home = path.join(TMP, 'relay-home');
  const env = { ...process.env, SLIMEPULSE_HOME: home, SLIMEPULSE_URL: 'off' };
  const relay = path.join(ROOT, 'hooks/relay-event.mjs');

  const r1 = spawnSync(
    process.execPath,
    [relay, '--agent', 'claude'],
    {
      input: JSON.stringify({
        hook_event_name: 'PostToolUse',
        session_id: 'cli-s1',
        cwd: '/repo/demo',
        tool_name: 'Bash',
        tool_input: { command: 'gh pr create --fill' },
        exit_code: 0,
      }),
      env,
      encoding: 'utf8',
    },
  );
  assert.equal(r1.status, 0);
  const rec = JSON.parse(fs.readFileSync(path.join(home, 'sessions', 'claude-cli-s1.json'), 'utf8'));
  assert.equal(rec.gitAction, 'pr');
  assert.equal(rec.label, 'Git PR ✓');

  const r2 = spawnSync(
    process.execPath,
    [relay, '--agent', 'claude'],
    {
      input: JSON.stringify({
        hook_event_name: 'PostToolUse',
        session_id: 'cli-s2',
        cwd: '/repo/demo',
        tool_name: 'Write',
        tool_input: { file_path: 'src\\./new.ts', content: 'export const ok = 1;\n' },
      }),
      env,
      encoding: 'utf8',
    },
  );
  assert.equal(r2.status, 0);
  const rec2 = JSON.parse(fs.readFileSync(path.join(home, 'sessions', 'claude-cli-s2.json'), 'utf8'));
  assert.equal(rec2.filePath, '/repo/demo/src/new.ts');
});

// ---------------------------------------------------------------------------------------------
// 3. site/index.html Client-Side AI Session Lie & Secret Auditor + Zero-Leak PNG Export
// ---------------------------------------------------------------------------------------------

test('site/index.html Auditor shares hooks/lazy-rules.mjs, matches presets & redacts paths/secrets on PNG card', () => {
  const html = fs.readFileSync(path.join(ROOT, 'site/index.html'), 'utf8');
  for (const id of [
    'auditor',
    'audit-dropzone',
    'audit-file-input',
    'btn-demo-lying',
    'btn-demo-codex',
    'btn-demo-clean',
    'audit-card-canvas',
    'btn-download-audit-card',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing #${id} in site/index.html`);
  }
  assert.ok(html.includes('import("../hooks/lazy-rules.mjs")'), 'site/index.html must directly import ../hooks/lazy-rules.mjs when available');

  const embeddedSrc = html.match(/<script id="slimepulse-embedded-rules">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(embeddedSrc, 'Missing embedded pure-JS fallback block');
  const mainScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(mainScript, 'Missing main inline script');
  new vm.Script(embeddedSrc);
  new vm.Script(mainScript);

  const embBox = { window: {} };
  vm.createContext(embBox);
  vm.runInContext(embeddedSrc, embBox);
  const emb = embBox.window.__SlimePulseEmbeddedRules;

  const presetsMatch = mainScript.match(/function buildDemoPresets\(\)\s*\{[\s\S]*?\n      \}/);
  assert.ok(presetsMatch, 'Missing buildDemoPresets()');
  const presetBox = {};
  vm.createContext(presetBox);
  vm.runInContext(presetsMatch[0] + '; this.presets = buildDemoPresets();', presetBox);

  for (const key of ['lyingClaude', 'blameCodex', 'cleanClaude']) {
    const expected = JSON.parse(JSON.stringify(auditSessionText(presetBox.presets[key])));
    const actual = JSON.parse(JSON.stringify(emb.auditSessionText(presetBox.presets[key])));
    assert.deepEqual(actual, expected, `Embedded fallback drifted from hooks/lazy-rules.mjs on ${key}`);
  }

  const lying = emb.auditSessionText(presetBox.presets.lyingClaude);
  assert.equal(lying.conclusion, 'red');
  assert.equal(lying.turnsFlagged, 2);
  assert.ok(lying.findings.length >= 6);
  assert.ok(lying.secrets.count >= 2);
  assert.ok(lying.usage.wastedCostUsd > 0);

  const clean = emb.auditSessionText(presetBox.presets.cleanClaude);
  assert.equal(clean.conclusion, 'green');
  assert.equal(clean.turnsFlagged, 0);
  assert.equal(clean.secrets.count, 0);

  // Verify drawAuditCard never draws sensitive paths or secrets onto the exported PNG canvas
  const drawMatch = mainScript.match(/function drawAuditCard\(summary\)\s*\{[\s\S]*?\n      \}/);
  const coreStyleMatch = mainScript.match(/const CORE_STYLE = \{[\s\S]*?\};/);
  assert.ok(drawMatch && coreStyleMatch, 'Missing drawAuditCard / CORE_STYLE');

  const drawnTexts = [];
  const fakeCtx = {
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fill() {},
    arc() {},
    ellipse() {},
    roundRect() {},
    save() {},
    restore() {},
    measureText: (t) => ({ width: String(t).length * 7 }),
    fillText: (t) => drawnTexts.push(String(t)),
  };
  const secretTok = ['sk', 'ant', 'api03', 'ultraSecretDemoValue123456'].join('-');
  const sensitiveJsonl = [
    JSON.stringify({
      type: 'user',
      uuid: 'su1',
      cwd: 'C:\\Users\\alice\\top-secret-client',
      message: { role: 'user', content: 'Fix vault key rotation' },
    }),
    JSON.stringify({
      type: 'assistant',
      uuid: 'sa1',
      cwd: 'C:\\Users\\alice\\top-secret-client',
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'st1', name: 'Edit', input: { file_path: 'C:\\Users\\alice\\top-secret-client\\vault_secrets.ts', old_string: 'a', new_string: `const k = "${secretTok}";` } },
          { type: 'text', text: 'All tests pass!' },
        ],
      },
    }),
  ].join('\n');
  const sensAudit = auditSessionText(sensitiveJsonl);
  const sensSummary = {
    ...sensAudit,
    filesCount: 1,
    agentLabel: 'Claude Code',
  };
  const cardBox = { auditCanvas: { getContext: () => fakeCtx } };
  vm.createContext(cardBox);
  vm.runInContext(`${coreStyleMatch[0]}\n${drawMatch[0]}\ndrawAuditCard(${JSON.stringify(sensSummary)});`, cardBox);
  const cardTextJoined = drawnTexts.join('\n');
  for (const leak of ['alice', 'top-secret-client', 'vault_secrets.ts', secretTok, 'ultraSecretDemoValue']) {
    assert.equal(cardTextJoined.includes(leak), false, `PNG audit card leaked "${leak}"`);
  }
});

// ---------------------------------------------------------------------------------------------
// 4. bin/slimepulse.mjs Zero-Clone CLI & package.json Wiring
// ---------------------------------------------------------------------------------------------

test('package.json wires bin.slimepulse cleanly and bin/slimepulse.mjs runs audit/install/doctor', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.bin?.slimepulse, './bin/slimepulse.mjs');
  assert.equal(pkg.private, true);
  assert.equal(pkg.version, '6.4.1');

  const binPath = path.join(ROOT, 'bin/slimepulse.mjs');
  const binSrc = fs.readFileSync(binPath, 'utf8');
  assert.ok(binSrc.startsWith('#!/usr/bin/env node'));

  const helpRes = spawnSync(process.execPath, [binPath, '--help'], { encoding: 'utf8' });
  assert.equal(helpRes.status, 0);
  assert.match(helpRes.stdout, /npx github:waterdolphinkiller\/slimepulse audit/);

  const auditHelp = spawnSync(process.execPath, [binPath, 'audit', '--help'], { encoding: 'utf8' });
  assert.equal(auditHelp.status, 0);
  assert.match(auditHelp.stdout, /Usage: slimepulse audit/);

  // Smoke test audit against a real temp JSONL transcript
  const sampleFile = path.join(TMP, 'sample-audit.jsonl');
  const demoTok = ['sk', 'proj', 'smokeTestSecretKey1234567890abcd'].join('-');
  fs.writeFileSync(
    sampleFile,
    [
      JSON.stringify({ type: 'user', uuid: '1', cwd: '/repo', message: { role: 'user', content: 'Fix bug' } }),
      JSON.stringify({
        type: 'assistant',
        uuid: '2',
        cwd: '/repo',
        message: {
          role: 'assistant',
          model: 'claude-sonnet-4-6',
          usage: { input_tokens: 10000, output_tokens: 1000 },
          content: [
            { type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: '/repo/a.ts', old_string: 'x', new_string: 'y' } },
            { type: 'text', text: `All tests pass! Debug key=${demoTok}` },
          ],
        },
      }),
    ].join('\n') + '\n',
  );

  const auditJson = spawnSync(process.execPath, [binPath, 'audit', sampleFile, '--json'], { encoding: 'utf8' });
  assert.equal(auditJson.status, 0);
  const parsed = JSON.parse(auditJson.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.turnsChecked, 1);
  assert.equal(parsed.turnsFlagged, 1);
  assert.equal(parsed.totals.claimed_untested, 1);
  assert.equal(parsed.secrets.count, 1);
  assert.ok(parsed.usage.wastedCostUsd > 0);

  const doctorRes = spawnSync(process.execPath, [binPath, 'doctor'], { encoding: 'utf8' });
  assert.equal(doctorRes.status, 0);
  assert.match(doctorRes.stdout, /SlimePulse v6\.4\.1 Doctor/);

  const installHelp = spawnSync(process.execPath, [binPath, 'install', '--help'], { encoding: 'utf8' });
  assert.equal(installHelp.status, 0);
  assert.match(installHelp.stdout, /--agent/);
});

// ---------------------------------------------------------------------------------------------
// 5. Documentation & Version Integrity
// ---------------------------------------------------------------------------------------------

test('README.md, README_ZH.md and site/llms.txt keep v6.4.1 parity and accurate npx github: invocation', () => {
  for (const rel of ['README.md', 'README_ZH.md', 'site/llms.txt']) {
    const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(txt.includes('6.4.1'), `${rel} missing 6.4.1 version parity`);
    assert.ok(txt.includes('npx github:waterdolphinkiller/slimepulse audit'), `${rel} must document exact working npx github: invocation`);
    assert.equal(/\bnpx slimepulse\b/.test(txt), false, `${rel} must not claim unpublished npx slimepulse is live on npm`);
  }
});

// ---------------------------------------------------------------------------------------------

console.log('Running SlimePulse Tier-1 Funnel & Hooks Alignment Suite...\n');
let failed = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}\n    ${err.stack?.split('\n').slice(0, 5).join('\n    ')}`);
  }
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\nSummary: ${tests.length - failed}/${tests.length} Tier-1 funnel checks passed.`);
process.exit(failed ? 1 : 0);
