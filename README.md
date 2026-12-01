# SlimePulse — 3D Desktop Pet & Companion for Claude Code, Cursor & Codex

**SlimePulse** is an open-source, lightweight (<10 MB) desktop pet for **Claude Code, OpenAI Codex CLI, OpenCode, Gemini CLI, and Cursor**. Unlike static pixel-art pets, SlimePulse renders a real-time 3D refractive jelly in pure WebGL2 (zero image assets) on **macOS, Windows, and Linux**—while guarding against dangerous shell commands (`rm -rf`), melting away automatically during Zoom/OBS screen shares, and turning your mouse into a translucent slime cursor.

<p align="center">
  <img width="768" height="432" alt="SlimePulse 3D desktop pet for Claude Code chomping cursor into a pink slime cursor" src="https://github.com/user-attachments/assets/05715e3f-7c74-4c66-9eea-b15fc6b98e4a" />
</p>

### 25-Second Full Demo

https://github.com/user-attachments/assets/79704576-b0db-4031-a5f9-a357239aef1c

> Zero sprite sheets. Zero heavy Electron RAM bloat. Zero keylogging. Just optical translucent emerald jelly physics that lives on your desktop, watches your AI agents work, tracks real token spend automatically, intercepts dangerous shell commands, and lets you export your Weekly Slime Coding Card.

## ✨ Why SlimePulse? (What No Sprite-Sheet Pet Has)

| Feature | SlimePulse v6.0 | Typical Pixel-Sprite Pets |
| :--- | :--- | :--- |
| **Rendering Engine** | **100% Pure-Code 60 FPS Optical Jelly** (SSS + floor caustics + Fresnel rim + 3D bubbles) | Fixed low-FPS PNG sprite sheets |
| **Tactile Physics** | **Cursor Poke Indentation** + **Wall-Stick & Gravity Slide** | Click-only canned animations |
| **Zero-Config Token Stomach** | **Passively watches** `~/.claude`, `~/.codex`, `~/.local/share/opencode` logs — grows plumper (`1.0x→1.38x`) with floating golden `$` orbs + humorous `$2.00` burp alert | Manual or absent |
| **Dangerous Command Guard** | Flashes a red `NEED_APPROVAL` alert for `rm -rf`, `git push --force`, `DROP TABLE` and similar; with the optional Claude Code hook it also blocks them before they run | None |
| **Translucent Belly Shelf** | Swallow up to **3 logs/snippets** into the jelly belly (visible floating capsules) & spit back to clipboard | None |
| **Language Tint & Evolution** | Live chromatic tint for `.rs` / `.py` / `.ts` / `.go` + local Commit XP (`Lv.1→Lv.5`) unlocking 5 pure-code accessories | Static skins |
| **Shareable Viral Card** | One-click **Weekly Slime Coding Card PNG (`800×420`)** + 20-line JSON **Slime DNA** | None |

## ⚡ 3-Second Live Sandbox (No Install)
Open `preview.html` directly in any browser (or deploy via the included `.github/workflows/pages.yml` to GitHub Pages) to poke the jelly, fling it onto walls, burn tokens, test multi-session mitosis, and export a Weekly Slime Card PNG.

## 🚀 Quick Start

```bash
# 1. Run environment & 2026 AI agent diagnostics
npm run doctor

# 2. Run all automated functional & audit tests
npm test && npm run test:v2 && npm run test:v3

# 3. Install & run desktop app locally (Tauri 2 + Rust)
npm install
npm run tauri dev
```

## 🤖 Supported 2026 AI Agents
- **Claude Code**: One-click `~/.claude/settings.json` hook installer + passive `~/.claude/projects/*.jsonl` token watcher.
- **OpenAI Codex CLI**: Zero-config passive `~/.codex/sessions/*.jsonl` watcher + `codex://launch` deep-link focus + MCP Server.
- **OpenCode**: Zero-config passive `~/.local/share/opencode` watcher + MCP Server.
- **Gemini CLI & Cursor**: Zero-dependency stdio MCP Server (`node mcp-server/index.mjs`) with `slimepulse_set_state`, `slimepulse_notify`, and `slimepulse_report_usage`.

## 📦 Automated 3-Platform Releases
Push any `v*` tag (e.g. `git tag v6.0.0 && git push --tags`) and `.github/workflows/release.yml` automatically builds macOS Universal (`.dmg`), Windows (`.exe`), and Linux (`.AppImage`) installers.

## 🔒 Privacy Guarantee
Global typing ripples strictly ignore keycodes (`EventType::KeyPress(_)`). Zero telemetry, zero cloud accounts, 100% local-first.

[中文文档 (README_ZH.md)](./README_ZH.md) · MIT License

