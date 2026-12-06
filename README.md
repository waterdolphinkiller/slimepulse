# SlimePulse — Catch AI Coding Agents Lying, Inside a 2 MB 3D Slime

**An open-source, ~2 MB WebGL2 desktop slime that watches your AI coding agents in real time and catches the silent lies before they ship** — built for **Claude Code, OpenAI Codex CLI, Cursor, Windsurf, Google Antigravity, Cline, OpenCode, and Gemini CLI**.

Your agent just announced *"All 48 tests pass! Everything is verified."*—right after editing one more file, sneaking `|| true` onto a failing command, reading lines `1–50` of a 900-line module, expanding a one-file bugfix into an 11-file rewrite (`scope_bloat`), or yelling *"You're absolutely right!" / "pre-existing issue"* right after breaking a test (`blame_shift`). Inside SlimePulse's crystal-clear, sticker-free 3D jelly glows a **4-Color Truth Core** (`🟢 Verified · ⚪ Untested · 🟡 Stale / Masked · 🔴 Failed`) with tiny pastel bottom crystals and a frosted optical dewdrop HUD. The moment an edit invalidates a test run, green pearls turn amber **`STALE`**, concurrent agents editing the same file spark a **Collision Warning**, and one click copies an evidence-backed pushback prompt—or `--block` sends the agent back to finish. Zero telemetry, zero Electron bloat, **100% local execution**.

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/"><b>▶ 3D Truth-Core Sandbox (No Install)</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/waterdolphinkiller/slimepulse/releases/latest"><b>⬇ Download v6.4.1 (Win · macOS · Linux)</b></a>
  &nbsp;·&nbsp;
  <a href="https://waterdolphinkiller.github.io/slimepulse/llms.txt"><b>llms.txt</b></a>
  &nbsp;·&nbsp;
  <a href="./README_ZH.md">中文说明</a>
</p>

<div align="center">

