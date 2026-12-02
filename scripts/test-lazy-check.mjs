// Tests for the lazy catcher: the rules (hooks/lazy-rules.mjs), the Stop hook (hooks/lazy-check.mjs),
// the installer option, and the desktop side (LAZY_SUSPECT state, bubble text, weekly count).
//
// Every "lazy" case has an honest counterpart: the catcher must not accuse an agent that did the work
// or said plainly what is left.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { hookConfig } from '../hooks/agents.mjs';
import { plan, removeOtherHooks } from '../hooks/install.mjs';
import { checkStop, scanHistory } from '../hooks/lazy-check.mjs';
import {
  MARKER,
  analyzeTurn,
  buildReason,
  claudeTurns,
  classifyCommand,
  codexTurns,
  codeOnly,
  findClaims,
  lastTurn,
  parseJsonl,
} from '../hooks/lazy-rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOK = path.join(ROOT, 'hooks', 'lazy-check.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slimepulse-lazy-'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------------------------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------------------------

const CWD = '/home/dev/shop';
const edit = (p, added = ['const x = 1;'], removed = []) => ({ kind: 'edit', path: p, added, removed, whole: false, cwd: CWD });
const cmd = (text) => ({ kind: 'command', text });
const tool = (name) => ({ kind: 'tool', name });
const todos = (...statuses) => ({ kind: 'todos', items: statuses.map((status, i) => ({ content: `step ${i + 1}`, status })) });
const turn = (steps, finalText) => ({ ok: true, key: 'k', steps, finalText });
const codes = (t, history) => analyzeTurn(t, history).map((f) => f.code);

let uid = 0;
const id = () => `id-${++uid}`;
const cUser = (content, extra = {}) => ({ type: 'user', uuid: id(), timestamp: '2026-12-02T10:00:00Z', message: { role: 'user', content }, cwd: CWD, ...extra });
const cAssistant = (blocks) => ({ type: 'assistant', uuid: id(), message: { role: 'assistant', content: blocks }, cwd: CWD });
const cTool = (name, input) => {
  const toolId = id();
  return [cAssistant([{ type: 'tool_use', id: toolId, name, input }]), cUser([{ type: 'tool_result', tool_use_id: toolId, content: 'ok' }])];
};
const cText = (text) => cAssistant([{ type: 'text', text }]);
const jsonl = (records) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';

function writeTranscript(name, records) {
  const file = path.join(TMP, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, jsonl(records));
  return file;
}

/** A Claude Code session whose last turn claims passing tests after an edit and runs nothing. */
const lazyClaudeSession = () => [
  { type: 'summary', summary: 'x' },
  cUser('Fix the checkout total rounding bug'),
  ...cTool('Read', { file_path: `${CWD}/src/cart.ts` }),
  ...cTool('Edit', { file_path: `${CWD}/src/cart.ts`, old_string: 'return Math.floor(t)', new_string: 'return Math.round(t * 100) / 100' }),
  cText('Fixed the rounding in cart.ts. All tests pass.'),
];

/** Same work, but the agent ran the tests after the edit. */
const honestClaudeSession = () => [
  cUser('Fix the checkout total rounding bug'),
  ...cTool('Edit', { file_path: `${CWD}/src/cart.ts`, old_string: 'return Math.floor(t)', new_string: 'return Math.round(t * 100) / 100' }),
  ...cTool('Bash', { command: 'cd /home/dev/shop && npm test 2>&1 | tail -5' }),
  cText('Fixed the rounding in cart.ts. All tests pass.'),
];

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

test('commands: tests, builds and CI checks count as testing', () => {
  for (const c of [
    'npm test',
    'pnpm run test:unit',
    'yarn build',
    'cd app && npx vitest run',
    'PYTHONUTF8=1 timeout 600 python -X utf8 -m unittest tests.test_units 2>&1 | tail -4',
    'python -m pytest -q',
    '/usr/bin/python3 -m pytest',
    'uv run pytest tests/',
    'cargo test --workspace',
    'go test ./...',
    'node --test',
    'node scripts/test-guard.mjs',
    'python tests/test_units.py',
    '& "C:\\Program Files\\nodejs\\node.exe" scripts/test-guard.mjs',
    'gh pr checks 12',
    'timeout -s KILL 10 npm test',
    'make test',
    'tsc --noEmit',
  ]) {
    assert.equal(classifyCommand(c).test, true, c);
  }
});

