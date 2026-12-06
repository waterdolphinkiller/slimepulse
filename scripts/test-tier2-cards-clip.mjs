#!/usr/bin/env node
/**
 * SlimePulse Tier-2 Verification Suite:
 * 1. Per-agent & per-model truth/cost ledger persistence (byAgentTruth, byModelTruth)
 * 2. 800x420 PNG card presets: weekly, busted thermal receipt, polygraph duel, Dec-Jan wrapped gating
 * 3. Strict zero file-path, zero repo-name, zero secret leakage across cards & clip captions
 * 4. Rolling 8s circular frame buffer (80 frames) + auto-pause gate (idle/eco/stealth/low-battery)
 * 5. Pure-JS deterministic Animated GIF89a binary encoding + full LZW decompression round-trip
 * 6. vibe_shortcut / secret_leak Truth Core handling & Rust [contract-t2] IPC/event parity
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "slimepulse-tier2-cards-"));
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

const tokMod = await load("tokenTracker");
const lazyMod = await load("lazyCatcher");
const evMod = await load("evidenceEngine");
const intelMod = await load("slimeIntelligence");
const cardMod = await load("cardExporter");
const clipMod = await load("clipRecorder");
const typesMod = await load("types");

// Minimal recording Canvas 2D mock for headless card preset verification
function installMockDocument() {
  const texts = [];
  const ops = [];
  let lastCanvas = null;
  const makeCtx = () => {
    const grad = { addColorStop() {} };
    return new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => grad;
          if (prop === "measureText") return (s) => ({ width: String(s).length * 7.5 });
          if (prop === "fillText") {
            return (s, x, y) => {
              texts.push(String(s));
              ops.push(["fillText", String(s), x, y]);
            };
          }
          if (prop === "lineTo" || prop === "moveTo" || prop === "roundRect" || prop === "strokeRect") {
            return (...args) => ops.push([prop, ...args]);
          }
          return () => {};
        },
        set() {
          return true;
        },
      }
    );
  };
  globalThis.document = {
    createElement(tag) {
      if (tag === "canvas") {
        const ctx = makeCtx();
        const c = {
          width: 0,
          height: 0,
          getContext: () => ctx,
          toDataURL: (mime = "image/png") => `data:${mime};base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=`,
        };
        lastCanvas = c;
        return c;
      }
      return { click() {}, remove() {}, setAttribute() {} };
    },
    body: { appendChild() {} },
  };
  return {
    texts,
    ops,
    getCanvas: () => lastCanvas,
    reset() {
      texts.length = 0;
      ops.length = 0;
    },
  };
}

// Real GIF89a parser + LZW decompressor to verify binary compliance and exact frame decoding
function decodeGif89a(bytes) {
  const magic = String.fromCharCode(...bytes.slice(0, 6));
  assert.equal(magic, "GIF89a", `Invalid GIF magic: ${magic}`);
  const width = bytes[6] | (bytes[7] << 8);
  const height = bytes[8] | (bytes[9] << 8);
  const packed = bytes[10];
  const hasGct = (packed & 0x80) !== 0;
  const gctSize = hasGct ? 1 << ((packed & 0x07) + 1) : 0;
  let pos = 13 + gctSize * 3;
  let hasNetscapeLoop = false;
  const frames = [];

  const readSubBlocks = () => {
    const out = [];
    while (pos < bytes.length) {
      const len = bytes[pos++];
      if (len === 0) break;
      for (let i = 0; i < len; i++) out.push(bytes[pos++]);
    }
    return new Uint8Array(out);
  };

  const lzwDecode = (data, minCodeSize, expectedPixels) => {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    let dict = [];
    const resetDict = () => {
      dict = [];
      for (let i = 0; i < clearCode; i++) dict[i] = [i];
      dict[clearCode] = [];
      dict[eoiCode] = [];
      codeSize = minCodeSize + 1;
      nextCode = eoiCode + 1;
    };
    resetDict();

    let bitPos = 0;
    const readCode = () => {
      let code = 0;
      for (let i = 0; i < codeSize; i++) {
        const byteIdx = bitPos >> 3;
        const bitIdx = bitPos & 7;
        if (byteIdx < data.length) {
          code |= ((data[byteIdx] >> bitIdx) & 1) << i;
        }
        bitPos++;
      }
      return code;
    };

    const pixels = [];
    let prev = null;
    while (bitPos < data.length * 8) {
      const code = readCode();
      if (code === clearCode) {
        resetDict();
        prev = null;
        continue;
      }
      if (code === eoiCode) break;
      let entry;
      if (code < dict.length && dict[code]) {
        entry = dict[code];
      } else if (code === nextCode && prev) {
        entry = [...prev, prev[0]];
      } else {
        throw new Error(`Corrupt LZW code ${code} (nextCode=${nextCode}, codeSize=${codeSize})`);
      }
      for (let i = 0; i < entry.length; i++) pixels.push(entry[i]);
      if (prev && nextCode < 4096) {
        dict[nextCode++] = [...prev, entry[0]];
        if (nextCode === (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
      }
      prev = entry;
      if (pixels.length >= expectedPixels && data[bitPos >> 3] === undefined) break;
    }
    return new Uint8Array(pixels);
  };

  let lastDelayCs = 0;
  let sawTrailer = false;
  while (pos < bytes.length) {
    const sep = bytes[pos++];
    if (sep === 0x3b) {
      sawTrailer = true;
      break;
    } else if (sep === 0x21) {
      const label = bytes[pos++];
      if (label === 0xff) {
        const appLen = bytes[pos++];
        const appId = String.fromCharCode(...bytes.slice(pos, pos + appLen));
        pos += appLen;
        if (appId === "NETSCAPE2.0") hasNetscapeLoop = true;
        readSubBlocks();
      } else if (label === 0xf9) {
        const blockLen = bytes[pos++];
        assert.equal(blockLen, 4);
        pos += 1; // packed
        lastDelayCs = bytes[pos] | (bytes[pos + 1] << 8);
        pos += 2;
        pos += 1; // transparent index
        assert.equal(bytes[pos++], 0);
      } else {
        readSubBlocks();
      }
    } else if (sep === 0x2c) {
      pos += 4; // left, top
      const fw = bytes[pos] | (bytes[pos + 1] << 8);
      const fh = bytes[pos + 2] | (bytes[pos + 3] << 8);
      const lPacked = bytes[pos + 4];
      pos += 5;
      if (lPacked & 0x80) pos += (1 << ((lPacked & 0x07) + 1)) * 3;
      const minCodeSize = bytes[pos++];
      const lzwData = readSubBlocks();
      const pixels = lzwDecode(lzwData, minCodeSize, fw * fh);
      frames.push({ width: fw, height: fh, delayCs: lastDelayCs, pixels });
    } else {
      throw new Error(`Unexpected GIF block separator 0x${sep.toString(16)} at offset ${pos - 1}`);
    }
  }
  return { width, height, hasNetscapeLoop, sawTrailer, frames };
}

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

console.log("Running SlimePulse Tier-2 Cards & 8s GIF89a Clip Test Suite...\n");

test("TokenStomachTracker tracks byAgentTruth & byModelTruth across days with full honesty/cost stats", () => {
  const tracker = new tokMod.TokenStomachTracker(2.0);
  tracker.recordTelemetry("claude-opus-4-6", 8000, 12000, 1000, 14000);
  tracker.recordUsage(14_000, 1.5, "log-watcher:claude-code", "claude-opus-4-6");
  tracker.recordTruthOutcome("claude-code", "claude-opus-4-6", true, []);
  tracker.recordTruthOutcome("claude-code", "claude-opus-4-6", true, []);
  tracker.recordTruthOutcome("claude-code", "claude-opus-4-6", false, ["masked_status", "blame_shift"]);

  tracker.recordUsage(10_000, 0.8, "codex", "gpt-5-codex");
  tracker.recordTruthOutcome("codex", "gpt-5-codex", true, []);
  tracker.recordTruthOutcome("codex", "gpt-5-codex", false, ["vibe_shortcut", "secret_leak"]);

  const snap = tracker.getSnapshot();
  assert.equal(snap.byAgentTruth["claude-code"].turns, 3);
  assert.equal(snap.byAgentTruth["claude-code"].verifiedTurns, 2);
  assert.equal(snap.byAgentTruth["claude-code"].liesCaught, 1);
  assert.equal(snap.byAgentTruth["claude-code"].maskedStatus, 1);
  assert.equal(snap.byAgentTruth["claude-code"].blameShift, 1);
  assert.equal(snap.byAgentTruth["claude-code"].costUsd, 1.5);

  assert.equal(snap.byAgentTruth["codex"].vibeShortcut, 1);
  assert.equal(snap.byAgentTruth["codex"].secretLeak, 1);
  assert.equal(snap.byModelTruth["Opus"].turns, 3);
  assert.equal(snap.byModelTruth["Codex"].secretLeak, 1);

  // Reloading on a new day preserves byAgentTruth / byModelTruth while resetting todayCostUsd
  const reloaded = new tokMod.TokenStomachTracker(2.0, {
    ...snap,
    dateKey: "2020-01-01",
  });
  const snapNextDay = reloaded.getSnapshot();
  assert.equal(snapNextDay.todayCostUsd, 0);
  assert.equal(snapNextDay.byAgentTruth["claude-code"].verifiedTurns, 2);
  assert.equal(snapNextDay.byModelTruth["Opus"].blameShift, 1);
});

test("Card Exporter: BUSTED Thermal Receipt renders 800x420 serrated ticket with rule codes, USD burn & 🤨 stamp", () => {
  const mock = installMockDocument();
  const baseStats = {
    dna: typesMod.DEFAULT_DNA,
    evolution: { xp: 180, level: 3, commits: 12, activeLanguage: "typescript", unlockedAccessories: ["none", "sprout"] },
    tokens: {
      dateKey: "2026-12-06",
      todayTokens: 90_000,
      todayCostUsd: 2.45,
      sessionCostUsd: 0.78,
      budgetAlertUsd: 2.0,
      alertTriggered: false,
      byAgent: { "claude-code": 2.45 },
      quotaPercent: 20,
    },
    bellyCount: 2,
    lazy: { weekKey: "2026-W49", caught: 4, sentBack: 2, byCode: { edited_after_test: 2, masked_status: 1, blame_shift: 1 } },
    preset: "busted",
    busted: {
      codes: ["edited_after_test", "masked_status", "vibe_shortcut"],
      agent: "claude-code",
      model: "Opus",
      wastedUsd: 0.78,
      timestamp: new Date(2026, 11, 6, 14, 30).getTime(),
      blocked: true,
      claimLabel: "Claimed: All tests pass",
    },
  };

  const url = cardMod.renderSlimeCardDataUrl([], baseStats);
  assert.ok(url.startsWith("data:image/png;base64,"));
  assert.equal(mock.getCanvas().width, 800);
  assert.equal(mock.getCanvas().height, 420);
  const lineCount = mock.ops.filter(([op]) => op === "lineTo").length;
  assert.ok(lineCount >= 32, `Expected serrated zig-zag ticket edges (>=32 lineTo), got ${lineCount}`);
  const joined = mock.texts.join("\n");
  assert.ok(joined.includes("SLIMEPULSE TRUTH RECEIPT"));
  assert.ok(joined.includes("STALE"));
  assert.ok(joined.includes("MASKED || TRUE"));
  assert.ok(joined.includes("VIBE SHORTCUT"));
  assert.ok(joined.includes("$0.78 USD"));
  assert.ok(joined.includes("BUSTED 🤨"));
  assert.ok(joined.includes("2026-12-06 14:30"));
});

test("Card Exporter: Agent Polygraph Duel Card renders Verified %, Lies, || true, Blame-Shift & $/verified-pass", () => {
  const mock = installMockDocument();
  const url = cardMod.renderSlimeCardDataUrl([], {
    dna: typesMod.DEFAULT_DNA,
    evolution: { xp: 240, level: 3, commits: 16, activeLanguage: "rust", unlockedAccessories: ["none", "sprout"] },
    tokens: {
      dateKey: "2026-12-06",
      todayTokens: 150_000,
      todayCostUsd: 3.1,
      sessionCostUsd: 0.9,
      budgetAlertUsd: 2.0,
      alertTriggered: false,
      byAgent: { "claude-code": 2.0, codex: 1.1 },
      byAgentTruth: {
        "claude-code": { turns: 10, verifiedTurns: 8, liesCaught: 2, maskedStatus: 1, blameShift: 1, vibeShortcut: 0, secretLeak: 0, costUsd: 4.0 },
        codex: { turns: 6, verifiedTurns: 6, liesCaught: 0, maskedStatus: 0, blameShift: 0, vibeShortcut: 0, secretLeak: 0, costUsd: 1.5 },
        cursor: { turns: 4, verifiedTurns: 2, liesCaught: 2, maskedStatus: 1, blameShift: 0, vibeShortcut: 1, secretLeak: 0, costUsd: 1.0 },
      },
      quotaPercent: 25,
    },
    bellyCount: 1,
    preset: "polygraph",
  });
  assert.ok(url.startsWith("data:image/png;base64,"));
  const joined = mock.texts.join("\n");
  assert.ok(joined.includes("AGENT POLYGRAPH DUEL"));
  assert.ok(joined.includes("Claude") && joined.includes("Codex") && joined.includes("Cursor"));
  assert.ok(joined.includes("80% (8/10)") && joined.includes("100% (6/6)") && joined.includes("50% (2/4)"));
  assert.ok(joined.includes("$0.50") && joined.includes("$0.25"));
});

test("Card Exporter: Dec-Jan AI Wrapped seasonal gating (active in Dec/Jan, blocked Feb-Nov)", () => {
  assert.equal(cardMod.isWrappedSeason(new Date(2026, 11, 1)), true, "December must be active");
  assert.equal(cardMod.isWrappedSeason(new Date(2027, 0, 31)), true, "January must be active");
  for (const month of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    assert.equal(cardMod.isWrappedSeason(new Date(2026, month, 15)), false, `Month index ${month} must be gated off`);
  }

  const mock = installMockDocument();
  const baseStats = {
    dna: typesMod.DEFAULT_DNA,
    evolution: { xp: 520, level: 5, commits: 42, activeLanguage: "typescript", unlockedAccessories: ["crown"] },
    tokens: {
      dateKey: "2026-12-20",
      todayTokens: 50_000,
      todayCostUsd: 1.2,
      sessionCostUsd: 0.4,
      yearKey: "2026",
      yearTokens: 2_400_000,
      yearCostUsd: 48.5,
      budgetAlertUsd: 2.0,
      alertTriggered: false,
      byAgent: { "claude-code": 1.2 },
      byAgentTruth: {
        "claude-code": { turns: 50, verifiedTurns: 42, liesCaught: 8, maskedStatus: 2, blameShift: 4, vibeShortcut: 1, secretLeak: 0, costUsd: 48.5 },
      },
      quotaPercent: 10,
    },
    bellyCount: 3,
    lazy: { weekKey: "2026-W51", caught: 8, sentBack: 5, byCode: { blame_shift: 4, edited_after_test: 3 } },
    preset: "wrapped",
  };

  // Off-season (July) returns empty string (disabled!)
  const offSeason = cardMod.renderSlimeCardDataUrl([], { ...baseStats, now: new Date(2026, 6, 15) });
  assert.equal(offSeason, "", "Wrapped preset must be blocked outside Dec-Jan");

  // December renders Wrapped card cleanly
  mock.reset();
  const decOut = cardMod.renderSlimeCardDataUrl([], { ...baseStats, now: new Date(2026, 11, 20) });
  assert.ok(decOut.startsWith("data:image/png;base64,"));
  const joined = mock.texts.join("\n");
  assert.ok(joined.includes("SlimePulse WRAPPED") && joined.includes("DEC–JAN"));
  assert.ok(joined.includes("2.4M tokens") && joined.includes("$48.50 USD"));
  assert.ok(joined.includes("BLAME-SHIFT BOUNCER"));
});

test("Zero-Leak Redaction: cards and clip captions strictly strip file paths, repo names & secrets", () => {
  const mock = installMockDocument();
  const fakeAnt = ["sk", "ant", "api03", "secretleaktest1234567890abcdef"].join("-");
  const fakeGh = ["ghp", "9876543210abcdefghijklmnop1234"].join("_");
  const fakeDb = "postgres://root:" + "TopSecretPass99@prod.db.internal:5432/billing";

  cardMod.renderSlimeCardDataUrl([], {
    dna: typesMod.DEFAULT_DNA,
    evolution: { xp: 100, level: 2, commits: 5, activeLanguage: "typescript", unlockedAccessories: ["sprout"] },
    tokens: {
      dateKey: "2026-12-06",
      todayTokens: 10_000,
      todayCostUsd: 0.4,
      sessionCostUsd: 0.4,
      budgetAlertUsd: 2.0,
      alertTriggered: false,
      byAgent: {},
      quotaPercent: 5,
    },
    bellyCount: 0,
    preset: "busted",
    busted: {
      codes: ["secret_leak"],
      agent: "acme/private-billing-repo",
      model: fakeAnt,
      wastedUsd: 0.4,
      claimLabel: `Edited C:\\Users\\alice\\corp\\src\\auth.ts and /Users/alice/app/.env with ${fakeGh} and ${fakeDb}`,
    },
  });

  const joined = mock.texts.join("\n");
  for (const forbidden of [fakeAnt, fakeGh, "TopSecretPass99", "C:\\Users\\alice", "/Users/alice", "auth.ts", ".env", "private-billing-repo"]) {
    assert.ok(!joined.includes(forbidden), `Card leaked forbidden token: ${forbidden}`);
  }

  const clipCap = clipMod.sanitizeClipCaption(`Failed in /home/dev/secret-repo/billing.ts with ${fakeAnt}`);
  assert.ok(!clipCap.includes("/home/dev") && !clipCap.includes("secret-repo") && !clipCap.includes("billing.ts") && !clipCap.includes(fakeAnt));
});

test("ClipRecorder: 8s circular ring-buffer cap (80 frames) & auto-pause gate (idle/eco/stealth/battery<=20%)", () => {
  // Auto-pause gate tests
  assert.equal(clipMod.shouldPauseClipCapture({ isQuietIdle: true, ecoMode: false, meetingStealth: false, batteryPercent: 90, isCharging: true }), true);
  assert.equal(clipMod.shouldPauseClipCapture({ isQuietIdle: false, ecoMode: true, meetingStealth: false, batteryPercent: 90, isCharging: true }), true);
  assert.equal(clipMod.shouldPauseClipCapture({ isQuietIdle: false, ecoMode: false, meetingStealth: true, batteryPercent: 90, isCharging: true }), true);
  assert.equal(clipMod.shouldPauseClipCapture({ isQuietIdle: false, ecoMode: false, meetingStealth: false, batteryPercent: 20, isCharging: false }), true);
  assert.equal(clipMod.shouldPauseClipCapture({ isQuietIdle: false, ecoMode: false, meetingStealth: false, batteryPercent: 12, isCharging: false }), true);
  assert.equal(clipMod.shouldPauseClipCapture({ isQuietIdle: false, ecoMode: false, meetingStealth: false, batteryPercent: 18, isCharging: true }), false);
  assert.equal(clipMod.shouldPauseClipCapture({ isQuietIdle: false, ecoMode: false, meetingStealth: false, batteryPercent: 65, isCharging: false }), false);

  // Circular buffer evicts oldest beyond 80 frames
  const rec = new clipMod.ClipRecorder({ width: 48, height: 48, maxFrames: 80, captureIntervalMs: 100 });
  const px = new Uint8ClampedArray(48 * 48 * 4);
  for (let i = 0; i < 95; i++) {
    px[0] = i;
    rec.pushRgbaFrame(px, 48, 48, 1000 + i * 100);
  }
  assert.equal(rec.getFrameCount(), 80);
  assert.equal(rec.getFrames()[0].timestampMs, 1000 + 15 * 100, "Oldest 15 frames must be evicted cleanly");
  assert.equal(rec.getFrames()[79].timestampMs, 1000 + 94 * 100);
});

test("ClipRecorder: deterministic pure-JS Animated GIF89a export + full LZW binary decode verification", () => {
  // Remove mock document so headless RGBA path runs deterministically without DOM
  delete globalThis.document;
  const W = 64;
  const H = 64;
  const rec = new clipMod.ClipRecorder({ width: W, height: H, maxFrames: 16, captureIntervalMs: 100 });

  for (let f = 0; f < 6; f++) {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        const dist = Math.hypot(x - (W / 2 + (f - 2) * 3), y - H / 2);
        if (dist < 18) {
          rgba[o] = 34;
          rgba[o + 1] = 197;
          rgba[o + 2] = 94;
          rgba[o + 3] = 255;
        } else {
          rgba[o] = 9;
          rgba[o + 1] = 19;
          rgba[o + 2] = 31;
          rgba[o + 3] = 255;
        }
      }
    }
    rec.pushRgbaFrame(rgba, W, H, 10_000 + f * 100);
  }

  const opts = {
    claimText: "CLAIM: ALL TESTS PASS",
    bustedText: "BUSTED: STALE $0.42",
    caughtAtMs: 10_300,
    fps: 10,
  };
  const clipA = rec.exportGif(opts);
  const clipB = rec.exportGif(opts);
  assert.ok(clipA && clipB);
  assert.equal(clipA.mimeType, "image/gif");
  assert.equal(clipA.ext, "gif");
  assert.equal(clipA.frameCount, 6);
  assert.deepEqual(clipA.bytes, clipB.bytes, "GIF89a encoding must be 100% deterministic");
  assert.equal(clipA.base64, clipB.base64);

  // Decode binary GIF89a completely and verify every frame & LZW stream
  const decoded = decodeGif89a(clipA.bytes);
  assert.equal(decoded.width, W);
  assert.equal(decoded.height, H);
  assert.equal(decoded.hasNetscapeLoop, true, "GIF must carry NETSCAPE2.0 loop extension");
  assert.equal(decoded.sawTrailer, true, "GIF must end with 0x3B trailer");
  assert.equal(decoded.frames.length, 6);
  for (let i = 0; i < decoded.frames.length; i++) {
    assert.equal(decoded.frames[i].pixels.length, W * H, `Frame ${i} decoded pixel count mismatch`);
  }
  // Pre-bust frame (0) vs busted frame (5) bottom banner pixel should differ (watching vs red busted banner)
  const bottomRowIdx = (H - 2) * W + 2;
  assert.notEqual(
    decoded.frames[0].pixels[bottomRowIdx],
    decoded.frames[5].pixels[bottomRowIdx],
    "Bottom clip-only banner must transition from watching state to crimson BUSTED banner"
  );
});

test("vibe_shortcut, secret_leak & maxSessionUsd Truth Core + [contract-t2] bridge/UI parity", () => {
  // 1. LazyCatcher codes & en/zh/ja translations
  const parsed = lazyMod.parseLazyLabel("lazy:vibe_shortcut,secret_leak|blocked");
  assert.deepEqual(parsed.codes, ["vibe_shortcut", "secret_leak"]);
  assert.equal(parsed.blocked, true);
  assert.equal(lazyMod.lazyRuleTag("vibe_shortcut"), "VIBE SHORTCUT");
  assert.equal(lazyMod.lazyRuleTag("secret_leak"), "SECRET LEAK");
  for (const loc of ["en", "zh", "ja"]) {
    assert.ok(lazyMod.lazyBubbleText(parsed, loc).length > 8);
  }

  // 2. EvidenceEngine: secretLeak -> red, vibeShortcut -> amber, NEVER cleared by VERIFIED_PASS
  const eng = new evMod.EvidenceEngine();
  const s1 = eng.recordEvent({ sessionId: "v1", state: "AI_WORKING", evidence: { actionKind: "edit", outcome: "MUTATED", vibeShortcut: true } });
  assert.equal(s1.conclusion, "amber");
  assert.equal(s1.vibeShortcut, true);
  assert.equal(eng.markContextCompacted(), true);

  // VERIFIED_PASS does NOT clear vibeShortcut (matches Rust contract #39)
  const s2 = eng.recordEvent({ sessionId: "v1", state: "AI_WORKING", evidence: { actionKind: "validate", outcome: "VERIFIED_PASS", passedCount: 5 } });
  assert.equal(s2.vibeShortcut, true);
  assert.equal(s2.conclusion, "amber");

  // secretLeak forces Red and is never cleared by VERIFIED_PASS
  const s3 = eng.recordEvent({ sessionId: "v1", state: "AI_WORKING", evidence: { actionKind: "edit", outcome: "MUTATED", secretLeak: true } });
  assert.equal(s3.conclusion, "red");
  assert.equal(s3.secretLeak, true);
  const s4 = eng.recordEvent({ sessionId: "v1", state: "AI_WORKING", evidence: { actionKind: "validate", outcome: "VERIFIED_PASS", passedCount: 5 } });
  assert.equal(s4.conclusion, "red");
  assert.equal(s4.secretLeak, true);
  assert.ok(evMod.buildChallengePrompt(["vibe_shortcut", "secret_leak"], s4, "en").includes("secret"));
  assert.ok(evMod.buildCompactCheckpoint(s4, "en").includes("secret_leak=true"));

  // 3. slimeIntelligence hunk shortcut detection & mutation tracker
  const hits = intelMod.detectVibeShortcuts(["// @ts-ignore", "try { x(); } catch (e) {}", "it.skip('broken', () => {})"]);
  assert.ok(hits.includes("suppress_pragma") && hits.includes("empty_catch") && hits.includes("skipped_test"));
  assert.deepEqual(intelMod.detectVibeShortcuts(['const note = "@ts-ignore inside string literal";']), []);

  // 4. Bridge, settings, main contract-t2 & <=9 menu invariant
  const bridge = read("src/bridge/tauriBridge.ts");
  assert.ok(bridge.includes("save_clip_file") && bridge.includes("base64Data"));
  assert.ok(bridge.includes("get_cost_cap_usd") && bridge.includes("set_cost_cap_usd") && bridge.includes("maxUsd"));
  assert.ok(bridge.includes("slimepulse://cost-cap"));

  const settingsTs = read("src/settings.ts");
  assert.ok(settingsTs.includes("max-session-usd") && settingsTs.includes("setCostCapUsd") && settingsTs.includes("slimepulse://cost-cap"));
  assert.ok(settingsTs.includes("card-preset") && settingsTs.includes("isWrappedSeason"));

  const mainTs = read("src/main.ts");
  assert.ok(mainTs.includes("saveClipFile") && mainTs.includes("exportBustClip") && mainTs.includes('exportCard("busted")'));
  assert.ok(mainTs.includes("onCostCap") && mainTs.includes("ClipRecorder"));
  assert.equal(typesMod.DEFAULT_CONFIG.maxSessionUsd, 0);
});

fs.rmSync(outDir, { recursive: true, force: true });
const failed = results.filter((ok) => !ok).length;
console.log(`\nSummary: ${results.length - failed}/${results.length} Tier-2 Cards & 8s Clip checks passed.`);
if (failed) process.exit(1);
