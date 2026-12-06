#!/usr/bin/env node
/**
 * SlimePulse v6.5.0 Tier-3 Distribution, Packaging, Registry & Site Verification Suite
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { CODES as LIVE_CODES } from "../hooks/lazy-rules.mjs";
import { validateRegistries } from "./check-registries.mjs";
import { updatePackageManifests } from "./update-package-manifests.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "slimepulse-tier3-"));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// 1. Unified 6.5.0 & package.json test wiring
test("Unified 6.5.0 across manifests, docs & package.json test script wiring", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.version, "6.5.0");
  assert.equal(pkg.private, true, "package.json must stay private until intentional npm publish");
  for (const suite of [
    "scripts/test-tier1-fx.mjs",
    "scripts/test-tier1-funnel.mjs",
    "scripts/test-tier2-cards-clip.mjs",
    "scripts/test-tier2-guard-pr.mjs",
    "scripts/test-tier3-dist.mjs",
  ]) {
    assert.ok(pkg.scripts.test.includes(suite), `package.json test script missing ${suite}`);
  }

  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
  assert.equal(lock.version, "6.5.0");
  assert.equal(lock.packages?.[""]?.version, "6.5.0");

  for (const rel of ["preview.html", "site/index.html", "site/llms.txt", "README.md", "README_ZH.md"]) {
    const txt = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(txt.includes("6.5.0"), `${rel} missing 6.5.0`);
  }
  const sitemap = fs.readFileSync(path.join(ROOT, "site/sitemap.xml"), "utf8");
  assert.ok(sitemap.includes("<lastmod>2026-12-06</lastmod>"), "site/sitemap.xml lastmod not refreshed");
});

// 2. check-registries.mjs CLI + exported validator
test("scripts/check-registries.mjs passes all MCP, marketplace & packaging validations", () => {
  const res = validateRegistries(ROOT);
  assert.equal(res.version, "6.5.0");
  assert.ok(res.checks.length >= 6);

  const cli = spawnSync(process.execPath, [path.join(ROOT, "scripts/check-registries.mjs")], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(cli.status, 0, `check-registries.mjs failed:\n${cli.stderr}\n${cli.stdout}`);
  assert.match(cli.stdout, /registry & manifest checks passed \(v6\.5\.0\)/);
});

// 3. update-package-manifests.mjs --dry-run + out-dir injection test
test("scripts/update-package-manifests.mjs parses synthetic SHA256SUMS.txt cleanly in dry-run and write modes", () => {
  const winHash = "a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00";
  const macHash = "00ffeeddccbbaa99887766554433221109f8e7d6c5b4a39281706f5e4d3c2b1a";
  const sumsFile = path.join(TMP, "SHA256SUMS.txt");
  fs.writeFileSync(
    sumsFile,
    `${winHash}  SlimePulse_6.5.0_x64-setup.exe\n${macHash}  SlimePulse_6.5.0_universal.dmg\n`,
    "utf8"
  );

  const hbBefore = fs.readFileSync(path.join(ROOT, "packaging/homebrew/slimepulse.rb"), "utf8");
  const dryCli = spawnSync(
    process.execPath,
    [path.join(ROOT, "scripts/update-package-manifests.mjs"), "--tag", "v6.5.0", "--sums", sumsFile, "--dry-run"],
    { cwd: ROOT, encoding: "utf8" }
  );
  assert.equal(dryCli.status, 0, `update-package-manifests --dry-run failed:\n${dryCli.stderr}\n${dryCli.stdout}`);
  assert.match(dryCli.stdout, /DRY-RUN/);
  assert.equal(
    fs.readFileSync(path.join(ROOT, "packaging/homebrew/slimepulse.rb"), "utf8"),
    hbBefore,
    "--dry-run must not mutate repository manifests"
  );

  const outDir = path.join(TMP, "out-manifests");
  const result = updatePackageManifests({
    rootDir: ROOT,
    tag: "v6.5.0",
    sumsPath: sumsFile,
    outDir,
    releaseDate: "2026-12-06",
  });
  assert.equal(result.written.length, 5);

  const outHb = fs.readFileSync(path.join(outDir, "homebrew/slimepulse.rb"), "utf8");
  assert.ok(outHb.includes(`sha256 "${macHash}"`));
  assert.equal(outHb.includes("REPLACE_WITH_RELEASE_SHA256"), false);
  assert.equal(outHb.includes(":no_check"), false);
  assert.equal(outHb.includes("--no-quarantine"), false);
  assert.ok(outHb.includes("xattr -cr /Applications/SlimePulse.app"));

  const outScoop = JSON.parse(fs.readFileSync(path.join(outDir, "scoop/slimepulse.json"), "utf8"));
  assert.equal(outScoop.version, "6.5.0");
  assert.equal(outScoop.architecture["64bit"].hash, winHash);
  assert.equal(
    outScoop.architecture["64bit"].url,
    "https://github.com/waterdolphinkiller/slimepulse/releases/download/v6.5.0/SlimePulse_6.5.0_x64-setup.exe"
  );

  const outWgInst = fs.readFileSync(path.join(outDir, "winget/SlimePulse.SlimePulse.installer.yaml"), "utf8");
  assert.ok(outWgInst.includes(`InstallerSha256: ${winHash.toUpperCase()}`));
  assert.ok(outWgInst.includes("ReleaseDate: 2026-12-06"));
  assert.equal(outWgInst.includes("REPLACE_WITH_RELEASE_SHA256"), false);
});

// 4. SignPath conditional signing & publish-registries workflows
test("CI release & registry workflows gate signing/publishing cleanly when secrets are absent", () => {
  const relYml = fs.readFileSync(path.join(ROOT, ".github/workflows/release.yml"), "utf8");
  assert.equal(/^\s*if:.*secrets\./m.test(relYml), false, "release.yml must never reference secrets.* directly in if: expressions");
  assert.ok(relYml.includes("SIGNPATH_API_TOKEN: ${{ secrets.SIGNPATH_API_TOKEN }}"), "release.yml must bind SIGNPATH_API_TOKEN in job env");
  assert.ok(
    relYml.includes("vars.SIGNPATH_ORGANIZATION_ID != '' && env.SIGNPATH_API_TOKEN != ''"),
    "release.yml must gate SignPath signing on org var + job env token"
  );
  assert.ok(
    relYml.includes("signpath/github-action-submit-signing-request@v3"),
    "release.yml must reference valid SignPath signing action"
  );
  assert.ok(relYml.includes("scripts/update-package-manifests.mjs"), "release.yml must generate updated package manifests");
  assert.ok(relYml.includes("slimepulse.rb") && relYml.includes("slimepulse.json") && relYml.includes("winget/*.yaml"));

  const pubYml = fs.readFileSync(path.join(ROOT, ".github/workflows/publish-registries.yml"), "utf8");
  assert.equal(/^\s*if:.*secrets\./m.test(pubYml), false, "publish-registries.yml must never reference secrets.* directly in if: expressions");
  assert.ok(pubYml.includes("branches: [main]"), "publish-registries.yml must run validation on main pushes");
  assert.ok(pubYml.includes("node scripts/check-registries.mjs"));
  assert.ok(pubYml.includes("NPM_TOKEN: ${{ secrets.NPM_TOKEN }}") && pubYml.includes("env.NPM_TOKEN != ''"));
  assert.ok(pubYml.includes("mcp-publisher") && pubYml.includes("id-token: write"));

  const signingDoc = fs.readFileSync(path.join(ROOT, "packaging/SIGNING.md"), "utf8");
  assert.ok(signingDoc.includes("SignPath Foundation") && signingDoc.includes("SIGNPATH_ORGANIZATION_ID") && signingDoc.includes("xattr -cr /Applications/SlimePulse.app"));
  const regDoc = fs.readFileSync(path.join(ROOT, "packaging/REGISTRIES.md"), "utf8");
  assert.ok(regDoc.includes("Official MCP Registry") && regDoc.includes("claude-plugins-official") && regDoc.includes("smithery.yaml"));
});

// 5. site/index.html OS Auto-Detect Install Bar + embedded rules + honest v6.5.0 docs
test("site/index.html OS Auto-Detect Install Bar, embedded 14-check rules & docs parity", () => {
  const html = fs.readFileSync(path.join(ROOT, "site/index.html"), "utf8");
  for (const id of [
    "install-os-bar",
    "os-tab-windows",
    "os-tab-macos",
    "os-tab-linux",
    "os-panel-windows",
    "os-panel-macos",
    "os-panel-linux",
    "os-detected-badge",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `site/index.html missing #${id}`);
  }
  assert.equal(html.includes("--no-quarantine"), false, "site/index.html must not recommend deprecated --no-quarantine");
  assert.ok(html.includes("xattr -cr /Applications/SlimePulse.app"), "site/index.html missing honest macOS xattr note");
  assert.ok(html.includes("SmartScreen"), "site/index.html missing honest Windows SmartScreen note");
  assert.ok(html.includes("winget install --id SlimePulse.SlimePulse -e"));
  assert.ok(html.includes("scoop install slimepulse"));
  assert.ok(html.includes("brew install --cask slimepulse"));
  assert.ok(html.includes("SlimePulse_6.5.0_amd64.deb") && html.includes("SlimePulse_6.5.0_amd64.AppImage"));

  // Test detectInstallOs logic via VM
  const mainScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  const fnMatch = mainScript?.match(/function detectInstallOs\([\s\S]*?\n      \}/);
  assert.ok(fnMatch, "Missing detectInstallOs() in site/index.html");
  const box = {};
  vm.createContext(box);
  vm.runInContext(fnMatch[0] + "; this.detect = detectInstallOs;", box);
  assert.equal(box.detect("Win32", "Mozilla/5.0 (Windows NT 10.0)"), "windows");
  assert.equal(box.detect("MacIntel", "Mozilla/5.0 (Macintosh; Intel Mac OS X)"), "macos");
  assert.equal(box.detect("Linux x86_64", "Mozilla/5.0 (X11; Linux x86_64)"), "linux");

  // Verify embedded rules match live hooks/lazy-rules.mjs CODES (14 checks incl. vibe_shortcut & secret_leak)
  const embeddedSrc = html.match(/<script id="slimepulse-embedded-rules">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(embeddedSrc, "Missing #slimepulse-embedded-rules");
  const embBox = { window: {} };
  vm.createContext(embBox);
  vm.runInContext(embeddedSrc, embBox);
  const embCodes = [...embBox.window.__SlimePulseEmbeddedRules.CODES];
  assert.deepEqual(embCodes, [...LIVE_CODES], "#slimepulse-embedded-rules CODES drifted from hooks/lazy-rules.mjs");
  assert.ok(embCodes.includes("vibe_shortcut") && embCodes.includes("secret_leak"));

  // Verify v6.5.0 features documented cleanly across README.md, README_ZH.md, site/index.html, site/llms.txt
  for (const rel of ["site/index.html", "README.md", "README_ZH.md", "site/llms.txt"]) {
    const txt = fs.readFileSync(path.join(ROOT, rel), "utf8");
    for (const term of ["BUSTED", "Agent Polygraph", "GIF89a", "vibe_shortcut", "secret_leak", "SLIMEPULSE_MAX_USD", "pr-receipt"]) {
      assert.ok(txt.includes(term), `${rel} missing v6.5.0 documentation term: ${term}`);
    }
    assert.equal(/\bnpx slimepulse\b/.test(txt), false, `${rel} must not claim unpublished bare npx slimepulse`);
  }
});

console.log("Running SlimePulse v6.5.0 Tier-3 Distribution & Ecosystem Suite...\n");
let failed = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}\n    ${err.stack?.split("\n").slice(0, 5).join("\n    ")}`);
  }
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\nSummary: ${tests.length - failed}/${tests.length} Tier-3 distribution checks passed.`);
process.exit(failed ? 1 : 0);