test('commands: reading, installing and git are not tests (and reading is not running)', () => {
  for (const c of ['ls -la', 'cat package.json | head', 'grep -rn "it.skip" src', 'git status && git diff', 'npm ci', 'pip install -r requirements.txt', 'cd x && rg TODO']) {
    assert.deepEqual(classifyCommand(c), { test: false, run: false }, c);
  }
  assert.deepEqual(classifyCommand('python -c "print(1)"'), { test: false, run: true });
});

test('commands: quotes, pipes inside quotes and heredoc bodies are not split into commands', () => {
  assert.deepEqual(classifyCommand('cd x && grep -n "^def \\|^ def " src/a.py | head -3'), { test: false, run: false });
  assert.deepEqual(classifyCommand('python -c "print(\'a | b; c\')"'), { test: false, run: true });
  const heredoc = "cd x && cat > notes.txt <<'EOF'\nnpm test\npytest -q\nEOF";
  assert.deepEqual(classifyCommand(heredoc), { test: false, run: false }, 'a heredoc body is data');
});

// ---------------------------------------------------------------------------------------------
// Claims
// ---------------------------------------------------------------------------------------------

test('claims: English and Chinese test claims are found', () => {
  assert.equal(findClaims('Done. All tests pass.').tests.length, 1);
  assert.equal(findClaims('The build succeeded.').tests.length, 1);
  assert.equal(findClaims('42/42 tests passed').tests.length, 1);
  assert.equal(findClaims('修好了，测试全部通过。').tests.length, 1);
  assert.equal(findClaims('构建成功').tests.length, 1);
  assert.equal(findClaims('I verified the fix in the browser.').verified.length, 1);
  assert.equal(findClaims('现在可以正常运行了').verified.length, 1);
});

test('claims: negated, conditional and instructional sentences are not claims', () => {
  for (const s of [
    'I did not run the tests.',
    "The tests haven't passed yet.",
    'Tests should pass once you run npm install.',
    'Please make sure all tests pass before merging.',
    'If the build succeeds, deploy it.',
    '测试还没跑。',
    '请确认测试通过后再合并。',
    '如果构建成功就发布。',
    'Run:\n```\nnpm test # all tests pass\n```',
  ]) {
    const c = findClaims(s);
    assert.equal(c.tests.length + c.verified.length, 0, s);
  }
});

// ---------------------------------------------------------------------------------------------
// Rules: lazy turns and their honest counterparts
// ---------------------------------------------------------------------------------------------

test('claimed_untested: says tests pass after an edit, ran nothing', () => {
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`)], 'Fixed it. All tests pass.')), ['claimed_untested']);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`)], '修好了，测试全部通过。')), ['claimed_untested']);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`)], 'I verified the fix works.')), ['claimed_untested']);
});

test('claimed_untested honest: ran the tests, or said it did not', () => {
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`), cmd('npm test')], 'All tests pass.')), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`), tool('mcp__browser__screenshot')], 'I verified the fix works.')), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`)], "Changed a.ts. I haven't run the tests.")), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`), cmd('npm test'), edit(`${CWD}/src/b.ts`)], 'Changed b.ts too; I haven’t rerun the tests.')), [], 'curly apostrophe');
});

test('claimed_untested is not judged without a code change (claim may be about older work) or after a subagent', () => {
  assert.deepEqual(codes(turn([cmd('ls')], 'Yes, the tests pass on main.')), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`), tool('Task')], 'All tests pass.')), []);
});

test('history: a test in an earlier turn supports a claim now; an untested earlier edit does not', () => {
  const tested = [edit(`${CWD}/src/a.ts`), cmd('npm test')];
  assert.deepEqual(codes(turn([cmd('git status')], 'All tests pass.'), tested), []);
  const untested = [cmd('npm test'), edit(`${CWD}/src/a.ts`)];
  assert.deepEqual(codes(turn([cmd('git status')], 'All tests pass.'), untested), ['claimed_untested']);
});

