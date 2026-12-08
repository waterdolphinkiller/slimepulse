#!/usr/bin/env node
/**
 * Add the SlimePulse guard and/or event hooks to Claude Code, Codex CLI or Gemini CLI.
 *
 *   node hooks/install.mjs --agent codex --guard            # show what would change (dry run)
 *   node hooks/install.mjs --agent codex --guard --write    # apply it (a .slimepulse.bak backup is kept)
 *   node hooks/install.mjs --agent gemini --guard --events --project --write
 *   node hooks/install.mjs --agent claude --lazy --block --write
 *
 *   node hooks/install.mjs --agent cursor --mcp --write
 *   node hooks/install.mjs --agent codex --status --json    # what is connected (the desktop app uses this)
 *   node hooks/install.mjs --agent codex --remove --guard --write   # take the guard out again
 *
 *   --agent     claude | codex | gemini | cursor (cursor: --mcp only)
 *   --guard     block dangerous shell commands before they run
 *   --events    report session activity to the desktop app and to `npm run sessions`
 *   --lazy      check each "done" against what the agent did (Claude Code and Codex)
 *   --block     with --lazy: also send the agent back to finish, once per turn (default: only show it)
 *   --mcp       add the SlimePulse MCP server (Gemini CLI and Cursor)
 *   --remove    take SlimePulse out instead: only the parts named (--guard, --events, ...), or all of it
 *   --status    print what is connected and change nothing
 *   --project   write the project's config (.claude/, .codex/, .gemini/) instead of the user's
 *   --write     apply the change; without it nothing is written
 *   --json      print one JSON object instead of text (for the desktop app)
 *
 * Config files: ~/.claude/settings.json, $CODEX_HOME/hooks.json (default ~/.codex/hooks.json),
 * ~/.gemini/settings.json, ~/.cursor/mcp.json. Existing hooks are kept, and running it twice adds
 * nothing twice.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENTS, LAZY_AGENTS, hookConfig } from './agents.mjs';

const HOOKS_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Every agent this installer can connect; IDE clients take the MCP server. */
export const INSTALL_AGENTS = [...AGENTS, 'cursor', 'windsurf', 'antigravity', 'cline'];
export const MCP_AGENTS = ['gemini', 'cursor', 'windsurf', 'antigravity', 'cline'];
/** The MCP server sits next to hooks/ both in the repo and in the desktop app's bundled files. */
export const MCP_SCRIPT = path.join(HOOKS_DIR, '..', 'mcp-server', 'index.mjs');

/** How each part shows up in an agent's config: a piece of the hook command. */
const PART_MARKERS = {
  events: ['relay-event.mjs', '/claude-hook'], // /claude-hook: the curl hook the desktop app writes for Claude Code
  guard: ['guard-dangerous-command.mjs'],
  lazy: ['lazy-check.mjs'],
};

function clineConfigPath(home, env = process.env) {
  if (env.CLINE_MCP_SETTINGS_PATH) return env.CLINE_MCP_SETTINGS_PATH;
  const rel = path.join('Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json');
  if (process.platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), rel);
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', rel);
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), rel);
}

export function configPath(agent, { project = false, cwd = process.cwd(), env = process.env } = {}) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  if (agent === 'codex') return project ? path.join(cwd, '.codex', 'hooks.json') : path.join(env.CODEX_HOME || path.join(home, '.codex'), 'hooks.json');
  if (agent === 'gemini') return path.join(project ? cwd : home, '.gemini', 'settings.json');
  if (agent === 'cursor') return path.join(project ? cwd : home, '.cursor', 'mcp.json');
  if (agent === 'windsurf') return path.join(project ? cwd : home, '.codeium', 'windsurf', 'mcp_config.json');
  if (agent === 'antigravity') return project ? path.join(cwd, '.agents', 'mcp_config.json') : path.join(home, '.gemini', 'config', 'mcp_config.json');
  if (agent === 'cline') return clineConfigPath(home, env);
  return path.join(project ? cwd : home, '.claude', 'settings.json');
}

function readSettings(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').trim();
  return text ? JSON.parse(text) : {};
}

/** Every hook command in a settings object. */
export function hookCommands(settings) {
  const out = [];
  const hooks = settings && typeof settings.hooks === 'object' ? settings.hooks : {};
  for (const groups of Object.values(hooks)) {
    if (!Array.isArray(groups)) continue;
    for (const g of groups) for (const h of g?.hooks || []) if (typeof h?.command === 'string') out.push(h.command);
  }
  return out;
}

