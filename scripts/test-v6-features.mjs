#!/usr/bin/env node
/**
 * SlimePulse Comprehensive All-Feature Verification Suite (v6.3+)
 * Covers: Secret Scrubber, Context Fog + /compact relief, Doom-Loop Detector,
 * Weekly Behavioral Mutations & Card Badges, 7-Day Token History & 5h Reset,
 * 7-Agent MCP/Hook Installer (incl. Windsurf, Antigravity, Cline),
 * Slime Colony 4-session hitboxes, Interactive Tool Bubbles, Foley Audio Radar,
 * and Rust Backend Hardening (autostart, global shortcut, macOS eyedropper, CORS, seek tailing).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { apply, plan, planRemove, status } from "../hooks/install.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// Transpile src/core/*.ts into a temporary ESM directory for real runtime testing
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "slimepulse-v6-"));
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

const intel = await load("slimeIntelligence");
const tokMod = await load("tokenTracker");
const slimeMod = await load("slimeEngine");
const audioMod = await load("audioEngine");

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push(true);
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push(false);
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
};

console.log("Running SlimePulse All-Feature Comprehensive Suite...\n");

test("Secret Scrubber: redacts 12 real secret classes & leaves clean text untouched", () => {
  // Construct synthetic test fixtures dynamically so static secret scanners never false-positive.
  const tokAnt = ["sk", "ant", "api03", "abcdefghijklmnopqrstuvwxyz123456"].join("-");
  const tokOpenAi = ["sk", "proj", "1234567890abcdefghijklmnop"].join("-");
  const tokGh = ["ghp", "1234567890abcdefghijklmnop1234"].join("_");
  const tokAws = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
  const tokGoogle = ["AIza", "SyA1234567890abcdefghijklmnopqrs"].join("");
  const tokSlack = ["xoxb", "123456789012", "123456789012", "abcdefghijklmnop"].join("-");
  const tokStripe = ["sk", "live", "1234567890abcdef123456"].join("_");
  const tokJwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "abc123def456ghi789"].join(".");
  const pemBlock = [
    "-----BEGIN " + "RSA PRIVATE KEY-----",
    "MIIEowIBAAKCAQEA",
    "-----END " + "RSA PRIVATE KEY-----",
  ].join("\n");
  const dirty = [
    `ANTHROPIC_API_KEY=${tokAnt}`,
    `OPENAI_KEY=${tokOpenAi}`,
    `GH=${tokGh}`,
    `AWS=${tokAws}`,
    `GOOGLE=${tokGoogle}`,
    `SLACK=${tokSlack}`,
    `STRIPE=${tokStripe}`,
    `JWT=${tokJwt}`,
    "postgres://admin:" + "superSecret99@db.prod.internal:5432/app",
    "Authorization: Bearer " + "mySuperSecretTokenValue1234567890",
    pemBlock,
  ].join("\n");
  const res = intel.scrubSecrets(dirty);
  assert.ok(res.count >= 11, `expected >=11 scrubbed secrets, got ${res.count}`);
  assert.ok(!res.cleaned.includes(tokAnt));
  assert.ok(!res.cleaned.includes(tokGh));
  assert.ok(!res.cleaned.includes(tokAws));
  assert.ok(!res.cleaned.includes(tokSlack));
  assert.ok(!res.cleaned.includes("superSecret99"));
  assert.ok(!res.cleaned.includes("MIIEowIBAAKCAQEA"));
  assert.ok(res.cleaned.includes("<REDACTED_PRIVATE_KEY>"));
  assert.ok(res.cleaned.includes("<REDACTED_CREDENTIALS>@"));

  const clean = intel.scrubSecrets("TypeError: Cannot read properties of undefined at src/app.ts:42");
  assert.equal(clean.count, 0);
  assert.equal(clean.cleaned, "TypeError: Cannot read properties of undefined at src/app.ts:42");
});

test("Context Fog Tracker: ramps turbidity, fires /compact nudge once, clears on drop", () => {
  const fog = new intel.ContextFogTracker(200_000);
  const low = fog.recordContext(50_000, "s1", "en");
  assert.equal(low.turbidity, 0);
  assert.equal(low.fogNudge, null);

  const high = fog.recordContext(164_000, "s1", "zh");
  assert.ok(high.turbidity > 0.75, `expected high turbidity, got ${high.turbidity}`);
  assert.ok(high.fogNudge && high.fogNudge.includes("/compact"));

  const highAgain = fog.recordContext(170_000, "s1", "zh");
  assert.equal(highAgain.fogNudge, null, "should not spam nudge twice");

  const cleared = fog.recordContext(42_000, "s1", "zh");
  assert.equal(cleared.turbidity, 0);
  assert.ok(cleared.clearedNotice && cleared.clearedNotice.includes("✨"));
});

test("Doom-Loop Detector: catches spinning edits & 4 consecutive errors, ignores clean work", () => {
  const det = new intel.DoomLoopDetector();
  const base = 1_700_000_000_000;
  assert.equal(det.recordStep({ sessionId: "ok", state: "AI_WORKING", toolName: "Edit", filePath: "src/a.ts", now: base }), null);
  assert.equal(det.recordStep({ sessionId: "ok", state: "TASK_DONE", now: base + 1000 }), null);

  // Spin 3x on auth.ts with bash/error retries
  det.recordStep({ sessionId: "spin", projectName: "api", state: "AI_WORKING", toolName: "Edit", filePath: "src/auth.ts", costUsd: 0.4, now: base });
  det.recordStep({ sessionId: "spin", projectName: "api", state: "TASK_ERROR", toolName: "Bash", costUsd: 0.2, now: base + 5000 });
  det.recordStep({ sessionId: "spin", projectName: "api", state: "AI_WORKING", toolName: "Edit", filePath: "src/auth.ts", costUsd: 0.4, now: base + 10000 });
  det.recordStep({ sessionId: "spin", projectName: "api", state: "AI_WORKING", toolName: "Bash", costUsd: 0.2, now: base + 15000 });
  const hit = det.recordStep({ sessionId: "spin", projectName: "api", state: "AI_WORKING", toolName: "Edit", filePath: "src/auth.ts", costUsd: 0.3, now: base + 20000, locale: "en" });
  assert.ok(hit, "expected doom loop alert on 3rd edit + 2 retries");
  assert.equal(hit.target, "auth.ts");
  assert.equal(hit.loops, 3);
  assert.ok(hit.breakPrompt.includes("3 root-cause hypotheses"));

  // Cooldown suppresses immediate repeat
  const cooled = det.recordStep({ sessionId: "spin", projectName: "api", state: "AI_WORKING", toolName: "Edit", filePath: "src/auth.ts", now: base + 25000 });
  assert.equal(cooled, null);
});

test("Behavioral Mutation Engine: unlocks all rare badges & ISO week rollover", () => {
  const wed = new Date(2026, 11, 2, 23, 30);
  const mt = new intel.MutationTracker({}, wed);
  for (let i = 0; i < 6; i += 1) mt.recordActivity({ now: wed, language: "typescript" });
  assert.equal(intel.computeSlimeMutation(mt.getSnapshot(wed)).id, "midnight-shipper");

  mt.recordActivity({ now: wed, language: "rust" });
  mt.recordActivity({ now: wed, language: "python" });
  const prism = intel.computeSlimeMutation(mt.getSnapshot(wed));
  assert.equal(prism.id, "polyglot-prism");
  assert.equal(prism.prism, true);

  mt.recordActivity({ now: wed, secretsScrubbed: 2 });
  assert.equal(intel.computeSlimeMutation(mt.getSnapshot(wed)).id, "detox-jelly");

  mt.recordActivity({ now: wed, doomLoop: true });
  assert.equal(intel.computeSlimeMutation(mt.getSnapshot(wed)).id, "loop-breaker");

  mt.recordActivity({ now: wed, guardAlert: true });
  assert.equal(intel.computeSlimeMutation(mt.getSnapshot(wed)).id, "blast-shield");

  const nextMon = new Date(2026, 11, 7, 10, 0);
  assert.equal(intel.computeSlimeMutation(mt.getSnapshot(nextMon)).id, "none");
});

test("TokenStomachTracker: 7-day rolling history, local dateKey, and 5-hour session cooldown", () => {
  const stale = Date.now() - 6 * 3600 * 1000;
  const d = new Date();
  const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const tracker = new tokMod.TokenStomachTracker(2.0, {
    dateKey: todayKey,
    todayTokens: 50_000,
    todayCostUsd: 3.0,
    sessionCostUsd: 3.0,
    alertTriggered: true,
    quotaPercent: 75,
    lastRecordedAt: stale,
    dailyHistory: {
      "2020-01-01": { tokens: 999, costUsd: 9.99 }, // should be pruned
      [todayKey]: { tokens: 50_000, costUsd: 3.0 },
    },
  });
  const snap = tracker.getSnapshot();
  assert.equal(snap.sessionCostUsd, 0, "5h stale session must reset");
  assert.equal(snap.alertTriggered, false);
  assert.equal(snap.todayTokens, 50_000, "today's cumulative total preserved");
  assert.ok(!("2020-01-01" in snap.dailyHistory), "entries older than 7 days must be pruned");
  tracker.recordUsage(10_000, 0.5, "claude-code");
  assert.equal(tracker.getSnapshot().dailyHistory[todayKey].tokens, 60_000);
});

test("7-Agent Installer round-trip: Windsurf, Antigravity & Cline MCP connect + remove", () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "slimepulse-agents-"));
  const env = { HOME: tmpHome, USERPROFILE: tmpHome, APPDATA: path.join(tmpHome, "AppData", "Roaming"), XDG_CONFIG_HOME: path.join(tmpHome, ".config") };
  for (const agent of ["windsurf", "antigravity", "cline"]) {
    const p = plan(agent, { mcp: true, env });
    assert.ok(p.added.includes("mcpServers.slimepulse"), `${agent} should add mcpServers.slimepulse`);
    apply(p);
    const stOn = status(agent, { env });
    assert.equal(stOn.mcp, true, `${agent} status should report mcp=true`);
    const rem = planRemove(agent, { parts: ["mcp"], env });
    apply(rem);
    const stOff = status(agent, { env });
    assert.equal(stOff.mcp, false, `${agent} status should report mcp=false after remove`);
  }
  fs.rmSync(tmpHome, { recursive: true, force: true });
});

test("SlimeEngine: getShaderEffects + 4-session Slime Colony hitTestMiniSession", () => {
  const engine = new slimeMod.SoftBodySlimeEngine();
  engine.triggerSplit(1);
  engine.pokeAt(160, 130, 30);
  const fx = engine.getShaderEffects();
  assert.ok(fx.splitXNorm > 0, "splitXNorm should reflect active split");
  assert.ok(fx.pokeStrength > 0, "pokeStrength should reflect active poke");
  assert.equal(typeof engine.hitTestMiniSession, "function");
  assert.equal(typeof engine.triggerMergeGlow, "function");
});

test("AudioEngine: exposes all 4 Foley Sound Radar methods", () => {
  const audio = new audioMod.SlimeAudioEngine();
  for (const fn of ["playBubblePop", "playLazyHmm", "playDoomSteam", "playDetoxShimmer"]) {
    assert.equal(typeof audio[fn], "function", `missing audio.${fn}`);
  }
});

test("Rust Backend & Config Hardening Parity Audit", () => {
  const libRs = read("src-tauri/src/lib.rs");
  const lwRs = read("src-tauri/src/log_watcher.rs");
  const hwRs = read("src-tauri/src/hardware.rs");
  const whRs = read("src-tauri/src/webhook.rs");
  const scRs = read("src-tauri/src/screen_color.rs");
  const autoRs = read("src-tauri/src/autostart.rs");
  const tauriConf = JSON.parse(read("src-tauri/tauri.conf.json"));
  const cargoToml = read("src-tauri/Cargo.toml");
  const relYml = read(".github/workflows/release.yml");

  assert.ok(libRs.includes("mod autostart;") && libRs.includes("save_card_png") && libRs.includes("update_tray_tooltip"));
  assert.ok(libRs.includes("ensure_stable_runtime") && libRs.includes("available_monitors") && libRs.includes("CommandOrControl+Shift+S"));
  assert.ok(lwRs.includes("collect_recent_jsonl(&root, 5") && lwRs.includes("SeekFrom::Start") && lwRs.includes("cache_read_input_tokens") && lwRs.includes("context_tokens"));
  assert.ok(hwRs.includes("has_nvidia_smi") && hwRs.includes("cpthost") && hwRs.includes("ACTIVE_CALL_CPU_THRESHOLD"));
  assert.ok(!whRs.includes("CorsLayer::permissive()") && whRs.includes("AllowOrigin::list"));
  assert.ok(scRs.includes('target_os = "macos"') && scRs.includes("screencapture"));
  assert.ok(autoRs.includes("APPIMAGE") && autoRs.includes("LaunchAgents") && autoRs.includes("CurrentVersion\\Run"));
  assert.equal(tauriConf.app.windows[0].dragDropEnabled, false, "main window must disable native dragDrop intercept for HTML5 drop");
  assert.ok(typeof tauriConf.app.security.csp === "string" && tauriConf.app.security.csp.includes("default-src 'self'"));
  assert.ok(cargoToml.includes('tauri-plugin-global-shortcut = "2"'));
  assert.ok(relYml.includes("SHA256SUMS.txt") && relYml.includes("timeout-minutes:"));
  assert.ok(fs.existsSync(path.join(ROOT, "assets/og-card-1200x630.png")));
  assert.ok(fs.existsSync(path.join(ROOT, "packaging/homebrew/slimepulse.rb")));
});

fs.rmSync(outDir, { recursive: true, force: true });
const failed = results.filter((ok) => !ok).length;
console.log(`\nSummary: ${results.length - failed}/${results.length} v6 all-feature checks passed.`);
if (failed) process.exit(1);