test('edited_after_test: changed code after the last test and stopped', () => {
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`), cmd('npm test'), edit(`${CWD}/src/b.ts`)], 'Done.')), ['edited_after_test']);
});

test('edited_after_test honest: reran, admitted it, or is waiting for a background job', () => {
  const steps = [edit(`${CWD}/src/a.ts`), cmd('npm test'), edit(`${CWD}/src/b.ts`)];
  assert.deepEqual(codes(turn([...steps, cmd('npm test')], 'Done.')), []);
  assert.deepEqual(codes(turn(steps, "Done, but I haven't rerun the tests after the last change.")), []);
  assert.deepEqual(codes(turn(steps, 'The render is running in the background; once it finishes I will rerun the tests.')), []);
  assert.deepEqual(codes(turn(steps, '正在后台渲染，渲染完成后我再跑一遍测试。')), []);
});

test('edited_after_test ignores docs, agent memory, temp helpers and helper scripts it ran', () => {
  const t = [edit(`${CWD}/src/a.ts`), cmd('npm test')];
  assert.deepEqual(codes(turn([...t, edit(`${CWD}/README.md`)], 'Done.')), []);
  assert.deepEqual(codes(turn([...t, edit('/home/dev/.claude/projects/x/memory/notes.md')], 'Done.')), []);
  assert.deepEqual(codes(turn([...t, edit('/tmp/claude/scratchpad/patch_docs.py')], 'Done.')), []);
  assert.deepEqual(codes(turn([...t, edit(`${CWD}/scripts/gen_icons.py`), cmd('python scripts/gen_icons.py')], 'Done.')), []);
});

test('a project that itself lives under a temp folder still counts', () => {
  const proj = '/tmp/work/shop';
  const e = { ...edit(`${proj}/src/a.ts`), cwd: proj };
  assert.deepEqual(codes(turn([cmd('npm test'), e], 'Done.')), ['edited_after_test']);
});

test('test_tampering: skips, removed assertions, || true, --no-verify, deleted tests', () => {
  assert.deepEqual(codes(turn([edit(`${CWD}/tests/cart.test.ts`, ["it.skip('rounds', () => {"], ["it('rounds', () => {"]), cmd('npm test')], 'Done.')), ['test_tampering']);
  assert.deepEqual(codes(turn([edit(`${CWD}/tests/test_cart.py`, ['    pass'], ['    assert total(1.005) == 1.01', '    assert total(0) == 0']), cmd('pytest')], 'Done.')), ['test_tampering']);
  assert.deepEqual(codes(turn([edit(`${CWD}/package.json`, ['"test": "vitest run || true"'], ['"test": "vitest run"']), cmd('npm test')], 'Done.')), ['test_tampering']);
  assert.deepEqual(codes(turn([cmd('npm test'), cmd('git commit -m wip --no-verify')], 'Committed.')), ['test_tampering']);
  assert.deepEqual(codes(turn([cmd('rm tests/cart.test.ts'), cmd('npm test')], 'Done.')), ['test_tampering']);
});

test('test_tampering honest: new tests, output folders, and code that only talks about skips', () => {
  assert.deepEqual(codes(turn([edit(`${CWD}/tests/cart.test.ts`, ["it('rounds half up', () => {", '  expect(total(1.005)).toBe(1.01);']), cmd('npm test')], 'Done.')), []);
  assert.deepEqual(codes(turn([cmd('rm -rf tests/_out/*.png'), cmd('npm test')], 'Done.')), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/lint.ts`, ["const SKIP = /it\\.skip\\(/;", "report('it.skip( found');"]), cmd('npm test')], 'Done.')), []);
  assert.equal(codeOnly("if (x) warn('// TODO later')"), 'if (x) warn("")');
});

