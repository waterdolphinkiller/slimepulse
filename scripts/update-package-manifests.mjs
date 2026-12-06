#!/usr/bin/env node
/**
 * SlimePulse Package Manifest Updater (Homebrew Cask, Scoop, Winget)
 *
 * Parses SHA256SUMS.txt + release tag (vX.Y.Z) to inject real SHA256 hashes,
 * release URLs, and version metadata into:
 *   - packaging/homebrew/slimepulse.rb
 *   - packaging/scoop/slimepulse.json
 *   - packaging/winget/SlimePulse.SlimePulse.yaml
 *   - packaging/winget/SlimePulse.SlimePulse.installer.yaml
 *   - packaging/winget/SlimePulse.SlimePulse.locale.en-US.yaml
 *
 * Usage:
 *   node scripts/update-package-manifests.mjs --tag v6.5.0 --sums SHA256SUMS.txt [--out-dir dir] [--dry-run]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function normalizeVersion(tagOrVersion) {
  const clean = String(tagOrVersion || "").trim().replace(/^v/i, "");
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(clean)) {
    throw new Error(`Invalid semantic version/tag: "${tagOrVersion}"`);
  }
  return clean;
}

export function parseSha256Sums(content) {
  const hashes = new Map();
  const lines = String(content || "").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^([0-9a-fA-F]{64})\s+[*]?(.+)$/);
    if (!m) continue;
    const hash = m[1].toLowerCase();
    const file = path.posix.basename(m[2].trim().replace(/\\/g, "/"));
    hashes.set(file, hash);
  }
  return hashes;
}

export function resolveArtifactHashes(hashesMap, version) {
  const entries = [...hashesMap.entries()];
  const findHash = (exactName, extRegex) => {
    if (hashesMap.has(exactName)) return { file: exactName, hash: hashesMap.get(exactName) };
    const found = entries.find(([name]) => extRegex.test(name));
    return found ? { file: found[0], hash: found[1] } : null;
  };
  return {
    winExe: findHash(`SlimePulse_${version}_x64-setup.exe`, /\.exe$/i),
    macDmg: findHash(`SlimePulse_${version}_universal.dmg`, /\.dmg$/i),
    linuxDeb: findHash(`SlimePulse_${version}_amd64.deb`, /\.deb$/i),
    linuxAppImage: findHash(`SlimePulse_${version}_amd64.AppImage`, /\.AppImage$/i),
  };
}

export function renderHomebrewCask(template, { version, macDmgSha256 }) {
  if (!/^[0-9a-f]{64}$/i.test(macDmgSha256 || "")) {
    throw new Error(`Invalid macOS DMG SHA256: "${macDmgSha256}"`);
  }
  let out = String(template);
  if (/:no_check|--no-quarantine/.test(out)) {
    out = out.replace(/--no-quarantine\s*/g, "").replace(/:no_check/g, `"${macDmgSha256.toLowerCase()}"`);
  }
  out = out.replace(/^(\s*version\s+)"[^"]*"/m, `$1"${version}"`);
  out = out.replace(/^(\s*sha256\s+)(?:"[^"]*"|:no_check)/m, `$1"${macDmgSha256.toLowerCase()}"`);
  return out;
}

export function renderScoopManifest(templateJson, { version, winExeSha256 }) {
  if (!/^[0-9a-f]{64}$/i.test(winExeSha256 || "")) {
    throw new Error(`Invalid Windows installer SHA256: "${winExeSha256}"`);
  }
  const parsed = typeof templateJson === "string" ? JSON.parse(templateJson) : structuredClone(templateJson);
  parsed.version = version;
  parsed.architecture = parsed.architecture || {};
  parsed.architecture["64bit"] = {
    ...(parsed.architecture["64bit"] || {}),
    url: `https://github.com/waterdolphinkiller/slimepulse/releases/download/v${version}/SlimePulse_${version}_x64-setup.exe`,
    hash: winExeSha256.toLowerCase(),
  };
  return JSON.stringify(parsed, null, 2) + "\n";
}

export function renderWingetManifests({ versionYaml, installerYaml, localeYaml }, { version, winExeSha256, releaseDate }) {
  if (!/^[0-9a-f]{64}$/i.test(winExeSha256 || "")) {
    throw new Error(`Invalid Windows installer SHA256 for Winget: "${winExeSha256}"`);
  }
  const dateStr = releaseDate || new Date().toISOString().slice(0, 10);
  const url = `https://github.com/waterdolphinkiller/slimepulse/releases/download/v${version}/SlimePulse_${version}_x64-setup.exe`;
  const shaUpper = winExeSha256.toUpperCase();

  const nextVersion = String(versionYaml).replace(/^(PackageVersion:\s*).*$/m, `$1${version}`);
  const nextInstaller = String(installerYaml)
    .replace(/^(PackageVersion:\s*).*$/m, `$1${version}`)
    .replace(/^(ReleaseDate:\s*).*$/m, `$1${dateStr}`)
    .replace(/^(\s*InstallerUrl:\s*).*$/m, `$1${url}`)
    .replace(/^(\s*InstallerSha256:\s*).*$/m, `$1${shaUpper}`);
  const nextLocale = String(localeYaml)
    .replace(/^(PackageVersion:\s*).*$/m, `$1${version}`)
    .replace(/^(ReleaseNotesUrl:\s*).*$/m, `$1https://github.com/waterdolphinkiller/slimepulse/releases/tag/v${version}`);

  return {
    versionYaml: nextVersion,
    installerYaml: nextInstaller,
    localeYaml: nextLocale,
  };
}

