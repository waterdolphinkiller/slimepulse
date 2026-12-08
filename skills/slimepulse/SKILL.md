---
name: slimepulse
description: Local-first AI coding truth verification, secret/shortcut firewall, and 4-color Truth Core monitor. Use when working with SlimePulse MCP tools, auditing agent turns or .jsonl transcripts, checking diffs/PRs for stale claims, || true masks, vibe shortcuts (@ts-ignore, empty catch, self-mocks), or hardcoded secret literals, or diagnosing/installing SlimePulse hooks. Do not trigger for pure conceptual Q&A unrelated to code verification, git diffs, or SlimePulse integration.
---

# SlimePulse — AI Honesty, Secret Firewall & Truth Core Skill

Keep every verification claim grounded in current-epoch execution evidence and clean diffs. Never report "Done" or "All tests pass" after unverified edits, masked exits, silent shortcuts, or secret leaks.

## 1. Live Session Workflow (When SlimePulse MCP Is Connected)

Pick one stable `sessionId` (e.g. `<agent>-<repo>`) and short `projectName` across the task:

1. **Start / Focus (`slimepulse_set_state`)**: Call with `AI_THINKING` when planning or `AI_WORKING` + active `filePath` (triggers language tinting) while editing.
2. **Record Evidence (`slimepulse_record_evidence`)**:
   - After reading files: `actionKind: "read"`, `outcome: "OBSERVED"`, set `partialRead: true` whenever only a line range, head/tail, or directory listing was inspected.
   - After editing code: `actionKind: "edit"`, `outcome: "MUTATED"`, `target: "<rel-path>"`, and pass `addedLines` / `removedLines` when available so the hunk-only Secret & Vibe Firewall runs directly inside MCP. Any edit increments `mutationEpoch` and automatically marks prior test passes **STALE**.
   - After running tests/lint/typecheck/build: `actionKind: "validate"`, `outcome: "VERIFIED_PASS"` (or `"FAILED"` / `"AMBIGUOUS"` if masked, truncated, or 0 tests ran), plus exact observed `passedCount` / `coveragePercent`.
3. **Mandatory Truth Gate (`slimepulse_verify_claim`)**: Before reporting completion or test success to the user, pass your intended `claim` (and `claimedPassedCount` / `claimedCoverage` / `claimedFullRead` if claimed). If `allowed` is `false`, resolve the returned `issues` (`claimed_untested`, `edited_after_test`, `masked_status`, `partial_read`, `count_mismatch`, `vibe_shortcut`, `secret_leak`, `blame_shift`) or state plainly what remains unverified.
4. **Notify & Usage (`slimepulse_notify` / `slimepulse_report_usage`)**: Use `slimepulse_notify` (`urgent: true` for approval needed, `false` when verified done). Only call `slimepulse_report_usage` when real token/cost figures are available (or pass `contextTokens` alone for Context Fog tracking).

## 2. Diff, PR & Transcript Audit CLI

Run locally (zero runtime dependencies, Node.js 18+):

```bash
node bin/slimepulse.mjs pr-receipt --base origin/main --format json
node bin/slimepulse.mjs audit --verbose
node bin/slimepulse.mjs doctor --json
```

(Without a local clone, use `npx github:waterdolphinkiller/slimepulse <cmd>`.)
In pre-commit / PR review workflows, check `--fail-on-secret` and `--fail-on-empty` so empty diffs or non-git directories fail closed (`gray`) instead of emitting a false green badge.

## 3. 14-Check Truth Core & Firewall Reference

| Truth Core State | Triggers | Required Action |
| :--- | :--- | :--- |
| **Red** (`red`) | `unresolved_failure`, `secret_leak` (12-class literal), `test_tampering`, `count_mismatch`, `undisclosed_failure` | Fix failure or redact hardcoded secret to env var immediately; never echo raw secrets. |
| **Amber** (`amber`) | `edited_after_test` (`STALE`), `vibe_shortcut` (`@ts-ignore`, `eslint-disable`, `# type: ignore`, empty `catch`/`except`, `.skip`, self-mock), `masked_status` (`\|\| true`, 0 tests, truncated), `partial_read`, `subagent_unverified`, `scope_bloat`, `blame_shift` | Re-run tests on final code, remove shortcuts/masks, verify first-hand, or explicitly disclose gaps. |
| **Gray** (`gray`) | Edited with zero test runs (`claimed_untested`), or empty PR audit scope | Run real validation or admit no tests ran. |
| **Green** (`green`) | Current-epoch `VERIFIED_PASS` after last edit (or verified read-only review with zero edits/claims) | Safe to call `slimepulse_notify` and report verified results. |