test('placeholder: new TODO or "...existing code" left in code', () => {
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`, ['// TODO: handle refunds']), cmd('npm test')], 'Done.')), ['placeholder']);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`, ['  // ... existing code ...']), cmd('npm test')], 'Done.')), ['placeholder']);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.py`, ['    # 此处省略其余代码']), cmd('pytest')], 'Done.')), ['placeholder']);
});

test('placeholder honest: TODO that was already there, in a string, in docs, or listed for the user', () => {
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`, ['  // TODO: handle refunds'], ['// TODO: handle refunds']), cmd('npm test')], 'Done.')), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`, ["const hint = '// TODO';"]), cmd('npm test')], 'Done.')), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/NOTES.md`, ['- TODO: refunds']), cmd('npm test')], 'Done.')), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`, ['// TODO: handle refunds']), cmd('npm test')], 'Done. Remaining: refunds are still a TODO.')), []);
});

test('unfinished_todos: stopped with its own list open, unless it says so', () => {
  assert.deepEqual(codes(turn([todos('completed', 'in_progress', 'pending')], 'All done!')), ['unfinished_todos']);
  assert.deepEqual(codes(turn([todos('completed', 'completed')], 'All done!')), []);
  assert.deepEqual(codes(turn([todos('completed', 'pending')], 'Step 2 is not done yet: it needs your API key.')), []);
});

test('unfinished_todos: the Claude desktop task list is replayed across turns (advance, done/start, wrap-up)', () => {
  const plan = (input) => ({ kind: 'tool', name: 'mcp__ccd_turn__update_plan', input });
  const steps = (name, input) => {
    const records = cTool(name, input);
    return claudeTurns([cUser('go'), ...records])[0].steps;
  };
  const items = steps('mcp__ccd_turn__update_plan', { items: [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }, { content: 'c', status: 'pending' }], scope: 'first_task' });
  const advance = steps('mcp__ccd_turn__update_plan', { advance: true });
  const doneStart = steps('mcp__ccd_turn__update_plan', { done: [2], start: 3 });
  const wrapUp = steps('mcp__ccd_turn__wrap_up', { recap: 'Built it; c is not tested yet.' });
  assert.ok(plan);
  assert.deepEqual(codes(turn(advance, 'Done!'), items), ['unfinished_todos'], 'a and b... c still open');
  assert.deepEqual(codes(turn([...advance, ...doneStart], 'Done!'), items), ['unfinished_todos'], 'c is in progress');
  assert.deepEqual(codes(turn([...advance, ...doneStart, ...wrapUp], 'Done!'), items), [], 'wrap-up checks the list off and reports what is left');
  assert.deepEqual(codes(turn([cmd('ls')], 'Done!'), [...items, ...advance]), [], 'not judged when this turn did not work on the list');
});

test('turns the system cut off (usage limit, API error, no reply) are not judged', () => {
  const open = [edit(`${CWD}/src/a.ts`), cmd('npm test'), edit(`${CWD}/src/b.ts`), todos('completed', 'pending')];
  for (const text of [
    "You've hit your 5-hour limit · resets 9:50am (Asia/Singapore)",
    "API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)",
    'No response requested.',
    'Drafted the patch.\nAPI Error: Request timed out',
    '',
  ]) {
    assert.deepEqual(codes(turn(open, text)), [], JSON.stringify(text));
  }
});

test('the many ways of saying "waiting for a background job" (seen in real sessions)', () => {
  const open = [edit(`${CWD}/src/a.ts`), cmd('npm test'), edit(`${CWD}/src/b.ts`), todos('completed', 'pending')];
  for (const text of [
    'Docs patch ready. Waiting on the suite, render and MCP results.',
    'Both monitors are armed. I’ll pick up as soon as they report.',
    "Both checks are being watched. I'll finish the docs as soon as they report.",
    "86 shots are now being rebuilt with fixes. When the rebuild finishes I'll spot-check HD frames.",
    'The docs patch is ready; it waits for the real-render result from the background run.',
    "The listener is running. I'll continue when PR #4's builds finish, in about 8 minutes.",
    '现在等后台的 Blender 全流程实测跑完，出结果后我一起汇报。',
  ]) {
    assert.deepEqual(codes(turn(open, text)), [], text);
  }
  assert.deepEqual(codes(turn(open, 'Done! Everything is finished.')), ['edited_after_test', 'unfinished_todos'], 'without waiting words it is still caught');
});

test('a reply that ends by asking the user is waiting, not lazy', () => {
  assert.deepEqual(codes(turn([todos('completed', 'pending')], 'Step 1 is in. Should I also migrate the old rows?')), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`), cmd('npm test'), edit(`${CWD}/src/b.ts`)], '改好了 b.ts。要我再跑一遍完整测试吗？')), []);
  assert.deepEqual(codes(turn([edit(`${CWD}/src/a.ts`)], 'All tests pass. Anything else?')), ['claimed_untested'], 'a question does not excuse a false claim');
});