## 🫧 v6.0 Living Optical Jelly Highlights
- **Optical Color Eyedropper**: Absorb any color into the translucent jelly & copy `#HEX`.
- **Tear-Apart Split & Re-Merge**: Snap off a liquid mini-slime that hops back and merges smoothly.
- **Direct Clickable Belly Capsules**: Click any floating capsule inside the belly to spit that exact snippet to clipboard.
- **Auto-Stealth Meeting Melt**: Detects Zoom / OBS / Teams / Loom / ScreenStudio and melts smoothly into a flat bottom puddle.
- **Late-Night Bioluminescent Jellyfish + Empathy Band-Aid Mode + 3-Line Error Prompt Compressor + Bass Ripple Resonance**.
## FAQ

### Does SlimePulse work with Claude Code, Cursor, Codex, and Gemini CLI?
Yes. SlimePulse automatically watches local session logs for Claude Code, OpenAI Codex CLI, and OpenCode with zero configuration, and includes a one-click MCP config writer for Cursor and Gemini CLI.

### How does SlimePulse protect against dangerous commands like `rm -rf`?
There are two layers:

1. **Alert (always on).** The desktop pet inspects incoming agent tool hooks for destructive patterns (such as `rm -rf`, `git push --force`, or `DROP TABLE`) and flashes a crimson alert. The alert does not stop the command.
2. **Block (Claude Code, Codex CLI and Gemini CLI, opt-in).** `hooks/guard-dangerous-command.mjs` is a pre-tool hook that reads the command's flags instead of matching text, so it also catches `rm -fr`, `rm -r -f`, `rm --recursive --force`, `sudo`/`bash -c`/`xargs` wrappers, PowerShell `Remove-Item -Recurse`, `rd /s /q`, force pushes, `git reset --hard`, `git clean -f`, `DROP`/`TRUNCATE`/`DELETE` without `WHERE`, `mkfs` and `dd` to a device. A match cancels the tool call and tells the agent why. Set `SLIMEPULSE_GUARD_MODE=ask` to be asked for approval instead (Claude Code only; Codex and Gemini hooks cannot ask, so they still block).

The easiest way to enable blocking is the installer. It shows the change first, keeps your existing hooks and makes a backup:

```bash
node hooks/install.mjs --agent claude --guard --write   # ~/.claude/settings.json
node hooks/install.mjs --agent codex  --guard --write   # $CODEX_HOME/hooks.json (~/.codex/hooks.json)
node hooks/install.mjs --agent gemini --guard --write   # ~/.gemini/settings.json
```

Add `--project` to write the project's `.claude/`, `.codex/` or `.gemini/` config instead. Codex skips new hooks until you trust them with `/hooks`. Codex documents its hooks as a guardrail, not a complete boundary: some specialised tool paths can bypass them.

To set it up by hand, add this to `~/.claude/settings.json` (or the project's `.claude/settings.json`), with the path to your SlimePulse folder. Examples for every agent are in [`examples/claude-code-guard-hook.json`](examples/claude-code-guard-hook.json), [`examples/codex-hooks.json`](examples/codex-hooks.json) and [`examples/gemini-settings.json`](examples/gemini-settings.json).

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|PowerShell",
        "hooks": [{ "type": "command", "command": "node /path/to/slimepulse/hooks/guard-dangerous-command.mjs" }]
      }
    ]
  }
}
```

### Can I see all my agent sessions at once?
Yes. Install the event hook for each agent you use:

```bash
node hooks/install.mjs --agent codex --events --write
node hooks/install.mjs --agent gemini --events --write
node hooks/install.mjs --agent claude --events --write
```

Then run `npm run sessions` (add `-- --watch` to keep it open) for one table of every live Claude Code, Codex and Gemini session. Each row shows its project, what it is doing now, and when it last reported. Sessions waiting for your approval are listed first:

```
STATE             AGENT   PROJECT       AGO  NOW                                    SESSION
! needs approval  gemini  landing-site  0s   Allow run_shell_command: npm publish?  g-55
> working         codex   shop-api      0s   $ cargo test --workspace               7f3a9c21
~ thinking        claude  blog          0s   Thinking                               c-9

3 session(s), 1 waiting for your approval
```

The same hook forwards Codex and Gemini events to the desktop app, so each of those sessions gets its own slime too. Gemini event names are translated to Claude Code's. The hook never blocks the agent: it gives up after 800 ms if the app is closed. Session state stays on your machine in `~/.slimepulse/sessions/`. Sessions that have been quiet for 30 minutes are hidden, and they are deleted after a day.

### Will my desktop pet show up when I share my screen on Zoom or OBS?
No. SlimePulse monitors active meeting and recording processes (Zoom, OBS, Microsoft Teams, Loom, Screen Studio) and automatically melts flat into stealth mode while muting sound effects until the call ends.

### How much RAM and disk space does SlimePulse use?
Because it is built with Tauri 2, Rust, and a pure-code WebGL2 shader (zero image assets or Electron runtime), the native installer stays under 10 MB with minimal CPU and memory overhead.
