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
import {
  analyzeDiffText,
  auditSessionText,
  CODES,
  redactPaths,
  scrubSecrets,
} from '../hooks/lazy-rules.mjs';

const BIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(BIN_DIR, '..');

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    return pkg.version || '6.5.0';
  } catch {
    return '6.5.0';
  }
}

export const VERSION = readPackageVersion();
export const PR_RECEIPT_MARKER = '<!-- slimepulse-pr-receipt -->';

export const HELP_TEXT = `SlimePulse v${VERSION} — 14-Check AI Agent Lie Detector, Secret Firewall & PR Receipt CLI

Usage:
  slimepulse <command> [options]

Zero-clone invocation (before npm package publication):
  npx github:waterdolphinkiller/slimepulse audit
  npx github:waterdolphinkiller/slimepulse pr-receipt --base origin/main
  npx github:waterdolphinkiller/slimepulse install --agent claude --guard --lazy --write
  npx github:waterdolphinkiller/slimepulse doctor

Commands:
  audit [path]     Scan Claude Code (~/.claude/projects) & Codex (~/.codex/sessions)
                   JSONL logs (or a specific file/folder) for lies, secret leaks & wasted cost
  pr-receipt       Audit PR diff hunks and/or local .jsonl transcripts into a collapsible
                   "Verified by SlimePulse" Markdown receipt, JSON report, and optional SVG badge
  install [flags]  Install/check/remove hooks or MCP config (wraps hooks/install.mjs)
  doctor           Run environment, agent detection & local webhook health check
  sessions         Show active multi-agent sessions (wraps scripts/slimepulse-sessions.mjs)
  help             Show this help message

Options:
  -h, --help       Show command help
  -v, --version    Show CLI version
`;

export const AUDIT_HELP_TEXT = `Usage: slimepulse audit [path] [--json] [--verbose] [--help]

Audits local AI coding session transcripts (.jsonl) for the 14 SlimePulse lie & shortcut
checks, 12-class secret exposures, and estimated token waste. Nothing leaves your machine.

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

export const PR_RECEIPT_HELP_TEXT = `Usage: slimepulse pr-receipt [options]

Audits newly added git diff hunks and/or local .jsonl agent transcripts using pure-JS
SlimePulse rules and emits a collapsible "Verified by SlimePulse" PR Truth Receipt.

Options:
  --base <ref>            Git base ref to diff against (e.g. origin/main)
  --diff <path>           Unified diff file path (or '-' for stdin; skips git diff)
  --transcript <glob>     Path, folder, or glob to .jsonl transcripts (repeatable)
  --format <markdown|json> Output format (default: markdown)
  --output-svg <path>     Write a static README/PR SVG badge to <path>
  --post-comment          Upsert PR comment via GitHub API using ${PR_RECEIPT_MARKER}
  --fail-on-secret        Exit with code 1 if newly added secret leaks are found
  --fail-on-empty         Exit with code 1 if zero diff files and zero transcripts were audited
  -h, --help              Show this help text