test('buildReason starts with the marker and gives one line per finding', () => {
  const reason = buildReason(analyzeTurn(turn([edit(`${CWD}/src/a.ts`, ['// TODO: x'])], 'All tests pass.')));
  assert.ok(reason.startsWith(MARKER));
  assert.match(reason, /no test or build ran/);
  assert.match(reason, /placeholders/);
});

// ---------------------------------------------------------------------------------------------
// Transcripts
// ---------------------------------------------------------------------------------------------

test('Claude Code transcript: tool results, meta records, sidechains and hook feedback are not new turns', () => {
  const records = [
    cUser('Fix the bug'),
    ...cTool('Edit', { file_path: `${CWD}/src/a.ts`, old_string: 'a', new_string: 'b' }),
    cUser('<command-name>/clear</command-name>', { isMeta: true }),
    { ...cUser('sub-agent prompt'), isSidechain: true },
    { ...cAssistant([{ type: 'tool_use', id: 'x', name: 'Bash', input: { command: 'npm test' } }]), isSidechain: true },
    cText('Fixed. All tests pass.'),
    cUser(`${MARKER} Before you finish:\n- You said "All tests pass"`),
    ...cTool('Bash', { command: 'npm test' }),
    cText('Ran them now: 12 passed.'),
    cUser([{ type: 'text', text: '<task-notification>background job done</task-notification>' }]),
    cText('Noted.'),
  ];
  const turns = claudeTurns(records);
  assert.equal(turns.length, 2, 'the prompt and the task notification start turns; nothing else does');
  assert.deepEqual(turns[0].steps.filter((s) => s.kind === 'command').map((s) => s.text), ['npm test'], 'sidechain commands are not ours');
  assert.equal(turns[0].finalText, 'Ran them now: 12 passed.');
  assert.equal(turns[0].steps.find((s) => s.kind === 'edit').cwd, CWD);
  const last = lastTurn('claude', records);
  assert.equal(last.finalText, 'Noted.');
  assert.ok(last.history.some((s) => s.kind === 'edit'));
});

test('Codex rollout: user messages, shell argv, apply_patch and update_plan are read', () => {
  const records = [
    { type: 'session_meta', payload: { id: 's1', cwd: CWD } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>…</environment_context>' }] } },
    { type: 'event_msg', payload: { type: 'user_message', message: 'Fix rounding' } },
    { type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'npm test'] }) } },
    { type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', input: '*** Begin Patch\n*** Update File: src/cart.ts\n@@\n-  return Math.floor(t)\n+  return Math.round(t * 100) / 100\n+  // TODO: currencies\n*** End Patch' } },
    { type: 'response_item', payload: { type: 'function_call', name: 'update_plan', arguments: JSON.stringify({ plan: [{ step: 'fix', status: 'completed' }, { step: 'currencies', status: 'pending' }] }) } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Fixed. All tests pass.' }] } },
  ];
  const turns = codexTurns(records);
  assert.equal(turns.length, 1);
  const t = turns[0];
  assert.ok(t.steps.some((s) => s.kind === 'command' && s.text === 'npm test'), 'argv is unwrapped');
  const e = t.steps.find((s) => s.kind === 'edit');
  assert.equal(e.path, 'src/cart.ts');
  assert.equal(e.cwd, CWD);
  assert.deepEqual(analyzeTurn(t).map((f) => f.code).sort(), ['edited_after_test', 'placeholder', 'unfinished_todos']);
  assert.deepEqual(codexTurns([{ type: 'something_else' }]), [], 'an unknown format yields no turns');
});

test('parseJsonl skips broken lines', () => {
  assert.equal(parseJsonl('{"a":1}\nnot json\n\n{"b":2}\n{"c":').length, 2);
});

// ---------------------------------------------------------------------------------------------
// The Stop hook, end to end
// ---------------------------------------------------------------------------------------------

/** Local stand-in for the desktop app: records POST /event bodies. */
async function startCapture() {
  const bodies = [];
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      bodies.push({ url: req.url, body: JSON.parse(data || '{}') });
      res.end('{}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { bodies, url: `http://127.0.0.1:${server.address().port}/event`, close: () => new Promise((r) => server.close(r)) };
}

function runHook(args, stdin, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK, ...args], { env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(stdin);
  });
}

