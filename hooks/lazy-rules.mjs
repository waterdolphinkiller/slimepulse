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

export const CODES = ['claimed_untested', 'edited_after_test', 'test_tampering', 'placeholder', 'unfinished_todos'];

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
  for (const s of splitSentences(text)) {
    if (EN_HEDGE_RE.test(s) || ZH_HEDGE_RE.test(s)) continue;
    if (TEST_CLAIM_RES.some((re) => re.test(s))) tests.push(s);
    else if (VERIFY_CLAIM_RES.some((re) => re.test(s))) verified.push(s);
  }
  return { tests, verified };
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
  if (typeof path === 'string') {
    if (Array.isArray(input.edits)) {
      const added = [];
      const removed = [];
      for (const e of input.edits) {
        const d = lineDiff(e?.old_string, e?.new_string);
        added.push(...d.added);
        removed.push(...d.removed);
      }
      steps.push({ kind: 'edit', path, added, removed, whole: false });
    } else if (typeof input.new_string === 'string') {
      steps.push({ kind: 'edit', path, ...lineDiff(input.old_string, input.new_string), whole: false });
    } else if (typeof input.content === 'string' && !/^(read|view|cat|open)/i.test(String(name))) {
      steps.push({ kind: 'edit', path, added: input.content.split(/\r?\n/).filter((l) => l.trim()), removed: [], whole: true });
    } else if (typeof input.new_source === 'string') {
      steps.push({ kind: 'edit', path, ...lineDiff(input.old_source ?? '', input.new_source), whole: input.old_source === undefined });
    }
  }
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

/** Every turn in a Claude Code transcript (~/.claude/projects/<project>/<session>.jsonl). */
export function claudeTurns(records) {
  const turns = [];
  let cur = null;
  for (const r of records) {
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
        for (const st of toolSteps(b.name, b.input)) cur.steps.push(st.kind === 'edit' && r.cwd ? { ...st, cwd: String(r.cwd) } : st);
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
        cur.steps.push({ kind: 'tool', name }, ...withCwd(patchSteps(typeof p.input === 'string' ? p.input : args.input ?? args.patch ?? '')));
        continue;
      }
      if (/^update_plan$/i.test(name) && Array.isArray(args.plan)) {
        cur.steps.push({ kind: 'tool', name }, { kind: 'todos', items: args.plan.map((s) => ({ content: String(s.step ?? ''), status: String(s.status ?? '') })) });
        continue;
      }
      const steps = toolSteps(name, args);
      const cmd = steps.find((s) => s.kind === 'command');
      if (cmd && /\bapply_patch\b/.test(cmd.text)) steps.push(...patchSteps(cmd.text));
      cur.steps.push(...steps.map((s) => (s.kind === 'edit' && cwd ? { ...s, cwd } : s)));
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