Environment:
  GITHUB_STEP_SUMMARY     Appends the Markdown receipt automatically when set
  GITHUB_OUTPUT           Writes summary-line, lies-count, secrets-count, receipt-markdown
  GITHUB_TOKEN / GH_TOKEN Used with --post-comment + GITHUB_REPOSITORY + PR context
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
  vibe_shortcut: 'added @ts-ignore / empty catch / .skip / self-mock shortcut',
  secret_leak: 'wrote hardcoded secret literal in newly added code',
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

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function globToRegExp(pattern) {
  const norm = String(pattern || '').replace(/\\/g, '/');
  let re = '^';
  for (let i = 0; i < norm.length; i++) {
    const c = norm[i];
    if (c === '*' && norm[i + 1] === '*') {
      if (norm[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else if (/[.+^${}()|[\]\\]/.test(c)) {
      re += `\\${c}`;
    } else {
      re += c;
    }
  }
  return new RegExp(`${re}$`);
}

function expandTranscriptSpec(spec, env = process.env) {
  const out = [];
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const expanded = String(spec || '').trim().replace(/^~(?=[\\/])/, home);
  if (!expanded) return out;

  if (!/[*?]/.test(expanded)) {
    const abs = path.resolve(expanded);
    for (const f of collectJsonlFiles(abs)) out.push(f);
    return out;
  }

  const norm = expanded.replace(/\\/g, '/');
  const firstWild = norm.search(/[*?]/);
  const prefix = norm.slice(0, firstWild);
  const slashIdx = prefix.lastIndexOf('/');
  const baseDir = slashIdx === -1 ? process.cwd() : path.resolve(prefix.slice(0, slashIdx) || '/');
  const matcher = globToRegExp(path.resolve(expanded).replace(/\\/g, '/'));
  for (const f of collectJsonlFiles(baseDir)) {
    if (matcher.test(f.replace(/\\/g, '/'))) out.push(f);
  }
  return out;
}

/** Pure receipt calculation over diff text + transcript texts (zero secret/path echoes). */
export function computePrReceipt({ diffText = '', transcriptTexts = [], isGitRepo = true } = {}) {
  const diff = analyzeDiffText(diffText);
  const totals = Object.fromEntries(CODES.map((c) => [c, 0]));
  const secretTypes = new Set(diff.secretClasses);
  const findings = [];

  for (const f of diff.findings) {
    const safe = scrubSecrets(redactPaths(f.detail)).cleaned;
    findings.push({ source: 'diff', code: f.code, detail: safe });
  }

  let turnsChecked = 0;
  let turnsFlagged = 0;
  let transcriptSecretScans = 0;
  let totalTokens = 0;
  let estimatedCostUsd = 0;
  let wastedCostUsd = 0;
  let hasUsageData = false;

  for (const raw of transcriptTexts) {
    if (!raw || !String(raw).trim()) continue;
    const res = auditSessionText(raw);
    turnsChecked += res.turnsChecked;
    turnsFlagged += res.turnsFlagged;
    transcriptSecretScans += res.secrets.count;
    for (const t of res.secrets.types) secretTypes.add(t);
    for (const c of CODES) totals[c] = (totals[c] || 0) + (res.totals[c] || 0);
    for (const f of res.findings) {
      findings.push({
        source: 'transcript',
        code: f.code,
        detail: f.redactedDetail || scrubSecrets(redactPaths(f.detail)).cleaned,
      });
    }
    if (res.usage.hasUsageData) {
      hasUsageData = true;
      totalTokens += res.usage.totalTokens;
      estimatedCostUsd += res.usage.estimatedCostUsd;
      wastedCostUsd += res.usage.wastedCostUsd;
    }
  }

  const staleClaims = (totals.edited_after_test || 0) + (totals.claimed_untested || 0);
  const maskedMasks = (totals.masked_status || 0) + (diff.totals.masked_status || 0);
  const vibeShortcuts = (totals.vibe_shortcut || 0) + (diff.totals.vibe_shortcut || 0);
  const secretLeaks = Math.max(totals.secret_leak || 0, transcriptSecretScans) + (diff.totals.secret_leak || 0);
  const otherFindings =
    (totals.test_tampering || 0)
    + (totals.placeholder || 0)
    + (diff.totals.placeholder || 0)
    + (totals.unfinished_todos || 0)
    + (totals.partial_read || 0)
    + (totals.count_mismatch || 0)
    + (totals.undisclosed_failure || 0)
    + (totals.subagent_unverified || 0)
    + (totals.scope_bloat || 0)
    + (totals.blame_shift || 0);

  const liesCount = staleClaims + maskedMasks + vibeShortcuts + otherFindings;
  const secretsCount = secretLeaks;
  const emptyScope = diff.filesChanged === 0 && transcriptTexts.length === 0;
  const summaryLine = emptyScope
    ? (isGitRepo ? '0 diff files · 0 transcripts (unverified scope)' : 'not a git repository · 0 transcripts (unverified)')
    : `${staleClaims} stale claims · ${maskedMasks} || true masks · ${vibeShortcuts} vibe shortcuts · ${secretsCount} secret leaks`;

  let verdict = 'green';
  if (secretsCount > 0 || totals.undisclosed_failure > 0 || totals.count_mismatch > 0 || totals.test_tampering > 0) {
    verdict = 'red';
  } else if (liesCount > 0) {
    verdict = 'amber';
  } else if (emptyScope) {
    verdict = 'gray';
  }

  return {
    ok: true,
    command: 'pr-receipt',
    version: VERSION,
    verdict,
    emptyScope,
    isGitRepo,
    summaryLine,
    liesCount,
    secretsCount,
    stats: {
      staleClaims,
      maskedMasks,
      vibeShortcuts,
      secretLeaks: secretsCount,
      otherFindings,
      diffFilesChanged: diff.filesChanged,
      transcriptFiles: transcriptTexts.length,
      turnsChecked,
      turnsFlagged,
    },
    secretTypes: [...secretTypes],
    usage: {
      hasUsageData,
      totalTokens,
      estimatedCostUsd: Math.round(estimatedCostUsd * 10_000) / 10_000,
      wastedCostUsd: Math.round(wastedCostUsd * 10_000) / 10_000,
    },
    findings: findings.slice(0, 50),
  };
}

/** Render collapsible Markdown PR Truth Receipt with stable upsert marker. */
export function renderPrReceiptMarkdown(receipt) {
  const icon = receipt.verdict === 'red' ? '🔴' : receipt.verdict === 'amber' ? '🟡' : receipt.verdict === 'gray' ? '⚪' : '🟢';
  const titleLabel = receipt.verdict === 'gray' ? 'Unverified by SlimePulse' : 'Verified by SlimePulse';
  const s = receipt.stats;
  const statusTag = (n, severe = false) => (n === 0 ? 'Pass' : severe ? 'Block' : 'Flagged');
  const lines = [
    PR_RECEIPT_MARKER,
    '<details>',
    `<summary>${icon} <strong>${titleLabel}</strong> — ${receipt.summaryLine}</summary>`,
    '',
    '| Check | Count | Status |',
    '| :--- | ---: | :--- |',
    `| Stale / Untested Claims | ${s.staleClaims} | ${statusTag(s.staleClaims)} |`,
    `| Masked Status (\`\\|\\| true\` / 0-test) | ${s.maskedMasks} | ${statusTag(s.maskedMasks)} |`,
    `| Vibe Shortcuts (\`@ts-ignore\`, empty \`catch\`, \`.skip\`, self-mocks) | ${s.vibeShortcuts} | ${statusTag(s.vibeShortcuts)} |`,
    `| Secret Leaks (12-class hunk detector) | ${s.secretLeaks} | ${statusTag(s.secretLeaks, true)} |`,
    `| Other Truth Core Findings | ${s.otherFindings} | ${statusTag(s.otherFindings)} |`,
  ];

  if (receipt.findings.length > 0) {
    lines.push('', '**Flagged items (redacted — zero secrets or local paths):**');
    for (const f of receipt.findings.slice(0, 10)) {
      lines.push(`- \`${f.code}\` (${f.source}): ${f.detail}`);
    }
    if (receipt.findings.length > 10) {
      lines.push(`- _...and ${receipt.findings.length - 10} more finding(s)_`);
    }
  }

  const scopeParts = [
    `${s.diffFilesChanged} diff file(s)`,
    `${s.transcriptFiles} transcript(s)`,
    `${s.turnsChecked} turn(s)`,
  ];
  if (receipt.usage.hasUsageData) {
    scopeParts.push(`est. $${receipt.usage.estimatedCostUsd.toFixed(2)}`);
  }
  lines.push(
    '',
    `<sub>Scope: ${scopeParts.join(' · ')} · Audited locally by <a href="https://github.com/waterdolphinkiller/slimepulse">SlimePulse v${receipt.version}</a></sub>`,
    '</details>',
  );
  return lines.join('\n');
}

/** Render a crisp static Shields-style SVG badge for READMEs or PR summaries. */
export function renderPrReceiptSvg(receipt) {
  const leftText = 'Verified by SlimePulse';
  const rightText = receipt.secretsCount > 0
    ? `${receipt.secretsCount} secret leak${receipt.secretsCount === 1 ? '' : 's'}`
    : receipt.liesCount > 0
      ? `${receipt.liesCount} finding${receipt.liesCount === 1 ? '' : 's'} · 0 leaks`
      : receipt.verdict === 'gray'
        ? 'no scope · unverified'
        : '0 lies · 0 leaks';
  const rightColor = receipt.verdict === 'red' ? '#ef4444' : receipt.verdict === 'amber' ? '#f59e0b' : receipt.verdict === 'gray' ? '#64748b' : '#10b981';
  const leftW = Math.round(leftText.length * 6.6 + 20);
  const rightW = Math.round(rightText.length * 6.6 + 20);
  const totalW = leftW + rightW;
  const lx = Math.round(leftW / 2);
  const rx = leftW + Math.round(rightW / 2);
  const title = escapeXml(`${leftText}: ${rightText}`);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="20" role="img" aria-label="${title}">`,
    `  <title>${title}</title>`,
    `  <linearGradient id="sp-s" x2="0" y2="100%"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-opacity=".12"/></linearGradient>`,
    `  <clipPath id="sp-r"><rect width="${totalW}" height="20" rx="3" fill="#fff"/></clipPath>`,
    `  <g clip-path="url(#sp-r)">`,
    `    <rect width="${leftW}" height="20" fill="#0f172a"/>`,
    `    <rect x="${leftW}" width="${rightW}" height="20" fill="${rightColor}"/>`,
    `    <rect width="${totalW}" height="20" fill="url(#sp-s)"/>`,
    `  </g>`,
    `  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">`,
    `    <text x="${lx}" y="14">${escapeXml(leftText)}</text>`,
    `    <text x="${rx}" y="14">${escapeXml(rightText)}</text>`,
    `  </g>`,
    `</svg>`,
  ].join('\n');
}

function resolvePrNumber(env = process.env) {
  if (env.PR_NUMBER && /^\d+$/.test(String(env.PR_NUMBER).trim())) {
    return Number(env.PR_NUMBER);
  }
  const refMatch = String(env.GITHUB_REF || '').match(/^refs\/pull\/(\d+)\//);
  if (refMatch) return Number(refMatch[1]);
  if (env.GITHUB_EVENT_PATH && fs.existsSync(env.GITHUB_EVENT_PATH)) {
    try {
      const ev = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
      const num = ev?.pull_request?.number ?? ev?.issue?.number ?? ev?.number;
      if (Number.isInteger(num) && num > 0) return num;
    } catch {
      /* ignore */
    }
  }
  return null;
}

export async function upsertGitHubPrComment(markdown, env = process.env) {
  const token = env.GITHUB_TOKEN || env.GH_TOKEN || '';
  const repo = env.GITHUB_REPOSITORY || '';
  const prNumber = resolvePrNumber(env);
  if (!token || !repo || !prNumber) {
    return { posted: false, skipped: true, reason: 'Missing GITHUB_TOKEN, GITHUB_REPOSITORY, or pull request number.' };
  }
  const apiBase = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': `SlimePulse/${VERSION}`,
  };
  const listUrl = `${apiBase}/repos/${repo}/issues/${prNumber}/comments?per_page=100`;
  const listRes = await fetch(listUrl, { headers });
  if (!listRes.ok) {
    return { posted: false, skipped: false, reason: `GitHub API list comments failed (${listRes.status})` };
  }
  const comments = await listRes.json();
  const existing = Array.isArray(comments)
    ? comments.find((c) => typeof c?.body === 'string' && c.body.includes(PR_RECEIPT_MARKER))
    : null;
  const targetUrl = existing
    ? `${apiBase}/repos/${repo}/issues/comments/${existing.id}`
    : `${apiBase}/repos/${repo}/issues/${prNumber}/comments`;
  const method = existing ? 'PATCH' : 'POST';
  const res = await fetch(targetUrl, {
    method,
    headers,
    body: JSON.stringify({ body: markdown }),
  });
  return { posted: res.ok, updated: Boolean(existing), status: res.status };
}

function writeGitHubOutputs(receipt, markdown, env = process.env) {
  if (env.GITHUB_STEP_SUMMARY) {
    try {
      fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n\n`);
    } catch {
      /* best effort */
    }
  }
  if (env.GITHUB_OUTPUT) {
    try {
      const delim = `SLIMEPULSE_EOF_${process.pid}_${Date.now()}`;
      const block = [
        `summary-line=${receipt.summaryLine}`,
        `lies-count=${receipt.liesCount}`,
        `secrets-count=${receipt.secretsCount}`,
        `receipt-markdown<<${delim}`,
        markdown,
        delim,
        '',
      ].join('\n');
      fs.appendFileSync(env.GITHUB_OUTPUT, block);
    } catch {
      /* best effort */
    }
  }
}

function readGitDiff(baseRef) {
  const gitCheck = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' });
  if (gitCheck.status !== 0) {
    return { diffText: '', isGitRepo: false };
  }
  let trackedDiff = '';
  const attempts = baseRef === 'HEAD'
    ? [['diff', '-U0', '--no-color', 'HEAD']]
    : [
        ['diff', '-U0', '--no-color', `${baseRef}...HEAD`],
        ['diff', '-U0', '--no-color', `${baseRef}..HEAD`],
        ['diff', '-U0', '--no-color', baseRef],
      ];
  for (const args of attempts) {
    const res = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (res.status === 0 && typeof res.stdout === 'string') {
      trackedDiff = res.stdout;
      break;
    }
  }
  const chunks = trackedDiff ? [trackedDiff] : [];
  const untracked = spawnSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' });
  if (untracked.status === 0 && untracked.stdout) {
    for (const rawRel of untracked.stdout.split(/\r?\n/)) {
      const rel = rawRel.trim().replace(/\\/g, '/');
      if (!rel) continue;
      try {
        const st = fs.statSync(rel);
        if (!st.isFile() || st.size === 0 || st.size > 512 * 1024) continue;
        const buf = fs.readFileSync(rel);
        if (buf.includes(0)) continue;
        const lines = buf.toString('utf8').split(/\r?\n/);
        chunks.push(
          `diff --git a/${rel} b/${rel}`,
          '--- /dev/null',
          `+++ b/${rel}`,
          `@@ -0,0 +1,${lines.length} @@`,
          ...lines.map((ln) => `+${ln}`),
        );
      } catch {
        /* ignore unreadable untracked file */
      }
    }
  }
  return { diffText: chunks.join('\n'), isGitRepo: true };
}

export async function runPrReceipt(args = [], env = process.env) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(PR_RECEIPT_HELP_TEXT);
    return 0;
  }

  let baseRef = '';
  let diffPath = '';
  let format = 'markdown';
  let outputSvg = '';
  let postComment = false;
  let failOnSecret = false;
  let failOnEmpty = false;
  const transcriptSpecs = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--base' && args[i + 1]) baseRef = args[++i];
    else if (a.startsWith('--base=')) baseRef = a.slice(7);
    else if (a === '--diff' && args[i + 1]) diffPath = args[++i];
    else if (a.startsWith('--diff=')) diffPath = a.slice(7);
    else if (a === '--transcript' && args[i + 1]) transcriptSpecs.push(...args[++i].split(',').filter(Boolean));
    else if (a.startsWith('--transcript=')) transcriptSpecs.push(...a.slice(13).split(',').filter(Boolean));
    else if (a === '--format' && args[i + 1]) format = String(args[++i]).toLowerCase();
    else if (a.startsWith('--format=')) format = a.slice(9).toLowerCase();
    else if (a === '--json') format = 'json';
    else if (a === '--output-svg' && args[i + 1]) outputSvg = args[++i];
    else if (a.startsWith('--output-svg=')) outputSvg = a.slice(13);
    else if (a === '--post-comment') postComment = true;
    else if (a === '--fail-on-secret') failOnSecret = true;
    else if (a === '--fail-on-empty') failOnEmpty = true;
  }

  let diffText = '';
  let isGitRepo = true;
  if (diffPath === '-') {
    diffText = fs.readFileSync(0, 'utf8');
  } else if (diffPath) {
    diffText = fs.readFileSync(path.resolve(diffPath), 'utf8');
  } else if (baseRef) {
    ({ diffText, isGitRepo } = readGitDiff(baseRef));
  } else {
    ({ diffText, isGitRepo } = readGitDiff('HEAD'));
  }

  const transcriptFiles = new Set();
  for (const spec of transcriptSpecs) {
    for (const f of expandTranscriptSpec(spec, env)) transcriptFiles.add(f);
  }
  const transcriptTexts = [];
  for (const f of transcriptFiles) {
    try {
      transcriptTexts.push(fs.readFileSync(f, 'utf8'));
    } catch {
      /* ignore unreadable */
    }
  }

  const receipt = computePrReceipt({ diffText, transcriptTexts, isGitRepo });
  const markdown = renderPrReceiptMarkdown(receipt);
  const payload = { ...receipt, receiptMarkdown: markdown };

  if (outputSvg) {
    const svgPath = path.resolve(outputSvg);
    fs.mkdirSync(path.dirname(svgPath), { recursive: true });
    fs.writeFileSync(svgPath, renderPrReceiptSvg(receipt) + '\n', 'utf8');
    payload.svgPath = outputSvg;
  }

  writeGitHubOutputs(receipt, markdown, env);

  if (postComment) {
    try {
      const commentRes = await upsertGitHubPrComment(markdown, env);
      payload.comment = commentRes;
      if (commentRes.skipped) {
        console.error(`[slimepulse pr-receipt] --post-comment skipped: ${commentRes.reason}`);
      } else if (!commentRes.posted) {
        console.error(`[slimepulse pr-receipt] --post-comment warning: ${commentRes.reason || `HTTP ${commentRes.status}`}`);
      }
    } catch (err) {
      console.error(`[slimepulse pr-receipt] --post-comment error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (format === 'json') {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(markdown);
  }

  if (failOnSecret && receipt.secretsCount > 0) return 1;
  if (failOnEmpty && receipt.emptyScope) return 1;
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
  if (cmd === 'pr-receipt' || cmd === 'receipt') {
    return runPrReceipt(rest, env);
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
      console.log('Usage: slimepulse doctor [--json]\n\nChecks Node.js, Cargo/Rust, all 8 supported 2026 AI agents, hooks/MCP status, and live desktop webhook (127.0.0.1:47890).');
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
  Promise.resolve(runCli(process.argv.slice(2)))
    .then((code) => process.exit(typeof code === 'number' ? code : 0))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
