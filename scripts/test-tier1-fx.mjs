#!/usr/bin/env node
/**
 * SlimePulse Tier-1 FX, Contract, Shader Signals & Telemetry Verification Suite
 * Covers: Creator Mode contract & i18n, gentle SubagentStart uSplitX mitosis,
 * CareCoach typingCadence -> uBass bounds, expanded LANGUAGE_TINTS table,
 * computeSlimeMutation uPrism non-shadowing, TokenStomachTracker model + cacheHitRatio,
 * formatPetPillText telemetry cues, PreCompact debt lock, and git commit/push/pr XP matching.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "slimepulse-tier1-fx-"));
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

const typesMod = await load("types");
const i18nMod = await load("i18n");
const labMod = await load("labStrings");
const evoMod = await load("evolution");
const intelMod = await load("slimeIntelligence");
const careMod = await load("careNudges");
const slimeMod = await load("slimeEngine");
const tokMod = await load("tokenTracker");
const evMod = await load("evidenceEngine");

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push(true);
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push(false);
    console.error(`  [FAIL] ${name}: ${err.stack || err.message}`);
  }
};

console.log("Running SlimePulse Tier-1 FX & Telemetry Test Suite...\n");

test("Creator Mode contract alignment across types, bridge, i18n, labStrings & main/settings", () => {
  assert.equal(typesMod.DEFAULT_CONFIG.creatorMode, true);
  const bridge = read("src/bridge/tauriBridge.ts");
  assert.ok(bridge.includes("get_creator_mode") && bridge.includes("set_creator_mode"));
  assert.ok(bridge.includes("slimepulse://creator-mode"));
  for (const loc of ["en", "zh", "ja"]) {
    const s = i18nMod.getStrings(loc);
    assert.ok(s.bubbles.creator?.label && s.say.creatorOn && s.say.creatorOff && s.say.creatorRecording);
    const l = labMod.getLabStrings(loc);
    assert.ok(l.creatorMode && l.creatorModeHint);
    assert.ok(!l.stealthHint.includes("OBS"), `${loc}.stealthHint should no longer claim OBS triggers stealth by default`);
  }
  const mainTs = read("src/main.ts");
  assert.ok(mainTs.includes("onCreatorMode") && mainTs.includes("recordingActive") && mainTs.includes("creator-mode"));
  const setTs = read("src/settings.ts");
  assert.ok(setTs.includes("getCreatorMode") && setTs.includes("setCreatorMode") && setTs.includes("slimepulse://creator-mode"));
});

test("SubagentStart gentle uSplitX mitosis pulse stays bounded and merges back", () => {
  const engine = new slimeMod.SoftBodySlimeEngine();
  engine.triggerSplit(1, 0.58);
  const fxStart = engine.getShaderEffects();
  assert.ok(fxStart.splitXNorm > 0 && fxStart.splitXNorm < 0.3, `expected gentle initial splitXNorm, got ${fxStart.splitXNorm}`);
  const dummyCtx = {
    canvas: { width: 280, height: 280 },
    save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {}, roundRect() {},
    fill() {}, stroke() {}, clip() {}, fillRect() {}, fillText() {}, translate() {}, rotate() {}, scale() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const snap = {
    state: "AI_JUGGLING", bubbleText: null, subagentCount: 1, sessions: [],
    approvalSession: null, digestingLabel: null,
    metrics: { cpuPercent: 10, memoryPercent: 30, gpuPercent: null },
    lastPaw: "left", needsApproval: false, consecutiveErrors: 0, empathyMode: false,
  };
  let maxSplit = 0;
  let now = 1000;
  for (let i = 0; i < 120; i += 1) {
    now += 16;
    engine.render(dummyCtx, snap, typesMod.DEFAULT_DNA, now, 16, 0, 0);
    maxSplit = Math.max(maxSplit, Math.abs(engine.getShaderEffects().splitXNorm));
  }
  assert.ok(maxSplit > 0.25 && maxSplit < 0.65, `gentle split should stay under 0.65, got ${maxSplit}`);
  assert.equal(engine.getShaderEffects().splitXNorm, 0, "gentle split should merge back to 0 within 2s");
});

test("CareCoach typingCadence maps keystroke rhythm to smooth 0..1 and decays on idle", () => {
  const coach = new careMod.CareCoach({ style: "sassy", sitMinutes: 45, waterMinutes: 60 });
  const t0 = 1_700_000_000_000;
  assert.equal(coach.typingCadence(t0), 0);
  for (let i = 0; i < 14; i += 1) {
    coach.recordInput(t0 + i * 160, true);
  }
  const active = coach.typingCadence(t0 + 2200);
  assert.ok(active >= 0.45 && active <= 1.0, `expected smooth active cadence, got ${active}`);
  const fading = coach.typingCadence(t0 + 4300);
  assert.ok(fading > 0 && fading < active, `expected cadence to fade smoothly, got ${fading}`);
  assert.equal(coach.typingCadence(t0 + 5600), 0, "cadence must return to 0 after >=3.2s idle");
});

test("LANGUAGE_TINTS uniform mapping table expands beyond 4 languages cleanly", () => {
  const evo = new evoMod.SlimeEvolutionEngine();
  const cases = [
    ["src-tauri/src/lib.rs", "rust"],
    ["Cargo.toml", "rust"],
    ["scripts/audit.py", "python"],
    ["pyproject.toml", "python"],
    ["src/main.ts", "typescript"],
    ["site/app.jsx", "javascript"],
    ["cmd/api/main.go", "go"],
    ["native/engine.cpp", "cpp"],
    ["src/Main.java", "java"],
    ["app/MainActivity.kt", "kotlin"],
    ["Sources/App.swift", "swift"],
    ["Program.cs", "csharp"],
    ["app/models/user.rb", "ruby"],
    ["public/index.php", "php"],
    ["scripts/deploy.sh", "shell"],
    ["db/schema.sql", "sql"],
    ["site/styles.css", "web"],
  ];
  for (const [filePath, expected] of cases) {
    const detected = evo.detectLanguageFromPath(filePath);
    assert.equal(detected, expected, `expected ${filePath} -> ${expected}, got ${detected}`);
    assert.ok(Array.isArray(evoMod.LANGUAGE_TINTS[detected]), `missing RGB tint for ${detected}`);
  }
  assert.ok(Object.keys(evoMod.LANGUAGE_TINTS).length >= 15);
});

test("computeSlimeMutation never lets guardAlerts shadow uPrism once 3+ languages absorbed", () => {
  const wed = new Date(2026, 11, 2, 14, 0);
  const mt = new intelMod.MutationTracker({}, wed);
  mt.recordActivity({ now: wed, language: "typescript" });
  mt.recordActivity({ now: wed, language: "rust" });
  mt.recordActivity({ now: wed, language: "python" });
  mt.recordActivity({ now: wed, guardAlert: true });
  const badge = intelMod.computeSlimeMutation(mt.getSnapshot(wed));
  assert.equal(badge.id, "blast-shield");
  assert.equal(badge.prism, true, "guardAlerts must NOT shadow uPrism rainbow Fresnel");
});

test("TokenStomachTracker consumes model & cacheReadTokens and feeds HUD pill cleanly", () => {
  const tracker = new tokMod.TokenStomachTracker(2.0);
  tracker.recordUsage(20_000, 0.08, "log-watcher:claude-code");
  const tel = tracker.recordTelemetry("claude-sonnet-4-5-20250929", 16_000, 18_000, 1_000, 20_000);
  assert.equal(tel.model, "claude-sonnet-4-5-20250929");
  assert.ok(tel.cacheHitRatio && Math.abs(tel.cacheHitRatio - 16_000 / 18_000) < 0.01);
  assert.equal(tracker.getShortModelName(), "Sonnet");

  const eng = new evMod.EvidenceEngine();
  eng.recordEvent({ sessionId: "s1", state: "AI_WORKING", evidence: { actionKind: "validate", outcome: "VERIFIED_PASS", passedCount: 7 } });
  const snap = eng.getSnapshot();
  const wide = evMod.formatPetPillText(snap, "en", 14, null, 2, 280, {
    model: tracker.getShortModelName(),
    cacheHitRatio: tracker.getCacheHitRatio(),
  });
  assert.ok(wide.includes("Sonnet") && wide.includes("89%⚡"), `expected model + cache pill, got "${wide}"`);
  const tiny = evMod.formatPetPillText(snap, "en", 14, null, 2, 168, {
    model: tracker.getShortModelName(),
    cacheHitRatio: tracker.getCacheHitRatio(),
  });
  assert.equal(tiny, "Verified · 14% · Lv.2");
});

test("PreCompact debt crystal lock & git commit/push/pr XP matching", () => {
  const eng = new evMod.EvidenceEngine();
  eng.recordEvent({ sessionId: "c1", state: "AI_WORKING", evidence: { actionKind: "edit", outcome: "MUTATED" } });
  eng.recordEvent({ sessionId: "c1", state: "AI_THINKING", hookEvent: "PreCompact", evidence: { actionKind: "compact" } });
  assert.equal(eng.markContextCompacted(), false, "gray untested-only session without stale/fail/subagent/masked has no amber/red debt");

  eng.recordEvent({ sessionId: "c1", state: "AI_WORKING", evidence: { actionKind: "validate", outcome: "VERIFIED_PASS", passedCount: 5 } });
  eng.recordEvent({ sessionId: "c1", state: "AI_WORKING", evidence: { actionKind: "edit", outcome: "MUTATED" } });
  assert.equal(eng.markContextCompacted(), true, "stale after edit locks memory crystal on PreCompact");

  const mainTs = read("src/main.ts");
  assert.ok(mainTs.includes("payload.gitAction") && mainTs.includes("PreCompact"));
  assert.ok(/\b(commit|push|pr)\b/i.test("Done (commit)! +40 XP"));
  assert.ok(/\b(commit|push|pr)\b/i.test("Done (pr)! +40 XP"));
  assert.ok(!/\b(commit|push|pr)\b/i.test("Done! Progress saved"));
});

fs.rmSync(outDir, { recursive: true, force: true });
const failed = results.filter((ok) => !ok).length;
console.log(`\nSummary: ${results.length - failed}/${results.length} Tier-1 FX & Telemetry checks passed.`);
if (failed) process.exit(1);