/**
 * What SlimePulse has in one agent's config. `stale` lists hook scripts the config points at
 * that no longer exist (SlimePulse moved or was uninstalled): reconnecting fixes them.
 */
function readHeartbeat(agent, env = process.env) {
  try {
    const home = env.SLIMEPULSE_HOME || path.join(env.HOME || env.USERPROFILE || os.homedir(), '.slimepulse');
    const file = path.join(home, 'heartbeats.json');
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const entry = data?.[agent] || (agent === 'claude' ? data?.['claude-code'] : null);
    return typeof entry?.lastSeenAt === 'string' ? entry.lastSeenAt : null;
  } catch {
    return null;
  }
}

export function status(agent, opts = {}) {
  const file = configPath(agent, opts);
  const settings = readSettings(file);
  const commands = hookCommands(settings);
  const has = (part) => commands.some((c) => PART_MARKERS[part].some((m) => c.includes(m)));
  const lazyCommand = commands.find((c) => c.includes('lazy-check.mjs'));
  const mcp = settings.mcpServers && typeof settings.mcpServers === 'object' ? settings.mcpServers.slimepulse : undefined;
  let antigravityFallbackMcp = false;
  if (!mcp && agent === 'antigravity' && !opts.project) {
    const home = opts.env?.HOME || opts.env?.USERPROFILE || os.homedir();
    const agyCfg = path.join(home, '.gemini', 'antigravity', 'mcp_config.json');
    const agyCache = path.join(home, '.gemini', 'antigravity', 'mcp', 'slimepulse', 'slimepulse_set_state.json');
    try {
      if (fs.existsSync(agyCfg)) {
        const parsed = readSettings(agyCfg);
        antigravityFallbackMcp = Boolean(parsed.mcpServers && parsed.mcpServers.slimepulse);
      }
    } catch {
      /* ignore malformed fallback config */
    }
    if (!antigravityFallbackMcp && fs.existsSync(agyCache)) antigravityFallbackMcp = true;
  }
  const referenced = [
    ...commands.filter((c) => Object.values(PART_MARKERS).flat().some((m) => c.includes(m))).map((c) => c.match(/node "([^"]+)"/)?.[1]),
    Array.isArray(mcp?.args) ? mcp.args[0] : undefined,
  ].filter(Boolean);
  return {
    agent,
    file,
    exists: fs.existsSync(file),
    events: has('events'),
    guard: has('guard'),
    lazy: Boolean(lazyCommand),
    lazyBlock: Boolean(lazyCommand && lazyCommand.includes('--block')),
    mcp: Boolean(mcp) || antigravityFallbackMcp,
    stale: [...new Set(referenced.filter((p) => !fs.existsSync(p)))],
    lastHeartbeatAt: readHeartbeat(agent, opts.env),
    mcpScript: MCP_SCRIPT,
  };
}

/** Takes SlimePulse parts out of a settings object: `parts` from events, guard, lazy, mcp (none = all). */
export function removeParts(settings, parts = []) {
  const all = parts.length === 0;
  let out = JSON.parse(JSON.stringify(settings || {}));
  const removed = [];
  for (const part of ['events', 'guard', 'lazy']) {
    if (!all && !parts.includes(part)) continue;
    for (const marker of PART_MARKERS[part]) {
      const res = removeOtherHooks(out, marker, []);
      out = res.settings;
      removed.push(...res.removed);
    }
  }
  if ((all || parts.includes('mcp')) && out.mcpServers && typeof out.mcpServers === 'object' && 'slimepulse' in out.mcpServers) {
    delete out.mcpServers.slimepulse;
    removed.push('mcpServers.slimepulse');
  }
  // Drop the event lists the removal left empty, so the config looks as it did before.
  if (out.hooks && typeof out.hooks === 'object') {
    for (const [event, groups] of Object.entries(out.hooks)) if (Array.isArray(groups) && groups.length === 0) delete out.hooks[event];
    if (Object.keys(out.hooks).length === 0 && !(settings && settings.hooks && Object.keys(settings.hooks).length === 0)) delete out.hooks;
  }
  return { settings: out, removed: [...new Set(removed)] };
}

