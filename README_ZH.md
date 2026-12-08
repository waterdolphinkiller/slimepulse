# 🟢 SlimePulse — 2 MB 3D 史莱姆桌宠，专抓 AI 编程 Agent 撒谎与偷懒

**一只免费开源、住在你桌面上的 ~2 MB WebGL2 3D 果冻史莱姆，实时守护你的 AI 编程助手**：支持 **Claude Code、OpenAI Codex CLI、Cursor、Windsurf、Google Antigravity、Cline、OpenCode、Gemini CLI**。内置 **4 色 Truth Core + 14 项测谎规则**、**行级 Diff 密钥与摆烂防火墙（`secret_leak` / `vibe_shortcut`）**、**会话预算熔断器（Cost Circuit-Breaker）**、热敏小票风 **BUSTED 战报卡**、**Agent 测谎仪对决卡（Agent Polygraph）**、**8 秒 GIF89a/WebM 抓包回放**，以及可复用的 **`pr-receipt` GitHub Action**。零遥测、零 Electron 内存税，100% 本地运行。

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/"><b>▶ 在线体验 3D 测谎沙盒与日志体检（免安装）</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/waterdolphinkiller/slimepulse/releases/latest"><b>⬇ 下载 v6.5.0 (Win · macOS · Linux)</b></a>
  &nbsp;·&nbsp;
  <a href="./README.md">English</a>
</p>

<div align="center">

