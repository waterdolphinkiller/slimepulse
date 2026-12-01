/**
 * Dangerous shell / SQL command detection for the SlimePulse guard hook.
 *
 * Works on the command text an AI agent is about to run. Instead of looking for one
 * fixed substring such as "rm -rf", it splits the command into simple commands,
 * strips wrappers (sudo, bash -c, xargs, env, timeout ...) and reads the flags, so
 * "rm -fr", "rm -r -f", "rm --recursive --force" and PowerShell's
 * "Remove-Item -Recurse -Force" are all caught, while "echo 'never rm -rf'" or a
 * commit message mentioning rm -rf are not.
 */

// Commands that only launch another command; skipped together with their own options.
const WRAPPERS = new Set([
  'sudo', 'doas', 'env', 'command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'ionice', 'timeout', 'watch', 'xargs',
  'bash', 'sh', 'zsh', 'dash', 'fish', 'pwsh', 'powershell', 'cmd',
]);

const SQL_RULES = [
  [/\bdrop\s+(?:table|database|schema)\b/i, 'DROP TABLE / DATABASE'],
  [/\btruncate\s+(?:table\s+)?[\w."`[\]]+/i, 'TRUNCATE TABLE'],
  [/\bdelete\s+from\s+[\w."`[\]]+\s*(?:;|$)/im, 'DELETE without WHERE'],
];

function splitSegments(command) {
  // Quotes are dropped so that `bash -c "rm -rf ~"` is read as `bash -c rm -rf ~`.
  const unquoted = command.replace(/["'`]/g, ' ');
  return unquoted
    .split(/&&|\|\||[;|&\n]|\$\(|\)/)
    .map((s) => s.trim().split(/\s+/).filter(Boolean))
    .filter((tokens) => tokens.length > 0);
}

function commandName(token) {
  const base = token.split(/[\\/]/).pop().toLowerCase();
  return base.endsWith('.exe') ? base.slice(0, -4) : base;
}

function unwrap(tokens) {
  let i = 0;
  while (i < tokens.length && WRAPPERS.has(commandName(tokens[i]))) {
    i += 1;
    // skip the wrapper's own options and arguments: -c, -Command, /c, VAR=1, numbers (timeout 10)
    while (i < tokens.length && /^(?:-|\/[a-z]$|[A-Za-z_][A-Za-z0-9_]*=|\d+[smhd]?$)/i.test(tokens[i])) i += 1;
  }
  return tokens.slice(i);
}

function optionTokens(args) {
  const out = [];
  for (const a of args) {
    if (a === '--') break;
    if (a.startsWith('-')) out.push(a);
  }
  return out;
}

function shortFlags(opts) {
  return opts.filter((o) => /^-[A-Za-z]+$/.test(o)).map((o) => o.slice(1)).join('');
}

function checkDelete(name, args) {
  const opts = optionTokens(args);
  const lower = opts.map((o) => o.toLowerCase());
  if (name === 'remove-item' || name === 'ri') {
    // PowerShell accepts unique prefixes: -r, -rec, -Recurse
    if (lower.some((o) => /^-r(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?$/.test(o))) return 'Remove-Item -Recurse';
    return null;
  }
  if (name === 'rm') {
    const letters = shortFlags(opts);
    const recursive = /[rR]/.test(letters) || lower.includes('--recursive') || lower.some((o) => /^-rec/.test(o));
    const force = letters.includes('f') || lower.includes('--force') || lower.some((o) => /^-fo/.test(o));
    if (recursive && force) return 'rm -rf';
    return null;
  }
  if (name === 'rd' || name === 'rmdir') {
    if (args.some((a) => /^\/s$/i.test(a))) return 'rmdir /s';
    if (lower.some((o) => /^-r/.test(o))) return 'rmdir -Recurse';
    return null;
  }
  if (name === 'del' || name === 'erase') {
    if (args.some((a) => /^\/s$/i.test(a)) && args.some((a) => /^\/q$/i.test(a))) return 'del /s /q';
    return null;
  }
  return null;
}

function checkGit(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) i += /^-[Cc]$/.test(args[i]) ? 2 : 1;
  const sub = (args[i] || '').toLowerCase();
  const rest = args.slice(i + 1);
  const opts = optionTokens(rest).map((o) => o.toLowerCase());
  if (sub === 'push') {
    if (opts.some((o) => o === '-f' || o.startsWith('--force') || (/^-[a-z]+$/.test(o) && o.includes('f')))) return 'git push --force';
    if (rest.some((a) => /^\+[^\s]/.test(a))) return 'git push --force';
  }
  if (sub === 'reset' && opts.includes('--hard')) return 'git reset --hard';
  if (sub === 'clean' && (opts.includes('--force') || shortFlags(opts).includes('f'))) return 'git clean -f';
  return null;
}

function checkSegment(tokens) {
  const words = unwrap(tokens);
  if (words.length === 0) return null;
  const name = commandName(words[0]);
  const args = words.slice(1);

  const deletion = checkDelete(name, args);
  if (deletion) return deletion;
  if (name === 'git') return checkGit(args);
  if (name === 'chmod' && args.some((a) => /^0?777$/.test(a))) return 'chmod 777';
  if (/^mkfs(?:\.|$)/.test(name)) return 'mkfs (format disk)';
  if (name === 'dd' && args.some((a) => /^of=\/dev\//i.test(a))) return 'dd to a raw device';
  if (name === 'find' && args.some((a) => a === '-delete' || a === '-exec' || a === '-execdir')) {
    if (args.includes('-delete') || args.some((a) => commandName(a) === 'rm')) return 'find -delete';
  }
  return null;
}

/**
 * @param {string} command
 * @returns {{ label: string } | null}
 */
export function detectDangerousCommand(command) {
  if (typeof command !== 'string' || !command.trim()) return null;
  for (const [re, label] of SQL_RULES) {
    if (re.test(command)) return { label };
  }
  for (const tokens of splitSegments(command)) {
    const label = checkSegment(tokens);
    if (label) return { label };
  }
  return null;
}
