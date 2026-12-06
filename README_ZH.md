# 🟢 SlimePulse — 3D 史莱姆桌宠，Claude Code / Codex / Cursor 的 AI 编程伙伴

**一只免费开源、住在你桌面上的 3D 果冻史莱姆，实时陪着你的 AI 编程助手干活**：Claude Code、OpenAI Codex CLI、OpenCode、Gemini CLI、Cursor 都支持。史莱姆会追踪 Token 花费；Agent 想执行 `rm -rf` 时它会变红报警，Agent 没跑测试就说“做完了”时它会挑眉提醒，你共享屏幕时它会自动融化隐身。所有数据只留在你自己的电脑上。

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/"><b>▶ 在线体验 3D 测谎沙盒（免安装）</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/waterdolphinkiller/slimepulse/releases/latest"><b>⬇ 下载 v6.4.1 (Win · macOS · Linux)</b></a>
  &nbsp;·&nbsp;
  <a href="./README.md">English</a>
</p>

<div align="center">

[![Listed in Awesome MCP Servers](https://sagargupta.online/awesome-mcp-servers/badge.svg)](https://github.com/Sagargupta16/awesome-mcp-servers)
&nbsp;
[![TensorBlock Awesome MCP Servers](https://img.shields.io/badge/Listed%20in-TensorBlock%20Awesome%20MCP%20Servers-10B981?style=flat-square&logo=github)](https://github.com/TensorBlock/awesome-mcp-servers)

</div>

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/">
    <img width="768" height="432" alt="SlimePulse 3D 果冻史莱姆桌宠把鼠标吞成粉色史莱姆光标" src="https://github.com/user-attachments/assets/05715e3f-7c74-4c66-9eea-b15fc6b98e4a" />
  </a>
</p>

## ▶ 先在线玩 3D 史莱姆 & 零上传 AI 会话体检（免安装）

用浏览器打开 **[SlimePulse 官网](https://waterdolphinkiller.github.io/slimepulse/)** 即可：

1. **3 秒在线审计 AI 会话谎言与密钥泄漏（`#auditor`）：** 把本机 Claude Code（`~/.claude/projects/.../*.jsonl`）或 Codex（`~/.codex/sessions/.../*.jsonl`）会话日志拖入页面，或点击 **Load Sample Lying Session** 一键体验——100% 在浏览器本地复用纯 JS 版 `hooks/lazy-rules.mjs` 12 项测谎规则与 12 类密钥洗白机，零上传服务器，并可导出**全脱敏 PNG「AI BS Audit Card」战报卡**（自动擦除本地路径与密钥）。
2. **或者零克隆一行命令在终端体检**（Node.js 18+，零外部运行时依赖）：
   ```bash
   npx github:waterdolphinkiller/slimepulse audit
   ```
   *（仓库已配置 `"bin": { "slimepulse": "./bin/slimepulse.mjs" }` 与 `audit` / `install` / `doctor` / `sessions` 子命令，支持从 GitHub 直接运行；当前 `package.json` 保留 `"private": true`，尚未发布到 npmjs.com，请勿误用裸包名。）*
3. **试玩 60 FPS 3D 光感果冻：** 戳它、拉它、甩到墙上、喂 Token 喂到打嗝、分裂出迷你史莱姆、让它吞掉鼠标，或导出周报卡 PNG，所有运算全部留在本地。

想先看视频？25 秒演示：

https://github.com/user-attachments/assets/79704576-b0db-4031-a5f9-a357239aef1c

## ⬇ 下载史莱姆桌宠

SlimePulse 免费，支持 Windows、macOS 和 Linux。到 **[最新版本页面](https://github.com/waterdolphinkiller/slimepulse/releases/latest)** 下载对应的文件：

| 你的电脑 | 下载这个文件 |
| :--- | :--- |
| Windows 10 / 11 | `SlimePulse_<版本号>_x64-setup.exe` |
| macOS 11 及以上（Apple 芯片和 Intel 都行） | `SlimePulse_<版本号>_universal.dmg` |
| Linux（x64） | `SlimePulse_<版本号>_amd64.AppImage`，Debian / Ubuntu 也可以用 `.deb` |

### 第一次打开（安装包暂未签名）

SlimePulse 尚未购买苹果和微软的付费签名证书，首次启动系统会弹出一次提醒。安装包全部由 GitHub Actions 从本仓库源码直接构建（[构建记录](https://github.com/waterdolphinkiller/slimepulse/actions/workflows/release.yml)），并附带 `SHA256SUMS.txt` 校验文件。

<details>
<summary><b>展开查看 Windows / macOS / Linux 首次启动步骤（只需做一次）</b></summary>

- **Windows**：如果看到「Windows 已保护你的电脑」，点 **更多信息 → 仍要运行**。
- **macOS**：把 SlimePulse 拖进「应用程序」后打开。
  - macOS 15 Sequoia 及以上：**系统设置 → 隐私与安全性 → 仍要打开**。
  - macOS 14 及以下：按住 Control 点击 SlimePulse → **打开** → **打开**。
  - 如果提示「已损坏，无法打开」，在终端运行一次：
    ```bash
    xattr -dr com.apple.quarantine /Applications/SlimePulse.app
    ```
  - 若请求「输入监控 / 辅助功能」权限，仅用于在你打字时引发无手果冻的声波震荡水波纹（Rust 层收到按键后立刻丢弃键码，不授权也不影响其他功能）。
- **Linux**：AppImage 先执行 `chmod +x SlimePulse_*.AppImage` 再运行；Debian / Ubuntu 用 `sudo apt install ./SlimePulse_*.deb`。纯 Wayland 会话下打字动画自动关闭，其他功能正常。

</details>

## 🤖 连接你的 AI 编程 Agent（史莱姆实验室一键开关）

点击系统托盘 **Connect Agents...**（或右键史莱姆 → `🔌 连接助手`），直接在图形界面里一键开关所有功能——**无需 `git clone` 仓库**。内置脚本会自动同步到 `~/.slimepulse/runtime/`，即使更新版本或使用 Linux AppImage 也不会路径失效。

| Agent | 开箱即用 / 一键开关能力 | 环境要求 |
| :--- | :--- | :--- |
| **Claude Code** | 实时反应、Token 账单（`~/.claude/projects`）、**`rm -rf` 拦截**、**偷懒捕手**（提示或打回） | 实时反应与账单：零依赖 · 拦截与偷懒捕手：Node.js 18+ |
| **OpenAI Codex CLI** | 自动监听 `~/.codex/sessions` 日志，并支持一键开关 **拦截 / 偷懒捕手 / 多会话转发** | 日志监听：零依赖 · Hook：Node.js 18+（在 Codex 执行 `/hooks` 信任） |
| **OpenCode** | 自动监听 `~/.local/share/opencode` 日志 | 零依赖 |
| **Cursor、Windsurf、Antigravity、Cline、Gemini CLI** | 内置 MCP 服务（Gemini 另含 `rm -rf` 拦截与事件转发） | Node.js 18+ |

> 如果想免克隆直接在命令行里做历史体检、安装 Hook 或环境诊断，直接运行 `npx github:waterdolphinkiller/slimepulse audit`（或 `install` / `doctor`）；克隆仓库后也可以用 `npm run sessions` 或 `npm run lazy-report`。

## ✨ 为什么是史莱姆？（像素贴图桌宠做不到的事）
1. **零配置 Token 花费追踪（Rust 增量 `log_watcher`）**：以 `Seek` 增量方式扫描 `~/.claude/projects/`、`~/.codex/sessions/`、`~/.local/share/opencode/` 本地日志（支持 Prompt Cache 与分模型计费），随费用膨胀（`1.0x→1.38x`）并漂浮金色 `$` 颗粒；单次会话超 `$2.00` 触发搞笑“打嗝”警报。
2. **危险命令警报与拦截（Dangerous Command Guard）**：默认检测到 `rm -rf`、`git push --force`、`git reset --hard`、`DROP TABLE`、`sudo rm` 即闪红警报；在 **史莱姆实验室 → 连接助手** 里打开开关即可在 Claude Code、Codex CLI、Gemini CLI 中**真正执行前拦截**（支持 `rm -fr`、PowerShell `Remove-Item -Recurse` 等变体，无需手改 JSON）。
3. **12 项偷懒与测谎捕手（4 色 Truth Core）**：Claude Code 或 Codex 说“做完了”但没跑测试、跑完又改代码（`STALE` 琥珀灯）、`|| true` 遮蔽状态、只读前 50 行却吹通读、窄指令一口气拆楼改 `8+` 文件（`scope_bloat`）、刚报错就滑跪甩锅（`blame_shift`）、跳过测试或留 `TODO` 时，史莱姆挑眉预警；支持一键复制质问或 `--block` 自动打回。
4. **纯净无贴纸果冻脸 + 底部软糖胶囊 + 专注水杯**：吞入剪贴板的 3 条片段化作最底缘的半透明粉彩软糖珠，绝不遮挡萌萌的 `ω` 小嘴（悬停可在光学露珠 HUD 预览、点它吐回）；支持 **25 分钟底部水位专注番茄钟**、**多会话同文件 HMAC 撞车预警（`⚔️`）**、**双击掉俏皮碎碎念**、**笔记本低电量提醒**与**键盘声波共振连击里程碑（`🫧 500/1,000+`）**。
5. **代码语言染色吸收 + Commit 进化解锁**：编辑 `.rs` / `.py` / `.ts` / `.go` 文件时果冻实时混合语言色泽；完成任务累计本地 XP（`Lv.1→Lv.5`），自动解锁小草芽 → 墨镜 → 耳机 → 巫师帽 → 小皇冠。
6. **上下文脑雾浑浊度 + 死循环转圈熔断**：实时将上下文窗口占用映射到 3D 果冻清澈度（>78% 泛雾提醒一键复制 `/compact`，压缩后瞬间恢复水晶透亮）；检测到 Agent 在同一文件/报错原地空转 3 轮以上，史莱姆眼冒蚊香弹出破局提示词叫停。
7. **肚皮密钥自动洗白机（Secret Scrubber）**：吞入剪贴板、拖入日志或压缩报错时，自动在本地将 API Key、JWT、私钥、数据库连接串脱敏成 `<REDACTED_*>` 并泛起紫色解毒波纹，再也不怕把密钥误贴给 AI。
8. **一键导出并复制 7 天柱状图 + 稀有变异勋章真·周卡 PNG**：纯代码合成 `800×420` 暗黑玻璃战报图（内置最近 7 天花费迷你柱状图 + `防爆盾 / 挑刺侦探 / 破局者 / 棱镜全栈 / 深夜水母` 稀有行为勋章），三端原生落盘并**自动复制到剪贴板**。
9. **4 只角色分工史莱姆菌落 + 可点破工具气泡 + 开机自启 & 全局热键**：多会话/子 Agent 最多分裂出 4 只带角色图标（`🔍`/`🔧`/`🧪`/`🌐`）的可点击小史莱姆；等待时工具调用会冒出可点破的解压水泡 + 差异化果冻水声雷达；支持开机自启、任意软件内 `Ctrl/Cmd+Shift+S` 全局显隐、托盘悬停看实时费用。

### 更多史莱姆玩法
- **光学取色器（Windows、macOS 与浏览器版）**：实时吸取颜色变成自身果冻光学色泽并复制 `#HEX`。
- **物理扯断分裂再融合**：拉出液桥啪地扯成两只，松手后小果冻蹦跳回来“咕噜”融回本体。
- **肚皮软糖珠直点吐出**：鼠标悬停果冻底部的任意一颗粉彩糖果珠预览标签，点击精准吐回剪贴板。
- **智能会议/录屏融化隐身**：仅在活跃通话、屏幕共享（`CptHost`）、OBS 或 Screen Studio 运行时融化静音，不会因为 Teams/Zoom 挂在后台托盘就一直误隐身。
- **深夜荧光水母模式 + 连续 3 次报错创可贴共情 + 本地堆栈 3 行 Prompt 压缩器 + 声波共振水波纹**。

## 🤨 偷懒捕手（Claude Code / Codex）

Agent 说“做完了”的时候，`hooks/lazy-check.mjs`（一个 Stop hook）会从 Agent 自己的会话日志里读出这一轮，把最后的回复和它实际跑过的命令、改过的文件对一遍。它查五件事：

- 说测试通过了（或说已验证），但当前代码上什么都没跑过；
- 跑完测试又改了代码，没有再跑；
- 动了测试：加 `it.skip` / `@pytest.mark.skip`、删断言、测试命令后加 `|| true`、`--no-verify`、删测试文件；
- 新代码里留了 `// TODO`、`// ...existing code...` 这类占位；
- 它自己列的待办清单还有没做完的。

它尽量不冤枉老实的 Agent：回复里写清楚哪些没做完、没验证，不算偷懒；停下来等后台渲染、构建或 CI 跑完的，也不算。只有最近几轮改过代码时才判断“说测试通过”这类说法；交给子 Agent 做的也不判断。

```bash
npm run lazy-report                                     # 先看看它在你过去的会话里会标出什么
node hooks/install.mjs --agent claude --lazy --write    # 只提示：史莱姆眯眼挑眉，说出抓到了什么
node hooks/install.mjs --agent claude --lazy --block --write   # 同时把 Agent 打回去做完
```

Codex 用 `--agent codex`（再到 Codex 的 `/hooks` 里信任它）。带或不带 `--block` 重新运行安装器会直接切换模式，不会重复添加。

- **只提示（默认）**：史莱姆挑起一边眉毛、举起放大镜，气泡里说出抓到的问题；每次都会计入“本周史莱姆战报卡”。
- **打回（`--block`）**：Agent 还会收到这些问题作为反馈并继续干活。每轮最多打回一次（可用 `SLIMEPULSE_LAZY_MAX_BLOCKS` 调到最多 3 次），Agent 已经因为 Stop hook 在继续时不会再打回，所以不会死循环。

局限：它只看测试有没有跑，不看有没有通过；你自己在另一个终端跑的测试它看不到；它按命令判断，名字特别的测试脚本可能认不出来。Codex 支持是实验性的：Codex 说明它的会话日志格式可能会变，读不懂时它会保持沉默。暂不支持 Gemini CLI。所有数据都留在本机：结果只发给 `127.0.0.1:47890` 上的桌面端，并写入 `~/.slimepulse/lazy/log.jsonl`（设置 `SLIMEPULSE_EVENT_URL=off` 可不通知桌面端）。

## 🧭 多会话总览（Claude Code / Codex / Gemini）

为每个 Agent 安装事件 hook（`node hooks/install.mjs --agent <claude|codex|gemini> --events --write`），然后运行 `npm run sessions`（加 `-- --watch` 持续刷新），即可在一张表里看到所有正在运行的会话：所属项目、当前在做什么、多久前更新，等待你批准的会话排在最前。同一个 hook 也会把 Codex 和 Gemini 的事件转发给桌面端，每个会话都会分裂出自己的史莱姆。会话状态只保存在本机 `~/.slimepulse/sessions/`。

## 🛠 从源码构建

需要 Node.js 18+ 和 Rust，以及你所用系统的 [Tauri 2 依赖](https://v2.tauri.app/start/prerequisites/)。

```bash
npm install
npm run doctor          # 检查环境，以及装了哪些 AI Agent
npm test                # 危险命令拦截、偷懒捕手、多 Agent 和核心功能测试
npm run lazy-report     # 偷懒捕手在你过去的会话里会标出什么
npm run tauri dev       # 运行桌面端
npm run tauri build     # 为当前电脑打包安装包
```

官网是 `site/index.html`（由 [pages.yml](.github/workflows/pages.yml) 发布到 GitHub Pages）。`preview.html` 是单文件的轻量史莱姆演示，不装 Rust 也能直接用浏览器打开调果冻效果。

## 📦 发布新版本

每个改动到应用本身的 PR 都会在 GitHub Actions 上自动构建 macOS、Windows、Linux 安装包，并附在那次构建记录里，发版前可以先下载试用。正式发布时，把 `package.json`、`mcp-server/package.json`、`src-tauri/tauri.conf.json` 和 `src-tauri/Cargo.toml` 里的版本号改好，然后推送标签，例如 `v6.4.1`。[Desktop Installers 工作流](.github/workflows/release.yml) 会把安装包上传到一个草稿版本，检查无误后点 **Publish** 即可。

## 🔒 隐私承诺

打字动画在 Rust 层收到按键后立即丢弃键码（`EventType::KeyPress(_)`）。零遥测、零账号，默认数据完全不出你的电脑：Agent 事件仅发送到本机 `127.0.0.1:47890`（且已收紧浏览器 CORS 仅允许本应用窗口访问）。史莱姆实验室里的 AI 报错诊断功能完全可选，不填写自己的 API Key（或本地 Ollama）不会发起任何外部请求。

## ❓ 常见问题

### 不安装，能直接在网上玩 3D 史莱姆吗？
可以。[SlimePulse 官网](https://waterdolphinkiller.github.io/slimepulse/)顶部就是一个可交互的 3D 史莱姆，任何现代浏览器都能玩：戳、拉、分裂果冻，喂它 Token，切换颜色，还能打开 ASMR 音效。桌面版史莱姆桌宠在上面免费下载。

### 支持哪些 AI 编程工具？
Claude Code（托盘图标一键安装 hook，并读取会话日志）、OpenAI Codex CLI 和 OpenCode（自动读取会话日志，不用设置），以及通过内置 MCP 服务连接的 Cursor 和 Gemini CLI。仓库里的可选 hook 还能为 Claude Code、Codex CLI、Gemini CLI 拦截危险命令，并为 Claude Code 和 Codex CLI 开启偷懒捕手。

### 安装包多大？会占很多内存吗？
很小。Windows 安装包约 2 MB，macOS 约 5 MB，Linux `.deb` 约 3 MB；Linux AppImage 约 78 MB，因为它自带 WebKitGTK。SlimePulse 用 Tauri 2 和 Rust 开发，直接用系统自带的 WebView，不打包浏览器；在 Windows 上运行时约占 45 MB 内存（另加系统共用的 WebView2 进程）。

### 开会共享屏幕或用 OBS 录屏时，史莱姆会怎样？
智能会议隐身检测到 Zoom、Microsoft Teams、Loom、Webex 等活跃通话时，会自动融化成屏幕底部的一滩水并静音。**Creator Mode（创作者模式）默认开启**，用 OBS、Screen Studio、Streamlabs 录屏或直播时史莱姆会保持可见（可在托盘或 Slime Lab 随时关闭该模式），也可以用 `Ctrl/Cmd+Shift+S` 一键显隐。

MIT License · [English README](./README.md)