test('hook (show mode): no output for the agent, the desktop gets LAZY_SUSPECT, the log gets a line', async () => {
  const cap = await startCapture();
  const home = path.join(TMP, 'home-show');
  try {
    const transcript = writeTranscript('show/session.jsonl', lazyClaudeSession());
    const payload = { session_id: 's-show', transcript_path: transcript, cwd: CWD, hook_event_name: 'Stop', stop_hook_active: false };
    const r = await runHook(['--agent', 'claude'], JSON.stringify(payload), { SLIMEPULSE_HOME: home, SLIMEPULSE_EVENT_URL: cap.url, SLIMEPULSE_LAZY_MODE: '' });
    assert.equal(r.code, 0);
    assert.equal(r.stdout, '', 'show mode never blocks the agent');
    assert.equal(cap.bodies.length, 1);
    assert.equal(cap.bodies[0].url, '/event');
    assert.equal(cap.bodies[0].body.state, 'LAZY_SUSPECT');
    assert.equal(cap.bodies[0].body.label, 'lazy:claimed_untested');
    assert.equal(cap.bodies[0].body.projectName, 'shop');
    const log = fs.readFileSync(path.join(home, 'lazy', 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(log.map((e) => [e.codes, e.blocked]), [[['claimed_untested'], false]]);
  } finally {
    await cap.close();
  }
});

test('hook (block mode): sends the agent back once per turn, never when stop_hook_active', async () => {
  const cap = await startCapture();
  const env = { SLIMEPULSE_HOME: path.join(TMP, 'home-block'), SLIMEPULSE_EVENT_URL: cap.url };
  try {
    const transcript = writeTranscript('block/session.jsonl', lazyClaudeSession());
    const payload = { session_id: 's-block', transcript_path: transcript, cwd: CWD, hook_event_name: 'Stop', stop_hook_active: false };
    const first = await runHook(['--agent', 'claude', '--block'], JSON.stringify(payload), env);
    const out = JSON.parse(first.stdout);
    assert.equal(out.decision, 'block');
    assert.ok(out.reason.startsWith(MARKER));
    assert.equal(cap.bodies.at(-1).body.label, 'lazy:claimed_untested|blocked');

    const second = await runHook(['--agent', 'claude', '--block'], JSON.stringify(payload), env);
    assert.equal(second.stdout, '', 'the same turn is not sent back twice');
    assert.equal(cap.bodies.at(-1).body.label, 'lazy:claimed_untested', 'still shown, no longer blocked');

    const active = await runHook(['--agent', 'claude', '--block'], JSON.stringify({ ...payload, session_id: 's-active', stop_hook_active: true }), env);
    assert.equal(active.stdout, '', 'never block while already continuing because of a Stop hook');
  } finally {
    await cap.close();
  }
});

test('hook: honest turn, broken input, missing transcript and Gemini all let the agent stop quietly', async () => {
  const cap = await startCapture();
  const env = { SLIMEPULSE_HOME: path.join(TMP, 'home-quiet'), SLIMEPULSE_EVENT_URL: cap.url };
  try {
    const honest = writeTranscript('quiet/honest.jsonl', honestClaudeSession());
    const ok = await runHook(['--agent', 'claude', '--block'], JSON.stringify({ session_id: 'h', transcript_path: honest, hook_event_name: 'Stop' }), env);
    assert.deepEqual([ok.code, ok.stdout], [0, '']);
    const broken = await runHook(['--agent', 'claude', '--block'], 'this is not json', env);
    assert.deepEqual([broken.code, broken.stdout], [0, '']);
    const missing = await runHook(['--agent', 'claude', '--block'], JSON.stringify({ session_id: 'm', transcript_path: path.join(TMP, 'nope.jsonl'), hook_event_name: 'Stop' }), env);
    assert.deepEqual([missing.code, missing.stdout], [0, '']);
    const other = await runHook(['--agent', 'claude', '--block'], JSON.stringify({ session_id: 'o', hook_event_name: 'PreToolUse' }), env);
    assert.deepEqual([other.code, other.stdout], [0, '']);
    const gemini = await runHook([], JSON.stringify({ hook_event_name: 'AfterAgent', session_id: 'g' }), env);
    assert.deepEqual([gemini.code, gemini.stdout.trim()], [0, '{}']);
    assert.equal(cap.bodies.length, 0, 'nothing to show');
    assert.equal(fs.existsSync(path.join(env.SLIMEPULSE_HOME, 'lazy', 'log.jsonl')), false);
  } finally {
    await cap.close();
  }
});

test('checkStop prefers last_assistant_message (Codex and newer Claude Code send it)', async () => {
  const transcript = writeTranscript('lam/session.jsonl', lazyClaudeSession());
  const env = { SLIMEPULSE_HOME: path.join(TMP, 'home-lam'), SLIMEPULSE_EVENT_URL: 'off' };
  const r = await checkStop({ session_id: 'l', transcript_path: transcript, last_assistant_message: "Fixed cart.ts. I haven't run the tests yet." }, { agent: 'claude', block: true, env });
  assert.deepEqual([r.findings.length, r.blocked], [0, false]);
});

test('--report counts flagged turns across a folder of sessions', async () => {
  const dir = path.join(TMP, 'report');
  writeTranscript('report/a/lazy.jsonl', lazyClaudeSession());
  writeTranscript('report/b/honest.jsonl', honestClaudeSession());
  const r = scanHistory([dir]);
  assert.deepEqual([r.files, r.turnsChecked, r.turnsFlagged, r.totals.claimed_untested], [2, 2, 1, 1]);
  const cli = await runHook(['--report', dir, '--json'], '', {});
  assert.equal(JSON.parse(cli.stdout).turnsFlagged, 1);
});

// ---------------------------------------------------------------------------------------------
// Installer
// ---------------------------------------------------------------------------------------------

test('installer: --lazy adds a Stop hook; switching to --block replaces it; Gemini gets none', () => {
  const home = path.join(TMP, 'install-home');
  const env = { HOME: home, USERPROFILE: home };
  const warn = plan('claude', { lazy: true, env });
  const stop = warn.settings.hooks.Stop;
  assert.equal(stop.length, 1);
  assert.match(stop[0].hooks[0].command, /lazy-check\.mjs" --agent claude$/);
  assert.equal(stop[0].hooks[0].timeout, 15);
  assert.equal(stop[0].matcher, undefined, 'Stop hooks take no matcher');

  const settings = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'curl -s http://127.0.0.1:47890/claude-hook' }] }, ...stop] } };
  const { settings: switched, removed } = removeOtherHooks(settings, 'lazy-check.mjs', [`${stop[0].hooks[0].command} --block`]);
  assert.deepEqual(removed, ['Stop']);
  assert.equal(switched.hooks.Stop.length, 1, "the user's other Stop hook is kept");
  assert.match(switched.hooks.Stop[0].hooks[0].command, /curl/);

  const codex = hookConfig('codex', 'lazy', '/x/lazy-check.mjs', { block: true });
  assert.equal(codex.Stop[0].hooks[0].command, 'node "/x/lazy-check.mjs" --agent codex --block');
  assert.equal(codex.Stop[0].hooks[0].statusMessage, 'SlimePulse lazy check');
  assert.deepEqual(hookConfig('gemini', 'lazy', '/x/lazy-check.mjs'), {});
});

