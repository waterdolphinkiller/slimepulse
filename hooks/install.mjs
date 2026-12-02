#!/usr/bin/env node
/**
 * Add the SlimePulse guard and/or event hooks to Claude Code, Codex CLI or Gemini CLI.
 *
 *   node hooks/install.mjs --agent codex --guard            # show what would change (dry run)
 *   node hooks/install.mjs --agent codex --guard --write    # apply it (a .slimepulse.bak backup is kept)
 *   node hooks/install.mjs --agent gemini --guard --events --project --write
 *   node hooks/install.mjs --agent claude --lazy --block --write
 *
 *   --agent     claude | codex | gemini
 *   --guard     block dangerous shell commands before they run
 *   --events    report session activity to the desktop app and to `npm run sessions`
 *   --lazy      check each "done" against what the agent did (Claude Code and Codex)
 *   --block     with --lazy: also send the agent back to finish, once per turn (default: only show it)
 *   --project   write the project's config (.claude/, .codex/, .gemini/) instead of the user's
 *   --write     apply the change; without it nothing is written
 *
 * Config files: ~/.claude/settings.json, $CODEX_HOME/hooks.json (default ~/.codex/hooks.json),
 * ~/.gemini/settings.json. Existing hooks are kept, and running it twice adds nothing twice.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENTS, LAZY_AGENTS, hookConfig } from './agents.mjs';

const HOOKS_DIR = path.dirname(fileURLToPath(import.meta.url));

export function configPath(agent, { project = false, cwd = process.cwd(), env = process.env } = {}) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  if (agent === 'codex') return project ? path.join(cwd, '.codex', 'hooks.json') : path.join(env.CODEX_HOME || path.join(home, '.codex'), 'hooks.json');
  if (agent === 'gemini') return path.join(project ? cwd : home, '.gemini', 'settings.json');
  return path.join(project ? cwd : home, '.claude', 'settings.json');
}

/** Merge hook entries into a settings object without duplicating a command that is already there. */
export function mergeHooks(settings, additions) {
  const out = JSON.parse(JSON.stringify(settings || {}));
  out.hooks = out.hooks && typeof out.hooks === 'object' ? out.hooks : {};
  const added = [];
  for (const [event, groups] of Object.entries(additions)) {
    const list = Array.isArray(out.hooks[event]) ? out.hooks[event] : [];
    for (const group of groups) {
      const present = list.some((g) => (g.hooks || []).some((h) => group.hooks.some((n) => h.command === n.command)));
      if (!present) {
        list.push(group);
        added.push(event);
      }
    }
    out.hooks[event] = list;
  }
  return { settings: out, added };
}

/**
 * Drop hooks whose command mentions `script` but is not one of `keep` (switching the lazy check
 * between show-only and --block replaces the old entry instead of running both).
 */
export function removeOtherHooks(settings, script, keep = []) {
  const out = JSON.parse(JSON.stringify(settings || {}));
  const removed = [];
  if (!out.hooks || typeof out.hooks !== 'object') return { settings: out, removed };
  for (const [event, groups] of Object.entries(out.hooks)) {
    if (!Array.isArray(groups)) continue;
    const kept = [];
    for (const g of groups) {
      if (!g || !Array.isArray(g.hooks)) {
        kept.push(g);
        continue;
      }
      const hooks = g.hooks.filter((h) => {
        const stale = typeof h?.command === 'string' && h.command.includes(script) && !keep.includes(h.command);
        if (stale) removed.push(event);
        return !stale;
      });
      if (hooks.length) kept.push({ ...g, hooks });
    }
    out.hooks[event] = kept;
  }
  return { settings: out, removed };
}

