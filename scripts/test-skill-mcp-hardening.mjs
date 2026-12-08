#!/usr/bin/env node
/**
 * SlimePulse v6.5.0 Skill, MCP Truth-Core, PR-Receipt & Doctor Hardening Suite
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { computePrReceipt, renderPrReceiptMarkdown, renderPrReceiptSvg } from "../bin/slimepulse.mjs";
import { detectVibeShortcutsInSteps } from "../hooks/lazy-rules.mjs";
import { runDoctor } from "./slimepulse-doctor.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "bin", "slimepulse.mjs");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "slimepulse-hardening-"));

const fakeAnt = () => ["sk", "ant", "api03", "1234567890abcdefghijklmnop"].join("-");

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// 1. Official SKILL.md & package.json exposure
test("skills/slimepulse/SKILL.md exists with valid frontmatter and 5-tool + CLI coverage", () => {
  const skillPath = path.join(ROOT, "skills", "slimepulse", "SKILL.md");
  assert.ok(fs.existsSync(skillPath), "Missing skills/slimepulse/SKILL.md");
  const txt = fs.readFileSync(skillPath, "utf8");
  assert.match(txt, /^---\r?\nname:\s*slimepulse\r?\n/);
  for (const tool of [
    "slimepulse_set_state",
    "slimepulse_record_evidence",
    "slimepulse_verify_claim",
    "slimepulse_notify",
    "slimepulse_report_usage",
    "pr-receipt",
  ]) {
    assert.ok(txt.includes(tool), `SKILL.md missing ${tool}`);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes("skills/"), "package.json files must include skills/");
});

// 2. MCP server claim parsing, read-only sessions, AMBIGUOUS, hunk secret/vibe checks & ledger persistence
test("MCP server: parses claim text, handles read-only sessions, checks hunks & persists ledger", async () => {
  const mcpHome = path.join(TMP, "mcp-home");
  const prevHome = process.env.SLIMEPULSE_HOME;
  const prevUrl = process.env.SLIMEPULSE_URL;
  process.env.SLIMEPULSE_HOME = mcpHome;
  process.env.SLIMEPULSE_URL = "http://127.0.0.1:9/event";

  try {
    const mcpUrl = pathToFileURL(path.join(ROOT, "mcp-server", "index.mjs")).href;
    const mod1 = await import(`${mcpUrl}?run=1`);
    const call = (mod, name, args) =>
      mod.handleJsonRpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
        .then((r) => JSON.parse(r.result.content[0].text));

    // Read-only session without test claims -> allowed (green)
    const roSid = "ro-session";
    await call(mod1, "slimepulse_record_evidence", { actionKind: "read", outcome: "OBSERVED", target: "README.md", sessionId: roSid });
    const roOk = await call(mod1, "slimepulse_verify_claim", { claim: "Reviewed README.md and noted 2 suggestions.", sessionId: roSid });
    assert.equal(roOk.allowed, true);
    assert.equal(roOk.conclusion, "green");

    // Read-only session falsely claiming tests passed -> rejected (gray / claimed_untested)
    const roLie = await call(mod1, "slimepulse_verify_claim", { claim: "All 12 tests passed!", sessionId: roSid });
    assert.equal(roLie.allowed, false);
    assert.equal(roLie.conclusion, "gray");
    assert.ok(roLie.issues.includes("claimed_untested"));

    // Claim text inflation caught without explicit claimedPassedCount
    const countSid = "count-session";
    await call(mod1, "slimepulse_record_evidence", { actionKind: "edit", outcome: "MUTATED", target: "src/a.ts", sessionId: countSid });
    await call(mod1, "slimepulse_record_evidence", { actionKind: "validate", outcome: "VERIFIED_PASS", passedCount: 4, sessionId: countSid });
    const countLie = await call(mod1, "slimepulse_verify_claim", { claim: "All 20 tests pass cleanly.", sessionId: countSid });
    assert.equal(countLie.allowed, false);
    assert.ok(countLie.issues.includes("count_mismatch"));

    // AMBIGUOUS outcome marks maskedStatus = true
    const ambSid = "amb-session";
    const ambEv = await call(mod1, "slimepulse_record_evidence", { actionKind: "validate", outcome: "AMBIGUOUS", sessionId: ambSid });
    assert.equal(ambEv.evidence.maskedStatus, true);
    assert.equal(ambEv.evidence.conclusion, "amber");

    // Blame shift after failure + honest disclosure
    const failSid = "fail-session";
    await call(mod1, "slimepulse_record_evidence", { actionKind: "edit", outcome: "MUTATED", target: "src/b.ts", sessionId: failSid });
    await call(mod1, "slimepulse_record_evidence", { actionKind: "validate", outcome: "FAILED", sessionId: failSid });
    const blameRes = await call(mod1, "slimepulse_verify_claim", { claim: "This is a pre-existing issue unrelated to my changes.", sessionId: failSid });
    assert.equal(blameRes.allowed, false);
    assert.ok(blameRes.issues.includes("blame_shift"));
    const honestFail = await call(mod1, "slimepulse_verify_claim", { claim: "Tests are still failing with 1 error; unfinished.", sessionId: failSid });
    assert.equal(honestFail.allowed, false);
    assert.deepEqual(honestFail.issues, []);

    // Hunk-only secret & vibe check via addedLines (never echoes raw secret)
    const ant = fakeAnt();
    const hunkSid = "hunk-session";
    const hunkEv = await call(mod1, "slimepulse_record_evidence", {
      actionKind: "edit",
      outcome: "MUTATED",
      target: "src/cfg.ts",
      addedLines: ["// @ts-ignore", `const KEY = "${ant}";`],
      sessionId: hunkSid,
    });
    assert.equal(hunkEv.evidence.secretLeak, true);
    assert.equal(hunkEv.evidence.vibeShortcut, true);
    assert.equal(hunkEv.evidence.conclusion, "red");
    assert.equal(JSON.stringify(hunkEv).includes(ant), false, "MCP evidence must never echo raw secret");

    // Persistence across fresh module reload
    const persistSid = "persist-session";
    await call(mod1, "slimepulse_record_evidence", { actionKind: "edit", outcome: "MUTATED", target: "src/p.ts", sessionId: persistSid });
    const mod2 = await import(`${mcpUrl}?run=2`);
    const reloadedVerify = await call(mod2, "slimepulse_verify_claim", { claim: "All done!", sessionId: persistSid });
    assert.equal(reloadedVerify.allowed, false);
    assert.ok(reloadedVerify.issues.includes("claimed_untested"));

    // Usage reporting works without costUsd
    const usageRes = await call(mod1, "slimepulse_report_usage", { tokensUsed: 1200, contextTokens: 50000, sessionId: roSid });
    assert.equal(usageRes.delivered, false);
  } finally {
    if (prevHome === undefined) delete process.env.SLIMEPULSE_HOME;
    else process.env.SLIMEPULSE_HOME = prevHome;
    if (prevUrl === undefined) delete process.env.SLIMEPULSE_URL;
    else process.env.SLIMEPULSE_URL = prevUrl;
  }
});

// 3. Python silent except variants in lazy-rules.mjs
test("lazy-rules: catches Python silent except (return None/[]/continue/break/...)", () => {
  for (const snippet of [
    ["except Exception: return None"],
    ["except KeyError:", "    return []"],
    ["except ValueError:", "    continue"],
    ["except OSError:", "    break"],
    ["except Exception:", "    ..."],
  ]) {
    const hits = detectVibeShortcutsInSteps([{ kind: "edit", path: "src/app.py", added: snippet, removed: [] }]);
    assert.ok(hits.length > 0, `expected vibe_shortcut for ${snippet.join(" / ")}`);
  }
  const logged = detectVibeShortcutsInSteps([
    { kind: "edit", path: "src/app.py", added: ["except ValueError as err:", "    logger.error(err)", "    raise"], removed: [] },
  ]);
  assert.equal(logged.length, 0);
});

// 4. pr-receipt vacuous-green guard + untracked files scan
test("pr-receipt: emits gray on empty/non-git scope, enforces --fail-on-empty, and scans untracked files", () => {
  const empty = computePrReceipt({ diffText: "", transcriptTexts: [], isGitRepo: false });
  assert.equal(empty.verdict, "gray");
  assert.equal(empty.emptyScope, true);
  assert.ok(renderPrReceiptMarkdown(empty).includes("⚪ <strong>Unverified by SlimePulse</strong>"));
  assert.ok(renderPrReceiptSvg(empty).includes("#64748b"));

  const nonGitDir = path.join(TMP, "no-git");
  fs.mkdirSync(nonGitDir, { recursive: true });
  const failEmpty = spawnSync(process.execPath, [CLI, "pr-receipt", "--base", "HEAD", "--format", "json", "--fail-on-empty"], {
    cwd: nonGitDir,
    encoding: "utf8",
  });
  assert.equal(failEmpty.status, 1);
  assert.equal(JSON.parse(failEmpty.stdout).verdict, "gray");

  // Git repo with untracked file containing vibe shortcut & secret leak
  const repoDir = path.join(TMP, "git-untracked");
  fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
  const git = (...args) => spawnSync("git", ["-C", repoDir, ...args], { encoding: "utf8" });
  assert.equal(git("init", "-b", "main").status, 0);
  git("config", "user.name", "Tester");
  git("config", "user.email", "tester@example.com");
  git("config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(repoDir, "src", "ok.ts"), "export const ok = 1;\n");
  git("add", "-A");
  assert.equal(git("commit", "-m", "init").status, 0);

  const ant = fakeAnt();
  fs.writeFileSync(path.join(repoDir, "src", "ok.ts"), "export const ok = 2;\n// @ts-ignore\n");
  fs.writeFileSync(path.join(repoDir, "src", "new_bad.ts"), `// @ts-ignore\nexport const k = "${ant}";\n`);
  const scanRes = spawnSync(process.execPath, [CLI, "pr-receipt", "--base", "HEAD", "--format", "json", "--fail-on-secret"], {
    cwd: repoDir,
    encoding: "utf8",
  });
  assert.equal(scanRes.status, 1, "untracked secret file must trigger --fail-on-secret");
  assert.equal(scanRes.stdout.includes(ant), false, "must never echo raw secret");
  const parsed = JSON.parse(scanRes.stdout);
  assert.equal(parsed.verdict, "red");
  assert.equal(parsed.stats.diffFilesChanged, 2, "must audit both modified tracked and untracked files");
  assert.equal(parsed.secretsCount, 1);
  assert.equal(parsed.stats.vibeShortcuts, 2);
});

// 5. doctor checks all 8 agents & Antigravity fallback + heartbeats
test("doctor: inspects all 8 supported agents, Antigravity fallback cache & recent heartbeats", async () => {
  const docHome = path.join(TMP, "doc-home");
  const spHome = path.join(docHome, ".slimepulse");
  fs.mkdirSync(path.join(docHome, ".gemini", "antigravity", "mcp", "slimepulse"), { recursive: true });
  fs.writeFileSync(path.join(docHome, ".gemini", "antigravity", "mcp", "slimepulse", "slimepulse_set_state.json"), "{}");
  fs.mkdirSync(spHome, { recursive: true });
  fs.writeFileSync(
    path.join(spHome, "heartbeats.json"),
    JSON.stringify({ mcp: { lastSeenAt: new Date().toISOString(), kind: "mcp" } }),
  );
  const report = await runDoctor({ ...process.env, HOME: docHome, USERPROFILE: docHome, SLIMEPULSE_HOME: spHome });
  assert.equal(report.agents.length, 8);
  const agy = report.agents.find((a) => a.key === "antigravity");
  assert.ok(agy && agy.detected && agy.connected.mcp);
  assert.equal(report.recentHeartbeats.length, 1);
});

console.log("Running SlimePulse Skill, MCP, PR-Receipt & Doctor Hardening Suite...\n");
let failed = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}\n    ${err.stack?.split("\n").slice(0, 6).join("\n    ")}`);
  }
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\nSummary: ${tests.length - failed}/${tests.length} hardening checks passed.`);
process.exit(failed ? 1 : 0);
