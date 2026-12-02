# SlimePulse — 3D Slime Desktop Pet for Claude Code, Codex & Cursor

**A free, open-source 3D jelly slime that lives on your desktop and reacts to your AI coding agents in real time** — Claude Code, OpenAI Codex CLI, OpenCode, Gemini CLI and Cursor. The slime tracks token spend, flashes red when an agent reaches for `rm -rf`, raises an eyebrow when an agent says "done" without running the tests, melts out of sight when you share your screen, and runs 100% on your machine.

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/"><b>▶ Play with the slime in your browser (no install)</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/waterdolphinkiller/slimepulse/releases/latest"><b>⬇ Download for Windows, macOS &amp; Linux</b></a>
  &nbsp;·&nbsp;
  <a href="./README_ZH.md">中文说明（史莱姆 AI 桌宠）</a>
</p>

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/">
    <img width="768" height="432" alt="SlimePulse 3D slime desktop pet for Claude Code chomping the cursor into a pink slime cursor" src="https://github.com/user-attachments/assets/05715e3f-7c74-4c66-9eea-b15fc6b98e4a" />
  </a>
</p>

## ▶ Try the 3D slime now (no install)

Open the **[SlimePulse website](https://waterdolphinkiller.github.io/slimepulse/)** in any desktop browser and play with the slime: poke the jelly, fling it onto a wall, feed it tokens until it burps, split it into mini-slimes, make it chomp your cursor and export a Weekly Slime Card PNG. Nothing is uploaded.

Prefer to watch? Here is the 25-second tour:

https://github.com/user-attachments/assets/79704576-b0db-4031-a5f9-a357239aef1c

## ⬇ Download

Get the installer for your computer from **[the latest release](https://github.com/waterdolphinkiller/slimepulse/releases/latest)**:

| Your computer | Download this file |
| :--- | :--- |
| Windows 10 / 11 | `SlimePulse_<version>_x64-setup.exe` |
| macOS 11 or later (Apple Silicon and Intel) | `SlimePulse_<version>_universal.dmg` |
| Linux (x64) | `SlimePulse_<version>_amd64.AppImage`, or the `.deb` on Debian / Ubuntu |

### First launch (unsigned builds)

SlimePulse is not signed with a paid Apple or Microsoft certificate yet, so your computer warns you the first time you open it. The installers are built by GitHub Actions straight from this repository ([build logs](https://github.com/waterdolphinkiller/slimepulse/actions/workflows/release.yml)). You only need to do this once.

**Windows.** If you see *"Windows protected your PC"*, click **More info**, then **Run anyway**.

**macOS.** Drag SlimePulse into Applications and open it. If macOS says Apple *"cannot check it for malicious software"*:

- macOS 15 Sequoia or later: open **System Settings → Privacy & Security**, scroll down, click **Open Anyway** and confirm.
- macOS 14 or earlier: Control-click SlimePulse in Applications, choose **Open**, then click **Open** again.
- If macOS says the app *"is damaged and can't be opened"*, run this once in Terminal, then open it again:
  ```bash
  xattr -dr com.apple.quarantine /Applications/SlimePulse.app
  ```

If macOS asks for Input Monitoring or Accessibility access, that only powers the little paw-tap animation while you type. SlimePulse never reads which keys you press, and everything else works if you say no.

**Linux.** For the AppImage, run `chmod +x SlimePulse_*.AppImage` and then start it. On Debian or Ubuntu you can install the `.deb` with `sudo apt install ./SlimePulse_*.deb`. On Wayland-only sessions the typing animation is off; everything else works.

## 🤖 Connect your AI coding agents

| Agent | How SlimePulse follows it | Setup |
| :--- | :--- | :--- |
| Claude Code | Hook events plus the `~/.claude/projects` session logs | Tray icon → **One-Click Claude Code Hooks** |
| OpenAI Codex CLI | `~/.codex/sessions` session logs | None, it is automatic |
| OpenCode | `~/.local/share/opencode` session logs | None, it is automatic |
| Cursor, Gemini CLI | Bundled MCP server (needs Node.js 18+) | Settings → **1-Click Setup Cursor MCP** (or Gemini) |

Blocking dangerous commands before they run, the [lazy catcher](#can-slimepulse-catch-an-agent-that-says-done-when-it-isnt), the all-sessions table (`npm run sessions`) and the Codex / Gemini event relay are Node.js scripts in this repository. To use them, clone it (`git clone https://github.com/waterdolphinkiller/slimepulse`) and follow the [FAQ](#faq) below.

## ✨ Why a slime? (What no sprite-sheet desktop pet has)

| Feature | SlimePulse | Typical Pixel-Sprite Pets |
| :--- | :--- | :--- |
| **Rendering Engine** | **100% Pure-Code 60 FPS Optical Jelly** (SSS + floor caustics + Fresnel rim + 3D bubbles) | Fixed low-FPS PNG sprite sheets |
| **Tactile Physics** | **Cursor Poke Indentation** + **Wall-Stick & Gravity Slide** | Click-only canned animations |
| **Zero-Config Token Tracker ("Token Stomach")** | **Passively watches** `~/.claude`, `~/.codex`, `~/.local/share/opencode` logs — grows plumper (`1.0x→1.38x`) with floating golden `$` orbs + humorous `$2.00` burp alert | Manual or absent |
| **Dangerous Command Guard** | Flashes a red `NEED_APPROVAL` alert for `rm -rf`, `git push --force`, `DROP TABLE` and similar; with the optional hook for Claude Code, Codex CLI or Gemini CLI it also blocks them before they run | None |
| **Lazy Catcher** | When Claude Code or Codex says "done", checks it against what the agent actually did: claimed the tests pass but ran none, changed code after the last test, skipped or weakened tests, left `TODO` placeholders, stopped with its own to-do list open. The slime raises an eyebrow 🤨 and says what it caught; opt-in `--block` sends the agent back to finish | None |
| **Translucent Belly Shelf** | Swallow up to **3 logs/snippets** into the jelly belly (visible floating capsules) & spit back to clipboard | None |
| **Language Tint & Evolution** | Live chromatic tint for `.rs` / `.py` / `.ts` / `.go` + local Commit XP (`Lv.1→Lv.5`) unlocking 5 pure-code accessories | Static skins |
| **Shareable Viral Card** | One-click **Weekly Slime Coding Card PNG (`800×420`)** + 20-line JSON **Slime DNA** | None |

### More slime tricks
- **One slime per agent session**: run several agents at once and each session gets its own mini slime; click one to jump to its terminal.
- **Optical Color Eyedropper**: Absorb any color into the translucent jelly & copy `#HEX`.
- **Tear-Apart Split & Re-Merge**: Snap off a liquid mini-slime that hops back and merges smoothly.
- **Direct Clickable Belly Capsules**: Click any floating capsule inside the belly to spit that exact snippet to clipboard.
- **Auto-Stealth Meeting Melt**: Detects Zoom / OBS / Teams / Loom / ScreenStudio and melts smoothly into a flat bottom puddle.
- **Late-Night Bioluminescent Jellyfish + Empathy Band-Aid Mode + 3-Line Error Prompt Compressor + Bass Ripple Resonance**.

## 🛠 Build from source

You need Node.js 18+ and Rust (plus the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS).

```bash
npm install
npm run doctor          # checks your environment and which AI agents are installed
npm test                # guard, lazy catcher, multi-agent and core tests
npm run lazy-report     # what the lazy catcher would have flagged in your past sessions
npm run tauri dev       # run the desktop app
npm run tauri build     # build an installer for this computer
```

The website is `site/index.html` (published to GitHub Pages with [pages.yml](.github/workflows/pages.yml)). `preview.html` is a lightweight single-file slime demo; open it in a browser to hack on the jelly without Rust.

## 📦 Releasing

Every pull request that touches the app builds the macOS, Windows and Linux installers on GitHub Actions and attaches them to the run, so you can try them before a release. To publish one, set the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, then push a tag such as `v6.2.0`. The [Desktop Installers workflow](.github/workflows/release.yml) uploads the files to a draft release; check them and click **Publish**.

## 🔒 Privacy

The typing animation discards key codes in Rust the moment they arrive (`EventType::KeyPress(_)`). No telemetry, no accounts, nothing leaves your computer: agent events go to a local server on `127.0.0.1:47890` only.

MIT License · [中文文档 (README_ZH.md)](./README_ZH.md)

## FAQ

### Can I play with the 3D slime online without installing anything?
Yes. The [SlimePulse website](https://waterdolphinkiller.github.io/slimepulse/) has an interactive 3D slime sandbox that runs in any modern browser: poke, stretch and split the jelly, feed it tokens, and switch tints with optional ASMR sound. The desktop slime pet is the free download above.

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

### Can SlimePulse catch an agent that says "done" when it isn't?
Yes, for Claude Code and Codex CLI. `hooks/lazy-check.mjs` is a Stop hook: when the agent finishes a turn, it reads that turn from the agent's own session log and compares the final reply with the commands it ran and the files it changed. It looks for five things:

- it says the tests pass (or that it verified the fix), but nothing ran on the current code;
- it ran the tests, then changed code again and did not rerun them;
- it weakened the tests: added `it.skip` / `@pytest.mark.skip`, removed assertions, `|| true` after a test command, `--no-verify`, deleted test files;
- the new code has placeholders such as `// TODO` or `// ...existing code...`;
- its own to-do list still has open items.

It tries hard not to accuse an honest agent. A reply that says plainly what is unfinished or unverified is fine, and so is a turn that stops to wait for a render, build or CI run in the background. Test claims are only judged when code changed in the last few turns, and not when a subagent did the work.

```bash
npm run lazy-report                                     # first, see what it would have flagged in your past sessions
node hooks/install.mjs --agent claude --lazy --write    # show it: the slime squints and says what it caught
node hooks/install.mjs --agent claude --lazy --block --write   # also send the agent back to finish
```

Use `--agent codex` for Codex CLI (approve the hook with `/hooks` in Codex). Running the installer again with or without `--block` switches modes instead of adding a second hook.

- **Show (default).** The slime raises an eyebrow, holds up a magnifying glass, and the bubble says what it caught. Each catch is counted on the Weekly Slime Card.
- **Block (`--block`).** The agent also gets the findings as feedback and keeps working, at most once per turn (set `SLIMEPULSE_LAZY_MAX_BLOCKS`, up to 3), and never while it is already continuing because of a Stop hook, so it cannot loop.

Limits: it checks whether tests ran, not whether they passed, and it cannot see tests you ran yourself in another terminal. It reads commands, so a test script with an unusual name may not count as a test. Codex support is experimental: Codex says its session log format may change, and the check stays silent when it cannot read a log. Gemini CLI is not supported yet. Everything stays on your computer: findings go to the desktop app on `127.0.0.1:47890` and to `~/.slimepulse/lazy/log.jsonl` (set `SLIMEPULSE_EVENT_URL=off` to skip the app).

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
Very little. It is built with Tauri 2 and Rust and uses the WebView your system already has instead of bundling a browser. The installers are about 2 MB on Windows, 5 MB on macOS and 3 MB as a Linux `.deb`; the Linux AppImage is about 78 MB because it carries its own WebKitGTK. On Windows the running app uses about 45 MB of RAM, plus the shared WebView2 processes.