/** Adds the SlimePulse MCP server to a Gemini CLI or Cursor config. */
export function addMcp(settings, script = MCP_SCRIPT) {
  const out = JSON.parse(JSON.stringify(settings || {}));
  out.mcpServers = out.mcpServers && typeof out.mcpServers === 'object' ? out.mcpServers : {};
  const entry = { command: 'node', args: [script] };
  const same = JSON.stringify(out.mcpServers.slimepulse) === JSON.stringify(entry);
  out.mcpServers.slimepulse = entry;
  return { settings: out, added: same ? [] : ['mcpServers.slimepulse'] };
}

/** Merge hook entries into a settings object without duplicating a command that is already there. */
export function mergeHooks(settings, additions) {
  const out = JSON.parse(JSON.stringify(settings || {}));
  out.hooks = out.hooks && typeof out.hooks === 'object' ? out.hooks : {};
  const added = [];
  for (const [event, groups] of Object.entries(additions)) {
    const list = Array.isArray(out.hooks[event]) ? out.hooks[event] : [];
    for (const group of groups) {
      const present = list.some((g) => (g.matcher || '') === (group.matcher || '') && (g.hooks || []).some((h) => group.hooks.some((n) => h.command === n.command)));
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

export function plan(agent, { guard, events, lazy, block, mcp, project, cwd, env } = {}) {
  const file = configPath(agent, { project, cwd, env });
  let current = readSettings(file);
  let additions = {};
  const add = (more) => {
    for (const [e, g] of Object.entries(more)) additions[e] = [...(additions[e] || []), ...g];
  };
  const hooksAgent = AGENTS.includes(agent);
  if (guard && hooksAgent) add(hookConfig(agent, 'guard', path.join(HOOKS_DIR, 'guard-dangerous-command.mjs')));
  // The desktop app may already have given Claude Code its own event hooks (curl to /claude-hook);
  // adding the relay as well would report every event twice.
  const curlEvents = hookCommands(current).some((c) => c.includes('/claude-hook'));
  if (events && hooksAgent && !curlEvents) add(hookConfig(agent, 'events', path.join(HOOKS_DIR, 'relay-event.mjs')));
  if (mcp && MCP_AGENTS.includes(agent)) {
    const res = addMcp(current);
    current = res.settings;
    if (res.added.length) additions.__mcp = res.added; // reported below, not merged as hooks
  }
  let removed = [];
  if (lazy && LAZY_AGENTS.includes(agent)) {
    const lazyHooks = hookConfig(agent, 'lazy', path.join(HOOKS_DIR, 'lazy-check.mjs'), { block });
    const commands = lazyHooks.Stop.flatMap((g) => g.hooks.map((h) => h.command));
    ({ settings: current, removed } = removeOtherHooks(current, 'lazy-check.mjs', commands));
    add(lazyHooks);
  }
  const mcpAdded = additions.__mcp || [];
  delete additions.__mcp;
  const merged = Object.keys(additions).length ? mergeHooks(current, additions) : { settings: current, added: [] };
  return { file, existed: fs.existsSync(file), settings: merged.settings, added: [...merged.added, ...mcpAdded], removed };
}

/** The change `--remove` would make: SlimePulse parts out of one agent's config. */
export function planRemove(agent, { parts = [], project, cwd, env } = {}) {
  const file = configPath(agent, { project, cwd, env });
  const { settings, removed } = removeParts(readSettings(file), parts);
  return { file, existed: fs.existsSync(file), settings, added: [], removed };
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
  cursor: 'Restart Cursor so it loads the SlimePulse MCP server, then check it under Settings > MCP.',
  windsurf: 'Reload Windsurf Cascade (MCP icon → Refresh) so it loads the SlimePulse MCP server.',
  antigravity: 'Reload Antigravity (or run /mcp) so it picks up the SlimePulse MCP server.',
  cline: 'Open Cline → MCP Servers in VS Code to verify the SlimePulse server is active.',
};

const USAGE = 'Usage: node hooks/install.mjs --agent <claude|codex|gemini|cursor|windsurf|antigravity|cline> [--guard] [--events] [--lazy [--block]] [--mcp] [--remove] [--status] [--project] [--write] [--json]';

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const say = (obj, text) => console.log(json ? JSON.stringify(obj) : text);
  const fail = (message) => {
    if (json) console.log(JSON.stringify({ ok: false, error: message }));
    else console.error(message);
    process.exit(1);
  };
  const i = args.indexOf('--agent');
  const agent = i !== -1 ? args[i + 1] : '';
  const guard = args.includes('--guard');
  const events = args.includes('--events');
  const lazy = args.includes('--lazy');
  const block = args.includes('--block');
  const mcp = args.includes('--mcp');
  const project = args.includes('--project');
  if (!INSTALL_AGENTS.includes(agent)) fail(USAGE);

  if (args.includes('--status')) {
    let s;
    try {
      s = status(agent, { project });
    } catch (err) {
      fail(`Could not read ${configPath(agent, { project })}: ${err.message}`);
    }
    const parts = ['events', 'guard', 'lazy', 'mcp'].filter((p) => s[p]);
    say({ ok: true, ...s }, `${agent}: ${parts.length ? parts.join(', ') : 'nothing'} connected (${s.file})${s.stale.length ? `\nMissing scripts, connect again to fix: ${s.stale.join(', ')}` : ''}`);
    process.exit(0);
  }

  const remove = args.includes('--remove');
  let result;
  if (remove) {
    const parts = [events && 'events', guard && 'guard', lazy && 'lazy', mcp && 'mcp'].filter(Boolean);
    try {
      result = planRemove(agent, { parts, project });
    } catch (err) {
      fail(`Could not read the existing config: ${err.message}. Fix the JSON first; nothing was changed.`);
    }
  } else {
    if (block && !lazy) fail('--block only works together with --lazy.');
    if (!guard && !events && !lazy && !mcp) fail(USAGE);
    const notes = [];
    if (agent === 'cursor' && (guard || events || lazy)) notes.push('Cursor takes the SlimePulse MCP server only (--mcp).');
    if (lazy && !LAZY_AGENTS.includes(agent) && agent !== 'cursor') notes.push(`The lazy check supports ${LAZY_AGENTS.join(' and ')} only; ${agent} is not supported yet.`);
    if (mcp && !MCP_AGENTS.includes(agent)) notes.push(`--mcp is for ${MCP_AGENTS.join(' and ')}; for ${agent}, copy the MCP config from Slime Lab.`);
    const usable = (guard || events) && AGENTS.includes(agent) || (lazy && LAZY_AGENTS.includes(agent)) || (mcp && MCP_AGENTS.includes(agent));
    if (!usable) fail(notes.join(' ') || USAGE);
    if (!json) for (const n of notes) console.error(n);
    try {
      result = plan(agent, { guard, events, lazy, block, mcp, project });
    } catch (err) {
      fail(`Could not read the existing config: ${err.message}. Fix the JSON first; nothing was changed.`);
    }
  }

  const base = { ok: true, file: result.file, added: result.added, removed: result.removed };
  if (result.added.length === 0 && result.removed.length === 0) {
    say({ ...base, changed: false, backup: null, next: '' }, remove
      ? `${result.file} has none of those SlimePulse parts. Nothing to do.`
      : `${result.file} already has the SlimePulse hooks. Nothing to do.`);
    process.exit(0);
  }
  const change = [
    result.added.length ? `add ${result.added.join(', ')}` : '',
    result.removed.length ? (remove ? `remove ${result.removed.join(', ')}` : `replace the earlier lazy check (${result.removed.join(', ')})`) : '',
  ].filter(Boolean).join(' and ');
  if (!args.includes('--write')) {
    say({ ...base, changed: false, dryRun: true, settings: result.settings },
      `Dry run. This would ${change} in ${result.file}:\n\n${JSON.stringify(result.settings, null, 2)}\n\nRun again with --write to apply.`);
    process.exit(0);
  }
  let backup;
  try {
    backup = apply(result);
  } catch (err) {
    fail(`Could not write ${result.file}: ${err.message}`);
  }
  const next = remove ? '' : NEXT_STEP[agent];
  const lines = [`Updated ${result.file}: ${change}${backup ? `; backup at ${backup}` : ''}.`];
  if (!remove && lazy && LAZY_AGENTS.includes(agent)) {
    lines.push(block
      ? 'Lazy check: the slime shows what it caught, and the agent is sent back to finish (once per turn).'
      : 'Lazy check: the slime shows what it caught. Add --block to also send the agent back to finish.');
  }
  if (next) lines.push(next);
  say({ ...base, changed: true, backup, next }, lines.join('\n'));
}
