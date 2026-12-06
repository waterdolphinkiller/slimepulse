# SlimePulse Registry & Package Manager Distribution Guide

This document tracks every package manager and AI tool registry configured for SlimePulse, along with exact validation commands and submission prerequisites. **No external registry is claimed live until its credentials are configured and the release/publish run succeeds.**

---

## 1. Local Validation (Always Run Before Release)

```bash
node scripts/check-registries.mjs
node scripts/test-tier3-dist.mjs
```

---

## 2. MCP & AI Agent Registries

| Registry | Manifest / Config | Status / Trigger | Notes |
| :--- | :--- | :--- | :--- |
| **npm (`slimepulse-mcp-server`)** | `mcp-server/package.json` | Optional (`secrets.NPM_TOKEN` on `v*` tag in `.github/workflows/publish-registries.yml`) | Root `package.json` stays `"private": true` until intentionally published to npm; `mcp-server` carries `"mcpName": "io.github.waterdolphinkiller/slimepulse"` for Official MCP Registry verification. |
| **Official MCP Registry** | `server.json` | Optional (`vars.ENABLE_MCP_REGISTRY_PUBLISH == 'true'` + `NPM_TOKEN` on `v*` tag) | Uses schema `2025-12-11` (`description` <= 100 chars) and `mcp-publisher login github-oidc` + `mcp-publisher publish` once `slimepulse-mcp-server` is live on npm. |
| **Smithery** | `mcp-server/smithery.yaml` | Submit repo / `mcp-server` subdirectory on [smithery.ai](https://smithery.ai) | Configured with `startCommand.type: stdio`, `configSchema`, `commandFunction`, and `exampleConfig`. |
| **Claude Code Plugin Marketplace** | `.claude-plugin/plugin.json` + `.claude-plugin/marketplace.json` | Ready for self-hosted install now; PR to `anthropics/claude-plugins-official` on release | Users can test directly via `/plugin marketplace add waterdolphinkiller/slimepulse` then `/plugin install slimepulse@slimepulse-marketplace`. For `claude-plugins-official`, submit a PR pointing `source` to `{"source": "github", "repo": "waterdolphinkiller/slimepulse", "ref": "v6.5.0"}`. |
| **OpenAI Codex Plugin** | `.codex-plugin/plugin.json` + `.mcp.json` | Ready in repo | Validates `composerIcon: ./assets/icon.svg` and `mcpServers: ./.mcp.json`. |
| **Gemini CLI Extension** | `gemini-extension.json` | Ready in repo | Installable via `gemini extensions install https://github.com/waterdolphinkiller/slimepulse`. |

---

## 3. OS Package Managers (Homebrew, Scoop, Winget)

On every `v*` tag, `.github/workflows/release.yml` builds installers, computes `SHA256SUMS.txt`, and runs:

```bash
node scripts/update-package-manifests.mjs --tag "$TAG" --sums release-files/SHA256SUMS.txt --out-dir release-manifests
```

Updated manifests (`slimepulse.rb`, `slimepulse.json`, and `SlimePulse.SlimePulse*.yaml`) are uploaded directly to the draft GitHub Release alongside `SHA256SUMS.txt`.

### Manual / Tap Publishing Steps

1. **Homebrew Tap (`waterdolphinkiller/homebrew-tap`)**
   - Copy generated `slimepulse.rb` to `Casks/slimepulse.rb` in `waterdolphinkiller/homebrew-tap`.
   - Users install with:
     ```bash
     brew tap waterdolphinkiller/tap
     brew install --cask slimepulse
     ```
2. **Scoop Bucket**
   - Copy generated `slimepulse.json` to `bucket/slimepulse.json` in your Scoop bucket repo (`waterdolphinkiller/scoop-bucket` or `scoop-extras` PR).
   - Users install with:
     ```powershell
     scoop bucket add slimepulse https://github.com/waterdolphinkiller/scoop-bucket
     scoop install slimepulse
     ```
3. **Windows Package Manager (`microsoft/winget-pkgs`)**
   - Wait until the GitHub Release is published (URLs must return HTTP 200) and preferably signed via SignPath Foundation (`packaging/SIGNING.md`).
   - Validate locally on Windows with `winget validate --manifest release-manifests/winget/` and submit a PR to `microsoft/winget-pkgs` under `manifests/s/SlimePulse/SlimePulse/<version>/` (or use `wingetcreate submit`).