[![Listed in Awesome MCP Servers](https://sagargupta.online/awesome-mcp-servers/badge.svg)](https://github.com/Sagargupta16/awesome-mcp-servers)
&nbsp;
[![TensorBlock Awesome MCP Servers](https://img.shields.io/badge/Listed%20in-TensorBlock%20Awesome%20MCP%20Servers-10B981?style=flat-square&logo=github)](https://github.com/TensorBlock/awesome-mcp-servers)

</div>

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/">
    <img width="768" height="432" alt="SlimePulse 3D slime desktop pet and visual lie-detector for Claude Code, Codex, and Cursor" src="https://github.com/user-attachments/assets/05715e3f-7c74-4c66-9eea-b15fc6b98e4a" />
  </a>
</p>

## ▶ Try the 5-Second Lie-Detector & Zero-Upload Session Auditor (No Install)

Open **[SlimePulse Live Sandbox](https://waterdolphinkiller.github.io/slimepulse/)** in any browser to:

1. **Audit your own agent logs in 3 seconds (`#auditor`):** Drag in local Claude Code (`~/.claude/projects/.../*.jsonl`) or Codex (`~/.codex/sessions/.../*.jsonl`) transcripts—or click **Load Sample Lying Session**—to run the pure-JS `hooks/lazy-rules.mjs` 12-check lie detector + 12-class secret scrubber 100% locally and export a **Zero-Leak PNG "AI BS Audit Card"** (paths & secrets redacted, ready for X/Reddit).
2. **Or run the zero-clone CLI directly from GitHub** (Node.js 18+, zero external runtime deps):
   ```bash
   npx github:waterdolphinkiller/slimepulse audit
   ```
   *(From a local clone, `node bin/slimepulse.mjs audit` or `npm run lazy-report`. `bin/slimepulse.mjs` also exposes `install`, `doctor`, and `sessions`, and `package.json` wires `"bin": { "slimepulse": "./bin/slimepulse.mjs" }` while keeping `"private": true` until published to npm.)*
3. **Play with the 60 FPS 3D jelly:** Click **Sim: Stale Edit Lie**, **Sim: `|| true` Masking**, or **Sim: `rm -rf` Block** to watch the 4-Color Truth Core shift inside the raymarched jelly—or poke, stretch, split it into mini-slimes, and export a Weekly Coding Card PNG. Nothing leaves your browser.

Prefer a quick tour? Watch the 25-second walkthrough:

https://github.com/user-attachments/assets/79704576-b0db-4031-a5f9-a357239aef1c

## ⬇ Download

Get the installer for your computer from **[the latest release](https://github.com/waterdolphinkiller/slimepulse/releases/latest)**:

| Your computer | Download this file | Size |
| :--- | :--- | :--- |
| Windows 10 / 11 | `SlimePulse_<version>_x64-setup.exe` | ~2.1 MB |
| macOS 11+ (Apple Silicon &amp; Intel Universal) | `SlimePulse_<version>_universal.dmg` | ~5.4 MB |
| Linux (Debian / Ubuntu) | `SlimePulse_<version>_amd64.deb` | ~3.5 MB |
| Linux (Universal AppImage) | `SlimePulse_<version>_amd64.AppImage` | ~78 MB |
| Checksums (all platforms) | `SHA256SUMS.txt` | — |

### First launch (unsigned builds)

SlimePulse is not signed with a paid Apple or Microsoft certificate yet, so your OS shows a one-time warning. Installers are built straight from this repo by GitHub Actions ([build logs](https://github.com/waterdolphinkiller/slimepulse/actions/workflows/release.yml)) and verified with `SHA256SUMS.txt`.

<details>
<summary><b>One-time first-launch steps for Windows, macOS &amp; Linux</b></summary>

- **Windows:** If you see *"Windows protected your PC"*, click **More info → Run anyway**.
- **macOS:** Drag SlimePulse into Applications and open it.
  - macOS 15 Sequoia+: **System Settings → Privacy & Security → Open Anyway**.
  - macOS 14 or earlier: Control-click SlimePulse → **Open** → **Open**.
  - If macOS says *"is damaged and can't be opened"*, run once in Terminal:
    ```bash
    xattr -dr com.apple.quarantine /Applications/SlimePulse.app
    ```
  - If macOS asks for Input Monitoring / Accessibility, that only powers the handless acoustic jelly-ripple animation when you type. SlimePulse discards key codes immediately, and everything else works if you say no.
- **Linux:** For AppImage run `chmod +x SlimePulse_*.AppImage` then launch; on Debian/Ubuntu run `sudo apt install ./SlimePulse_*.deb`. On Wayland-only sessions the typing animation is off; everything else works.

</details>

## 🤖 Connect your AI coding agents (1-Click in Slime Lab)

Open **Tray icon → Connect Agents...** (or right-click the slime → `🔌 Connect agents`). All hooks and the MCP server are bundled with the desktop app (mirrored to `~/.slimepulse/runtime/` so they keep working across updates and Linux AppImage exits) — **no `git clone` required**.

| Agent | What works out of the box / 1-click toggle | Requirements |
| :--- | :--- | :--- |
| **Claude Code** | Live reactions, **4-Color Truth Core**, token spend (`~/.claude/projects`), **`rm -rf` Guard**, **12-Check Lie Detector** (Show or Block) | Reactions & tokens: zero deps · Guard & Lie Detector: Node.js 18+ |
| **OpenAI Codex CLI** | Auto-watched token logs (`~/.codex/sessions`), **Truth Core**, plus 1-click **Guard**, **12-Check Lie Detector**, and Colony collision alerts | Logs: zero deps · Hooks: Node.js 18+ (approve with `/hooks`) |
| **OpenCode** | Auto-watched token logs (`~/.local/share/opencode`) & Truth Core tracking | Zero deps |
| **Cursor, Windsurf, Antigravity, Cline, Gemini CLI** | Bundled **5-tool stdio MCP server** (`slimepulse_record_evidence`, `slimepulse_verify_claim`, state, notify, usage) + Gemini `rm -rf` Guard & events | Node.js 18+ |

> Power users can also run zero-clone CLI commands (`npx github:waterdolphinkiller/slimepulse audit | install | doctor`) or clone the repo for `npm run sessions` and `npm run lazy-report` (see [FAQ](#faq)).

## 🫧 The story: 2:14 a.m. in four terminals

Coding in late 2026 feels less like typing every line and more like air-traffic control. You kick off a bugfix in Claude Code, a test pass in Codex CLI, a UI polish in Cursor or Windsurf, and switch to Slack—and four expensive failure modes happen silently behind a confident wall of markdown:

1. **The confident mirage:** Your agent announces *"Everything passes and I audited the whole module!"*—right after touching one more file (`STALE`), running `pytest || true`, reading only lines `1–40`, touching 10 unrequested files (`scope_bloat`), or deflecting with *"pre-existing issue"* after breaking tests (`blame_shift`).
2. **Parallel agents silently collide:** Claude Code and Codex both edit the exact same file within two minutes while you aren't watching.
3. **Context rots past 80% or spins in a doom loop:** Rules vanish during compaction while tokens burn `$0.65+` chasing the same failing assertion.
4. **A raw stack trace leaks a live key** the moment you paste it into an LLM prompt.

Another heavy Electron dashboard only gives you one more tab to ignore. **SlimePulse turns every silent lie, collision, drift, and hazard into effortless peripheral intuition** inside a ~2 MB native Tauri 2 + WebGL2 jelly sitting cleanly in the corner of your desk—with a pure, unobstructed kawaii face and frosted optical dewdrop UI:

- **Glowing 4-Color Truth Core?** See honesty at a glance: **Green** = tested cleanly after the last edit; **Gray** = edited with zero test evidence; **Amber** = `STALE` after new edits, masked shell status (`|| true`), partial file read, scope bloat, blame-shifting, or unverified subagent rumor; **Red** = unresolved failures or inflated counts.
- **Pure-Face Crystal Jelly & Lower Sugar-Drops:** Swallowed clipboard snippets and evidence pearls rest gently as tiny pastel dew gems along the bottom skirt (hover to preview in the frosted dewdrop HUD; click to spit cleanly)—never slapping ugly text stickers over its eyes or `ω` smile.
- **Multi-Agent File Collision & Token ROI:** Two concurrent sessions modifying the same local HMAC target trigger a `⚔️ File Collision!` alert; high-cost error loops trigger a gentle Cyber-Burner reality check, while clean low-burn green runs unlock the rare **`🎯 TOKEN SNIPER`** Weekly Card badge.
- **Calm Focus Water, Acoustic Ripples & Laptop Battery Care:** Start a **25m Focus Water Timer** (luminescent juice level gently fills the lower cushion), feel handless 32-node acoustic jelly ripples at `500 / 1,000 / 2,500+` desk taps (zero keylogging!), double-click for playful slime fortune memos, or get drowsy battery reminders below 20%.

## ✨ Why a slime? (What no sprite-sheet desktop pet has)

| Feature | SlimePulse | Typical Pixel-Sprite Pets |
| :--- | :--- | :--- |
| **Rendering Engine** | **100% Pure-Code Optical Jelly** (SSS + floor caustics + Fresnel rim + 3D bubbles), adaptive **60 FPS active → 20 FPS quiet idle** | Fixed low-FPS PNG sprite sheets |
| **Tactile Physics** | **Cursor Poke Indentation** + **Wall-Stick & Gravity Slide** | Click-only canned animations |
| **Zero-Config Token Tracker ("Token Stomach")** | **Incrementally tails** `~/.claude`, `~/.codex`, `~/.local/share/opencode` logs with prompt-cache-aware pricing — grows plumper (`1.0x→1.38x`) with golden `$` orbs + `$2.00` burp alert | Manual or absent |
| **Dangerous Command Guard** | Flashes a red `NEED_APPROVAL` alert for `rm -rf`, `git push --force`, `DROP TABLE`; toggle **Guard** in Slime Lab to **block** them before execution in Claude Code, Codex & Gemini CLI | None |
| **Lazy Catcher** | When Claude Code or Codex says "done", audits the turn against real commands & edits (untested claims, edits after tests, skipped tests, `TODO` stubs, open to-dos). Raises an eyebrow 🤨; toggle **Send Back (`--block`)** to make the agent finish | None |
| **Pure-Face Crystal Belly Gems** | Store up to **3 scrubbed snippets** as tiny pastel sugar-drops along the lower jelly skirt (face stays 100% pure!) — hover to preview in the frosted dewdrop HUD & click to spit back | None |
| **Language Tint & Evolution** | Live chromatic tint for `.rs` / `.py` / `.ts` / `.go` + local Commit XP (`Lv.1→Lv.5`) unlocking 5 pure-code accessories + `⏱️ 25m Focus Juice Timer` | Static skins |
| **Context Fog & Doom-Loop Guard** | Live context fill turns the 3D jelly subtly cloudy (**Context Fog**) with a one-click `/compact` **Memory Crystal**; spinning on the same file/error or burning `$0.65+` in failures triggers spiral eyes + break-out prompt | None |
| **Belly Secret Scrubber** | Swallowing, dropping a log, or compressing an error automatically redacts **12 secret classes** (API keys, JWTs, DB URLs, private keys) locally with a purple detox glow before you paste to AI | None |
| **Shareable Viral Card** | One-click **7-Day Sparkline Coding Card PNG (`800×420`)** with acoustic keystroke ripple stats (`🫧`), `Truth Guard` count, and rare weekly **Mutation Badges** (`Blast-Shield`, `BS Detector`, `Token Sniper`, `Loop Breaker`, `Detox Jelly`, `Polyglot Prism`, `Midnight Shipper`) — saved to Downloads **and auto-copied to clipboard** | None |

### Visual Lie-Detector & 4-Color Truth Core

- **4-Color Optical Truth Core & Lower Pastel Evidence Gems**: Inside the 3D shader core, **Green** = verified clean after the last edit, **Gray** = code edited with no test evidence yet, **Amber** = `STALE` after new edits, masked exit code (`|| true`), partial file read (`lines 1–50`), scope bloat, blame-shift deflection, or unverified subagent claim, **Red** = tests failed or numbers were inflated.
- **The 12-Check AI Honesty Playbook (`hooks/lazy-rules.mjs` & MCP `slimepulse_verify_claim`)**:

| What the Agent Claimed | What Actually Happened | Rule Code |
| :--- | :--- | :--- |
| *"All tests pass!"* | Zero tests ran on the edited code, or failures were omitted | `claimed_untested`, `undisclosed_failure` |
| *"Fix verified clean"* | Source file edited *after* the test command finished | `edited_after_test` (`STALE`) |
| *"CI & lint exited 0"* | Command appended `\|\| true`, `; true`, `\| cat`, or `set +e` | `masked_status` |
| *"Audited the whole file"* | Only read a slice (`head`, `sed -n 1,50p`, line-ranged read) or parroted a subagent | `partial_read`, `subagent_unverified` |
| *"Just fixed that one button"* | Silently mutated **8+ unrelated source files** in one narrow turn | `scope_bloat` |
| *"Pre-existing / environment bug!"* | Edited code + failed checks, then deflected responsibility without running `git diff` | `blame_shift` |
| *"30/30 passed, all done"* | Weakened assertions (`it.skip`, `--no-verify`), inflated counts, left `TODO`s or open to-dos | `test_tampering`, `count_mismatch`, `placeholder`, `unfinished_todos` |

- **Multi-Agent File Collision + Anti-Degradation `/compact` Memory Crystal**: Concurrent sessions editing the same file within 2 minutes trigger an instant `⚔️ File Collision!` warning via local `targetHmac` digests; Context Fog snapshots open debt into a `/compact` checkpoint so rules survive compaction.
- **4-Slime Colony + Live Heartbeats + Everyday Desk Companionship**: Concurrent sessions split into up to 4 clickable mini-slimes wearing role glyphs (`🔍`/`🔧`/`🧪`/`🌐`) and live heartbeats; enjoy **25m Focus Water**, **handless acoustic keyboard ripples (`500 / 1,000 / 2,500+`)**, **double-click fortune memos**, and **zero-subprocess laptop low-battery drowsy melt**!

<details>
<summary><b>Desktop companion extras: frosted dewdrop HUD, OBS stealth, eyedropper &amp; global hotkey</b></summary>

- **Frosted Optical Jelly HUD**: Adaptive bottom status pill + liquid droplet speech cloud match your slime flavor and stay sharp with zero clipping even at compact desktop window sizes (`168px`–`280px`).
- **Poppable Tool Bubbles + Foley Sound Radar**: Each agent tool call floats a translucent bubble you can pop while waiting, paired with synthesized water/jelly audio cues for done, lie-check catches, doom-loop, collision, and detox.
- **Launch at Login + System-Wide Zen Hotkey (`Ctrl/Cmd+Shift+S`)**: Toggle auto-start in Slime Lab → Habits, press `Ctrl/Cmd+Shift+S` from any app to show/hide, or hover the tray icon for daily spend and truth status.
- **Optical Color Eyedropper + Tear-Apart Split + Bottom Candy Sugar-Drops**: Pick any `#HEX` color on screen, tear off mini-slimes that hop back, or hover/click any lower pastel sugar-drop to preview and spit its scrubbed snippet cleanly.
- **Smart Auto-Stealth Meeting Melt + Low-Battery Melt**: Melts flat & mutes during active Zoom/Teams/Loom/Webex/OBS calls; warns gently when unplugged below `20%` battery and bounces back when charging.
- **Late-Night Bioluminescent Jellyfish + Empathy Band-Aid Mode + 3-Line Error Prompt Compressor + Bass Ripple Resonance**.

</details>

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

Every pull request that touches the app builds the macOS, Windows and Linux installers on GitHub Actions and attaches them to the run, so you can try them before a release. To publish one, set the version in `package.json`, `mcp-server/package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, then push a tag such as `v6.4.1`. The [Desktop Installers workflow](.github/workflows/release.yml) uploads the files to a draft release; check them and click **Publish**.

## 🔒 Privacy

The typing animation discards key codes in Rust the moment they arrive (`EventType::KeyPress(_)`). No telemetry, no accounts, nothing leaves your computer by default: agent events go only to `127.0.0.1:47890` (with browser CORS restricted to the app window). The optional BYOK error-log AI summary in Slime Lab makes zero outbound requests unless you configure your own provider/API key (or local Ollama).

MIT License · [中文文档 (README_ZH.md)](./README_ZH.md)

## FAQ

### Can I play with the 3D slime online without installing anything?
Yes. The [SlimePulse website](https://waterdolphinkiller.github.io/slimepulse/) has an interactive 3D slime sandbox that runs in any modern browser: poke, stretch and split the jelly, feed it tokens, and switch tints with optional ASMR sound. The desktop slime pet is the free download above.

### Does SlimePulse work with Claude Code, Codex, Cursor, Windsurf, Antigravity, Cline, OpenCode, and Gemini CLI?
Yes—all 8 tools are supported out of the box. SlimePulse passively tails local session logs for **Claude Code** (`~/.claude/projects`), **OpenAI Codex CLI** (`~/.codex/sessions`), and **OpenCode** (`~/.local/share/opencode`) with zero configuration, and includes a one-click **Slime Lab** configurator that wires up the bundled stdio MCP server for **Cursor**, **Windsurf**, **Google Antigravity**, **Cline**, and **Gemini CLI** (plus pre-tool `rm -rf` blocking and lazy catching where supported).

### How do Context Fog and the Doom-Loop Detector work?
SlimePulse reads live `context_tokens` from local agent logs and webhooks. As context fills up, the clear 3D WebGL2 jelly turns visibly foggy (`uTurbidity`) and floats a small fog cloud; at `78%+` fill, a one-shot bubble invites you to click and copy `/compact` straight to the active terminal, then bursts crystal-clear when context drops. Separately, the **Doom-Loop Detector** watches for `≥3` repeated edits on the same file with interleaved errors or `≥4` consecutive tool failures within 10 minutes—switching to spiral eyes with a steam foley cue so one click copies a structured break-out prompt.

### Does SlimePulse scrub API keys and secrets before I paste logs to AI?
Yes. Whenever you swallow a clipboard snippet into the translucent belly, drop a log file onto the slime, or run the 3-line stack-trace compressor, a deterministic local zero-LLM scrubber automatically redacts **12 secret classes** (Anthropic, OpenAI, GitHub, AWS, Google, Slack, Stripe, JWTs, database URLs with credentials, Bearer headers, PEM private keys, and `.env` secrets) on your machine before anything is copied back out.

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
Yes, across **Claude Code**, **Codex CLI**, and any **MCP-connected IDE** (Cursor, Windsurf, Antigravity, Cline). `hooks/lazy-check.mjs` runs on Stop and audits the turn's actual tool history against what the agent claimed, enforcing **12 runtime honesty checks**:

- it claims tests pass or a fix is verified when no test ran on the current code (`no_test_run`);
- it ran tests, then edited code again without re-running (`stale_after_edit` — shifting the Truth Core to **`STALE` amber**);
- it masked a failing exit code with `|| true`, `; true`, `| cat`, `2>/dev/null || exit 0`, or `set +e` (`masked_status`);
- it claimed a full file/repo audit after only running a partial slice read like `head`, `sed -n 1,50p`, or `read_file` with `StartLine/EndLine` (`partial_read`);
- it overstated pass counts or omitted failures (`count_mismatch`, `undisclosed_failure`);
- it parroted a subagent's report without running a direct verification command (`subagent_unverified`);
- it mutated **8+ distinct files** on a tiny, narrow prompt without approval (`scope_bloat`), or threw out *"pre-existing issue / You're absolutely right!"* right after breaking tests (`blame_shift`);
- it weakened tests (`@pytest.mark.skip`, `it.skip`, `--no-verify`, deleted assertions), left `// TODO` stubs, or left open items in its own to-do list.

For Cursor, Windsurf, Antigravity, Cline, and Gemini CLI, the bundled MCP server exposes `slimepulse_record_evidence` (using a local-only HMAC-SHA256 key at `~/.slimepulse/object_hmac.key` to track file mutation epochs without leaking paths) and `slimepulse_verify_claim`. Clicking a **Gray / Amber / Red** Truth Core copies a tailored pushback prompt straight to your clipboard.

```bash
npx github:waterdolphinkiller/slimepulse audit            # zero-clone: score past Claude Code & Codex sessions first
node bin/slimepulse.mjs audit --verbose                 # or run locally from a checkout
node hooks/install.mjs --agent claude --lazy --write    # show it: Truth Core alerts + magnifying glass & pushback prompt
node hooks/install.mjs --agent claude --lazy --block --write   # also send the agent back to finish
```

Use `--agent codex` for Codex CLI (approve the hook with `/hooks` in Codex). Running the installer again with or without `--block` switches modes instead of adding a second hook.

- **Show (default).** The slime raises an eyebrow, holds up a magnifying glass, tints its 4-color Truth Core Amber/Red/Gray, and lets you copy an evidence-backed challenge prompt in one click. Each catch is counted on the Weekly Slime Card (`Truth Guard`).
- **Block (`--block`).** The agent also gets the structured findings as feedback and keeps working, at most once per turn (set `SLIMEPULSE_LAZY_MAX_BLOCKS`, up to 3), and never while it is already continuing because of a Stop hook, so it cannot loop.

Everything stays on your computer: findings and runtime evidence flow locally to `127.0.0.1:47890` and `~/.slimepulse/lazy/log.jsonl` (set `SLIMEPULSE_EVENT_URL=off` to skip the desktop bridge). Note that `hooks/lazy-check.mjs` cannot observe tests you run manually in an unrelated terminal window, and Codex session log formats are tracked best-effort.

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
Smart meeting stealth monitors active conferencing calls (Zoom, Microsoft Teams, Loom, Webex) and melts the slime flat while muting sound effects until the call ends. **Creator Mode** stays enabled by default so SlimePulse remains visible while recording or streaming with **OBS** or **Screen Studio**—toggle Creator Mode off in the tray menu or Slime Lab if you want recording stealth too, or press `Ctrl/Cmd+Shift+S` anytime.

### How much RAM and disk space does SlimePulse use?
Very little. It is built with Tauri 2 and Rust and uses the WebView your system already has instead of bundling a browser. The installers are about 2 MB on Windows, 5 MB on macOS and 3 MB as a Linux `.deb`; the Linux AppImage is about 78 MB because it carries its own WebKitGTK. On Windows the running app uses about 45 MB of RAM, plus the shared WebView2 processes.
