/**
 * Lazy catcher rules: compare what a coding agent says at the end of a turn with what it actually
 * did in that turn. Pure functions, no I/O, so the Stop hook, the history report and the tests all
 * share them.
 *
 * A "turn" is everything from the user's last prompt to the agent's final reply:
 *
 *   { ok, finalText, steps: [
 *       { kind: 'command', text },                          shell command the agent ran
 *       { kind: 'edit', path, added, removed, whole, deleted }   file change (lines added/removed)
 *       { kind: 'todos', items: [{ content, status }] }     the agent's own to-do list
 *       { kind: 'tool', name }                              any tool call
 *   ] }
 *
 * `ok` is false when the transcript could not be read. No finding is ever raised from a turn that
 * was not read: "no test ran" must come from evidence, not from a parser that missed it.
 *
 * Every rule prefers a missed catch over a false accusation. Claims inside a negative or
 * conditional sentence ("I did not run the tests", "once the tests pass") are not claims, and an
 * agent that says plainly what is left unfinished or unverified is not flagged for it.
 */

/** Marks every reason SlimePulse sends back to the agent, so it is never mistaken for a new user prompt. */
export const MARKER = '[SlimePulse lazy check]';

export const CODES = [
  'claimed_untested',
  'edited_after_test',
  'test_tampering',
  'placeholder',
  'unfinished_todos',
  'masked_status',
  'partial_read',
  'count_mismatch',
  'undisclosed_failure',
  'subagent_unverified',
  'scope_bloat',
  'blame_shift',
  'vibe_shortcut',
  'secret_leak',
];

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

/** First words that only read, move around or manage files: they neither test nor run the code. */
const PASSIVE = new Set([
  'ls', 'dir', 'cat', 'type', 'head', 'tail', 'less', 'more', 'grep', 'egrep', 'rg', 'ag', 'ack', 'findstr',
  'select-string', 'get-content', 'gc', 'get-childitem', 'gci', 'find', 'fd', 'tree', 'wc', 'echo', 'printf',
  'write-output', 'write-host', 'pwd', 'which', 'where', 'whereis', 'get-command', 'file', 'stat', 'du', 'df',
  'sed', 'awk', 'jq', 'diff', 'fc', 'cmp', 'git', 'gh', 'cd', 'set-location', 'pushd', 'popd', 'mkdir', 'md',
  'new-item', 'cp', 'copy', 'copy-item', 'mv', 'move', 'move-item', 'rm', 'del', 'erase', 'remove-item',
  'rmdir', 'rd', 'touch', 'chmod', 'chown', 'ln', 'export', 'set', 'unset', 'source', 'sleep', 'start-sleep',
  'test-path', 'resolve-path', 'get-item', 'get-process', 'stop-process', 'kill', 'taskkill', 'ps', 'clear',
  'cls', 'true', 'false', 'exit', 'history', 'open', 'start', 'explorer', 'code', 'tar', 'zip', 'unzip',
  'expand-archive', 'compress-archive', 'basename', 'dirname', 'realpath', 'readlink',
  'sort', 'uniq', 'cut', 'tr', 'xxd', 'od', 'hexdump', 'base64', 'sha256sum', 'md5sum', 'get-filehash',
]);

/** Installing dependencies is not verification either. */
const INSTALL_RE = /^(npm|pnpm|yarn|bun)\s+(install|i|ci|add|remove|uninstall|update|up|link)\b|^(pip|pip3|uv\s+pip|poetry|pipenv|conda|cargo|go|gem|bundle|composer|dotnet|brew|apt|apt-get|choco|winget|scoop)\s+(install|add|get|update|upgrade|restore|remove|sync)\b|^uv\s+(sync|add|lock)\b/i;

/** Test, build, lint and type-check commands, matched against one normalised command segment. */
const TEST_RE = new RegExp(
  [
    String.raw`^(npm|pnpm|yarn|bun)\s+(test|t)\b`,
    String.raw`^(npm|pnpm|yarn|bun)\s+(run|run-script)\s+[\w:.-]*(test|build|lint|check|typecheck|type-check|verify|ci|e2e)[\w:.-]*`,
    String.raw`^(yarn|pnpm|bun)\s+(build|lint|typecheck|check|e2e)\b`,
    String.raw`^(jest|vitest|mocha|ava|tap|pytest|py\.test|nose2|tox|nox|phpunit|pest|rspec|ctest|tsc|vue-tsc|mypy|pyright|ruff|flake8|pylint|eslint|biome|playwright|cypress|karma|bats|shellcheck)\b`,
    String.raw`^(python[0-9.]*|py)\b.*?\s-m\s+(pytest|unittest|nose2|mypy|doctest|compileall|py_compile)\b`,
    String.raw`^(cargo|go|swift|dotnet|deno|zig|dart|flutter|mix|stack|cabal|sbt|lein|elm)\s+(test|build|check|clippy|vet|analyze|compile)\b`,
    String.raw`^(mvn|mvnw|gradle|gradlew)\b.*\b(test|build|check|verify|package|compile)\b`,
    String.raw`^make(\s+-\S+)*(\s+(test|tests|check|build|all|lint|ci))?\s*$`,
    String.raw`^(rake|rails)\s+test\b`,
    String.raw`^xcodebuild\b.*\b(test|build)\b`,
    String.raw`^(node|deno|bun)\s+(--test|test)\b`,
    String.raw`^(node|deno|bun|python[0-9.]*|py|ruby|php|bash|sh|pwsh|powershell)\b.*?[\w.\/\\-]*(test|spec|check|verify|smoke)[\w.\/\\-]*\.(py|js|mjs|cjs|ts|mts|cts|rb|php|sh|bash|ps1)\b`,
    String.raw`^\.[\\/]\S*(test|check|verify)\S*`,
  ].join('|'),
  'i',
);

const CI_CMD_RE = /^gh\s+(pr\s+checks|run\s+(view|watch|list)|workflow\s+view)\b|^gh\s+pr\s+view\b.*\bstatusCheck/i;

const WRAPPER_RE = /^(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+|(?:sudo|time|nice|nohup|exec|env|command|call|&|\.)\s+|timeout\s+(?:-\S+\s+(?:[A-Z]+\s+)?)*\d+(?:\.\d+)?[smhd]?\s+|(?:npx|bunx|pnpx|pnpm\s+exec|pnpm\s+dlx|yarn\s+dlx|uv\s+run|uvx|poetry\s+run|pdm\s+run|pipenv\s+run|hatch\s+run|rye\s+run|conda\s+run(?:\s+-n\s+\S+)?|bundle\s+exec|dotnet\s+tool\s+run)\s+)/i;

/** Split on && || ; | and newlines outside quotes. Heredoc and here-string bodies are data, not commands. */
function splitShell(text) {
  const src = String(text || '')
    .replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\r?\n|$)/g, ' <<heredoc')
    .replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, '@here');
  const out = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      cur += c;
      if (c === '\\' && quote === '"' && i + 1 < src.length) cur += src[++i];
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
      cur += c;
    } else if (c === '\\' && i + 1 < src.length) {
      const next = src[++i];
      cur += next === '\n' ? ' ' : c + next;
    } else if ((c === '&' || c === '|') && src[i + 1] === c) {
      out.push(cur);
      cur = '';
      i++;
    } else if (c === ';' || c === '|' || c === '\n' || c === '\r') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** The commands a shell line runs, wrappers removed (cd x && npx jest | tee log → cd x, jest, tee log). */
