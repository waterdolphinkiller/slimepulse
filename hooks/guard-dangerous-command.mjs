#!/usr/bin/env node
/**
 * Claude Code PreToolUse hook: stops destructive shell commands before they run.
 *
 * Reads the hook payload on stdin. When tool_input.command matches a dangerous pattern
 * it exits with code 2, which makes Claude Code cancel the tool call and show the
 * reason to the agent. Set SLIMEPULSE_GUARD_MODE=ask to have Claude Code ask you to
 * approve the command instead of refusing it outright.
 *
 * Any problem reading the payload lets the command through (exit 0), so a broken
 * hook never locks up your agent.
 */
import { detectDangerousCommand } from './dangerous-commands.mjs';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;

let payload;
try {
  payload = JSON.parse(raw || '{}');
} catch {
  process.exit(0);
}

const command = payload?.tool_input?.command;
const hit = detectDangerousCommand(command);
if (!hit) process.exit(0);

const reason = `SlimePulse guard stopped "${hit.label}": it can destroy files or history. If this is really intended, ask the user to run it themselves.`;

if ((process.env.SLIMEPULSE_GUARD_MODE || '').toLowerCase() === 'ask') {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason },
    }) + '\n',
  );
  process.exit(0);
}

process.stderr.write(reason + '\n');
process.exit(2);
