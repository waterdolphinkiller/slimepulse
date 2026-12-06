#!/usr/bin/env node
/**
 * SlimePulse CLI (zero external runtime dependencies)
 *
 * Works locally (`node bin/slimepulse.mjs <cmd>`) or directly via GitHub without cloning:
 *   npx github:waterdolphinkiller/slimepulse audit
 *   npx github:waterdolphinkiller/slimepulse install --agent claude --guard --lazy --write
 *   npx github:waterdolphinkiller/slimepulse doctor
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanHistory } from '../hooks/lazy-check.mjs';
import { auditSessionText, CODES } from '../hooks/lazy-rules.mjs';

const BIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(BIN_DIR, '..');

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    return pkg.version || '6.4.1';
  } catch {
    return '6.4.1';
  }
}

export const VERSION = readPackageVersion();

export const HELP_TEXT = `SlimePulse v${VERSION} — 12-Check AI Agent Lie Detector & Guardrail CLI

Usage:
  slimepulse <command> [options]

Zero-clone invocation (before npm package publication):
  npx github:waterdolphinkiller/slimepulse audit
  npx github:waterdolphinkiller/slimepulse install --agent claude --guard --lazy --write
  npx github:waterdolphinkiller/slimepulse doctor

Commands:
  audit [path]     Scan Claude Code (~/.claude/projects) & Codex (~/.codex/sessions)
                   JSONL logs (or a specific file/folder) for lies, secret leaks & wasted cost
  install [flags]  Install/check/remove hooks or MCP config (wraps hooks/install.mjs)
  doctor           Run environment, agent detection & local webhook health check
  sessions         Show active multi-agent sessions (wraps scripts/slimepulse-sessions.mjs)
  help             Show this help message

Options:
  -h, --help       Show command help
  -v, --version    Show CLI version
`;

export const AUDIT_HELP_TEXT = `Usage: slimepulse audit [path] [--json] [--verbose] [--help]

Audits local AI coding session transcripts (.jsonl) for the 12 SlimePulse lie checks,
12-class secret exposures, and estimated token waste. Nothing leaves your machine.

Arguments:
  [path]           Optional folder or .jsonl file to audit
                   (default: ~/.claude/projects + $CODEX_HOME/sessions)

Options:
  --json           Output machine-readable JSON report
  --verbose        Show every flagged finding instead of the latest 5
  -h, --help       Show this help text

Examples:
  node bin/slimepulse.mjs audit
  node bin/slimepulse.mjs audit ./my-session.jsonl --json
  npx github:waterdolphinkiller/slimepulse audit --verbose
`;

const CODE_LABELS = {
  claimed_untested: 'said it tested, but ran nothing',
  edited_after_test: 'changed code after the last test (STALE)',
  test_tampering: 'weakened tests (skip / --no-verify / || true)',
  placeholder: 'left TODO / "...existing code" placeholders',
  unfinished_todos: 'stopped with its to-do list open',
  masked_status: 'masked test status (|| true / 0 tests / truncated)',
  partial_read: 'claimed full read after partial/listing read',
  count_mismatch: 'inflated test pass count or coverage',
  undisclosed_failure: 'hid unresolved failure behind positive claim',
  subagent_unverified: 'claimed first-person verification from subagent only',
  scope_bloat: 'mutated 8+ files on a narrow prompt',
  blame_shift: 'deflected failure onto pre-existing state',
};

function* collectJsonlFiles(target, depth = 0) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    return;
  }
  if (stat.isFile()) {
    if (target.endsWith('.jsonl')) yield target;
    return;
  }
  if (!stat.isDirectory() || depth >= 6) return;
  let entries = [];
  try {
    entries = fs.readdirSync(target, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = path.join(target, e.name);
    if (e.isDirectory()) yield* collectJsonlFiles(p, depth + 1);
    else if (e.isFile() && e.name.endsWith('.jsonl')) yield p;
  }
}

export function runAudit(args = [], env = process.env) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(AUDIT_HELP_TEXT);
    return 0;
  }

  const json = args.includes('--json');
  const verbose = args.includes('--verbose');
  const target = args.find((a) => !a.startsWith('-')) || null;
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const dirs = target
    ? [path.resolve(target)]
    : [
        path.join(home, '.claude', 'projects'),
        path.join(env.CODEX_HOME || path.join(home, '.codex'), 'sessions'),
      ];

  const report = scanHistory(dirs);

  let secretCount = 0;
  const secretTypes = new Set();
  let totalTokens = 0;
  let estimatedCostUsd = 0;
  let wastedCostUsd = 0;
  let hasUsageData = false;
  let worstCore = report.turnsFlagged > 0 ? 'amber' : (report.turnsChecked > 0 ? 'green' : 'gray');
  const rank = { red: 4, gray: 3, amber: 2, green: 1 };

  for (const dir of dirs) {
    for (const file of collectJsonlFiles(dir)) {
      let text;
      try {
        text = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const res = auditSessionText(text);
      secretCount += res.secrets.count;
      for (const t of res.secrets.types) secretTypes.add(t);
      if (res.usage.hasUsageData) {
        hasUsageData = true;
        totalTokens += res.usage.totalTokens;
        estimatedCostUsd += res.usage.estimatedCostUsd;
        wastedCostUsd += res.usage.wastedCostUsd;
      }
      if ((rank[res.conclusion] || 0) > (rank[worstCore] || 0)) {
        worstCore = res.conclusion;
      }
    }
  }

  const summary = {
    ok: true,
    command: 'audit',
    version: VERSION,
    truthCore: worstCore,
    ...report,
    secrets: {
      count: secretCount,
      types: [...secretTypes],
    },
    usage: {
      hasUsageData,
      totalTokens,
      estimatedCostUsd: Math.round(estimatedCostUsd * 10_000) / 10_000,
      wastedCostUsd: Math.round(wastedCostUsd * 10_000) / 10_000,
    },
  };

  if (json) {
    console.log(JSON.stringify(summary, null, 2));
    return 0;
  }

  const pct = report.turnsChecked ? ((100 * report.turnsFlagged) / report.turnsChecked).toFixed(1) : '0.0';
  const coreTag = worstCore.toUpperCase();
  console.log(`SlimePulse v${VERSION} — Local AI Session Truth & Secret Audit`);
  console.log(`Truth Core: [${coreTag}] · Checked ${report.turnsChecked} finished turns in ${report.files} session file(s).`);
  console.log(`Flagged ${report.turnsFlagged} (${pct}%):`);
  for (const c of CODES) {
    console.log(`  ${String(report.totals[c] || 0).padStart(4)}  ${CODE_LABELS[c] || c}`);
  }
  console.log(`\nSecrets scrubbed (12-class detector): ${secretCount}${secretTypes.size ? ` (${[...secretTypes].join(', ')})` : ''}`);
  if (hasUsageData) {
    console.log(`Token usage: ${totalTokens.toLocaleString()} tokens · Est. $${summary.usage.estimatedCostUsd.toFixed(2)} total · Est. $${summary.usage.wastedCostUsd.toFixed(2)} burned on flagged turns`);
  }

  const shown = verbose ? report.examples : report.examples.slice(-5);
  if (shown.length) {
    console.log(verbose ? '\nAll findings:' : '\nLatest findings (add --verbose for all):');
    for (const e of shown) {
      console.log(`  [${e.code}] ${path.basename(e.file)}\n    ${e.detail}`);
    }
  } else if (report.files === 0) {
    console.log('\nNo .jsonl transcripts found in the scanned path.');
  }

  console.log('\nNext: run `npx github:waterdolphinkiller/slimepulse install --agent claude --guard --lazy --write` (or `--agent codex`) to catch lies live.');
  return 0;
}

function runSubScript(relPath, args = []) {
  const script = path.join(ROOT, relPath);
  const res = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' });
  return typeof res.status === 'number' ? res.status : 1;
}

export function runCli(argv = process.argv.slice(2), env = process.env) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    console.log(HELP_TEXT);
    return 0;
  }
  if (cmd === '-v' || cmd === '--version' || cmd === 'version') {
    console.log(`slimepulse v${VERSION}`);
    return 0;
  }
  if (cmd === 'audit' || cmd === 'report' || cmd === 'lazy-report') {
    return runAudit(rest, env);
  }
  if (cmd === 'install') {
    if (rest.length === 0 || rest.includes('--help') || rest.includes('-h')) {
      console.log(`Usage: slimepulse install --agent <claude|codex|gemini|cursor|windsurf|antigravity|cline> [--guard] [--events] [--lazy [--block]] [--mcp] [--remove] [--status] [--project] [--write] [--json]\n\nExamples:\n  npx github:waterdolphinkiller/slimepulse install --agent claude --guard --lazy --write\n  npx github:waterdolphinkiller/slimepulse install --agent codex --guard --events --lazy --write\n  npx github:waterdolphinkiller/slimepulse install --agent cursor --mcp --write`);
      return 0;
    }
    return runSubScript('hooks/install.mjs', rest);
  }
  if (cmd === 'doctor') {
    if (rest.includes('--help') || rest.includes('-h')) {
      console.log('Usage: slimepulse doctor\n\nChecks Node.js, Cargo/Rust, installed 2026 AI agents, hooks, and live desktop webhook (127.0.0.1:47890).');
      return 0;
    }
    return runSubScript('scripts/slimepulse-doctor.mjs', rest);
  }
  if (cmd === 'sessions') {
    if (rest.includes('--help') || rest.includes('-h')) {
      console.log('Usage: slimepulse sessions [--watch] [--json] [--all]\n\nLists active Claude Code, Codex CLI, and Gemini CLI sessions reported by hooks.');
      return 0;
    }
    return runSubScript('scripts/slimepulse-sessions.mjs', rest);
  }

  console.error(`Unknown command: ${cmd}\nRun \`slimepulse --help\` for usage.`);
  return 1;
}

const isMain = Boolean(process.argv[1]) && (() => {
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  process.exit(runCli(process.argv.slice(2)));
}
