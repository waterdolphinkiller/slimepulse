// Tests for the dangerous-command guard hook (hooks/guard-dangerous-command.mjs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectDangerousCommand } from '../hooks/dangerous-commands.mjs';

const HOOK = fileURLToPath(new URL('../hooks/guard-dangerous-command.mjs', import.meta.url));

const dangerous = [
  'rm -rf /',
  'rm -fr build',
  'rm -r -f dist',
  'rm --recursive --force node_modules',
  'sudo rm -Rf /var/lib/app',
  'cd /tmp && rm -rf *',
  'bash -c "rm -rf ~"',
  'find . -name "*.log" | xargs rm -rf',
  'timeout 10 rm -rf ./cache',
  'Remove-Item -Recurse -Force C:\\proj',
  'ri -r -fo .\\dist',
  'rd /s /q C:\\work',
  'del /s /q *.*',
  'git push --force',
  'git push -f origin main',
  'git push origin +main',
  'git push --force-with-lease origin feature',
  'git reset --hard HEAD~3',
  'git clean -fdx',
  'psql -c "DROP TABLE users;"',
  'mysql -e "truncate table orders"',
  'sqlite3 app.db "DELETE FROM sessions;"',
  'chmod -R 777 /',
  'mkfs.ext4 /dev/sdb1',
  'dd if=/dev/zero of=/dev/sda bs=1M',
  'find / -name core -delete',
];

const safe = [
  'rm notes.txt',
  'rm -f build.log',
  'ls -rf',
  'git push origin main',
  'git push -u origin feature',
  'git commit -m "remove rm -rf usage from scripts"',
  'echo "never run rm -rf /"',
  'grep -rn "DROP" src',
  'git reset --soft HEAD~1',
  'git clean -n',
  'Remove-Item .\\old.txt',
  'npm run build',
  'sqlite3 app.db "DELETE FROM sessions WHERE expired = 1;"',
  'chmod 755 script.sh',
  'find . -name "*.tmp"',
];

let failures = 0;
const check = (cond, msg) => {
  if (!cond) {
    failures += 1;
    console.error('  FAIL', msg);
  }
};

for (const cmd of dangerous) check(detectDangerousCommand(cmd), `should flag: ${cmd}`);
for (const cmd of safe) check(!detectDangerousCommand(cmd), `should allow: ${cmd} (flagged as ${detectDangerousCommand(cmd)?.label})`);

const runHook = (payload, env = {}) =>
  spawnSync(process.execPath, [HOOK], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });

const blocked = runHook({ tool_name: 'Bash', tool_input: { command: 'rm -fr ~/project' } });
check(blocked.status === 2, `hook should exit 2 for a dangerous command (got ${blocked.status})`);
check(/SlimePulse guard stopped "rm -rf"/.test(blocked.stderr), 'hook should explain why on stderr');

const allowed = runHook({ tool_name: 'Bash', tool_input: { command: 'npm test' } });
check(allowed.status === 0 && allowed.stdout === '' && allowed.stderr === '', 'hook should stay silent for safe commands');

const asked = runHook({ tool_name: 'Bash', tool_input: { command: 'git push --force' } }, { SLIMEPULSE_GUARD_MODE: 'ask' });
let decision;
try {
  decision = JSON.parse(asked.stdout).hookSpecificOutput;
} catch {
  decision = null;
}
check(asked.status === 0 && decision?.permissionDecision === 'ask', 'ask mode should return permissionDecision "ask"');

const broken = runHook('not json');
check(broken.status === 0, 'hook must not block the agent when the payload is unreadable');

const noCommand = runHook({ tool_name: 'Read', tool_input: { file_path: 'README.md' } });
check(noCommand.status === 0, 'hook should ignore tools without a command');

assert.equal(failures, 0, `${failures} guard check(s) failed`);
console.log(`✓ Dangerous-command guard: ${dangerous.length} dangerous + ${safe.length} safe commands and 5 hook runs passed.`);