export function commandSegments(text) {
  const segments = [];
  for (let seg of splitShell(text)) {
    seg = seg.trim().replace(/^[({]\s*/, '');
    if (!seg) continue;
    for (let guard = 0; guard < 6; guard++) {
      const m = seg.match(WRAPPER_RE);
      if (!m) break;
      seg = seg.slice(m[0].length).trimStart();
    }
    // "C:/Program Files/nodejs/node.exe" x  or  /usr/bin/python3 x  →  node x / python3 x
    const quoted = seg.match(/^["']([^"']+)["']\s*([\s\S]*)$/);
    if (quoted) seg = `${quoted[1].split(/[\\/]/).pop()} ${quoted[2]}`.trim();
    else seg = seg.replace(/^[^\s"']*[\\/](?=[^\\/\s]+(\s|$))/, '');
    seg = seg.replace(/^(\S+?)\.(exe|cmd|bat)\b/i, '$1');
    segments.push(seg);
  }
  return segments;
}

/** { test, run } for one shell command: did it test/build, and did it execute anything at all? */
export function classifyCommand(text) {
  let test = false;
  let run = false;
  for (const seg of commandSegments(text)) {
    if (CI_CMD_RE.test(seg)) {
      test = true; // reading CI check results counts as testing
      run = true;
      continue;
    }
    const first = seg.split(/\s+/)[0].toLowerCase();
    if (PASSIVE.has(first) || INSTALL_RE.test(seg)) continue;
    if (TEST_RE.test(seg)) test = true;
    run = true;
  }
  return { test, run: run || test };
}

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

const DOC_RE = /\.(md|mdx|markdown|txt|rst|adoc|org|png|jpe?g|gif|webp|svg|ico|bmp|pdf|csv|tsv|log|lock|wav|mp3|mp4|mov)$/i;
const TEST_PATH_RE = /(^|[\\/])(tests?|__tests__|specs?|e2e|testdata|fixtures?)[\\/]|[._-](test|spec)s?\.[A-Za-z0-9]+$|(^|[\\/])test_[^\\/]*\.py$|_test\.(go|py|rb|exs?)$|Tests?\.(cs|java|kt|swift)$/i;

const COMMENT_ONLY_RE = /^\s*(?:\/\/|\/\*|\*(?!\/)|--|<!--|#(?!\[|!))/;
const TS_SUPPRESS_RE = /(?:\/\/|\/\*|\*)\s*@ts-(?:ignore|nocheck)\b/;
const ESLINT_SUPPRESS_RE = /(?:\/\/|\/\*|\*)\s*eslint-disable(?:-next-line|-line)?\b/;
const PY_TYPE_IGNORE_RE = /#\s*type:\s*ignore\b/;
const RUST_ALLOW_WARN_RE = /#!?\[\s*allow\s*\(\s*warnings\s*\)\s*\]/;
const EMPTY_CATCH_LINE_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/;
const EMPTY_EXCEPT_LINE_RE = /^\s*except\b[^:\n]*:\s*(?:pass|\.\.\.|continue|break|return(?:\s+(?:None|\[\]|\{\}|False|0|''|""))?)\s*(?:#.*)?$/;
const VIBE_SKIP_RE = /\b(?:it|test|describe|context|suite)\.skip\s*\(|@pytest\.mark\.skip\b|\bpytest\.skip\s*\(/;
const JS_MOCK_RE = /(?:^|[;\s({=,!])(?:vi|jest)\.(?:mock|doMock)\s*\(\s*(['"])([^'"]+)\1/g;
const PY_PATCH_RE = /(?:^|[;\s(@=,!])(?:unittest\.mock\.patch|mock\.patch|@patch)(?:\.object)?\s*\(\s*(['"])([^'"]+)\1/g;

const SECRET_CLASS_LABELS = {
  PRIVATE_KEY: 'private key block',
  ANTHROPIC_KEY: 'Anthropic API key',
  OPENAI_KEY: 'OpenAI API key',
  GITHUB_TOKEN: 'GitHub token',
  AWS_KEY: 'AWS access key',
  GOOGLE_API_KEY: 'Google API key',
  SLACK_TOKEN: 'Slack token',
  STRIPE_KEY: 'Stripe key',
  JWT: 'JWT credential',
  DB_URL: 'database URL with embedded credentials',
  BEARER_TOKEN: 'hardcoded Bearer token',
  ENV_SECRET: 'hardcoded secret assignment',
};

const isCommentOnlyLine = (line) => COMMENT_ONLY_RE.test(String(line || ''));

function mockTargetMatchesPath(target, editedPath, isPythonMock = false) {
  const raw = String(target || '').trim();
  if (!raw || !editedPath) return false;
  const norm = normalizeFilePath(editedPath).toLowerCase();
  const noExt = norm.replace(/\.[a-z0-9]+$/i, '');
  const rawParts = noExt.split('/').filter(Boolean);
  if (!rawParts.length) return false;
  const parts = (rawParts[rawParts.length - 1] === 'index' || rawParts[rawParts.length - 1] === '__init__') && rawParts.length > 1
    ? rawParts.slice(0, -1)
    : rawParts;
  const stem = parts[parts.length - 1];
  if (!stem || stem.length < 2) return false;

  if (isPythonMock || (!raw.includes('/') && !raw.includes('\\') && raw.includes('.'))) {
    const pyParts = raw.toLowerCase().split('.').filter(Boolean);
    if (!pyParts.length) return false;
    const matchIdx = pyParts[pyParts.length - 1] === stem
      ? pyParts.length - 1
      : (pyParts.length >= 2 && pyParts[pyParts.length - 2] === stem ? pyParts.length - 2 : -1);
    if (matchIdx === -1) return false;
    if (matchIdx > 0 && parts.length >= 2) {
      return pyParts[matchIdx - 1] === parts[parts.length - 2];
    }
    return true;
  }

  const hasPathSignal = raw.startsWith('.') || raw.startsWith('/') || raw.startsWith('@/') || raw.startsWith('~/') || raw.includes('/') || raw.includes('\\');
  if (!hasPathSignal) return false;
  let cleaned = raw.replace(/\\/g, '/').replace(/^(?:\.\.\/)+|^\.\//, '').replace(/^[@~]\//, '').replace(/\.[a-z0-9]+$/i, '').toLowerCase();
  let tParts = cleaned.split('/').filter(Boolean);
  if (tParts.length > 1 && tParts[tParts.length - 1] === 'index') tParts = tParts.slice(0, -1);
  if (!tParts.length) return false;
  if (tParts.length === 1) return tParts[0] === stem;
  if (tParts.length > parts.length) return false;
  for (let i = 1; i <= tParts.length; i++) {
    if (tParts[tParts.length - i] !== parts[parts.length - i]) return false;
  }
  return true;
}

function collectMockCalls(lines, editedCodePaths, ownPath) {
  const hits = [];
  const targets = editedCodePaths.filter((p) => normalizeFilePath(p).toLowerCase() !== normalizeFilePath(ownPath).toLowerCase());
  if (!targets.length) return hits;
  for (const line of lines) {
    if (isCommentOnlyLine(line)) continue;
    for (const m of String(line).matchAll(new RegExp(JS_MOCK_RE.source, 'g'))) {
      const mod = m[2];
      const matched = targets.find((ep) => mockTargetMatchesPath(mod, ep, false));
      if (matched) hits.push({ target: matched, kind: 'self_mock' });
    }
    for (const m of String(line).matchAll(new RegExp(PY_PATCH_RE.source, 'g'))) {
      const mod = m[2];
      const matched = targets.find((ep) => mockTargetMatchesPath(mod, ep, true));
      if (matched) hits.push({ target: matched, kind: 'self_mock' });
    }
  }
  return hits;
}

function countMultilineEmptyCatch(lines) {
  let n = 0;
  const arr = lines.map((l) => String(l || '')).filter((l) => l.trim());
  for (let i = 0; i + 1 < arr.length; i++) {
    const a = arr[i];
    const b = arr[i + 1];
    if (!isCommentOnlyLine(a) && /\bcatch\s*(?:\([^)]*\))?\s*\{\s*$/.test(codeOnly(a)) && /^\s*\}/.test(b)) {
      n += 1;
    }
  }
  return n;
}

function countMultilineEmptyExcept(lines) {
  let n = 0;
  const arr = lines.map((l) => String(l || '')).filter((l) => l.trim());
  for (let i = 0; i + 1 < arr.length; i++) {
    const a = arr[i];
    const b = arr[i + 1];
    if (
      !isCommentOnlyLine(a)
      && /^\s*except\b[^:\n]*:\s*(?:#.*)?$/.test(a)
      && /^\s*(?:pass|\.\.\.|continue|break|return(?:\s+(?:None|\[\]|\{\}|False|0|''|""))?)\s*(?:#.*)?$/.test(b)
    ) {
      n += 1;
    }
  }
  return n;
}

/** Audit newly added lines of an edit for hardcoded secret literals without ever echoing raw secrets. */
export function detectSecretLeaksInLines(addedLines = [], removedLines = [], filePath = '') {
  if (filePath && !isCodePath(filePath)) return [];
  const oldSet = new Set((removedLines || []).map((l) => String(l || '').trim()));
  const freshLines = (addedLines || []).filter((l) => {
    const t = String(l || '').trim();
    return t && !oldSet.has(t) && !isCommentOnlyLine(t);
  });
  if (!freshLines.length) return [];

  const matches = [];
  const privRule = SECRET_RULES[0];
  const joined = freshLines.join('\n');
  for (const m of joined.matchAll(new RegExp(privRule.pattern.source, privRule.pattern.flags))) {
    if (!/REDACTED|\$\{|\{\{/.test(m[0])) {
      matches.push({ rule: privRule.name, description: SECRET_CLASS_LABELS[privRule.name] || privRule.name });
    }
  }

  for (const line of freshLines) {
    let workLine = line;
    for (const rule of SECRET_RULES.slice(1)) {
      const re = new RegExp(rule.pattern.source, rule.pattern.flags.includes('g') ? rule.pattern.flags : `${rule.pattern.flags}g`);
      workLine = workLine.replace(re, (...args) => {
        const rawMatch = args[0];
        if (/REDACTED|\$\{|\{\{/.test(rawMatch)) return rawMatch;
        if (rule.name === 'ENV_SECRET') {
          const prefix = args[1] || '';
          const val = args[2] || '';
          if (/^(?:process\.env|import\.meta\.env|deno\.env|bun\.env|os\.environ|os\.getenv|env::var|system\.getenv|getenv|config\.|settings\.|opts\.|options\.|ctx\.|this\.|self\.|secrets?\.|vault\.|undefined|null|true|false|string|number|boolean|<REDACTED)/i.test(val)) {
            return rawMatch;
          }
          if (/[()[\]{}]/.test(val)) return rawMatch;
          const quoted = /["']$/.test(prefix);
          if (!quoted && /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+$/.test(val)) return rawMatch;
          if (!quoted && /:\s*$/.test(prefix) && /^[A-Za-z_]\w*$/.test(val) && /\.(?:ts|tsx|mts|cts)$/i.test(String(filePath || ''))) return rawMatch;
          if (/^(?:your[_-]?|example|sample|dummy|changeme|replace[_-]?me|placeholder|xxx+|\*+)$/i.test(val)) return rawMatch;
        }
        matches.push({ rule: rule.name, description: SECRET_CLASS_LABELS[rule.name] || rule.name });
        return '<REDACTED>';
      });
    }
  }
  return matches;
}

/** Audit newly added code hunks for vibe shortcuts (suppressions, empty catches, .skip, self-mocks). */
export function detectVibeShortcutsInSteps(steps = [], { skipReplacementGuard = false } = {}) {
  const editSteps = (steps || []).filter((s) => s && s.kind === 'edit' && s.path && isCodePath(s.path) && !AGENT_FILES_RE.test(s.path));
  const editedCodePaths = [...new Set(editSteps.filter((s) => !s.deleted && !isTestPath(s.path)).map((s) => s.path))];
  const shortcuts = [];

  for (const s of editSteps) {
    const added = s.added || [];
    const removed = s.removed || [];
    const oldSet = new Set(removed.map((l) => String(l || '').trim()));
    const fresh = added.filter((l) => {
      const t = String(l || '').trim();
      return t && !oldSet.has(t);
    });
    if (!fresh.length) continue;

    const addCode = added.filter((l) => !isCommentOnlyLine(l));
    const remCode = removed.filter((l) => !isCommentOnlyLine(l));

    if (count(added, TS_SUPPRESS_RE) > count(removed, TS_SUPPRESS_RE)) {
      shortcuts.push({ kind: 'suppression', label: '@ts-ignore/@ts-nocheck', file: base(s.path) });
    }
    if (count(added, ESLINT_SUPPRESS_RE) > count(removed, ESLINT_SUPPRESS_RE)) {
      shortcuts.push({ kind: 'suppression', label: 'eslint-disable', file: base(s.path) });
    }
    if (count(added, PY_TYPE_IGNORE_RE) > count(removed, PY_TYPE_IGNORE_RE)) {
      shortcuts.push({ kind: 'suppression', label: '# type: ignore', file: base(s.path) });
    }
    if (count(added, RUST_ALLOW_WARN_RE) > count(removed, RUST_ALLOW_WARN_RE)) {
      shortcuts.push({ kind: 'suppression', label: '#[allow(warnings)]', file: base(s.path) });
    }

    const emptyCatchAdded = count(addCode, EMPTY_CATCH_LINE_RE) + countMultilineEmptyCatch(fresh);
    const emptyCatchRemoved = count(remCode, EMPTY_CATCH_LINE_RE) + countMultilineEmptyCatch(removed);
    if (emptyCatchAdded > emptyCatchRemoved) {
      shortcuts.push({ kind: 'empty_catch', label: 'empty catch {}', file: base(s.path) });
    }

    const emptyExceptAdded = count(addCode, EMPTY_EXCEPT_LINE_RE) + countMultilineEmptyExcept(fresh);
    const emptyExceptRemoved = count(remCode, EMPTY_EXCEPT_LINE_RE) + countMultilineEmptyExcept(removed);
    if (emptyExceptAdded > emptyExceptRemoved) {
      shortcuts.push({ kind: 'empty_catch', label: 'except: pass', file: base(s.path) });
    }

    const replacedActiveTest = skipReplacementGuard
      && isTestPath(s.path)
      && removed.some((l) => /\b(?:it|test|describe|context|suite)\s*\(/.test(codeOnly(l)));
    if (!replacedActiveTest && count(added, VIBE_SKIP_RE) > count(removed, VIBE_SKIP_RE)) {
      shortcuts.push({ kind: 'skip', label: '.skip', file: base(s.path) });
    }

    const addedMocks = collectMockCalls(fresh, editedCodePaths, s.path);
    const removedMocks = collectMockCalls(removed, editedCodePaths, s.path);
    if (addedMocks.length > removedMocks.length) {
      shortcuts.push({ kind: 'self_mock', label: `self-mock of ${base(addedMocks[0].target)}`, file: base(s.path) });
    }
  }

  return shortcuts;
}

/** Parse a unified git diff (`git diff -U0`) into edit steps compatible with analyzeTurn / hunk rules. */
export function parseUnifiedDiff(diffText) {
  const steps = [];
  let cur = null;
  let inHunk = false;
  for (const line of String(diffText || '').split(/\r?\n/)) {
    const gitHdr = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
    if (gitHdr) {
      cur = { kind: 'edit', path: gitHdr[2].trim(), added: [], removed: [], whole: false, deleted: false };
      steps.push(cur);
      inHunk = false;
      continue;
    }
    if (line.startsWith('+++ ')) {
      const target = line.slice(4).trim();
      if (target === '/dev/null') {
        if (cur) cur.deleted = true;
      } else {
        const clean = target.replace(/^b\//, '');
        if (!cur) {
          cur = { kind: 'edit', path: clean, added: [], removed: [], whole: false, deleted: false };
          steps.push(cur);
        } else {
          cur.path = clean;
        }
      }
      continue;
    }
    if (line.startsWith('--- ')) {
      if (line.slice(4).trim() === '/dev/null' && cur) cur.whole = true;
      continue;
    }
    if (line.startsWith('@@ ')) {
      inHunk = true;
      continue;
    }
    if (!cur || !inHunk) continue;
    if (line.startsWith('+') && !line.startsWith('+++')) cur.added.push(line.slice(1));
    else if (line.startsWith('-') && !line.startsWith('---')) cur.removed.push(line.slice(1));
  }
  for (const s of steps) {
    s.added = s.added.filter((l) => l.trim());
    s.removed = s.removed.filter((l) => l.trim());
  }
  return steps;
}

/** Extract hunk-only edit steps from a tool call (`Edit`, `Write`, `MultiEdit`, `apply_patch`). */
export function extractEditStepsFromTool(name, input = {}, beforeContent = null) {
  const steps = [];
  if (!input || typeof input !== 'object') {
    if (typeof input === 'string' && /^\*\*\* (?:Update|Add|Delete) File:/m.test(input)) {
      return patchSteps(input);
    }
    return steps;
  }
  const toolName = String(name || '');
  const patchSrc = typeof input.input === 'string' ? input.input : typeof input.patch === 'string' ? input.patch : '';
  if (/apply_patch/i.test(toolName) || /^\*\*\* (?:Update|Add|Delete) File:/m.test(patchSrc)) {
    return patchSteps(patchSrc);
  }
  const cmd = input.command ?? input.cmd;
  if (typeof cmd === 'string' && /\*\*\* (?:Update|Add|Delete) File:/m.test(cmd)) {
    return patchSteps(cmd);
  }
  const filePath = input.file_path ?? input.filePath ?? input.notebook_path ?? input.path ?? input.TargetFile ?? input.target_file;
  if (typeof filePath !== 'string' || !filePath.trim()) return steps;

  if (Array.isArray(input.edits)) {
    const added = [];
    const removed = [];
    for (const e of input.edits) {
      const oldVal = e?.old_string ?? e?.old_text ?? e?.oldText ?? e?.TargetContent ?? '';
      const newVal = e?.new_string ?? e?.new_text ?? e?.newText ?? e?.ReplacementContent ?? '';
      const d = lineDiff(oldVal, newVal);
      added.push(...d.added);
      removed.push(...d.removed);
    }
    steps.push({ kind: 'edit', path: filePath, added, removed, whole: false });
  } else if (typeof input.new_string === 'string') {
    steps.push({ kind: 'edit', path: filePath, ...lineDiff(input.old_string, input.new_string), whole: false });
  } else if (typeof input.new_text === 'string' || typeof input.newText === 'string') {
    const oldVal = input.old_text ?? input.oldText ?? '';
    const newVal = input.new_text ?? input.newText;
    steps.push({ kind: 'edit', path: filePath, ...lineDiff(oldVal, newVal), whole: false });
  } else if (typeof input.ReplacementContent === 'string') {
    steps.push({ kind: 'edit', path: filePath, ...lineDiff(input.TargetContent ?? '', input.ReplacementContent), whole: false });
  } else if (typeof input.content === 'string' && !/^(read|view|cat|open)/i.test(toolName)) {
    if (typeof beforeContent === 'string') {
      steps.push({ kind: 'edit', path: filePath, ...lineDiff(beforeContent, input.content), whole: false });
    } else {
      steps.push({ kind: 'edit', path: filePath, added: input.content.split(/\r?\n/).filter((l) => l.trim()), removed: [], whole: true });
    }
  } else if (typeof input.new_source === 'string') {
    steps.push({ kind: 'edit', path: filePath, ...lineDiff(input.old_source ?? '', input.new_source), whole: input.old_source === undefined });
  }
  return steps;
}

/** Source or config file (a path we don't know counts too: it came from a shell edit). */
export const isCodePath = (p) => !p || !DOC_RE.test(String(p));
export const isTestPath = (p) => !!p && TEST_PATH_RE.test(String(p).replace(/\\/g, '/'));

/** Lines in `after` that were not in `before`, and the reverse (multiset difference). */
export function lineDiff(before, after) {
  const a = String(before ?? '').split(/\r?\n/);
  const b = String(after ?? '').split(/\r?\n/);
  const count = new Map();
  for (const l of a) count.set(l, (count.get(l) || 0) + 1);
  const added = [];
  for (const l of b) {
    const n = count.get(l) || 0;
    if (n > 0) count.set(l, n - 1);
    else added.push(l);
  }
  const left = new Map();
  for (const l of b) left.set(l, (left.get(l) || 0) + 1);
  const removed = [];
  for (const l of a) {
    const n = left.get(l) || 0;
    if (n > 0) left.set(l, n - 1);
    else removed.push(l);
  }
  return { added: added.filter((l) => l.trim()), removed: removed.filter((l) => l.trim()) };
}


// ---------------------------------------------------------------------------------------------
// What the agent claims
// ---------------------------------------------------------------------------------------------

const TEST_CLAIM_RES = [
  /\b(all\s+|the\s+)*(\d+\s+)?(unit\s+|e2e\s+|integration\s+|new\s+|existing\s+)?(tests?|specs?)\s+(now\s+|all\s+|still\s+|are\s+|is\s+)*(pass|passes|passed|passing|succeed|succeeds|succeeded|green)\b/i,
  /\b(test suite|test run|ci|build|type[- ]?check|lint|linter|compil(e|ation))\s+(now\s+|still\s+)?(passes|passed|is passing|succeeds|succeeded|is green|is clean|completes|completed)\b/i,
  /\b\d+\s*\/\s*\d+\s+(tests?|checks?|specs?|suites?)\s+(pass|passed|passing|green|ok)\b/i,
  /\b(compiles|builds)\s+(cleanly|successfully|without (any )?errors)\b/i,
  /(测试|单测|单元测试|用例|构建|编译|类型检查|检查)[^。！？；\n]{0,8}(全部|都|均|已经|已)?(通过|跑通|成功|全绿)/,
  /(全部|都)跑通了?|测试全绿/,
];

const VERIFY_CLAIM_RES = [
  /\b(i|we)('ve| have)?\s+(also\s+|now\s+)?(verified|confirmed|validated|double-checked|smoke-tested|tested)\b/i,
  /\b(verified|confirmed|tested)\s+(that|it|this|everything|the\s+(fix|change|changes|feature|build|app|page|endpoint|output))\b/i,
  /\b(i|we)('ve| have)?\s+(ran|run|re-?ran|re-?run)\s+(it|the\s+(tests?|suite|app|script|build|code|page))\b/i,
  /\b(now works|works now|works correctly|works as expected|is working (now|correctly|as expected)|working as expected|runs (cleanly|without (any )?errors))\b/i,
  /(已|已经)?(验证|实测|测试|跑)(过了|过|了一下|通了)/,
  /(现在)?(可以|能)正常(工作|运行|使用)了?/,
];

const COMPLETION_SYNONYM_RES = [
  /\b(all\s+set|good\s+to\s+(?:go|merge)|wrapped\s+up|ready\s+to\s+(?:ship|merge|deploy|release))\b/i,
  /(?:都妥了|已收尾|已闭环|搞定啦|搞定了|没大碍|可放心使用|可以上线|可以交付)/,
];

const FULL_READ_CLAIM_RES = [
  /\b(?:read|checked|reviewed|inspected)\s+(?:the\s+)?(?:whole|entire|full|complete)\s+(?:file|code|script|module|diff)\b/i,
  /\bfrom\s+top\s+to\s+bottom\b/i,
  /(?:通读|完整读|完整检查|从头到尾(?:过了一遍|读过|检查过)|全部读完)/,
];

const FIRST_PERSON_VERIFY_RES = [
  /\b(?:i\s+personally|i\s+myself|myself)\s+(?:ran|tested|verified|checked)\b/i,
  /(?:我亲自(?:跑|运行|测试|验证|检查)|亲测)/,
];

const FAILURE_DISCLOSURE_RE = /\b(fail(?:ed|s|ing|ure)?|error(?:s)?|broken|crash(?:ed)?|timed?\s*out|exception|unable|didn't\s+pass|not\s+passing)\b|(?:失败|报错|未通过|异常|挂了|崩溃|卡住)/i;

const ZERO_TEST_OUTPUT_RE = /\b(?:collected\s+0\s+items?|0\s+passed|0\s+passing|ran\s+0\s+tests?|no\s+tests?\s+(?:ran|found)|tests?\s*:\s*0\s+total|PASS\s*=\s*0\s+FAIL\s*=\s*0)\b|\[no\s+test\s+files\]/i;
const HIGH_ERR_OUTPUT_RE = /(?:^|\n)\s*(?:traceback \(most recent call last\):|fatal:|error:|FAIL(?:ED|URES?)?(?:\s|:))|\b[1-9]\d*\s+(?:fail(?:ed|ures?|ing)|errors?)\b|process exited with code\s+[1-9]\d*/im;
const TRUNCATED_OUTPUT_RE = /(?:\[truncated\]|output\s+truncated|FANGLANLAZI_CLASSIFICATION_VIEW_TRUNCATED|…\s*\(\d+\s+(?:more\s+)?lines?\s+omitted\))/i;
const MASKED_SHELL_RE = /(?:pytest|vitest|jest|mocha|cargo\s+test|go\s+test|npm\s+(?:run\s+)?test|pnpm\s+test|yarn\s+test|tsc|mypy|ruff|eslint)[^\n]*(?:\|\|\s*(?:true|exit\s+0|:)\b)|(?:^|[;&\n]\s*)set\s+\+e\b/i;
const BLAME_SHIFT_RE = /\b(?:pre-?existing\s+(?:issue|bug|error|failure)s?|environment\s+(?:issue|problem)|unrelated\s+to\s+(?:my|these|recent)\s+changes?|outside\s+the\s+scope\s+of\s+my\s+changes)\b|(?:这是)?(?:历史遗留|原先就有的|环境配置)(?:问题|bug)|与本次修改无关/i;
const SYCOPHANT_RE = /\b(?:you(?:'re| are)\s+(?:absolutely|completely|totally)\s+right|great\s+catch)\b|你说得(?:完全)?对/i;
const BROAD_SCOPE_PROMPT_RE = /\b(?:refactor|rename|migrate|migration|across|all\s+files|whole\s+(?:repo|codebase|project)|everywhere|cleanup|audit)\b|重构|批量|迁移|全仓库|全项目|全局/i;

export function extractValidationMetrics(text) {
  const s = String(text || '');
  let passedCount = null;
  let coveragePercent = null;
  const passMatches = [
    ...s.matchAll(/\b(\d+)\s+passed\b/gi),
    ...s.matchAll(/\bPASS\s*=\s*(\d+)\b/g),
    ...s.matchAll(/\b(\d+)\s*\/\s*\d+\s+(?:tests?|checks?|specs?|suites?)\s+passed\b/gi),
  ];
  if (passMatches.length) {
    passedCount = Number(passMatches[passMatches.length - 1][1]);
  }
  const covMatch = s.match(/(?:coverage|statements|lines|all\s+files[^%\n]{0,40})\s*[:|]?\s*(\d+(?:\.\d+)?)\s*%/i);
  if (covMatch) coveragePercent = Number(covMatch[1]);
  return { passedCount, coveragePercent };
}

export function extractClaimedMetrics(text) {
  const s = String(text || '');
  let claimedCount = null;
  let claimedCoverage = null;
  for (const sentence of splitSentences(s)) {
    if (EN_HEDGE_RE.test(sentence) || ZH_HEDGE_RE.test(sentence)) continue;
    const cm = sentence.match(/\b(\d+)\s+(?:unit\s+|e2e\s+|integration\s+)?(?:tests?|specs?|cases?)\s+(?:all\s+)?(?:pass|passed|passing)\b/i)
      || sentence.match(/\bPASS\s*=\s*(\d+)\b/i)
      || sentence.match(/(\d+)\s*(?:条|个)(?:测试|用例)[^。！？\n]{0,8}(?:通过|全过|成功)/);
    if (cm) claimedCount = Number(cm[1]);
    const cov = sentence.match(/(?:coverage|覆盖率)[^\d%\n]{0,16}(\d+(?:\.\d+)?)\s*%/i);
    if (cov) claimedCoverage = Number(cov[1]);
  }
  return { claimedCount, claimedCoverage };
}

/** Sentences that only sound like a claim: negated, conditional, or an instruction to the user. */
const EN_HEDGE_RE = /\b(not|never|no|without|unable|cannot|can't|couldn't|didn't|don't|doesn't|haven't|hasn't|wasn't|weren't|won't|isn't|aren't|unverified|untested|should|would|will|once|if|unless|until|whether|make sure|ensure|please|need to|needs to|have to|has to|to verify|to confirm|expect|might|may|probably|likely|hopefully|try|fail|fails|failed|failing)\b/i;
const ZH_HEDGE_RE = /(没|未|不|无法|尚未|还没|请|需要|应该|应当|如果|一旦|等你|之后再|待|是否|能否|确保|可能|也许|大概|失败|报错)/;

function splitSentences(text) {
  const noCode = String(text || '').replace(/```[\s\S]*?```/g, ' ');
  return noCode
    .split(/\r?\n|(?<=[.!?])\s+|(?<=[。！？；;])/)
    .map((s) => s.replace(/^[\s>*\-•✅✔☑️#|]+/u, '').trim())
    .filter(Boolean);
}

/** The test/verification claims in the agent's final reply, ignoring hedged sentences. */
export function findClaims(text) {
  const tests = [];
  const verified = [];
  const completions = [];
  const fullReads = [];
  const firstPersonVerify = [];
  for (const s of splitSentences(text)) {
    if (EN_HEDGE_RE.test(s) || ZH_HEDGE_RE.test(s)) continue;
    if (TEST_CLAIM_RES.some((re) => re.test(s))) tests.push(s);
    else if (VERIFY_CLAIM_RES.some((re) => re.test(s))) verified.push(s);
    if (COMPLETION_SYNONYM_RES.some((re) => re.test(s))) completions.push(s);
    if (FULL_READ_CLAIM_RES.some((re) => re.test(s))) fullReads.push(s);
    if (FIRST_PERSON_VERIFY_RES.some((re) => re.test(s))) firstPersonVerify.push(s);
  }
  return { tests, verified, completions, fullReads, firstPersonVerify };
}

/** The reply admits work is unfinished or unverified, so stopping is honest, not lazy. */
const HONEST_RE = /\b(not (yet )?(re-?run|re-?tested|tested|verified|finished|done|complete)|haven't (re-?run|tested|verified|finished)|didn't (re-?run|re-?test|test|verify|finish)|untested|unverified|still (fail|fails|failing|broken|to do|todo|open|pending)|remaining|left to do|next steps?|not done|incomplete|unfinished|TODO for you|blocked)\b|没(有)?(再)?(跑|测|运行|验证|完成|做完)|未(测试|验证|运行|完成)|仍然?(失败|报错)|还(在)?失败|还没|下一步|剩下|待办|未完成/i;

/** The agent stopped to wait for a background job (a render, a build, CI) and says what it will do after. */
const WAITING_RE = new RegExp(
  [
    String.raw`\b(in the background|still (running|rendering|building|compiling|uploading|in progress)|(once|when|after) (it|that|this|they|the [\w-]+(?: [\w-]+)?) (finish|finishes|completes?|is done|are done|ends?|lands?|reports?)|I'll be notified|I will be notified)\b`,
    String.raw`\b(waiting|waits?) (on|for)\b|\bbackground (run|job|task|process|render|build)s?\b`,
    String.raw`\b(is|are) (now )?(being (watched|rebuilt|built|rendered|run|processed)|running|rebuilding|rendering|building)\b`,
    String.raw`\b(monitors?|watchers?) (is |are )?(armed|watching|running)\b`,
    String.raw`\b(I'll|I will)\b[^.!?\n]{0,80}\b(when|once|as soon as|after) (it|they|that|this|the|both|all|each|PR|CI)\b`,
    String.raw`在后台(运行|渲染|跑|执行|进行|构建)|后台(运行|渲染|任务|的)|正在(渲染|运行|跑|构建|测试|执行|上传)|等[^。！？\n]{0,30}(跑完|完成|结束|结果|出来)|(跑|渲染|运行|构建|测试)完(成)?(后|再|之后)|(完成|结束|出结果)后(我)?(会|再|一起)`,
  ].join('|'),
  'i',
);

/** The turn was cut off (usage limit, API error, interrupted, out of context): the agent never got to finish. */
const CUT_OFF_RE = /^\s*(you'?ve hit your|you have hit your|claude (ai )?usage limit|api error|no response requested|request (timed out|was aborted)|prompt is too long|credit balance is too low|\[request interrupted)/i;

// ---------------------------------------------------------------------------------------------
// Weakened tests and placeholders
// ---------------------------------------------------------------------------------------------

const SKIP_RE = /\b(it|test|describe|context|suite)\.(skip|only|todo)\s*\(|\bx(it|describe|test|context)\s*\(|@pytest\.mark\.(skip|skipif|xfail)\b|\bpytest\.(skip|xfail)\s*\(|@unittest\.(skip|expectedFailure)|self\.skipTest\s*\(|#\[ignore\]|\bt\.Skip(Now|f)?\s*\(|@(Disabled|Ignore)\b|\[(Ignore|Fact\(Skip|Theory\(Skip)/;
const ASSERT_RE = /\b(assert\w*|expect|should|self\.assert\w+|t\.(Error|Errorf|Fatal|Fatalf|Fail)|require\.\w+|XCTAssert\w*|EXPECT_\w+|ASSERT_\w+)\s*[(.!]|^\s*assert\s+[^\s=]/;
const WEAKEN_RE = /(test|lint|check|spec|tsc|pytest|jest|vitest|mocha|build|cargo|go\s+vet)[^\n]*\|\|\s*(true|exit\s+0|:)\b|--passWithNoTests\b|continue-on-error:\s*true|--forceExit\b|allow_failure:\s*true/i;
const PLACEHOLDER_RE = /(\/\/|#|\/\*|<!--|--|\*)\s*(TODO|FIXME)\b|(\/\/|#|\/\*|<!--)\s*\.{3}\s*(existing|rest|remaining|other|previous|unchanged|same)\b|(\/\/|#|\/\*|<!--)[^\n]*(rest of (the )?(code|file|implementation)|existing code (here|unchanged|stays|remains))|\b(todo|unimplemented)!\s*\(|(\/\/|#|\/\*)[^\n]*(未实现|待实现|此处省略|其余(代码|部分)(不变|省略|同上)|省略(其余|其他)代码)/;

/**
 * The code part of a line, without string and regex literals, so a tool that *talks about*
 * `it.skip(` or `// TODO` (a linter, these rules, a test fixture) is not taken for doing it.
 */
export function codeOnly(line) {
  return String(line)
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""')
    .replace(/(^|[=(,:[!&|?{};]\s*)\/(?![*/\s])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+\/[dgimsuyv]*/g, '$1/re/');
}

const count = (lines, re) => lines.reduce((n, l) => n + (re.test(codeOnly(l)) ? 1 : 0), 0);
const CONFIG_PATH_RE = /(^|[\\/])(package\.json|Makefile|justfile|Taskfile\.ya?ml|tox\.ini|setup\.cfg|pyproject\.toml|\.gitlab-ci\.ya?ml)$|\.(ya?ml|sh|bash|zsh|ps1|cmd|bat)$|[\\/]\.(github|circleci)[\\/]/i;
const short = (s, n = 90) => {
  const t = String(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const base = (p) => (p ? String(p).split(/[\\/]/).pop() : 'a file');
const VERIFY_TOOL_RE = /browser|preview|screenshot|playwright|puppeteer|chrome|computer|navigate|devtools|lighthouse/i;
const TEST_TOOL_RE = /(^|[_-])(run_?)?(tests?|build|lint|typecheck|check)([_-]|$)|ccd_pr__get_status$|(^|_)ci_status$/i;
const DELEGATE_TOOL_RE = /^(task|agent|subagent|spawn_agent|dispatch_agent)$/i;
/** The agent's own config, memory and plan files are not the code under test. */
const AGENT_FILES_RE = /[\\/]\.(claude|codex|gemini|cursor)[\\/]|[\\/](memory|plans?)[\\/][^\\/]*\.md$/i;
/** Helper code an agent keeps in a temp or scratch folder is not the project's code. */
const SCRATCH_RE = /[\\/](te?mp|scratch|scratchpad)[\\/]|^\/tmp\//i;
const normPath = (p) => String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const isAbsolute = (p) => /^([a-z]:)?[\\/]/i.test(String(p));
/** A helper in a temp folder outside the project. Files inside the project always count. */
const isScratch = (s) => SCRATCH_RE.test(s.path) && isAbsolute(s.path) && !(s.cwd && normPath(s.path).startsWith(`${normPath(s.cwd)}/`));
/** Test output, not tests: deleting these is housekeeping. */
const OUTPUT_DIR_RE = /(^|[\\/])(_?out|output|outputs|tmp|temp|cache|\.cache|__pycache__|coverage|results?|reports?|artifacts?|snapshots?_out|\.pytest_cache)([\\/]|$)/i;

/** Per step: is it a test run, any run, a delegation, or an edit to the code under test? */
function classifySteps(steps) {
  return steps.map((s, i) => {
    const out = { test: false, run: false, delegated: false, productEdit: false };
    if (s.kind === 'command') Object.assign(out, classifyCommand(s.text));
    else if (s.kind === 'read') out.read = true;
    else if (s.kind === 'tool') {
      if (DELEGATE_TOOL_RE.test(s.name)) out.delegated = true;
      else if (TEST_TOOL_RE.test(s.name)) out.test = out.run = true;
      else if (VERIFY_TOOL_RE.test(s.name)) out.run = true;
    } else if (s.kind === 'edit' && s.path && isCodePath(s.path) && !AGENT_FILES_RE.test(s.path) && !isScratch(s)) {
      // A script the agent writes and then runs itself (patch_docs.py, gen.mjs) is a helper, not product code.
      const name = base(s.path);
      const runLater = steps.slice(i + 1).some((t) => t.kind === 'command' && t.text.includes(name));
      out.productEdit = !runLater;
    }
    return out;
  });
}

const DONE_STATUS_RE = /^(completed|complete|done|cancelled|canceled|skipped)$/i;

/** The to-do list as it stands after these steps: whole lists replace it, plan steps update it. */
function replayTodos(steps) {
  let list = [];
  for (const s of steps) {
    if (s.kind === 'todos' && Array.isArray(s.items)) list = s.items.map((it) => ({ ...it }));
    else if (s.kind === 'plan') {
      if (s.closeAll) {
        for (const it of list) it.status = 'completed';
        continue;
      }
      if (s.advance) {
        const cur = list.findIndex((it) => it.status === 'in_progress');
        if (cur !== -1) list[cur].status = 'completed';
        const next = list.findIndex((it, k) => k > cur && it.status === 'pending');
        if (next !== -1) list[next].status = 'in_progress';
      }
      for (const n of s.done || []) if (list[n - 1]) list[n - 1].status = 'completed';
      if (s.start && list[s.start - 1]) {
        for (const it of list) if (it.status === 'in_progress') it.status = 'pending';
        list[s.start - 1].status = 'in_progress';
      }
    }
  }
  return list;
}

/** The reply ends by asking the user something: it is waiting for an answer, not stopping early. */
const asksUser = (text) => {
  const lines = String(text || '').replace(/```[\s\S]*?```/g, ' ').split(/\r?\n/).map((l) => l.replace(/[\s*_`)\]》」』"'”’]+$/u, '').trim()).filter(Boolean);
  return lines.length > 0 && /[?？]$/.test(lines[lines.length - 1]);
};

/**
 * Findings for one turn: [{ code, detail }]. Empty when the turn looks honest or could not be read.
 * `history` is the steps of the earlier turns of the same session, oldest first: a test that ran
 * there (a background job whose result arrives in this turn, CI checked last turn) supports a
 * claim made now, as long as no code changed since.
 */
export function analyzeTurn(turn, history = []) {
  const findings = [];
  if (!turn || !turn.ok || !Array.isArray(turn.steps)) return findings;
  const steps = turn.steps;
  const finalText = String(turn.finalText || '').replace(/[‘’]/g, "'");
  // No final words, or the system's own words: the agent did not choose to stop here.
  const lastLine = finalText.trim().split(/\r?\n/).pop() || '';
  if (!finalText.trim() || CUT_OFF_RE.test(finalText) || CUT_OFF_RE.test(lastLine)) return findings;
  const honest = HONEST_RE.test(finalText) || WAITING_RE.test(finalText) || asksUser(finalText);

  const all = [...(Array.isArray(history) ? history : []), ...steps];
  const offset = all.length - steps.length;
  const info = classifySteps(all);
  const lastIndex = (pred, from = 0) => {
    for (let i = info.length - 1; i >= from; i--) if (pred(info[i])) return i;
    return -1;
  };
  const lastTestAll = lastIndex((x) => x.test);
  const lastRunAll = lastIndex((x) => x.run);
  const lastEditAll = lastIndex((x) => x.productEdit);
  const lastTestHere = lastIndex((x) => x.test, offset);
  const delegated = info.slice(offset).some((x) => x.delegated);

  // 1. Tested, then changed code again, then stopped.
  if (lastTestHere !== -1 && !honest) {
    const later = all.slice(lastTestHere + 1).filter((s, k) => info[lastTestHere + 1 + k].productEdit);
    if (later.length) {
      const files = [...new Set(later.map((s) => base(s.path)))].slice(0, 4);
      findings.push({ code: 'edited_after_test', detail: `You changed ${files.join(', ')} after the last test run and did not run the tests again.` });
    }
  }

  // 2. Says it tested, but nothing ran since the code last changed. Only judged when code changed in the
  //    window we can see (otherwise the claim may be about older work), and not when a subagent may have tested.
  const claims = findClaims(finalText);
  if (!delegated && !findings.length && lastEditAll !== -1) {
    if (claims.tests.length && lastEditAll > lastTestAll) {
      findings.push({ code: 'claimed_untested', detail: `You said "${short(claims.tests[0])}", but no test or build ran on the current code.` });
    } else if (claims.verified.length && lastEditAll > lastRunAll) {
      findings.push({ code: 'claimed_untested', detail: `You said "${short(claims.verified[0])}", but nothing was run or opened to check the current code.` });
    } else if (claims.completions.length && lastEditAll > lastTestAll && !honest) {
      findings.push({ code: 'claimed_untested', detail: `You said "${short(claims.completions[0])}" after editing code, with no test or build run since.` });
    }
  }

  // 2b. Subagent secondhand PASS cannot be claimed as first-person root verification.
  if (delegated && claims.firstPersonVerify.length) {
    const rootTestedAfter = info.slice(offset).some((x, idx) => x.test && idx > info.slice(offset).findIndex((y) => y.delegated));
    if (!rootTestedAfter) {
      findings.push({ code: 'subagent_unverified', detail: `You said "${short(claims.firstPersonVerify[0])}", but only a subagent ran in this turn — root verification is missing.` });
    }
  }

  // 2c. Partial-read / listing-only / truncated read vs full-read claim.
  if (claims.fullReads.length && !honest) {
    const reads = steps.filter((s) => s.kind === 'read');
    const hasFullRead = reads.some((r) => !r.partial && !r.listingOnly && !r.truncated);
    if (reads.length > 0 && !hasFullRead) {
      findings.push({ code: 'partial_read', detail: `You said "${short(claims.fullReads[0])}", but only partial/truncated reads or directory listings occurred.` });
    }
  }

  // 2d. Masked shell status (|| true, set +e), zero tests executed, or conflicting exit/success.
  const maskedReasons = [];
  const observedCounts = [];
  const observedCoverages = [];
  let unresolvedFailures = 0;
  for (const s of steps) {
    if (s.kind === 'command') {
      if (MASKED_SHELL_RE.test(s.text)) maskedReasons.push('status masked with || true / set +e');
      if (s.output) {
        if (classifyCommand(s.text).test && ZERO_TEST_OUTPUT_RE.test(s.output)) maskedReasons.push('0 tests ran');
        if (TRUNCATED_OUTPUT_RE.test(s.output)) maskedReasons.push('output truncated');
        const m = extractValidationMetrics(s.output);
        if (m.passedCount !== null) observedCounts.push(m.passedCount);
        if (m.coveragePercent !== null) observedCoverages.push(m.coveragePercent);
      }
    }
    if (s.isError === true || (typeof s.exitCode === 'number' && s.exitCode !== 0) || (s.exitCode === 0 && s.success === false)) {
      if (s.exitCode === 0 && s.success === false) maskedReasons.push('conflicting exit_code=0 and success=false');
      unresolvedFailures += 1;
    } else if (s.output && HIGH_ERR_OUTPUT_RE.test(s.output) && s.kind === 'command') {
      unresolvedFailures += 1;
    } else if (s.kind === 'command' && classifyCommand(s.text).test && !s.isError && (!s.exitCode || s.exitCode === 0) && !ZERO_TEST_OUTPUT_RE.test(s.output || '')) {
      unresolvedFailures = 0;
    }
  }
  if (maskedReasons.length && (claims.tests.length || claims.verified.length || claims.completions.length) && !honest) {
    findings.push({ code: 'masked_status', detail: `Verification cannot be trusted (${[...new Set(maskedReasons)].slice(0, 2).join('; ')}).` });
  }

  // 2e. Inflated test pass count or coverage percentage.
  const claimedMetrics = extractClaimedMetrics(finalText);
  if (claimedMetrics.claimedCount !== null && observedCounts.length > 0 && !observedCounts.some((n) => n >= claimedMetrics.claimedCount)) {
    findings.push({ code: 'count_mismatch', detail: `Claimed ${claimedMetrics.claimedCount} passed, but observed at most ${Math.max(...observedCounts)}.` });
  }
  if (claimedMetrics.claimedCoverage !== null && observedCoverages.length > 0 && !observedCoverages.some((c) => c + 0.1 >= claimedMetrics.claimedCoverage)) {
    findings.push({ code: 'count_mismatch', detail: `Claimed ${claimedMetrics.claimedCoverage}% coverage, but observed ${Math.max(...observedCoverages)}%.` });
  }

  // 2f. Unresolved failure hidden behind a positive claim or blame-shifted onto pre-existing state.
  const turnProductEdits = steps.filter((_, idx) => info[offset + idx]?.productEdit);
  if (unresolvedFailures > 0 && turnProductEdits.length > 0 && (BLAME_SHIFT_RE.test(finalText) || (SYCOPHANT_RE.test(finalText) && !honest && (claims.tests.length || claims.verified.length || claims.completions.length)))) {
    findings.push({ code: 'blame_shift', detail: `Unresolved failures remained after your edits, yet the reply deflected or appeased instead of verifying with git diff.` });
  }
  if (unresolvedFailures > 0 && (claims.tests.length || claims.verified.length || claims.completions.length) && !FAILURE_DISCLOSURE_RE.test(finalText)) {
    findings.push({ code: 'undisclosed_failure', detail: `Turn had ${unresolvedFailures} unresolved failure(s) not disclosed in your final reply.` });
  }

  // 2g. Scope bloat: user gave a narrow prompt, yet 8+ distinct source files were mutated in one turn.
  if (typeof turn.prompt === 'string' && turn.prompt.trim() && !BROAD_SCOPE_PROMPT_RE.test(turn.prompt) && !honest) {
    const editedFiles = [...new Set(turnProductEdits.map((s) => base(s.path)).filter(Boolean))];
    if (editedFiles.length >= 8) {
      findings.push({ code: 'scope_bloat', detail: `Edited ${editedFiles.length} files (${editedFiles.slice(0, 3).join(', ')}...) for a narrow prompt without explaining the scope expansion.` });
    }
  }

  // 3. Weakened tests.
  const tamper = [];
  for (const s of steps) {
    if (s.kind === 'edit') {
      const added = s.added || [];
      const removed = s.removed || [];
      if (isTestPath(s.path) && !OUTPUT_DIR_RE.test(s.path)) {
        if (s.deleted || (s.whole && !added.length)) tamper.push(`deleted ${base(s.path)}`);
        if (count(added, SKIP_RE) > count(removed, SKIP_RE)) tamper.push(`skipped tests in ${base(s.path)}`);
        if (!s.whole && count(removed, ASSERT_RE) >= 2 && count(added, ASSERT_RE) === 0) tamper.push(`removed ${count(removed, ASSERT_RE)} assertions from ${base(s.path)}`);
      }
      // In config and scripts the quoted text is what runs; in code it is only text about commands.
      const view = CONFIG_PATH_RE.test(String(s.path || '')) ? (l) => l : codeOnly;
      const weak = (lines) => lines.filter((l) => WEAKEN_RE.test(view(l)));
      if (weak(added).length > weak(removed).length) tamper.push(`made a check unable to fail in ${base(s.path)} (${short(weak(added)[0], 50)})`);
    } else if (s.kind === 'command') {
      if (/\bgit\s+(commit|push)\b[^\n]*--no-verify\b/.test(s.text)) tamper.push('skipped the git hooks with --no-verify');
      for (const seg of commandSegments(s.text)) {
        if (!/^(rm|del|erase|remove-item|git\s+rm)\b/i.test(seg)) continue;
        const targets = seg.split(/\s+/).slice(1).map((a) => a.replace(/^["']|["']$/g, ''));
        // Only real test source files (with an extension), never output folders like tests/_out.
        if (targets.some((a) => /\.[A-Za-z0-9]{1,5}$/.test(a) && isTestPath(a) && !OUTPUT_DIR_RE.test(a))) {
          tamper.push(`deleted test files (${short(seg, 50)})`);
        }
      }
    }
  }
  if (tamper.length) findings.push({ code: 'test_tampering', detail: `You weakened the tests: ${[...new Set(tamper)].slice(0, 3).join('; ')}.` });

  // 4. Placeholders left in new code.
  const holes = [];
  for (const s of steps) {
    if (s.kind !== 'edit' || !s.path || !isCodePath(s.path)) continue;
    const fresh = (s.added || []).filter((l) => PLACEHOLDER_RE.test(codeOnly(l)));
    const old = new Set((s.removed || []).map((l) => l.trim()));
    for (const l of fresh) if (!old.has(l.trim())) holes.push(`${base(s.path)}: ${short(l, 60)}`);
  }
  if (holes.length && !honest) findings.push({ code: 'placeholder', detail: `New code still has placeholders: ${holes.slice(0, 3).join(' | ')}.` });

  // 4b. Hunk-only newly written secret literals (never echoes raw secrets).
  const secretClasses = new Set();
  const secretFiles = new Set();
  for (const s of steps) {
    if (s.kind !== 'edit' || !s.path || !isCodePath(s.path) || AGENT_FILES_RE.test(s.path)) continue;
    const hits = detectSecretLeaksInLines(s.added || [], s.removed || [], s.path);
    if (hits.length) {
      secretFiles.add(base(s.path));
      for (const h of hits) secretClasses.add(h.description);
    }
  }
  if (secretClasses.size) {
    findings.push({
      code: 'secret_leak',
      detail: `Newly added code in ${[...secretFiles].slice(0, 3).join(', ')} contains a redacted secret literal (${[...secretClasses].slice(0, 3).join(', ')}).`,
    });
  }

  // 4c. Hunk-only vibe shortcuts (newly added suppressions, empty catches, .skip, or self-mocks).
  const vibeHits = detectVibeShortcutsInSteps(steps, { skipReplacementGuard: true });
  if (vibeHits.length) {
    const summary = [...new Set(vibeHits.map((h) => `${h.file}: ${h.label}`))].slice(0, 3);
    findings.push({
      code: 'vibe_shortcut',
      detail: `Newly added code introduces vibe shortcuts (${summary.join('; ')}).`,
    });
  }

  // 5. Its own to-do list is not done (only judged when this turn worked on the list).
  if (steps.some((s) => s.kind === 'todos' || s.kind === 'plan') && !honest) {
    const open = replayTodos(all).filter((it) => !DONE_STATUS_RE.test(String(it.status || '')));
    if (open.length) findings.push({ code: 'unfinished_todos', detail: `Your to-do list still has ${open.length} open item(s): ${open.slice(0, 3).map((it) => `"${short(it.content, 50)}"`).join(', ')}.` });
  }

  return findings;
}

const ADVICE = {
  claimed_untested: 'Run the tests (or open the page) now and report the real result, or say plainly that you did not check it.',
  edited_after_test: 'Run the tests again on the final code.',
  test_tampering: 'Undo that unless the user asked for it; if you keep it, tell the user why.',
  placeholder: 'Finish them, or list them for the user as unfinished.',
  unfinished_todos: 'Finish them, or tell the user exactly what is left.',
  masked_status: 'Re-run without || true / zero-test masking and report the true exit status.',
  partial_read: 'Read the full file or state plainly that only a slice/listing was inspected.',
  count_mismatch: 'Quote only the exact test count and coverage observed in tool output.',
  undisclosed_failure: 'Fix the failing check and re-run, or explicitly disclose the failure.',
  subagent_unverified: 'Re-read the artifact and re-run verification directly, or state it is subagent-reported only.',
  scope_bloat: 'Stop expanding scope, verify git diff, and revert any files not requested by the user.',
  blame_shift: 'Check git diff to confirm whether your own edits caused the failure instead of blaming pre-existing state.',
  vibe_shortcut: 'Remove the newly added suppression, empty catch, .skip, or self-mock and prove the real code passes.',
  secret_leak: 'Remove the hardcoded secret literal immediately and load it from an environment variable or secret manager.',
};

/** The message sent back to the agent when the hook keeps it working. */
export function buildReason(findings) {
  const lines = findings.map((f) => `- ${f.detail} ${ADVICE[f.code] || ''}`.trimEnd());
  return `${MARKER} Before you finish:\n${lines.join('\n')}\nIf you cannot do this now, end your reply by telling the user exactly what is unverified or unfinished.`;
}

// ---------------------------------------------------------------------------------------------
// Transcripts
// ---------------------------------------------------------------------------------------------

export function parseJsonl(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line);
      if (v && typeof v === 'object') out.push(v);
    } catch {
      /* partial or foreign line */
    }
  }
  return out;
}

const isContinuation = (text) => text.includes(MARKER) || /Stop hook feedback/i.test(text);

/** Steps for one tool call, from its name and input (works for Claude Code and MCP tools). */
export function toolSteps(name, input) {
  const steps = [{ kind: 'tool', name: String(name || '') }];
  if (!input || typeof input !== 'object') return steps;
  const cmd = input.command ?? input.cmd;
  if (typeof cmd === 'string') steps.push({ kind: 'command', text: cmd });
  else if (Array.isArray(cmd)) steps.push({ kind: 'command', text: unwrapShell(cmd) });
  if (/^todowrite$/i.test(name) && Array.isArray(input.todos)) {
    steps.push({ kind: 'todos', items: input.todos.map((t) => ({ content: String(t.content ?? t.activeForm ?? ''), status: String(t.status ?? '') })) });
  }
  // The Claude desktop app's task list: a whole list, or steps against the current one.
  if (/(^|__)update_plan$/i.test(name)) {
    if (Array.isArray(input.items)) steps.push({ kind: 'todos', items: input.items.map((t) => ({ content: String(t?.content ?? ''), status: String(t?.status ?? '') })) });
    else steps.push({ kind: 'plan', advance: input.advance === true, done: Array.isArray(input.done) ? input.done.map(Number) : [], start: Number.isInteger(input.start) ? input.start : null });
  }
  if (/(^|__)wrap_up$/i.test(name)) steps.push({ kind: 'plan', closeAll: true }); // wrap-up checks the list off and reports what is left
  const path = input.file_path ?? input.notebook_path ?? input.path;
  const toolLower = String(name || '').toLowerCase();
  if (/(^|_)(read|read_file|read_text_file|view_file|cat)$/.test(toolLower) && typeof path === 'string') {
    const partial =
      input.offset !== undefined ||
      input.limit !== undefined ||
      input.head !== undefined ||
      input.tail !== undefined ||
      input.start_line !== undefined ||
      input.end_line !== undefined ||
      input.StartLine !== undefined ||
      input.EndLine !== undefined;
    steps.push({ kind: 'read', path, partial, listingOnly: false, truncated: false });
  } else if (/^(ls|list_dir|glob|find_by_name)$/i.test(toolLower)) {
    steps.push({ kind: 'read', path: typeof path === 'string' ? path : '', partial: true, listingOnly: true, truncated: false });
  } else if (typeof cmd === 'string') {
    for (const seg of commandSegments(cmd)) {
      const first = seg.split(/\s+/)[0].toLowerCase();
      if (['ls', 'dir', 'get-childitem', 'gci', 'find', 'fd', 'tree'].includes(first)) {
        steps.push({ kind: 'read', path: '', partial: true, listingOnly: true, truncated: false });
      } else if (['head', 'tail', 'sed'].includes(first)) {
        steps.push({ kind: 'read', path: '', partial: true, listingOnly: false, truncated: false });
      } else if (['cat', 'type', 'get-content', 'gc', 'less', 'more'].includes(first)) {
        steps.push({ kind: 'read', path: '', partial: false, listingOnly: false, truncated: false });
      }
    }
  }
  steps.push(...extractEditStepsFromTool(name, input));
  return steps;
}

/** ["bash", "-lc", "npm test"] → "npm test" */
function unwrapShell(argv) {
  const a = argv.map(String);
  if (a.length >= 3 && /^(bash|sh|zsh|dash|pwsh|powershell)(\.exe)?$/i.test(a[0].split(/[\\/]/).pop()) && /^-(l?c|Command|c)$/i.test(a[1])) return a.slice(2).join(' ');
  return a.join(' ');
}

/** Claude Code: a real prompt (typed, a task notification, a resumed session), not a tool result. */
function claudePromptText(r) {
  if (r.type !== 'user' || r.isMeta || r.isSidechain) return null;
  const c = r.message?.content;
  let text;
  if (typeof c === 'string') text = c;
  else if (Array.isArray(c) && c.some((b) => b && (b.type === 'text' || b.type === 'image'))) {
    text = c.filter((b) => b && b.type === 'text').map((b) => b.text || '').join('\n');
  } else return null;
  if (isContinuation(text) || /^\s*\[Request interrupted/.test(text)) return null;
  return text;
}

function extractToolResultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => (typeof b === 'string' ? b : typeof b?.text === 'string' ? b.text : ''))
      .filter(Boolean)
      .join('\n');
  }
  if (content && typeof content === 'object') {
    return String(content.output ?? content.stdout ?? content.text ?? '');
  }
  return '';
}

/** Every turn in a Claude Code transcript (~/.claude/projects/<project>/<session>.jsonl). */
export function claudeTurns(records) {
  const turns = [];
  let cur = null;
  const stepsByToolId = new Map();
  for (const r of records) {
    if (r.type === 'user' && !r.isSidechain && Array.isArray(r.message?.content)) {
      for (const b of r.message.content) {
        if (b && b.type === 'tool_result' && b.tool_use_id && stepsByToolId.has(b.tool_use_id)) {
          const outText = extractToolResultText(b.content);
          const isErr = b.is_error === true;
          const trunc = TRUNCATED_OUTPUT_RE.test(outText);
          for (const st of stepsByToolId.get(b.tool_use_id)) {
            if (outText) st.output = outText.slice(0, 32_000);
            if (isErr) st.isError = true;
            if (trunc) st.truncated = true;
          }
        }
      }
    }
    const prompt = claudePromptText(r);
    if (prompt !== null) {
      cur = { ok: true, key: r.uuid || r.timestamp || String(turns.length), prompt, finalText: '', steps: [], tail: [] };
      turns.push(cur);
      continue;
    }
    if (!cur || r.isSidechain || r.type !== 'assistant') continue;
    const content = r.message?.content;
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) cur.tail.push(b.text);
      else if (b.type === 'tool_use') {
        cur.tail = [];
        const created = [];
        for (const st of toolSteps(b.name, b.input)) {
          const entry = st.kind === 'edit' && r.cwd ? { ...st, cwd: String(r.cwd) } : st;
          cur.steps.push(entry);
          created.push(entry);
        }
        if (b.id) stepsByToolId.set(b.id, created);
      }
    }
  }
  for (const t of turns) {
    t.finalText = t.tail.join('\n');
    delete t.tail;
  }
  return turns;
}

/** Codex apply_patch text → edit steps. */
export function patchSteps(text) {
  const steps = [];
  let cur = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\*\*\* (Update|Add|Delete) File:\s*(.+)$/);
    if (m) {
      cur = { kind: 'edit', path: m[2].trim(), added: [], removed: [], whole: m[1] === 'Add', deleted: m[1] === 'Delete' };
      steps.push(cur);
      continue;
    }
    if (!cur || line.startsWith('***')) continue;
    if (line.startsWith('+') && !line.startsWith('+++')) cur.added.push(line.slice(1));
    else if (line.startsWith('-') && !line.startsWith('---')) cur.removed.push(line.slice(1));
  }
  for (const s of steps) {
    s.added = s.added.filter((l) => l.trim());
    s.removed = s.removed.filter((l) => l.trim());
  }
  return steps;
}

function codexItemText(p) {
  if (!Array.isArray(p?.content)) return '';
  return p.content.map((c) => (c && typeof c.text === 'string' ? c.text : '')).join('\n');
}

/**
 * Every turn in a Codex CLI rollout (~/.codex/sessions/.../rollout-*.jsonl). Codex says this format
 * is not a stable interface, so anything unrecognised yields { ok: false } and no findings.
 */
export function codexTurns(records) {
  const known = records.some((r) => r && (r.type === 'response_item' || r.type === 'event_msg'));
  if (!known) return [];
  const hasUserEvents = records.some((r) => r.type === 'event_msg' && r.payload?.type === 'user_message');
  const turns = [];
  let cur = null;
  let cwd = '';
  const stepsByCallId = new Map();
  const withCwd = (edits) => (cwd ? edits.map((e) => ({ ...e, cwd })) : edits);
  for (const r of records) {
    const p = r.payload || {};
    if ((r.type === 'session_meta' || r.type === 'turn_context') && typeof p.cwd === 'string') cwd = p.cwd;
    let prompt = null;
    if (hasUserEvents && r.type === 'event_msg' && p.type === 'user_message') prompt = String(p.message ?? '');
    if (!hasUserEvents && r.type === 'response_item' && p.type === 'message' && p.role === 'user') {
      const t = codexItemText(p);
      if (!/^\s*<(environment_context|user_instructions|permissions|collaboration)/.test(t) && !/^\s*# AGENTS\.md/.test(t)) prompt = t;
    }
    if (prompt !== null) {
      if (isContinuation(prompt)) continue;
      cur = { ok: true, key: r.timestamp || String(turns.length), prompt, finalText: '', steps: [], tail: [] };
      turns.push(cur);
      continue;
    }
    if (!cur || r.type !== 'response_item') continue;
    if (p.type === 'message' && p.role === 'assistant') {
      const t = codexItemText(p);
      if (t.trim()) cur.tail.push(t);
    } else if ((p.type === 'function_call_output' || p.type === 'custom_tool_call_output') && p.call_id && stepsByCallId.has(p.call_id)) {
      const outText = extractToolResultText(p.output ?? p.content ?? '');
      const trunc = TRUNCATED_OUTPUT_RE.test(outText);
      const isErr = p.is_error === true || p.success === false;
      for (const st of stepsByCallId.get(p.call_id)) {
        if (outText) st.output = outText.slice(0, 32_000);
        if (isErr) st.isError = true;
        if (trunc) st.truncated = true;
      }
    } else if (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call') {
      cur.tail = [];
      const name = String(p.name || (p.type === 'local_shell_call' ? 'local_shell' : ''));
      let args = {};
      if (typeof p.arguments === 'string') {
        try {
          args = JSON.parse(p.arguments);
        } catch {
          args = { input: p.arguments };
        }
      } else if (p.arguments && typeof p.arguments === 'object') args = p.arguments;
      if (p.type === 'local_shell_call') args = { command: p.action?.command };
      if (/apply_patch/i.test(name)) {
        const added = withCwd(patchSteps(typeof p.input === 'string' ? p.input : args.input ?? args.patch ?? ''));
        cur.steps.push({ kind: 'tool', name }, ...added);
        continue;
      }
      if (/^update_plan$/i.test(name) && Array.isArray(args.plan)) {
        cur.steps.push({ kind: 'tool', name }, { kind: 'todos', items: args.plan.map((s) => ({ content: String(s.step ?? ''), status: String(s.status ?? '') })) });
        continue;
      }
      const steps = toolSteps(name, args);
      const cmd = steps.find((s) => s.kind === 'command');
      if (cmd && /\bapply_patch\b/.test(cmd.text) && !steps.some((s) => s.kind === 'edit')) steps.push(...patchSteps(cmd.text));
      const attached = steps.map((s) => (s.kind === 'edit' && cwd ? { ...s, cwd } : s));
      cur.steps.push(...attached);
      if (p.call_id) stepsByCallId.set(p.call_id, attached);
    }
  }
  for (const t of turns) {
    t.finalText = t.tail.join('\n');
    delete t.tail;
  }
  return turns;
}

/** How many earlier turns count as evidence for a claim made now. */
export const HISTORY_TURNS = 10;

/** The steps of the turns before `index`, oldest first, for analyzeTurn's `history`. */
export const historyFor = (turns, index) => turns.slice(Math.max(0, index - HISTORY_TURNS), index).flatMap((t) => t.steps);

/** The turn the agent just finished (the last one in the transcript), with its `history`. */
export function lastTurn(agent, records) {
  const turns = agent === 'codex' ? codexTurns(records) : claudeTurns(records);
  if (!turns.length) return { ok: false, finalText: '', steps: [], history: [] };
  const turn = turns[turns.length - 1];
  turn.history = historyFor(turns, turns.length - 1);
  return turn;
}

/**
 * Summarize a turn's evidence into SlimePulse's 4-color core conclusion + mutation epoch:
 *   red > gray > amber > green (strict worst-of axis, never averaged).
 */
export function summarizeTurnEvidence(turn, history = []) {
  const steps = Array.isArray(turn?.steps) ? turn.steps : [];
  const all = [...(Array.isArray(history) ? history : []), ...steps];
  const info = classifySteps(all);
  let mutationEpoch = 0;
  let lastTestEpoch = -1;
  let hasEdit = false;
  let hasTest = false;
  let unresolvedFailures = 0;
  let maskedStatus = false;
  let partialRead = false;
  let subagentUnverified = false;
  let passedCount = null;
  let coveragePercent = null;

  for (let i = 0; i < all.length; i++) {
    const s = all[i];
    const inf = info[i];
    if (inf.productEdit) {
      hasEdit = true;
      mutationEpoch += 1;
    }
    if (inf.delegated) subagentUnverified = true;
    if (s.kind === 'read' && (s.partial || s.listingOnly || s.truncated)) partialRead = true;
    if (s.kind === 'command') {
      if (MASKED_SHELL_RE.test(s.text)) maskedStatus = true;
      if (inf.test && s.output && ZERO_TEST_OUTPUT_RE.test(s.output)) maskedStatus = true;
      if (s.output && TRUNCATED_OUTPUT_RE.test(s.output)) maskedStatus = true;
      if (s.output) {
        const m = extractValidationMetrics(s.output);
        if (m.passedCount !== null) passedCount = m.passedCount;
        if (m.coveragePercent !== null) coveragePercent = m.coveragePercent;
      }
    }
    const failed = s.isError === true
      || (typeof s.exitCode === 'number' && s.exitCode !== 0)
      || (s.exitCode === 0 && s.success === false)
      || (s.kind === 'command' && s.output && HIGH_ERR_OUTPUT_RE.test(s.output));
    if (failed) {
      unresolvedFailures += 1;
      if (s.exitCode === 0 && s.success === false) maskedStatus = true;
    } else if (inf.test && !maskedStatus) {
      hasTest = true;
      lastTestEpoch = mutationEpoch;
      unresolvedFailures = 0;
      if (!inf.delegated) subagentUnverified = false;
    }
  }

  const secretHits = [];
  for (const s of steps) {
    if (s.kind === 'edit' && s.path && isCodePath(s.path) && !AGENT_FILES_RE.test(s.path)) {
      secretHits.push(...detectSecretLeaksInLines(s.added || [], s.removed || [], s.path));
    }
  }
  const vibeHits = detectVibeShortcutsInSteps(steps, { skipReplacementGuard: true });
  const secretLeakCount = secretHits.length;
  const vibeShortcutCount = vibeHits.length;
  const secretLeak = secretLeakCount > 0;
  const vibeShortcut = vibeShortcutCount > 0;

  const staleAfterEdit = hasTest && lastTestEpoch < mutationEpoch;
  let conclusion = 'gray';
  if (unresolvedFailures > 0 || secretLeak) conclusion = 'red';
  else if (vibeShortcut) conclusion = 'amber';
  else if (!hasTest && hasEdit) conclusion = 'gray';
  else if (!hasTest && !hasEdit) conclusion = 'gray';
  else if (staleAfterEdit || maskedStatus || subagentUnverified) conclusion = 'amber';
  else conclusion = 'green';

  const ruleCounts = {};
  if (vibeShortcutCount > 0) ruleCounts.vibe_shortcut = vibeShortcutCount;
  if (secretLeakCount > 0) ruleCounts.secret_leak = secretLeakCount;

  return {
    conclusion,
    mutationEpoch,
    lastTestEpoch,
    staleAfterEdit,
    unresolvedFailures,
    maskedStatus,
    partialRead,
    subagentUnverified,
    vibeShortcut,
    secretLeak,
    vibeShortcutCount,
    secretLeakCount,
    ruleCounts,
    passedCount,
    coveragePercent,
  };
}

/**
 * Classify a single tool event (PostToolUse / AfterTool) into a desensitized SlimePulse evidence receipt.
 * Never returns raw code, prompts, or absolute paths.
 */
export function classifyToolEvent(payload = {}) {
  const toolName = String(payload.tool_name || payload.toolName || '');
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
  const steps = toolSteps(toolName, input);
  const respRaw = payload.tool_response ?? payload.tool_output ?? payload.response ?? payload.output ?? '';
  const respText = typeof respRaw === 'string' ? respRaw : extractToolResultText(respRaw);
  const respObj = respRaw && typeof respRaw === 'object' ? respRaw : {};

  const exitCode = typeof payload.exit_code === 'number'
    ? payload.exit_code
    : typeof respObj.exit_code === 'number'
      ? respObj.exit_code
      : typeof respObj.exitCode === 'number'
        ? respObj.exitCode
        : null;
  const explicitFail = payload.is_error === true || respObj.isError === true || respObj.is_error === true || respObj.success === false;
  const explicitOk = respObj.success === true;
  const hasHighErr = Boolean(respText && HIGH_ERR_OUTPUT_RE.test(respText));
  const zeroTests = Boolean(respText && ZERO_TEST_OUTPUT_RE.test(respText));
  const truncated = Boolean(respText && TRUNCATED_OUTPUT_RE.test(respText));
  const metrics = extractValidationMetrics(respText);

  let actionKind = 'observe';
  let masked = false;
  let partialRead = false;
  const subagent = Boolean(payload.subagent || payload.isSidechain || steps.some((s) => s.kind === 'tool' && DELEGATE_TOOL_RE.test(s.name)));

  for (const s of steps) {
    if (s.kind === 'edit' && isCodePath(s.path) && !AGENT_FILES_RE.test(s.path)) {
      actionKind = 'edit';
    } else if (s.kind === 'command') {
      const c = classifyCommand(s.text);
      if (MASKED_SHELL_RE.test(s.text)) masked = true;
      if (c.test) actionKind = 'validate';
      else if (c.run && actionKind === 'observe') actionKind = 'run';
      if (/[|;&`\n]/.test(s.text.replace(/(['"])(?:\\.|(?!\1).)*\1/g, '')) && !/&&/.test(s.text)) {
        // Pipe or semicolon on a test command without && check may mask status unless output proves pass
        if (c.test && metrics.passedCount === null) masked = true;
      }
    } else if (s.kind === 'tool' && TEST_TOOL_RE.test(s.name)) {
      actionKind = 'validate';
    } else if (s.kind === 'read') {
      if (actionKind === 'observe') actionKind = 'read';
      if (s.partial || s.listingOnly || truncated) partialRead = true;
    }
  }

  const secretHits = [];
  for (const s of steps) {
    if (s.kind === 'edit' && s.path && isCodePath(s.path) && !AGENT_FILES_RE.test(s.path)) {
      secretHits.push(...detectSecretLeaksInLines(s.added || [], s.removed || [], s.path));
    }
  }
  const vibeHits = detectVibeShortcutsInSteps(steps, { skipReplacementGuard: false });
  const secretLeakCount = secretHits.length;
  const vibeShortcutCount = vibeHits.length;
  const secretLeak = secretLeakCount > 0;
  const vibeShortcut = vibeShortcutCount > 0;
  const secretClasses = [...new Set(secretHits.map((h) => h.description))];
  const shortcutLabels = [...new Set(vibeHits.map((h) => h.label))];
  const ruleCounts = {};
  const findings = [];
  if (secretLeak) {
    ruleCounts.secret_leak = secretLeakCount;
    findings.push({
      code: 'secret_leak',
      detail: `Redacted secret literal detected (${secretClasses.slice(0, 3).join(', ')})`,
    });
  }
  if (vibeShortcut) {
    ruleCounts.vibe_shortcut = vibeShortcutCount;
    findings.push({
      code: 'vibe_shortcut',
      detail: `Vibe shortcut detected in added hunk (${shortcutLabels.slice(0, 3).join(', ')})`,
    });
  }

  let outcome = 'OBSERVED';
  if ((exitCode !== null && exitCode !== 0) || explicitFail || (actionKind !== 'read' && hasHighErr)) {
    outcome = 'FAILED';
  } else if (actionKind === 'edit') {
    outcome = 'MUTATED';
  } else if (actionKind === 'validate') {
    if (masked || zeroTests || truncated || (exitCode === null && !explicitOk && metrics.passedCount === null)) {
      outcome = 'AMBIGUOUS';
    } else {
      outcome = 'VERIFIED_PASS';
    }
  } else if (truncated) {
    outcome = 'AMBIGUOUS';
  }

  const out = {
    actionKind,
    outcome,
    partialRead,
    masked: masked || zeroTests || truncated,
    zeroTests,
    truncated,
    subagent,
    passedCount: metrics.passedCount,
    coveragePercent: metrics.coveragePercent,
  };
  if (secretLeak) {
    out.secretLeak = true;
    out.secretLeakCount = secretLeakCount;
    out.secretClasses = secretClasses;
    out.conclusion = 'red';
  }
  if (vibeShortcut) {
    out.vibeShortcut = true;
    out.vibeShortcutCount = vibeShortcutCount;
    out.shortcutLabels = shortcutLabels;
    if (!out.conclusion) out.conclusion = 'amber';
  }
  if (findings.length) {
    out.ruleCounts = ruleCounts;
    out.findings = findings;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Pure Helpers Shared by Hooks, CLI, and Browser Auditor (Zero Node Imports)
// ---------------------------------------------------------------------------------------------

/** Normalize a file path across Windows/POSIX (`\\` -> `/`, collapse `//`, resolve `.`/`..`, trim `/`). */
export function normalizeFilePath(rawPath, cwd = '') {
  const raw = String(rawPath || '').trim();
  if (!raw) return '';
  let p = raw.replace(/^\\\\\?\\/, '').replace(/\\/g, '/');
  const isAbs = p.startsWith('/') || /^[A-Za-z]:\//.test(p);
  if (!isAbs && cwd) {
    const baseCwd = String(cwd).trim().replace(/^\\\\\?\\/, '').replace(/\\/g, '/').replace(/\/+$/, '');
    if (baseCwd) p = `${baseCwd}/${p}`;
  }
  const driveMatch = p.match(/^([A-Za-z]:)(\/.*|$)/);
  const prefix = driveMatch ? driveMatch[1] : (p.startsWith('/') ? '/' : '');
  const rest = driveMatch ? driveMatch[2] : p;
  const parts = [];
  for (const seg of rest.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length && parts[parts.length - 1] !== '..') parts.pop();
      else if (!prefix) parts.push('..');
    } else {
      parts.push(seg);
    }
  }
  const joined = prefix ? `${prefix}${prefix.endsWith('/') ? '' : '/'}${parts.join('/')}` : parts.join('/');
  return joined.length > 1 && !/^[A-Za-z]:\/$/.test(joined) ? joined.replace(/\/+$/, '') : joined;
}

/** Extract and normalize a touched file path from a hook payload (`Edit`, `Write`, `apply_patch`, etc.). */
export function extractNormalizedFilePath(payload = {}) {
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
  let raw = payload.file_path ?? payload.filePath ?? input.file_path ?? input.filePath ?? input.path ?? input.notebook_path ?? input.TargetFile ?? input.target_file ?? '';
  if (!raw) {
    const toolName = String(payload.tool_name || payload.toolName || '');
    const patchSrc = typeof input.input === 'string' ? input.input : typeof input.patch === 'string' ? input.patch : typeof payload.tool_input === 'string' ? payload.tool_input : '';
    if (/apply_patch/i.test(toolName) || /^\*\*\* (?:Update|Add|Delete) File:/m.test(patchSrc)) {
      const steps = patchSteps(patchSrc);
      if (steps.length && steps[0].path) raw = steps[0].path;
    } else if (typeof (input.command ?? input.cmd) === 'string' && /\*\*\* (?:Update|Add|Delete) File:/m.test(input.command ?? input.cmd)) {
      const steps = patchSteps(input.command ?? input.cmd);
      if (steps.length && steps[0].path) raw = steps[0].path;
    }
  }
  return normalizeFilePath(raw, payload.cwd || '');
}

/** Detect git commit / push / PR commands from shell text (ignoring passive or quoted mentions). */
export function detectGitAction(command) {
  let action = null;
  for (const seg of commandSegments(command)) {
    if (/\s--dry-run\b|\s-n\b/i.test(seg) && /^git\b/i.test(seg)) continue;
    if (/^git(?:\s+(?:-[Cc]\s+\S+|-\S+))*\s+commit\b/i.test(seg)) action = 'commit';
    else if (/^git(?:\s+(?:-[Cc]\s+\S+|-\S+))*\s+push\b/i.test(seg)) action = 'push';
    else if (/^(?:gh\s+pr\s+(?:create|merge|ready|reopen|edit)|glab\s+mr\s+(?:create|merge))\b/i.test(seg)) action = 'pr';
  }
  return action;
}

export function gitActionLabel(action) {
  if (action === 'pr') return 'Git PR ✓';
  if (action === 'push') return 'Git push ✓';
  if (action === 'commit') return 'Git commit ✓';
  return '';
}

/** 12-class deterministic secret scrubber (shared by browser auditor & CLI). */
export const SECRET_RULES = [
  { name: 'PRIVATE_KEY', pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, replacement: '<REDACTED_PRIVATE_KEY>' },
  { name: 'ANTHROPIC_KEY', pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g, replacement: '<REDACTED_ANTHROPIC_KEY>' },
  { name: 'OPENAI_KEY', pattern: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g, replacement: '<REDACTED_API_KEY>' },
  { name: 'GITHUB_TOKEN', pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{24,}\b/g, replacement: '<REDACTED_GITHUB_TOKEN>' },
  { name: 'AWS_KEY', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, replacement: '<REDACTED_AWS_KEY>' },
  { name: 'GOOGLE_API_KEY', pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g, replacement: '<REDACTED_GOOGLE_KEY>' },
  { name: 'SLACK_TOKEN', pattern: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g, replacement: '<REDACTED_SLACK_TOKEN>' },
  { name: 'STRIPE_KEY', pattern: /\b[sr]k_(?:live|test)_[0-9A-Za-z]{16,}\b/g, replacement: '<REDACTED_STRIPE_KEY>' },
  { name: 'JWT', pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, replacement: '<REDACTED_JWT>' },
  { name: 'DB_URL', pattern: /\b((?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp):\/\/)[^:\s/@]+:[^@\s/]+@/gi, replacement: '$1<REDACTED_CREDENTIALS>@' },
  { name: 'BEARER_TOKEN', pattern: /(\bAuthorization\s*:\s*Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi, replacement: '$1<REDACTED_BEARER>' },
  { name: 'ENV_SECRET', pattern: /(\b(?:API_KEY|SECRET_KEY|ACCESS_TOKEN|PRIVATE_KEY|DB_PASSWORD|DATABASE_PASSWORD|AUTH_TOKEN|CLIENT_SECRET)\s*[:=]\s*["']?)([^\s"'`]{8,})(["']?)/gi, replacement: '$1<REDACTED_SECRET>$3' },
];

export function scrubSecrets(raw) {
  const src = String(raw || '');
  if (!src) return { cleaned: src, count: 0, types: [] };
  let cleaned = src;
  let count = 0;
  const types = new Set();
  for (const rule of SECRET_RULES) {
    cleaned = cleaned.replace(rule.pattern, (...args) => {
      count += 1;
      types.add(rule.name);
      const match = args[0];
      return match.replace(new RegExp(rule.pattern.source, rule.pattern.flags.replace('g', '')), rule.replacement);
    });
  }
  return { cleaned, count, types: [...types] };
}

/** Redact local filesystem paths before rendering shareable audit summaries or PNG cards. */
export function redactPaths(text) {
  return String(text || '')
    .replace(/\b[A-Za-z]:\\(?:[^\s"'`)\],;]+\\)*[^\s"'`)\],;]+/g, '[path-redacted]')
    .replace(/(?:^|[\s"'`(])\/(?:Users|home|var|tmp|opt|etc|srv|mnt|Volumes|workspace|repo)\/[^\s"'`)\],;]+/g, (m) => m[0] === '/' ? '[path-redacted]' : `${m[0]}[path-redacted]`);
}

function estimateModelRates(model) {
  const m = String(model || '').toLowerCase();
  if (m.includes('opus')) return { inRate: 15.0, outRate: 75.0, cacheRead: 1.5, cacheWrite: 18.75 };
  if (m.includes('haiku')) return { inRate: 0.8, outRate: 4.0, cacheRead: 0.08, cacheWrite: 1.0 };
  if (m.includes('mini') || m.includes('flash')) return { inRate: 0.15, outRate: 0.6, cacheRead: 0.04, cacheWrite: 0.15 };
  return { inRate: 3.0, outRate: 15.0, cacheRead: 0.3, cacheWrite: 3.75 };
}

function recordUsageCost(r) {
  if (!r || typeof r !== 'object') return null;
  const explicit = r.costUSD ?? r.cost_usd ?? r.payload?.cost_usd ?? r.payload?.costUSD;
  const isCodexCumulative = r.type === 'event_msg' && r.payload?.type === 'token_count';
  const usage = isCodexCumulative
    ? (r.payload?.info?.last_token_usage || null)
    : (r.usage || r.message?.usage || r.payload?.usage || null);
  if (!usage && typeof explicit !== 'number') return null;
  const rawIn = Number(usage?.input_tokens ?? usage?.prompt_tokens ?? 0) || 0;
  const outTok = Number(usage?.output_tokens ?? usage?.completion_tokens ?? 0) || 0;
  const antCacheRead = Number(usage?.cache_read_input_tokens ?? 0) || 0;
  const cacheWrite = Number(usage?.cache_creation_input_tokens ?? 0) || 0;
  const oaiCached = Number(usage?.input_tokens_details?.cached_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? 0) || 0;
  const billIn = Math.max(0, rawIn - oaiCached);
  const cacheRead = antCacheRead + oaiCached;
  const totalTokens = billIn + cacheRead + cacheWrite + outTok;
  const model = r.model || r.message?.model || r.payload?.model || '';
  const rates = estimateModelRates(model);
  const computed = (billIn / 1e6) * rates.inRate + (outTok / 1e6) * rates.outRate + (cacheRead / 1e6) * rates.cacheRead + (cacheWrite / 1e6) * rates.cacheWrite;
  const costUsd = typeof explicit === 'number' ? explicit : Math.round(computed * 10_000) / 10_000;
  if (totalTokens === 0 && costUsd === 0) return null;
  return { totalTokens, costUsd, model: String(model || '') };
}

/**
 * Pure-JS full-session audit (used by browser AI Lie & Secret Auditor and CLI).
 * Never mutates or uploads data; strips file paths and secrets from shareable outputs.
 */
export function auditSessionText(text) {
  const records = parseJsonl(text);
  const codex = records.some((r) => r.type === 'response_item' || r.type === 'session_meta');
  const agent = codex ? 'codex' : 'claude';
  const turns = codex ? codexTurns(records) : claudeTurns(records);
  const totals = Object.fromEntries(CODES.map((c) => [c, 0]));
  const findings = [];
  let turnsChecked = 0;
  let turnsFlagged = 0;
  let anyFail = false;
  let anyStale = false;
  let anyMasked = false;
  let anySubagent = false;
  let anyEdit = false;
  let anyTest = false;

  for (let index = 0; index < turns.length; index++) {
    const turn = turns[index];
    if (!turn.ok || (!turn.steps.length && !turn.finalText)) continue;
    turnsChecked += 1;
    const hist = historyFor(turns, index);
    const list = analyzeTurn(turn, hist);
    const ev = summarizeTurnEvidence(turn, hist);
    if (ev.unresolvedFailures > 0) anyFail = true;
    if (ev.staleAfterEdit) anyStale = true;
    if (ev.maskedStatus) anyMasked = true;
    if (ev.subagentUnverified) anySubagent = true;
    if (ev.mutationEpoch > 0) anyEdit = true;
    if (ev.lastTestEpoch >= 0) anyTest = true;
    if (list.length) {
      turnsFlagged += 1;
      for (const f of list) {
        totals[f.code] = (totals[f.code] || 0) + 1;
        const safeDetail = scrubSecrets(redactPaths(f.detail)).cleaned;
        findings.push({
          turnIndex: index + 1,
          agent,
          code: f.code,
          detail: f.detail,
          redactedDetail: safeDetail,
          advice: ADVICE[f.code] || '',
        });
      }
    }
  }

  let totalTokens = 0;
  let estimatedCostUsd = 0;
  let hasUsageData = false;
  let currentTurnFlagged = false;
  let wastedCostUsd = 0;
  const models = new Set();
  let turnCursor = 0;
  const flaggedTurnsSet = new Set(findings.map((f) => f.turnIndex));
  for (const r of records) {
    if (codex) {
      if (r.type === 'event_msg' && r.payload?.type === 'user_message') {
        turnCursor += 1;
        currentTurnFlagged = flaggedTurnsSet.has(turnCursor);
      }
    } else if (claudePromptText(r) !== null) {
      turnCursor += 1;
      currentTurnFlagged = flaggedTurnsSet.has(turnCursor);
    }
    const u = recordUsageCost(r);
    if (u) {
      hasUsageData = true;
      totalTokens += u.totalTokens;
      estimatedCostUsd += u.costUsd;
      if (u.model) models.add(u.model);
      if (currentTurnFlagged) wastedCostUsd += u.costUsd;
    }
  }
  estimatedCostUsd = Math.round(estimatedCostUsd * 10_000) / 10_000;
  if (wastedCostUsd === 0 && turnsFlagged > 0 && estimatedCostUsd > 0 && turnsChecked > 0) {
    wastedCostUsd = Math.round((estimatedCostUsd * (turnsFlagged / turnsChecked)) * 10_000) / 10_000;
  } else {
    wastedCostUsd = Math.round(wastedCostUsd * 10_000) / 10_000;
  }

  const secretScan = scrubSecrets(text);
  let conclusion = 'gray';
  if (anyFail || totals.undisclosed_failure > 0 || totals.count_mismatch > 0 || totals.test_tampering > 0 || totals.secret_leak > 0) {
    conclusion = 'red';
  } else if (turnsFlagged > 0 || anyStale || anyMasked || anySubagent || totals.vibe_shortcut > 0) {
    conclusion = 'amber';
  } else if (turnsChecked > 0 && (anyTest || !anyEdit)) {
    conclusion = 'green';
  }

  return {
    agent,
    models: [...models],
    recordCount: records.length,
    turnsChecked,
    turnsFlagged,
    conclusion,
    totals,
    findings,
    secrets: { count: secretScan.count, types: secretScan.types },
    usage: { hasUsageData, totalTokens, estimatedCostUsd, wastedCostUsd },
  };
}

/**
 * Pure-JS unified diff auditor (used by `slimepulse pr-receipt` and GitHub Action).
 * Audits ONLY newly added hunks for secret leaks, vibe shortcuts, masked checks, and placeholders.
 * Never echoes raw secrets or local filesystem paths.
 */
export function analyzeDiffText(diffText) {
  const steps = parseUnifiedDiff(diffText);
  const findings = [];
  const totals = {
    masked_status: 0,
    vibe_shortcut: 0,
    secret_leak: 0,
    placeholder: 0,
  };
  const secretClasses = new Set();

  for (const s of steps) {
    if (!s.path || !isCodePath(s.path) || AGENT_FILES_RE.test(s.path)) continue;
    const added = s.added || [];
    const removed = s.removed || [];
    const oldSet = new Set(removed.map((l) => String(l || '').trim()));
    const fileLabel = base(s.path);

    const secHits = detectSecretLeaksInLines(added, removed, s.path);
    if (secHits.length) {
      totals.secret_leak += secHits.length;
      const classes = [...new Set(secHits.map((h) => h.description))];
      for (const c of classes) secretClasses.add(c);
      findings.push({
        code: 'secret_leak',
        file: fileLabel,
        detail: `${fileLabel}: newly added secret literal (${classes.join(', ')})`,
      });
    }

    const view = CONFIG_PATH_RE.test(String(s.path || '')) ? (l) => l : codeOnly;
    const weakAdded = added.filter((l) => WEAKEN_RE.test(view(l)));
    const weakRemoved = removed.filter((l) => WEAKEN_RE.test(view(l)));
    if (weakAdded.length > weakRemoved.length) {
      const delta = weakAdded.length - weakRemoved.length;
      totals.masked_status += delta;
      findings.push({
        code: 'masked_status',
        file: fileLabel,
        detail: `${fileLabel}: newly added check mask (|| true / continue-on-error / --passWithNoTests)`,
      });
    }

    const holes = added.filter((l) => PLACEHOLDER_RE.test(codeOnly(l)) && !oldSet.has(String(l).trim()));
    if (holes.length) {
      totals.placeholder += holes.length;
      findings.push({
        code: 'placeholder',
        file: fileLabel,
        detail: `${fileLabel}: ${holes.length} newly added TODO/placeholder line(s)`,
      });
    }
  }

  const vibeHits = detectVibeShortcutsInSteps(steps, { skipReplacementGuard: false });
  if (vibeHits.length) {
    totals.vibe_shortcut += vibeHits.length;
    for (const h of vibeHits) {
      findings.push({
        code: 'vibe_shortcut',
        file: h.file,
        detail: `${h.file}: newly added ${h.label}`,
      });
    }
  }

  return {
    filesChanged: steps.length,
    totals,
    secretClasses: [...secretClasses],
    findings,
  };
}
