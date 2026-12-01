#!/usr/bin/env node
/**
 * Pre-tool guard hook for Claude Code, OpenAI Codex CLI and Gemini CLI: stops destructive shell
 * commands before they run.
 *
 * Reads the hook payload on stdin. When the shell command matches a dangerous pattern it exits
 * with code 2 and writes the reason to stderr. All three agents treat that as "cancel this tool
 * call and tell the agent why", so the guard blocks even if it misreads which agent called it.
 * Pass `--agent claude|codex|gemini` in the hook command to be explicit; otherwise the agent is
 * detected from the payload.
 *
 * SLIMEPULSE_GUARD_MODE=ask asks you to approve the command instead of refusing it. Only Claude
 * Code supports asking; Codex and Gemini fall back to blocking, and the reason says so.
 *
 * Any problem reading the payload lets the command through (exit 0), so a broken hook never
 * locks up your agent.
 */
import { detectAgent, shellCommand } from './agents.mjs';
import { detectDangerousCommand } from './dangerous-commands.mjs';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;

let payload;
try {
  payload = JSON.parse(raw || '{}');
} catch {
  process.exit(0);
}

const agent = detectAgent(payload);
const pass = () => {
  // Gemini parses stdout as JSON; an empty object means "no decision", so its own confirmation flow still runs.
  if (agent === 'gemini') process.stdout.write('{}\n');
  process.exit(0);
};

const hit = detectDangerousCommand(shellCommand(payload));
if (!hit) pass();

let reason = `SlimePulse guard stopped "${hit.label}": it can destroy files or history. If this is really intended, ask the user to run it themselves.`;
const wantsAsk = (process.env.SLIMEPULSE_GUARD_MODE || '').toLowerCase() === 'ask';

if (wantsAsk && agent === 'claude') {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason },
    }) + '\n',
  );
  process.exit(0);
}
if (wantsAsk) reason += ` (${agent === 'codex' ? 'Codex' : 'Gemini CLI'} hooks cannot ask for approval, so the command was blocked.)`;

process.stderr.write(reason + '\n');
process.exit(2);