[![Listed in Awesome MCP Servers](https://sagargupta.online/awesome-mcp-servers/badge.svg)](https://github.com/Sagargupta16/awesome-mcp-servers)
&nbsp;
[![TensorBlock Awesome MCP Servers](https://img.shields.io/badge/Listed%20in-TensorBlock%20Awesome%20MCP%20Servers-10B981?style=flat-square&logo=github)](https://github.com/TensorBlock/awesome-mcp-servers)
&nbsp;
[![HOL Guard](https://img.shields.io/endpoint?url=https%3A%2F%2Fhol.org%2Fapi%2Fregistry%2Fbadges%2Fplugin%3Fslug%3Dwaterdolphinkiller%252Fslimepulse%26metric%3Drelease)](https://hol.org/registry/plugins/waterdolphinkiller%2Fslimepulse?utm_source=hol_marketplace&utm_medium=plugins_badge&utm_campaign=plugins&utm_content=waterdolphinkiller%2Fslimepulse)

</div>

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/">
    <img width="768" height="432" alt="SlimePulse 3D 果冻史莱姆桌宠与 AI 测谎仪" src="https://github.com/user-attachments/assets/05715e3f-7c74-4c66-9eea-b15fc6b98e4a" />
  </a>
</p>

## ▶ 免安装 3 秒体检 & 零克隆 CLI

用浏览器打开 **[SlimePulse 官网](https://waterdolphinkiller.github.io/slimepulse/)** 即可：

1. **3 秒在线审计 AI 会话谎言与密钥泄漏（`#auditor`）：** 把本机 Claude Code（`~/.claude/projects/.../*.jsonl`）或 Codex（`~/.codex/sessions/.../*.jsonl`）会话日志拖入页面，或点击 **Load Sample Lying Session**——100% 在浏览器本地复用纯 JS 版 `hooks/lazy-rules.mjs` 14 项规则与 12 类密钥洗白机，零上传服务器，导出**零泄漏 PNG「AI BS Audit Card」**（自动擦除路径与密钥）。
2. **或者零克隆一行命令在终端体检 / 生成 PR 验真小票**（Node.js 18+，零外部运行时依赖）：
   ```bash
   npx github:waterdolphinkiller/slimepulse audit
   npx github:waterdolphinkiller/slimepulse pr-receipt --base origin/main
   ```
   *（仓库已配置 `"bin": { "slimepulse": "./bin/slimepulse.mjs" }` 与 `audit` / `pr-receipt` / `install` / `doctor` / `sessions` 子命令，支持从 GitHub 直接运行；根 `package.json` 保留 `"private": true`，尚未发布到 npmjs.com。）*
3. **试玩 60 FPS 3D 光感果冻：** 戳它、拉它、甩到墙上、喂 Token 喂到打嗝、分裂迷你史莱姆或模拟测谎警报，所有运算全部留在本地。

想先看视频？25 秒演示：

https://github.com/user-attachments/assets/79704576-b0db-4031-a5f9-a357239aef1c

## ⬇ 下载与包管理器

可使用官网的 **[OS 自动识别一键安装栏](https://waterdolphinkiller.github.io/slimepulse/#install)**，或前往 **[最新版本页面](https://github.com/waterdolphinkiller/slimepulse/releases/latest)** 下载：

| 你的电脑 | 下载文件 | 大小 | 自动生成的包管理清单 |
| :--- | :--- | :--- | :--- |
| Windows 10 / 11 | `SlimePulse_<版本号>_x64-setup.exe` | ~2.1 MB | `packaging/winget/`（`SlimePulse.SlimePulse`）与 `packaging/scoop/slimepulse.json` |
| macOS 11+（Apple 芯片 / Intel 通用） | `SlimePulse_<版本号>_universal.dmg` | ~5.4 MB | `packaging/homebrew/slimepulse.rb`（`waterdolphinkiller/tap/slimepulse`） |
| Linux（Debian / Ubuntu） | `SlimePulse_<版本号>_amd64.deb` | ~3.5 MB | `sudo apt install ./SlimePulse_<版本号>_amd64.deb` |
| Linux（通用 AppImage） | `SlimePulse_<版本号>_amd64.AppImage` | ~78 MB | `chmod +x SlimePulse_<版本号>_amd64.AppImage` |

### 第一次打开（签名与校验说明）

macOS 安装包暂未购买 Apple 付费公证证书，Windows 安装包在配置完 **SignPath Foundation** 免费 MIT 开源签名密钥前也会触发一次 SmartScreen 提示（详见 [`packaging/SIGNING.md`](packaging/SIGNING.md)）。全部安装包由 GitHub Actions 从公开源码直接构建（[构建记录](https://github.com/waterdolphinkiller/slimepulse/actions/workflows/release.yml)）并附带 `SHA256SUMS.txt`。

<details>
<summary><b>展开查看 Windows / macOS / Linux 首次启动步骤（只需做一次）</b></summary>

- **Windows**：如果看到「Windows 已保护你的电脑」，点 **更多信息 → 仍要运行**。
- **macOS**：拖进「应用程序」后打开（或通过 Homebrew Tap `brew tap waterdolphinkiller/tap && brew install --cask slimepulse` 安装）。
  - macOS 15 Sequoia+：**系统设置 → 隐私与安全性 → 仍要打开**。
  - 若系统拦截或提示「已损坏，无法打开」，在终端执行一次：
    ```bash
    xattr -cr /Applications/SlimePulse.app
    ```
  - 若请求「输入监控 / 辅助功能」权限，仅用于打字声波水波纹（Rust 层收到按键后立刻丢弃键码，拒绝也不影响其他功能）。
- **Linux**：AppImage 先执行 `chmod +x SlimePulse_*.AppImage`；Debian / Ubuntu 用 `sudo apt install ./SlimePulse_*.deb`。

</details>

## 🆕 v6.5.0 核心升级

1. **行级新增 Diff 密钥与摆烂防火墙（In-Edit Secret & Vibe Firewall）**：仅审计**新增代码行**（`lineDiff` 增量行，绝不误报历史遗留代码或文档）：
   - **`secret_leak`**：在 `PreToolUse` 与 Stop 阶段拦截新增硬编码密钥（仅报脱敏规则类别，绝不回显明文密钥）。
   - **`vibe_shortcut`**：精准捕捉新增代码中的 `@ts-ignore` / `@ts-nocheck` / `eslint-disable` / `# type: ignore` / `#[allow(warnings)]`、空 `catch {}` / `except: pass`、`.skip` 跳过测试，以及把正在修改的模块自己 mock 掉的糊弄写法。
   - **增强命令拦截**：新增拦截 `curl ... | sh` / `wget ... -O- | sh`（正常不接管道的 `curl` 放行）以及破坏性清空命令（`git checkout -- .`、`git restore .`、`git clean -fd`）。
2. **会话预算熔断器（Cost Circuit-Breaker）**：在 Slime Lab 设置 `maxSessionUsd`（保存于 `~/.slimepulse/settings.json`，默认 `0` 关闭）或导出环境变量 `SLIMEPULSE_MAX_USD=5`。累计本地会话费用超限时，`PreToolUse` 自动熔断，防止死循环默默烧光 API 预算。
3. **零泄漏 BUSTED 热敏小票、Agent 测谎仪对决卡 & 8 秒 GIF89a 抓包回放**：
   - **BUSTED Receipt（`800×420` PNG）**：锯齿热敏小票风，展示违规规则代码与浪费美元数，严格擦除所有文件路径、仓库名和密钥。
   - **Agent Polygraph 对决卡**：基于本地数据对比 Claude vs. Codex vs. Cursor 的验真率、撒谎次数与单次通过成本（另含 12–1 月限时 **AI Wrapped**）。
   - **8 秒 Bust Clip（纯 JS 确定性 `GIF89a` / WebM）**：零权限轻量级 8 秒画布环形缓冲，仅在导出动图中叠加「Claim vs. BUSTED」字幕条（绝不遮挡桌面史莱姆萌脸），在 20 FPS 空闲、省电模式、会议隐身或低电量放电（`<=20%`）时自动暂停录制。
4. **`pr-receipt` CLI 与可复用 GitHub Action（`action.yml`）**：
   ```yaml
   - name: SlimePulse PR Truth Receipt
     uses: waterdolphinkiller/slimepulse@main
     with:
       base-ref: origin/${{ github.base_ref }}
       post-comment: 'true'
       fail-on-secret: 'true'
       output-svg: badges/slimepulse.svg
   ```
   使用 `<!-- slimepulse-pr-receipt -->` 锚点原位更新单条可折叠「Verified by SlimePulse」PR 评论（不刷屏），自动写入 `$GITHUB_STEP_SUMMARY`，并支持输出静态 `.svg` 徽章。
5. **全生态分发与注册表自动化**：`.github/workflows/release.yml` 已接入条件式 SignPath Windows 签名与 `scripts/update-package-manifests.mjs` 自动更新 Homebrew / Scoop / Winget 清单；仓库同步提供 Official MCP Registry `server.json`、`.claude-plugin/marketplace.json`、`mcp-server/smithery.yaml`、Codex/Gemini 插件清单与 `.github/workflows/publish-registries.yml` 校验工作流（详见 [`packaging/REGISTRIES.md`](packaging/REGISTRIES.md)）。

## 🤖 连接你的 AI 编程 Agent（史莱姆实验室一键开关）

点击系统托盘 **Connect Agents...**（或右键史莱姆 → `🔌 连接助手`），直接在图形界面一键开关所有能力——**无需 `git clone` 仓库**。内置脚本自动同步至 `~/.slimepulse/runtime/`。

| Agent | 开箱即用 / 一键开关能力 | 环境要求 |
| :--- | :--- | :--- |
| **Claude Code** | 实时反应、Token 账单（`~/.claude/projects`）、**预算熔断**、**行级密钥/摆烂防火墙**、**危险命令拦截**、**14 项测谎捕手** | 实时反应与账单：零依赖 · Hook：Node.js 18+ |
| **OpenAI Codex CLI** | 自动监听 `~/.codex/sessions`，一键开关 **拦截 / 测谎捕手 / 多会话撞车预警** | 日志监听：零依赖 · Hook：Node.js 18+（在 Codex 执行 `/hooks` 信任） |
| **OpenCode** | 自动监听 `~/.local/share/opencode` 日志与 Truth Core | 零依赖 |
| **Cursor、Windsurf、Antigravity、Cline、Gemini CLI** | 内置 5 工具 stdio MCP 服务 + [`skills/slimepulse/SKILL.md`](./skills/slimepulse/SKILL.md)（支持 `npx skills add waterdolphinkiller/slimepulse`，Gemini 另含 `BeforeTool` 拦截与事件转发） | Node.js 18+ |

## 🛠 从源码构建与校验

需要 Node.js 18+ 和 Rust，以及你所用系统的 [Tauri 2 依赖](https://v2.tauri.app/start/prerequisites/)。

```bash
npm install
npm run doctor                     # 检查环境与已安装的 AI Agent
npm test                           # 运行全部核心、防火墙、PR 小票与分发测试
npm run lazy-report                # 扫描历史会话中的撒谎与偷懒记录
node scripts/check-registries.mjs  # 校验 MCP / 插件市场 / 包管理器清单
npm run tauri dev                  # 运行桌面端
npm run tauri build                # 打包当前系统安装包
```

## 📦 发布新版本

统一升级版本号至 `6.5.0` 并运行 `node scripts/check-registries.mjs` 校验后，推送标签（例如 `v6.5.0`）。[Desktop Installers 工作流](.github/workflows/release.yml) 会在配置 SignPath 密钥时自动签名 Windows 安装包，并生成 `SHA256SUMS.txt` 与更新后的 Homebrew / Scoop / Winget 清单上传到草稿版本。

## 🔒 隐私承诺

打字动画在 Rust 层收到按键后立即丢弃键码（`EventType::KeyPress(_)`）。零遥测、零账号，数据默认不出本机：Agent 事件仅发往 `127.0.0.1:47890`（严格 CORS 限制）。所有导出的 PNG 战报卡、8 秒 GIF 动图和 `pr-receipt` 均自动脱敏路径与密钥。

## ❓ 常见问题

### 不安装，能直接在网上玩 3D 史莱姆或体检日志吗？
可以。[SlimePulse 官网](https://waterdolphinkiller.github.io/slimepulse/)提供纯本地运行的 3D 史莱姆沙盒与零上传 AI 会话体检工具，所有分析均在浏览器标签页内完成。

### 开会共享屏幕或用 OBS 录屏时，史莱姆会怎样？
智能会议隐身检测到 Zoom、Microsoft Teams、Loom、Webex 等活跃通话时会自动融化并静音。**Creator Mode（创作者模式）默认开启**，用 OBS、Screen Studio、Streamlabs 录屏或直播时史莱姆保持可见（可在托盘或 Slime Lab 随时关闭），也可随时按 `Ctrl/Cmd+Shift+S` 一键显隐。

### 安装包多大？会占很多内存吗？
Windows 安装包约 2.1 MB，macOS 约 5.4 MB，Linux `.deb` 约 3.5 MB（AppImage 约 78 MB）。SlimePulse 用 Tauri 2 + Rust 复用了系统 WebView，Windows 运行约占 45 MB 内存。

MIT License · [English README](./README.md)