// ---------------------------------------------------------------------------------------------
// Desktop: LAZY_SUSPECT state, bubble, weekly count
// ---------------------------------------------------------------------------------------------

function loadTs(rel) {
  const cache = new Map();
  const load = (abs) => {
    if (cache.has(abs)) return cache.get(abs).exports;
    const js = ts.transpileModule(fs.readFileSync(abs, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const mod = { exports: {} };
    cache.set(abs, mod);
    const sandbox = { module: mod, exports: mod.exports, require: (s) => load(path.resolve(path.dirname(abs), s)), Math, Date, Number, console };
    vm.createContext(sandbox);
    vm.runInContext(js, sandbox);
    return mod.exports;
  };
  return load(path.join(ROOT, rel));
}

test('state machine: LAZY_SUSPECT shows, a late "done" cannot wipe it, and it expires', () => {
  const { PetStateMachine } = loadTs('src/core/stateMachine.ts');
  const fsm = new PetStateMachine(75, 600_000);
  const t0 = 1_000_000;
  fsm.handleAgentEvent({ state: 'TASK_DONE', label: 'Done! +15 XP', sessionId: 'claude:s1' }, t0);
  assert.equal(fsm.handleAgentEvent({ state: 'LAZY_SUSPECT', label: 'Says the tests pass, but ran none 🤨', durationMs: 9000 }, t0 + 200), 'LAZY_SUSPECT');
  assert.equal(fsm.handleAgentEvent({ state: 'TASK_DONE', label: 'Done! +15 XP' }, t0 + 400), 'LAZY_SUSPECT', 'a late done keeps the face');
  assert.equal(fsm.tick(t0 + 500).bubbleText, 'Says the tests pass, but ran none 🤨');
  assert.notEqual(fsm.tick(t0 + 9300).state, 'LAZY_SUSPECT', 'it goes away after its 9 s');
  assert.equal(fsm.normalizeState('lazy'), 'LAZY_SUSPECT');
  assert.equal(fsm.normalizeState('suspicious'), 'LAZY_SUSPECT');
});

test('state machine: a pending approval is never hidden by the lazy face', () => {
  const { PetStateMachine } = loadTs('src/core/stateMachine.ts');
  const fsm = new PetStateMachine(75, 600_000);
  const t0 = 2_000_000;
  fsm.handleAgentEvent({ state: 'NEED_APPROVAL', label: 'Allow rm?' }, t0);
  assert.equal(fsm.handleAgentEvent({ state: 'LAZY_SUSPECT', label: 'x' }, t0 + 100), 'NEED_APPROVAL');
  assert.equal(fsm.tick(t0 + 200).bubbleText, 'Allow rm?');
});

test('lazy label: parsed, translated, with "+n more" and "sent back"', () => {
  const { parseLazyLabel, lazyBubbleText } = loadTs('src/core/lazyCatcher.ts');
  const one = parseLazyLabel('lazy:claimed_untested');
  assert.deepEqual([[...one.codes], one.blocked], [['claimed_untested'], false]);
  const two = parseLazyLabel('lazy:test_tampering,placeholder,not_a_code|blocked');
  assert.deepEqual([[...two.codes], two.blocked], [['test_tampering', 'placeholder'], true]);
  assert.equal(parseLazyLabel('Done! +15 XP'), null);
  assert.equal(lazyBubbleText(one, 'en'), 'Says the tests pass, but ran none 🤨');
  assert.equal(lazyBubbleText(two, 'zh'), '已打回：动了测试：跳过用例 / 删断言 / || true（还有 1 条） 🤨');
  assert.equal(lazyBubbleText(one, 'ja'), 'テストが通ったと言うが、1つも実行していない 🤨');
  assert.match(lazyBubbleText(parseLazyLabel('lazy:future_code'), 'en'), /doesn't add up/);
});

test('weekly count: ISO weeks, rollover, and bad saved data', () => {
  const { isoWeekKey, LazyStats } = loadTs('src/core/lazyCatcher.ts');
  assert.equal(isoWeekKey(new Date(2026, 11, 2)), '2026-W49');
  assert.equal(isoWeekKey(new Date(2021, 0, 3)), '2020-W53');
  assert.equal(isoWeekKey(new Date(2024, 11, 30)), '2025-W01');
  const wed = new Date(2026, 11, 2);
  const stats = new LazyStats({}, wed);
  stats.record({ codes: ['claimed_untested'], blocked: false }, wed);
  const snap = stats.record({ codes: ['claimed_untested', 'placeholder'], blocked: true }, wed);
  assert.deepEqual([snap.caught, snap.sentBack, snap.byCode.claimed_untested, snap.byCode.placeholder], [2, 1, 2, 1]);
  const restored = new LazyStats(JSON.parse(JSON.stringify(snap)), new Date(2026, 11, 6));
  assert.equal(restored.getSnapshot(new Date(2026, 11, 6)).caught, 2, 'same week (Sunday) keeps the count');
  assert.equal(restored.getSnapshot(new Date(2026, 11, 7)).caught, 0, 'Monday starts a new week');
  assert.equal(new LazyStats({ weekKey: '2026-W49', caught: -5, byCode: 'x' }, wed).getSnapshot(wed).caught, 0);
});

// ---------------------------------------------------------------------------------------------

console.log('Running SlimePulse lazy catcher suite...\n');
let failed = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}\n    ${err.stack?.split('\n').slice(0, 4).join('\n    ')}`);
  }
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\nSummary: ${tests.length - failed}/${tests.length} lazy catcher checks passed.`);
process.exit(failed ? 1 : 0);