export function updatePackageManifests({
  rootDir = ROOT,
  tag,
  sumsPath,
  sumsText,
  outDir = null,
  dryRun = false,
  releaseDate = null,
  allowPartial = false,
}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const version = normalizeVersion(tag || pkg.version);
  const rawSums = typeof sumsText === "string"
    ? sumsText
    : fs.readFileSync(path.resolve(rootDir, sumsPath || "SHA256SUMS.txt"), "utf8");
  const hashesMap = parseSha256Sums(rawSums);
  const artifacts = resolveArtifactHashes(hashesMap, version);

  if (!allowPartial) {
    if (!artifacts.winExe) throw new Error(`Missing Windows .exe SHA256 in sums for v${version}`);
    if (!artifacts.macDmg) throw new Error(`Missing macOS .dmg SHA256 in sums for v${version}`);
  }

  const hbPath = path.join(rootDir, "packaging/homebrew/slimepulse.rb");
  const scoopPath = path.join(rootDir, "packaging/scoop/slimepulse.json");
  const wgVerPath = path.join(rootDir, "packaging/winget/SlimePulse.SlimePulse.yaml");
  const wgInstPath = path.join(rootDir, "packaging/winget/SlimePulse.SlimePulse.installer.yaml");
  const wgLocPath = path.join(rootDir, "packaging/winget/SlimePulse.SlimePulse.locale.en-US.yaml");

  const rendered = {};
  if (artifacts.macDmg) {
    rendered.homebrew = renderHomebrewCask(fs.readFileSync(hbPath, "utf8"), {
      version,
      macDmgSha256: artifacts.macDmg.hash,
    });
  }
  if (artifacts.winExe) {
    rendered.scoop = renderScoopManifest(fs.readFileSync(scoopPath, "utf8"), {
      version,
      winExeSha256: artifacts.winExe.hash,
    });
    rendered.winget = renderWingetManifests(
      {
        versionYaml: fs.readFileSync(wgVerPath, "utf8"),
        installerYaml: fs.readFileSync(wgInstPath, "utf8"),
        localeYaml: fs.readFileSync(wgLocPath, "utf8"),
      },
      {
        version,
        winExeSha256: artifacts.winExe.hash,
        releaseDate,
      }
    );
  }

  const targets = outDir
    ? {
        homebrew: path.join(outDir, "homebrew/slimepulse.rb"),
        scoop: path.join(outDir, "scoop/slimepulse.json"),
        wgVer: path.join(outDir, "winget/SlimePulse.SlimePulse.yaml"),
        wgInst: path.join(outDir, "winget/SlimePulse.SlimePulse.installer.yaml"),
        wgLoc: path.join(outDir, "winget/SlimePulse.SlimePulse.locale.en-US.yaml"),
      }
    : {
        homebrew: hbPath,
        scoop: scoopPath,
        wgVer: wgVerPath,
        wgInst: wgInstPath,
        wgLoc: wgLocPath,
      };

  const written = [];
  if (!dryRun) {
    const writeOut = (dest, content) => {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, content, "utf8");
      written.push(dest);
    };
    if (rendered.homebrew) writeOut(targets.homebrew, rendered.homebrew);
    if (rendered.scoop) writeOut(targets.scoop, rendered.scoop);
    if (rendered.winget) {
      writeOut(targets.wgVer, rendered.winget.versionYaml);
      writeOut(targets.wgInst, rendered.winget.installerYaml);
      writeOut(targets.wgLoc, rendered.winget.localeYaml);
    }
  }

  return { version, artifacts, rendered, targets, written, dryRun };
}

function parseCliArgs(argv) {
  const opts = { dryRun: false, allowPartial: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--allow-partial") opts.allowPartial = true;
    else if (a === "--tag" || a === "--version") opts.tag = argv[++i];
    else if (a === "--sums") opts.sumsPath = argv[++i];
    else if (a === "--out-dir") opts.outDir = argv[++i];
    else if (a === "--date") opts.releaseDate = argv[++i];
    else if (a === "-h" || a === "--help") opts.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(
        "Usage: node scripts/update-package-manifests.mjs [--tag vX.Y.Z] [--sums SHA256SUMS.txt] [--out-dir dir] [--date YYYY-MM-DD] [--dry-run]"
      );
      process.exit(0);
    }
    const res = updatePackageManifests(opts);
    console.log(
      `[update-package-manifests] v${res.version} (${res.dryRun ? "DRY-RUN" : "WRITTEN"}):` +
        `\n  macOS DMG : ${res.artifacts.macDmg ? `${res.artifacts.macDmg.file} -> ${res.artifacts.macDmg.hash}` : "missing"}` +
        `\n  Win NSIS  : ${res.artifacts.winExe ? `${res.artifacts.winExe.file} -> ${res.artifacts.winExe.hash}` : "missing"}`
    );
    if (!res.dryRun) {
      console.log(`  Updated ${res.written.length} manifest file(s).`);
    } else {
      console.log("  Dry-run validated Homebrew Cask, Scoop JSON, and 3 Winget YAML manifests cleanly.");
    }
  } catch (err) {
    console.error(`[update-package-manifests] ERROR: ${err.message}`);
    process.exit(1);
  }
}
