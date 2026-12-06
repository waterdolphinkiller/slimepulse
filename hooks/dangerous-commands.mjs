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

const REMOTE_FETCHERS = new Set([
  'curl', 'wget', 'fetch', 'irm', 'invoke-restmethod', 'iwr', 'invoke-webrequest',
]);
const PIPE_SHELL_SINKS = new Set([
  'sh', 'bash', 'zsh', 'dash', 'ash', 'ksh', 'fish', 'csh', 'tcsh', 'pwsh', 'powershell', 'cmd', 'iex', 'invoke-expression', 'eval',
]);
const PIPE_INTERPRETER_SINKS = new Set(['python', 'python3', 'py', 'node', 'ruby', 'perl', 'php']);
const SUBSHELL_WRAPPERS = new Set(['bash', 'sh', 'zsh', 'dash', 'fish', 'pwsh', 'powershell', 'cmd']);

function splitQuoteAware(text, sepFn) {
  const out = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      cur += c;
      if (c === '\\' && quote === '"' && i + 1 < text.length) cur += text[++i];
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') {
      quote = c;
      cur += c;
    } else if (c === '\\' && i + 1 < text.length) {
      cur += c + text[++i];
    } else {
      const skip = sepFn(text, i);
      if (skip > 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
        i += skip - 1;
      } else {
        cur += c;
      }
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function tokenizeStage(stage) {
  const tokens = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < stage.length; i++) {
    const c = stage[i];
    if (quote) {
      if (c === '\\' && quote === '"' && i + 1 < stage.length) cur += stage[++i];
      else if (c === quote) quote = null;
      else cur += c;
    } else if (c === '"' || c === "'" || c === '`') {
      quote = c;
    } else if (c === '\\' && i + 1 < stage.length) {
      cur += stage[++i];
    } else if (/\s/.test(c)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += c;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

function stripNonShellWrappers(tokens) {
  let i = 0;
  while (i < tokens.length) {
    const name = commandName(tokens[i]);
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) {
      i += 1;
      continue;
    }
    if (WRAPPERS.has(name) && !SUBSHELL_WRAPPERS.has(name)) {
      i += 1;
      while (i < tokens.length && /^(?:-|\/[a-z]$|[A-Za-z_][A-Za-z0-9_]*=|\d+[smhd]?$)/i.test(tokens[i])) i += 1;
      continue;
    }
    break;
  }
  return tokens.slice(i);
}

function isPipeSink(name, args) {
  if (PIPE_SHELL_SINKS.has(name)) return true;
  if (PIPE_INTERPRETER_SINKS.has(name)) {
    const nonOpts = args.filter((a) => !a.startsWith('-'));
    if (args.includes('-')) return true;
    // Bare `| python3` or `| node` with no script / `-m` module executes stdin.
    if (nonOpts.length === 0 && !args.some((a) => /^-(?:m|c|e|V|-version|-help)$/i.test(a))) return true;
  }
  return false;
}

function detectRemotePipe(command, depth = 0) {
  if (depth > 3) return null;
  const pipelines = splitQuoteAware(command, (s, i) => {
    const c = s[i];
    if ((c === '&' || c === '|') && s[i + 1] === c) return 2;
    if (c === ';' || c === '\n' || c === '\r') return 1;
    return 0;
  });

  for (const pipeline of pipelines) {
    const stages = splitQuoteAware(pipeline, (s, i) => (s[i] === '|' && s[i + 1] !== '|' && s[i - 1] !== '|' ? 1 : 0));
    let fetchedBy = null;
    for (const rawStage of stages) {
      const tokens = stripNonShellWrappers(tokenizeStage(rawStage));
      if (!tokens.length) continue;
      const name = commandName(tokens[0]);
      const args = tokens.slice(1);

      // Inspect nested subshell command strings like `bash -c "curl ... | sh"`.
      if (SUBSHELL_WRAPPERS.has(name)) {
        const cIdx = args.findIndex((a) => /^-(?:l?c|command)$/i.test(a) || /^\/c$/i.test(a));
        if (cIdx !== -1 && args[cIdx + 1]) {
          const nested = detectRemotePipe(args.slice(cIdx + 1).join(' '), depth + 1);
          if (nested) return nested;
        }
      }

      // Catch process/command substitution like `bash <(curl https://...)` or `eval "$(curl ...)"`.
      if (PIPE_SHELL_SINKS.has(name) && /(?:<\(|\$\()\s*(?:curl|wget|fetch|irm|iwr)\b/i.test(rawStage)) {
        return `${name} <(remote fetch)`;
      }

      if (fetchedBy && isPipeSink(name, args)) {
        return `${fetchedBy} | ${name}`;
      }
      if (REMOTE_FETCHERS.has(name)) {
        fetchedBy = name;
      }
    }
  }
  return null;
}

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

const WIPE_PATHSPEC_RE = /^(?:\.|\.[\\/]|:\/*|\*)$/;

function gitPositionalArgs(rest, optsWithValue = new Set()) {
  const out = [];
  let afterDoubleDash = false;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (afterDoubleDash) {
      out.push(a);
      continue;
    }
    if (a === '--') {
      afterDoubleDash = true;
      continue;
    }
    if (a.startsWith('-')) {
      if (optsWithValue.has(a) && i + 1 < rest.length) i += 1;
      continue;
    }
    out.push(a);
  }
  return out;
}

function checkGit(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) i += /^-[Cc]$/.test(args[i]) ? 2 : 1;
  const sub = (args[i] || '').toLowerCase();
  const rest = args.slice(i + 1);
  const rawOpts = optionTokens(rest);
  const opts = rawOpts.map((o) => o.toLowerCase());
  const rawShort = shortFlags(rawOpts);
  const short = rawShort.toLowerCase();
  if (sub === 'push') {
    if (opts.some((o) => o === '-f' || o.startsWith('--force') || (/^-[a-z]+$/.test(o) && o.includes('f')))) return 'git push --force';
    if (rest.some((a) => /^\+[^\s]/.test(a))) return 'git push --force';
  }
  if (sub === 'reset' && opts.includes('--hard')) return 'git reset --hard';
  if (sub === 'clean' && (opts.includes('--force') || short.includes('f'))) {
    return short.includes('d') || opts.includes('-d') ? 'git clean -fd' : 'git clean -f';
  }
  if (sub === 'checkout') {
    if (opts.includes('--force') || short.includes('f')) return 'git checkout --force';
    const pos = gitPositionalArgs(rest, new Set(['-b', '-B', '--orphan', '-U', '--unified', '--conflict']));
    if (pos.some((a) => WIPE_PATHSPEC_RE.test(a))) return 'git checkout -- .';
  }
  if (sub === 'restore') {
    const hasStaged = opts.includes('--staged') || rawShort.includes('S');
    const hasWorktree = opts.includes('--worktree') || rawShort.includes('W');
    if (!hasStaged || hasWorktree) {
      const pos = gitPositionalArgs(rest, new Set(['-s', '--source', '--conflict']));
      if (pos.some((a) => WIPE_PATHSPEC_RE.test(a))) return 'git restore .';
    }
  }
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
  const pipeLabel = detectRemotePipe(command);
  if (pipeLabel) return { label: pipeLabel };
  for (const [re, label] of SQL_RULES) {
    if (re.test(command)) return { label };
  }
  for (const tokens of splitSegments(command)) {
    const label = checkSegment(tokens);
    if (label) return { label };
  }
  return null;
}
