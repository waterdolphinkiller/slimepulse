/**
 * What SlimePulse needs to know about each coding agent's hook system.
 *
 * Claude Code, OpenAI Codex CLI and Gemini CLI all run a command before a tool call, pass the
 * call as JSON on stdin, and cancel it when the command exits with code 2 (the reason on
 * stderr). They differ in event names, shell tool names, config files and timeout units:
 *
 *   Claude Code  PreToolUse, tool "Bash" / "PowerShell", ~/.claude/settings.json, timeout in seconds
 *   Codex CLI    PreToolUse, tool "Bash" (also unified exec), ~/.codex/hooks.json, timeout in seconds
 *   Gemini CLI   BeforeTool, tool "run_shell_command", ~/.gemini/settings.json, timeout in milliseconds
 *
 * Sources: Claude Code hooks reference; https://learn.chatgpt.com/docs/hooks (Codex);
 * https://geminicli.com/docs/hooks/reference (Gemini).
 */

export const AGENTS = ['claude', 'codex', 'gemini'];

/** Gemini event names mapped to the Claude Code names the SlimePulse desktop app understands. */
const GEMINI_EVENTS = {
  BeforeAgent: 'UserPromptSubmit',
  AfterAgent: 'Stop',
  BeforeTool: 'PreToolUse',
  AfterTool: 'PostToolUse',
  BeforeModel: 'UserPromptSubmit',
  Notification: 'Notification',
  SessionStart: 'SessionStart',
  SessionEnd: 'SessionEnd',
  PreCompress: 'PreCompact',
};

/** Which agent sent this payload: an explicit --agent flag wins, then the payload shape, then env. */
export function detectAgent(payload = {}, argv = process.argv, env = process.env) {
  const i = argv.indexOf('--agent');
  const flag = i !== -1 ? String(argv[i + 1] || '').toLowerCase() : '';
  if (AGENTS.includes(flag)) return flag;
  const event = String(payload.hook_event_name || '');
  if (event in GEMINI_EVENTS && !['Notification', 'SessionStart', 'SessionEnd'].includes(event)) return 'gemini';
  if (payload.tool_name === 'run_shell_command' || env.GEMINI_SESSION_ID || env.GEMINI_PROJECT_DIR) return 'gemini';
  if (payload.turn_id !== undefined) return 'codex'; // Codex adds turn_id to every tool event; Claude Code does not
  return 'claude';
}

/** The shell command an agent is about to run, or null when the tool call is not a shell command. */
export function shellCommand(payload = {}) {
  const input = payload.tool_input;
  if (!input || typeof input !== 'object') return null;
  const cmd = input.command ?? input.cmd;
  if (typeof cmd === 'string') return cmd;
  if (Array.isArray(cmd)) return cmd.map(String).join(' ');
  return null;
}

/** Normalise one hook payload into the Claude Code shape plus a compact session record. */
export function normalizeEvent(agent, payload = {}) {
  const raw = String(payload.hook_event_name || payload.event || '');
  const event = agent === 'gemini' ? GEMINI_EVENTS[raw] || raw : raw;
  const tool = payload.tool_name || null;
  const command = shellCommand(payload);
  const message = typeof payload.message === 'string' ? payload.message : '';
  const ntype = String(payload.notification_type || '');
  let state = 'working';
  let label = event || 'event';
  if (event === 'UserPromptSubmit') [state, label] = ['thinking', 'Thinking'];
  else if (event === 'PreToolUse') [state, label] = ['working', command ? `$ ${command}` : `Running ${tool || 'a tool'}`];
  else if (event === 'PostToolUse') [state, label] = ['thinking', `Reviewing ${tool || 'output'}`];
  else if (event === 'Notification' && (/permission/i.test(ntype) || /permission|approve|allow/i.test(message))) [state, label] = ['needs_approval', message || 'Needs approval'];
  else if (event === 'Notification') [state, label] = ['idle', message || 'Notification'];
  else if (/permission/i.test(event)) [state, label] = ['needs_approval', message || `Allow ${tool || 'tool'}?`];
  else if (event === 'Stop' || event === 'SubagentStop') [state, label] = event === 'Stop' ? ['done', 'Done'] : ['working', 'Subagent done'];
  else if (event === 'StopFailure') [state, label] = ['error', message || 'Failed'];
  else if (event === 'SubagentStart') [state, label] = ['working', 'Subagent started'];
  else if (event === 'SessionStart') [state, label] = ['idle', 'Session started'];
  else if (event === 'SessionEnd') [state, label] = ['ended', 'Session ended'];
  else if (event === 'PreCompact') [state, label] = ['thinking', 'Compacting context'];

  const cwd = payload.cwd || process.env.GEMINI_CWD || process.env.GEMINI_PROJECT_DIR || '';
  const project = cwd ? cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() : '';
  const sessionId = String(payload.session_id || process.env.GEMINI_SESSION_ID || project || 'unknown');
  return {
    forward: { ...payload, hook_event_name: event, session_id: `${agent}:${sessionId}`, agent },
    record: { agent, sessionId, project, cwd, event, state, label: label.slice(0, 140), tool, updatedAt: new Date().toISOString() },
  };
}

/** Agents whose Stop hook the lazy check supports (Gemini's AfterAgent is not supported yet). */
export const LAZY_AGENTS = ['claude', 'codex'];

/** Config snippets for each agent's settings file. `block` only applies to kind 'lazy'. */
export function hookConfig(agent, kind, scriptPath, { block = false } = {}) {
  const node = `node "${scriptPath}" --agent ${agent}`;
  if (kind === 'lazy') {
    if (!LAZY_AGENTS.includes(agent)) return {};
    const hook = { type: 'command', command: block ? `${node} --block` : node, timeout: 15 };
    if (agent === 'codex') hook.statusMessage = 'SlimePulse lazy check';
    return { Stop: [{ hooks: [hook] }] }; // Stop hooks take no matcher
  }
  if (kind === 'guard') {
    if (agent === 'gemini') {
      return {
        BeforeTool: [
          { matcher: 'run_shell_command', hooks: [{ name: 'slimepulse-guard', type: 'command', command: node, timeout: 10000 }] },
          { matcher: 'write_file|replace|edit_file', hooks: [{ name: 'slimepulse-guard-edit', type: 'command', command: node, timeout: 10000 }] },
        ],
      };
    }
    if (agent === 'codex') {
      return {
        PreToolUse: [
          { matcher: '^Bash$', hooks: [{ type: 'command', command: node, timeout: 10, statusMessage: 'SlimePulse guard' }] },
          { matcher: '^(?:Write|Edit|MultiEdit|apply_patch)$', hooks: [{ type: 'command', command: node, timeout: 10, statusMessage: 'SlimePulse secret guard' }] },
        ],
      };
    }
    return { PreToolUse: [{ matcher: 'Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit|apply_patch', hooks: [{ type: 'command', command: node, timeout: 10 }] }] };
  }
  const events = agent === 'gemini'
    ? ['SessionStart', 'BeforeAgent', 'BeforeTool', 'AfterTool', 'Notification', 'PreCompress', 'AfterAgent', 'SessionEnd']
    : agent === 'codex'
      ? ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop']
      : ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'PreCompact', 'Stop', 'StopFailure', 'SessionEnd'];
  const entry = agent === 'gemini'
    ? { name: 'slimepulse-events', type: 'command', command: node, timeout: 2000 }
    : { type: 'command', command: node, timeout: 2 };
  return Object.fromEntries(events.map((e) => [e, [{ matcher: agent === 'gemini' ? '.*' : '*', hooks: [entry] }]]));
}