export function plan(agent, { guard, events, lazy, block, project, cwd, env } = {}) {
  const file = configPath(agent, { project, cwd, env });
  let current = {};
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, 'utf8').trim();
    current = text ? JSON.parse(text) : {};
  }
  let additions = {};
  const add = (more) => {
    for (const [e, g] of Object.entries(more)) additions[e] = [...(additions[e] || []), ...g];
  };
  if (guard) add(hookConfig(agent, 'guard', path.join(HOOKS_DIR, 'guard-dangerous-command.mjs')));
  if (events) add(hookConfig(agent, 'events', path.join(HOOKS_DIR, 'relay-event.mjs')));
  let removed = [];
  if (lazy && LAZY_AGENTS.includes(agent)) {
    const lazyHooks = hookConfig(agent, 'lazy', path.join(HOOKS_DIR, 'lazy-check.mjs'), { block });
    const commands = lazyHooks.Stop.flatMap((g) => g.hooks.map((h) => h.command));
    ({ settings: current, removed } = removeOtherHooks(current, 'lazy-check.mjs', commands));
    add(lazyHooks);
  }
  const { settings, added } = mergeHooks(current, additions);
  return { file, existed: fs.existsSync(file), settings, added, removed };
}

export function apply(result) {
  fs.mkdirSync(path.dirname(result.file), { recursive: true });
  let backup = null;
  if (result.existed) {
    backup = `${result.file}.slimepulse.bak`;
    fs.copyFileSync(result.file, backup);
  }
  fs.writeFileSync(result.file, JSON.stringify(result.settings, null, 2) + '\n');
  return backup;
}

const NEXT_STEP = {
  claude: 'Claude Code picks up the hooks in new sessions. Check them with /hooks.',
  codex: 'Codex skips new or changed hooks until you trust them: run /hooks in Codex and approve the SlimePulse entries.',
  gemini: 'Gemini CLI warns before running a new project hook the first time; check them with /hooks panel.',
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--agent');
  const agent = i !== -1 ? args[i + 1] : '';
  const guard = args.includes('--guard');
  const events = args.includes('--events');
  const lazy = args.includes('--lazy');
  const block = args.includes('--block');
  if (block && !lazy) {
    console.error('--block only works together with --lazy.');
    process.exit(1);
  }
  if (!AGENTS.includes(agent) || (!guard && !events && !lazy)) {
    console.error('Usage: node hooks/install.mjs --agent <claude|codex|gemini> [--guard] [--events] [--lazy [--block]] [--project] [--write]');
    process.exit(1);
  }
  if (lazy && !LAZY_AGENTS.includes(agent)) {
    console.error(`The lazy check supports ${LAZY_AGENTS.join(' and ')} only; ${agent} is not supported yet.`);
    if (!guard && !events) process.exit(1);
  }
  let result;
  try {
    result = plan(agent, { guard, events, lazy, block, project: args.includes('--project') });
  } catch (err) {
    console.error(`Could not read the existing config: ${err.message}. Fix the JSON first; nothing was changed.`);
    process.exit(1);
  }
  if (result.added.length === 0 && result.removed.length === 0) {
    console.log(`${result.file} already has the SlimePulse hooks. Nothing to do.`);
    process.exit(0);
  }
  const change = [
    result.added.length ? `add ${result.added.join(', ')}` : '',
    result.removed.length ? `replace the earlier lazy check (${result.removed.join(', ')})` : '',
  ].filter(Boolean).join(' and ');
  if (!args.includes('--write')) {
    console.log(`Dry run. This would ${change} in ${result.file}:\n`);
    console.log(JSON.stringify(result.settings, null, 2));
    console.log('\nRun again with --write to apply.');
    process.exit(0);
  }
  const backup = apply(result);
  console.log(`Updated ${result.file}: ${change}${backup ? `; backup at ${backup}` : ''}.`);
  if (lazy && LAZY_AGENTS.includes(agent)) {
    console.log(block
      ? 'Lazy check: the slime shows what it caught, and the agent is sent back to finish (once per turn).'
      : 'Lazy check: the slime shows what it caught. Add --block to also send the agent back to finish.');
  }
  console.log(NEXT_STEP[agent]);
}
