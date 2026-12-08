#!/usr/bin/env node
/**
 * SlimePulse Registry, Plugin Marketplace & Packaging Manifest Validator
 *
 * Verifies version parity, schema rules, and path integrity across:
 *   - package.json, mcp-server/package.json, mcp-server/index.mjs
 *   - src-tauri/Cargo.toml, src-tauri/tauri.conf.json
 *   - server.json (Official MCP Registry 2025-12-11 schema)
 *   - mcp-server/smithery.yaml
 *   - .claude-plugin/plugin.json & .claude-plugin/marketplace.json
 *   - .codex-plugin/plugin.json & .mcp.json
 *   - gemini-extension.json
 *   - packaging/homebrew/slimepulse.rb, packaging/scoop/slimepulse.json, packaging/winget/*.yaml
 *   - action.yml (if present)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readText(rootDir, rel) {
  const full = path.join(rootDir, rel);
  assert.ok(fs.existsSync(full), `Missing required file: ${rel}`);
  return fs.readFileSync(full, "utf8");
}

function readJson(rootDir, rel) {
  return JSON.parse(readText(rootDir, rel));
}

export function validateRegistries(rootDir = ROOT) {
  const checks = [];
  const check = (name, fn) => {
    fn();
    checks.push(name);
  };

  const pkg = readJson(rootDir, "package.json");
  const version = pkg.version;
  assert.match(version, /^\d+\.\d+\.\d+$/, `Root package.json version invalid: ${version}`);

  check("Unified release version parity across all manifests", () => {
    const mcpPkg = readJson(rootDir, "mcp-server/package.json");
    const tauriConf = readJson(rootDir, "src-tauri/tauri.conf.json");
    const cargoToml = readText(rootDir, "src-tauri/Cargo.toml");
    const mcpIndex = readText(rootDir, "mcp-server/index.mjs");
    const serverJson = readJson(rootDir, "server.json");
    const claudePlugin = readJson(rootDir, ".claude-plugin/plugin.json");
    const claudeMarket = readJson(rootDir, ".claude-plugin/marketplace.json");
    const codexPlugin = readJson(rootDir, ".codex-plugin/plugin.json");
    const geminiExt = readJson(rootDir, "gemini-extension.json");

    assert.equal(mcpPkg.version, version, "mcp-server/package.json version mismatch");
    assert.equal(tauriConf.version, version, "src-tauri/tauri.conf.json version mismatch");
    assert.ok(cargoToml.includes(`version = "${version}"`), "src-tauri/Cargo.toml version mismatch");
    assert.ok(
      mcpIndex.includes(`serverInfo: { name: "slimepulse-mcp-server", version: "${version}" }`),
      "mcp-server/index.mjs serverInfo.version mismatch"
    );
    assert.equal(serverJson.version, version, "server.json version mismatch");
    assert.equal(serverJson.packages?.[0]?.version, version, "server.json packages[0].version mismatch");
    assert.equal(claudePlugin.version, version, ".claude-plugin/plugin.json version mismatch");
    assert.equal(claudeMarket.plugins?.[0]?.version, version, ".claude-plugin/marketplace.json plugins[0].version mismatch");
    assert.equal(codexPlugin.version, version, ".codex-plugin/plugin.json version mismatch");
    assert.equal(geminiExt.version, version, "gemini-extension.json version mismatch");
  });

  check("Official MCP Registry server.json + mcp-server/package.json mcpName compliance", () => {
    const serverJson = readJson(rootDir, "server.json");
    const mcpPkg = readJson(rootDir, "mcp-server/package.json");

    assert.equal(
      serverJson.$schema,
      "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
      "server.json must reference 2025-12-11 schema"
    );
    assert.match(serverJson.name, /^io\.github\.waterdolphinkiller\/[a-z0-9-]+$/);
    assert.ok(
      typeof serverJson.description === "string" &&
        serverJson.description.length > 0 &&
        serverJson.description.length <= 100,
      `server.json description must be 1..100 chars (got ${serverJson.description?.length})`
    );
    assert.equal(mcpPkg.mcpName, serverJson.name, "mcp-server/package.json mcpName must match server.json name");
    assert.equal(serverJson.packages?.[0]?.registryType, "npm");
    assert.equal(serverJson.packages?.[0]?.identifier, mcpPkg.name);
    assert.equal(serverJson.packages?.[0]?.transport?.type, "stdio");
  });

  check("Smithery manifest (mcp-server/smithery.yaml) stdio schema", () => {
    const smithery = readText(rootDir, "mcp-server/smithery.yaml");
    assert.match(smithery, /^startCommand:/m);
    assert.match(smithery, /^\s+type:\s*stdio\b/m);
    assert.match(smithery, /^\s+configSchema:/m);
    assert.match(smithery, /^\s+commandFunction:/m);
    assert.ok(smithery.includes("index.mjs"), "smithery.yaml must reference index.mjs");
    assert.match(smithery, /^\s+exampleConfig:/m);
  });

  check("Claude Code plugin & marketplace manifests", () => {
    const plugin = readJson(rootDir, ".claude-plugin/plugin.json");
    const market = readJson(rootDir, ".claude-plugin/marketplace.json");
    assert.equal(plugin.name, "slimepulse");
    assert.equal(plugin.license, "MIT");
    assert.equal(plugin.mcpServers?.slimepulse?.command, "node");
    assert.ok(
      Array.isArray(plugin.mcpServers?.slimepulse?.args) &&
        plugin.mcpServers.slimepulse.args[0] === "${CLAUDE_PLUGIN_ROOT}/mcp-server/index.mjs"
    );
    assert.ok(fs.existsSync(path.join(rootDir, "mcp-server/index.mjs")));
    assert.equal(market.$schema, "https://anthropic.com/claude-code/marketplace.schema.json");
    assert.ok(Array.isArray(market.plugins) && market.plugins.length >= 1);
    assert.equal(market.plugins[0].name, plugin.name);
    assert.equal(market.plugins[0].source, "./");
  });

  check("Codex plugin, .mcp.json & Gemini extension references", () => {
    const codex = readJson(rootDir, ".codex-plugin/plugin.json");
    const rootMcp = readJson(rootDir, ".mcp.json");
    const gemini = readJson(rootDir, "gemini-extension.json");

    const iconRel = String(codex.interface?.composerIcon || "").replace(/^\.\//, "");
    assert.ok(iconRel && fs.existsSync(path.join(rootDir, iconRel)), `Missing Codex icon: ${iconRel}`);
    const mcpRel = String(codex.mcpServers || "").replace(/^\.\//, "");
    assert.ok(mcpRel && fs.existsSync(path.join(rootDir, mcpRel)), `Missing Codex mcpServers: ${mcpRel}`);
    assert.equal(rootMcp.mcpServers?.slimepulse?.args?.[0], "./mcp-server/index.mjs");
    assert.equal(gemini.mcpServers?.slimepulse?.command, "node");
    assert.ok(String(gemini.mcpServers?.slimepulse?.args?.[0] || "").includes("mcp-server"));
  });

  check("Homebrew, Scoop & Winget packaging manifests + SignPath/Registry guides", () => {
    const rb = readText(rootDir, "packaging/homebrew/slimepulse.rb");
    assert.equal(rb.includes(":no_check"), false, "Homebrew cask must not use deprecated :no_check");
    assert.equal(rb.includes("--no-quarantine"), false, "Homebrew cask must not recommend deprecated --no-quarantine");
    assert.ok(rb.includes(`version "${version}"`), "Homebrew cask version mismatch");
    assert.ok(rb.includes("caveats") && rb.includes("xattr -cr /Applications/SlimePulse.app"));
    assert.ok(rb.includes("SlimePulse_#{version}_universal.dmg"));

    const scoop = readJson(rootDir, "packaging/scoop/slimepulse.json");
    assert.equal(scoop.version, version);
    assert.equal(
      scoop.architecture?.["64bit"]?.url,
      `https://github.com/waterdolphinkiller/slimepulse/releases/download/v${version}/SlimePulse_${version}_x64-setup.exe`
    );
    assert.deepEqual(scoop.installer?.args, ["/S", "/D=$dir"]);

    const wgVer = readText(rootDir, "packaging/winget/SlimePulse.SlimePulse.yaml");
    const wgInst = readText(rootDir, "packaging/winget/SlimePulse.SlimePulse.installer.yaml");
    const wgLoc = readText(rootDir, "packaging/winget/SlimePulse.SlimePulse.locale.en-US.yaml");
    for (const y of [wgVer, wgInst, wgLoc]) {
      assert.ok(y.includes("PackageIdentifier: SlimePulse.SlimePulse"));
      assert.ok(y.includes(`PackageVersion: ${version}`));
    }
    assert.ok(wgInst.includes("InstallerType: nullsoft"));
    assert.ok(
      wgInst.includes(
        `https://github.com/waterdolphinkiller/slimepulse/releases/download/v${version}/SlimePulse_${version}_x64-setup.exe`
      )
    );
    assert.ok(fs.existsSync(path.join(rootDir, "packaging/SIGNING.md")));
    assert.ok(fs.existsSync(path.join(rootDir, "packaging/REGISTRIES.md")));
  });

  const skillPath = path.join(rootDir, "skills/slimepulse/SKILL.md");
  if (fs.existsSync(skillPath)) {
    check("Agent Skill skills/slimepulse/SKILL.md frontmatter compliance", () => {
      const skillTxt = fs.readFileSync(skillPath, "utf8");
      assert.match(skillTxt, /^---\r?\nname:\s*slimepulse\r?\n/);
      assert.ok(skillTxt.includes("slimepulse_verify_claim"), "SKILL.md must document slimepulse_verify_claim");
    });
  }

  const actionPath = path.join(rootDir, "action.yml");
  if (fs.existsSync(actionPath)) {
    check("Composite GitHub Action action.yml references pr-receipt cleanly", () => {
      const actionYml = fs.readFileSync(actionPath, "utf8");
      assert.ok(actionYml.includes("pr-receipt"), "action.yml must invoke bin/slimepulse.mjs pr-receipt");
      assert.ok(actionYml.includes("inputs:") && actionYml.includes("outputs:"));
    });
  }

  return { version, checks };
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    const res = validateRegistries(ROOT);
    for (const c of res.checks) console.log(`  [PASS] ${c}`);
    console.log(`\nSummary: ${res.checks.length}/${res.checks.length} registry & manifest checks passed (v${res.version}).`);
  } catch (err) {
    console.error(`[check-registries] FAIL: ${err.message}`);
    process.exit(1);
  }
}
