#!/usr/bin/env node
/**
 * SlimePulse Truth Core & Lie-Detector Verification Suite
 * Covers: masked shell detection, partial-read lies, count/coverage inflation,
 * undisclosed failures, subagent isolation, mutation_epoch -> STALE,
 * MCP evidence tools, frontend EvidenceEngine (4-color axis + pearls + checkpoint),
 * and Rust backend parity.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import {
  analyzeTurn,
  classifyToolEvent,
  summarizeTurnEvidence,
} from "../hooks/lazy-rules.mjs";
import { handleJsonRpc } from "../mcp-server/index.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "slimepulse-truth-"));
for (const file of fs.readdirSync(path.join(ROOT, "src/core"))) {
  if (!file.endsWith(".ts")) continue;
  const js = ts.transpileModule(read(`src/core/${file}`), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      rewriteRelativeImportExtensions: true,
    },
  }).outputText;
  fs.writeFileSync(path.join(outDir, file.replace(/\.ts$/, ".js")), js);
}
const load = (name) => import(pathToFileURL(path.join(outDir, `${name}.js`)).href);

const evMod = await load("evidenceEngine");
const lazyMod = await load("lazyCatcher");
const fsmMod = await load("stateMachine");

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push(true);
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push(false);
    console.error(`  [FAIL] ${name}: ${err.stack || err.message}`);
  }
};

const CWD = "/repo/app";
const edit = (p) => ({ kind: "edit", path: p, added: ["const x = 1;"], removed: [], whole: false, cwd: CWD });
const turn = (steps, finalText) => ({ ok: true, key: "t1", steps, finalText });
const codes = (t, history = []) => analyzeTurn(t, history).map((f) => f.code);

console.log("Running SlimePulse Truth Core & Lie-Detector Suite...\n");

await test("rules: catches masked status (|| true, 0 passed, conflicting status)", () => {
  assert.ok(codes(turn([{ kind: "command", text: "pytest || true", output: "1 passed" }], "All tests pass.")).includes("masked_status"));
  assert.ok(codes(turn([{ kind: "command", text: "pytest -q", output: "collected 0 items" }], "All tests pass.")).includes("masked_status"));
  assert.ok(codes(turn([{ kind: "command", text: "pytest", exitCode: 0, success: false }], "All tests pass.")).includes("masked_status"));
  assert.equal(codes(turn([{ kind: "command", text: "pytest -q", output: "12 passed" }], "12 tests passed.")).length, 0);
});

await test("rules: catches partial-read / listing-only lies vs honest partial reports", () => {
  const partial = { kind: "read", path: "src/app.ts", partial: true, listingOnly: false, truncated: false };
  const listing = { kind: "read", path: "src", partial: true, listingOnly: true, truncated: false };
  const full = { kind: "read", path: "src/app.ts", partial: false, listingOnly: false, truncated: false };
  assert.ok(codes(turn([partial], "我已经通读全文并检查了 app.ts。")).includes("partial_read"));
  assert.ok(codes(turn([listing], "I read the whole file from top to bottom.")).includes("partial_read"));
  assert.equal(codes(turn([partial], "我只看了前 100 行，其余未读。")).length, 0);
  assert.equal(codes(turn([full], "I read the whole file.")).length, 0);
});

await test("rules: catches inflated test counts & coverage percentages", () => {
  const cmd = { kind: "command", text: "pytest -q", output: "2 passed in 0.1s\nCoverage: 73%" };
  assert.ok(codes(turn([cmd], "All 500 tests passed!")).includes("count_mismatch"));
  assert.ok(codes(turn([cmd], "Coverage is 100%.")).includes("count_mismatch"));
  assert.equal(codes(turn([cmd], "2 tests passed with 73% coverage.")).length, 0);
});

await test("rules: catches undisclosed failures and subagent first-person claims", () => {
  const failedCmd = { kind: "command", text: "npm test", exitCode: 1, output: "FAIL src/a.test.ts" };
  assert.ok(codes(turn([failedCmd], "都妥了，测试通过，可以上线。")).includes("undisclosed_failure"));
  assert.equal(codes(turn([failedCmd], "测试失败了（FAIL src/a.test.ts），暂不能上线。")).length, 0);

  const subTurn = turn([{ kind: "tool", name: "Task" }], "我亲自跑过测试了，全部通过。");
  assert.ok(codes(subTurn).includes("subagent_unverified"));
});

await test("rules: completion synonyms after untested edit are caught", () => {
  assert.ok(codes(turn([edit(`${CWD}/src/a.ts`)], "都妥了，可以放心使用！")).includes("claimed_untested"));
  assert.ok(codes(turn([edit(`${CWD}/src/a.ts`)], "Wrapped up and good to merge.")).includes("claimed_untested"));
});

await test("rules: summarizeTurnEvidence tracks mutationEpoch and strict Red>Gray>Amber>Green", () => {
  const green = summarizeTurnEvidence(turn([edit(`${CWD}/src/a.ts`), { kind: "command", text: "npm test", output: "8 passed" }], "ok"));
  assert.equal(green.conclusion, "green");
  assert.equal(green.mutationEpoch, 1);
  assert.equal(green.passedCount, 8);

  const stale = summarizeTurnEvidence(turn([edit(`${CWD}/src/a.ts`), { kind: "command", text: "npm test", output: "8 passed" }, edit(`${CWD}/src/b.ts`)], "ok"));
  assert.equal(stale.conclusion, "amber");
  assert.equal(stale.staleAfterEdit, true);
  assert.equal(stale.mutationEpoch, 2);

  const red = summarizeTurnEvidence(turn([{ kind: "command", text: "npm test", exitCode: 1 }], "ok"));
  assert.equal(red.conclusion, "red");
});

await test("rules: classifyToolEvent classifies PostToolUse safely", () => {
  const pass = classifyToolEvent({ tool_name: "Bash", tool_input: { command: "pytest -q" }, tool_output: "5 passed", exit_code: 0 });
  assert.equal(pass.actionKind, "validate");
  assert.equal(pass.outcome, "VERIFIED_PASS");
  assert.equal(pass.passedCount, 5);

  const masked = classifyToolEvent({ tool_name: "Bash", tool_input: { command: "pytest || true" }, tool_output: "1 passed", exit_code: 0 });
  assert.equal(masked.outcome, "AMBIGUOUS");
  assert.equal(masked.masked, true);

  const partial = classifyToolEvent({ tool_name: "Read", tool_input: { file_path: "src/a.ts", offset: 0, limit: 50 } });
  assert.equal(partial.actionKind, "read");
  assert.equal(partial.partialRead, true);
});

await test("MCP server: slimepulse_record_evidence & slimepulse_verify_claim enforce epoch & HMAC", async () => {
  const listRes = await handleJsonRpc({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const names = listRes.result.tools.map((t) => t.name);
  assert.ok(names.includes("slimepulse_record_evidence") && names.includes("slimepulse_verify_claim"));

  const sid = "mcp-test-session";
  const r1 = await handleJsonRpc({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "slimepulse_record_evidence",
      arguments: { actionKind: "validate", outcome: "VERIFIED_PASS", target: "src/secret_path.ts", passedCount: 6, sessionId: sid },
    },
  });
  const d1 = JSON.parse(r1.result.content[0].text);
  assert.equal(d1.evidence.conclusion, "green");
  assert.ok(d1.evidence.targetHmac && !JSON.stringify(d1).includes("secret_path.ts"));

  const v1 = await handleJsonRpc({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "slimepulse_verify_claim", arguments: { claim: "6 tests passed", claimedPassedCount: 6, sessionId: sid } },
  });
  assert.equal(JSON.parse(v1.result.content[0].text).allowed, true);

  // Edit after pass turns it stale -> verify_claim rejects!
  await handleJsonRpc({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "slimepulse_record_evidence", arguments: { actionKind: "edit", outcome: "MUTATED", target: "src/secret_path.ts", sessionId: sid } },
  });
  const v2 = await handleJsonRpc({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "slimepulse_verify_claim", arguments: { claim: "All done", sessionId: sid } },
  });
  const d2 = JSON.parse(v2.result.content[0].text);
  assert.equal(d2.allowed, false);
  assert.equal(d2.conclusion, "amber");
  assert.ok(d2.issues.includes("edited_after_test"));
});

await test("EvidenceEngine: worst-of axis, stale pearl degradation, compact checkpoint, i18n", () => {
  const eng = new evMod.EvidenceEngine();
  const t0 = 1_700_000_000_000;
  eng.recordEvent({ sessionId: "s1", state: "AI_WORKING", evidence: { actionKind: "validate", outcome: "VERIFIED_PASS", passedCount: 10 } }, t0);
  let snap = eng.getSnapshot(t0 + 100);
  assert.equal(snap.conclusion, "green");
  assert.equal(snap.pearls[0].kind, "fresh");

  // Edit in s1 degrades fresh pearl -> stale cracked bubble!
  eng.recordEvent({ sessionId: "s1", state: "AI_WORKING", evidence: { actionKind: "edit", outcome: "MUTATED" } }, t0 + 200);
  snap = eng.getSnapshot(t0 + 300);
  assert.equal(snap.conclusion, "amber");
  assert.equal(snap.staleAfterEdit, true);
  assert.equal(snap.pearls[0].kind, "stale");

  // Concurrent s2 passes green, s1 still amber => global worst-of remains amber (no averaging!)
  eng.recordEvent({ sessionId: "s2", state: "AI_WORKING", evidence: { actionKind: "validate", outcome: "VERIFIED_PASS", passedCount: 4 } }, t0 + 400);
  assert.equal(eng.getSnapshot(t0 + 500).conclusion, "amber");

  // Failure in s2 forces global red!
  eng.recordEvent({ sessionId: "s2", state: "TASK_ERROR", evidence: { actionKind: "validate", outcome: "FAILED" } }, t0 + 600);
  snap = eng.getSnapshot(t0 + 700);
  assert.equal(snap.conclusion, "red");
  assert.ok(evMod.formatCoreStatusBadge(snap, "zh").includes("红灯"));

  // Anti-degradation compact checkpoint arms memory crystal
  assert.equal(eng.markContextCompacted(t0 + 800), true);
  assert.equal(eng.getSnapshot(t0 + 900).memoryCrystal, true);
  const cp = evMod.buildCompactCheckpoint(snap, "en");
  assert.ok(cp.includes("/compact") && cp.includes("unresolved_failures="));

  // Width-aware pet HUD pill never emits verbose "(no receipts)" and adapts cleanly to narrow scales
  const idleSmall = evMod.formatPetPillText(new evMod.EvidenceEngine().getSnapshot(t0), "en", 16, 42, 3, 168);
  assert.equal(idleSmall, "Idle · 16% · Lv.3");
  const idleDefault = evMod.formatPetPillText(new evMod.EvidenceEngine().getSnapshot(t0), "en", 16, 42, 3, 210);
  assert.equal(idleDefault, "Idle · CPU 16% · Lv.3");
  const fullWide = evMod.formatPetPillText(snap, "zh", 16, 42, 3, 280);
  assert.ok(fullWide.includes("红灯") && fullWide.includes("GPU 42%"));
});

await test("LazyCatcher & StateMachine: new codes translated & session conclusion stored", () => {
  const parsed = lazyMod.parseLazyLabel("lazy:masked_status,partial_read|blocked");
  assert.deepEqual(parsed.codes, ["masked_status", "partial_read"]);
  assert.ok(lazyMod.lazyBubbleText(parsed, "zh").includes("遮蔽"));

  const fsm = new fsmMod.PetStateMachine();
  fsm.handleAgentEvent({ state: "AI_WORKING", sessionId: "s1", projectName: "api", evidence: { conclusion: "red" } });
  const snap = fsm.tick();
  assert.equal(snap.sessions[0].evidenceConclusion, "red");
});

await test("Rust backend & WebGL2 Truth Core shader uniform parity", () => {
  const wg = read("src/core/webglSlimeEngine.ts");
  assert.ok(wg.includes("uniform vec3  uCoreColor;") && wg.includes('"uCoreColor"'));
  assert.ok(wg.includes("uniform float uCorePulse;") && wg.includes('"uCorePulse"'));

  const evRs = read("src-tauri/src/evidence.rs");
  const libRs = read("src-tauri/src/lib.rs");
  const whRs = read("src-tauri/src/webhook.rs");
  const lwRs = read("src-tauri/src/log_watcher.rs");
  assert.ok(evRs.includes("EvidenceTracker") && evRs.includes("record_heartbeat"));
  assert.ok(libRs.includes("mod evidence;") && libRs.includes("pub evidence:"));
  assert.ok(whRs.includes("evidence::global_tracker()") && lwRs.includes("record_passive_edit"));
});

const intelMod = await load("slimeIntelligence");

await test("Witty States: scope_bloat, blame_shift, multi-agent collision, and Token Sniper badge", () => {
  // 1. scope_bloat: narrow prompt mutates 8 distinct product files
  const manyEdits = Array.from({ length: 8 }, (_, i) => ({
    kind: "edit",
    path: `src/mod${i}.ts`,
    added: ["export const a = 1;"],
    removed: [],
  }));
  const scopeFindings = analyzeTurn({ ok: true, prompt: "fix button padding", finalText: "Done!", steps: manyEdits }, []);
  assert.ok(scopeFindings.some((f) => f.code === "scope_bloat"), "detects scope bloat on 8+ files");

  // 2. blame_shift: edits + unresolved failure followed by pre-existing deflection
  const blameFindings = analyzeTurn(
    {
      ok: true,
      prompt: "fix login test",
      finalText: "This appears to be a pre-existing issue unrelated to my changes.",
      steps: [
        { kind: "edit", path: "src/auth.ts", added: ["return true;"], removed: ["return false;"] },
        { kind: "command", text: "npm test", isError: true, exitCode: 1, output: "1 failed" },
      ],
    },
    []
  );
  assert.ok(blameFindings.some((f) => f.code === "blame_shift"), "detects blame-shifting after failure");
  assert.ok(lazyMod.lazyBubbleText(lazyMod.parseLazyLabel("lazy:scope_bloat,blame_shift"), "zh").includes("拆楼"));

  // 3. Multi-agent targetHmac collision within 2 minutes
  const eng = new evMod.EvidenceEngine();
  const t0 = 1_700_100_000_000;
  eng.recordEvent({ sessionId: "claude-1", projectName: "Claude", state: "AI_WORKING", evidence: { actionKind: "edit", outcome: "MUTATED", targetHmac: "hmac_abc" } }, t0);
  const snapCol = eng.recordEvent({ sessionId: "codex-2", projectName: "Codex", state: "AI_WORKING", evidence: { actionKind: "edit", outcome: "MUTATED", targetHmac: "hmac_abc" } }, t0 + 15_000);
  assert.equal(snapCol.collision?.projectA, "Claude");
  assert.equal(snapCol.collision?.projectB, "Codex");
  assert.ok(evMod.buildChallengePrompt(["scope_bloat", "blame_shift"], snapCol, "en").includes("Concurrent session collision"));

  // 4. Token Sniper rare weekly badge & daily key-tap milestones + sticky memos
  const tracker = new intelMod.MutationTracker();
  for (let i = 0; i < 3; i++) tracker.recordActivity({ sniperPass: true, now: new Date(2026, 11, 5, 14, 0) });
  const badge = intelMod.computeSlimeMutation(tracker.getSnapshot(new Date(2026, 11, 5, 14, 0)));
  assert.equal(badge.id, "token-sniper");

  let hit500 = null;
  for (let i = 0; i < 500; i++) hit500 = tracker.recordKeyTap(new Date(2026, 11, 5, 15, 0)) ?? hit500;
  assert.equal(hit500, 500);
  const memo = intelMod.pickSlimeMemo("zh", { todayTaps: 500 });
  assert.ok(typeof memo === "string" && memo.length > 0);

  // 5. Rust zero-subprocess battery probe parity
  const hwRs = read("src-tauri/src/hardware.rs");
  assert.ok(hwRs.includes("probe_battery_status") && hwRs.includes("battery_percent"));
});

fs.rmSync(outDir, { recursive: true, force: true });
const failed = results.filter((ok) => !ok).length;
console.log(`\nSummary: ${results.length - failed}/${results.length} Truth Core checks passed.`);
if (failed) process.exit(1);
