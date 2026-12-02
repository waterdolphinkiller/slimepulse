# 🟢 SlimePulse — 3D 史莱姆桌宠，Claude Code / Codex / Cursor 的 AI 编程伙伴

**一只免费开源、住在你桌面上的 3D 果冻史莱姆，实时陪着你的 AI 编程助手干活**：Claude Code、OpenAI Codex CLI、OpenCode、Gemini CLI、Cursor 都支持。史莱姆会追踪 Token 花费；Agent 想执行 `rm -rf` 时它会变红报警，Agent 没跑测试就说“做完了”时它会挑眉提醒，你共享屏幕时它会自动融化隐身。所有数据只留在你自己的电脑上。

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/"><b>▶ 在浏览器里玩 3D 史莱姆（免安装）</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/waterdolphinkiller/slimepulse/releases/latest"><b>⬇ 下载 Windows / macOS / Linux 安装包</b></a>
  &nbsp;·&nbsp;
  <a href="./README.md">English</a>
</p>

<p align="center">
  <a href="https://waterdolphinkiller.github.io/slimepulse/">
    <img width="768" height="432" alt="SlimePulse 3D 果冻史莱姆桌宠把鼠标吞成粉色史莱姆光标" src="https://github.com/user-attachments/assets/05715e3f-7c74-4c66-9eea-b15fc6b98e4a" />
  </a>
</p>

## ▶ 先在线玩 3D 史莱姆（免安装）

用电脑浏览器打开 **[SlimePulse 官网](https://waterdolphinkiller.github.io/slimepulse/)** 就能直接玩史莱姆：戳它、拉它、把它甩到墙上、喂 Token 喂到打嗝、分裂出迷你史莱姆、让它吞掉你的鼠标，还能导出「本周编程战报卡」PNG。不会上传任何东西。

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

SlimePulse 还没有购买苹果和微软的付费签名证书，所以第一次打开时系统会弹出警告。安装包都是 GitHub Actions 直接从本仓库源码构建的（[构建记录](https://github.com/waterdolphinkiller/slimepulse/actions/workflows/release.yml)）。下面的步骤只需要做一次。

**Windows**：如果看到「Windows 已保护你的电脑」，点 **更多信息**，再点 **仍要运行**。

**macOS**：把 SlimePulse 拖进「应用程序」后打开。如果提示 Apple「无法检查其是否包含恶意软件」：

- macOS 15 Sequoia 及以上：打开 **系统设置 → 隐私与安全性**，往下滚，点 **仍要打开**，再确认一次。
- macOS 14 及以下：在「应用程序」里按住 Control 点 SlimePulse，选 **打开**，再点一次 **打开**。
- 如果提示「已损坏，无法打开」，在终端里运行一次下面这行，然后重新打开：
  ```bash
  xattr -dr com.apple.quarantine /Applications/SlimePulse.app
  ```

如果 macOS 请求「输入监控」或「辅助功能」权限，那只是用来在你打字时播放小爪子敲击动画。SlimePulse 不会读取你按了哪个键；不授权的话，其他功能照常可用。

**Linux**：AppImage 先运行 `chmod +x SlimePulse_*.AppImage` 再启动。Debian / Ubuntu 可以用 `sudo apt install ./SlimePulse_*.deb` 安装 `.deb`。纯 Wayland 会话下打字动画会关闭，其他功能正常。

## 🤖 连接你的 AI 编程 Agent

| Agent | SlimePulse 怎么感知它 | 怎么设置 |
| :--- | :--- | :--- |
| Claude Code | Hook 事件 + `~/.claude/projects` 会话日志 | 托盘图标 → **One-Click Claude Code Hooks** |
| OpenAI Codex CLI | `~/.codex/sessions` 会话日志 | 不用设置，自动识别 |
| OpenCode | `~/.local/share/opencode` 会话日志 | 不用设置，自动识别 |
| Cursor、Gemini CLI | 安装包内置的 MCP 服务（需要 Node.js 18+） | 设置窗口 → **1-Click Setup Cursor MCP**（或 Gemini） |

「执行前拦截危险命令」、[偷懒捕手](#-偷懒捕手claude-code--codex)、多会话总览（`npm run sessions`）以及 Codex / Gemini 事件转发，是本仓库里的 Node.js 脚本。要用的话先克隆仓库（`git clone https://github.com/waterdolphinkiller/slimepulse`），再按下面的说明配置。

## ✨ 为什么是史莱姆？（像素贴图桌宠做不到的事）
1. **零配置 Token 花费追踪（Rust `log_watcher`）**：后台增量扫描 `~/.claude/projects/`、`~/.codex/sessions/`、`~/.local/share/opencode/` 本地日志，自动让史莱姆随费用膨胀（`1.0x→1.38x`）并在透明肚内漂浮金色 `$` 颗粒；单次会话超 `$2.00` 自动触发搞笑“打嗝”防爆账单警报。
2. **危险命令警报与拦截（Dangerous Command Guard）**：实时检测 Agent 工具调用中的 `rm -rf`、`git push --force`、`git reset --hard`、`DROP TABLE`、`sudo rm`，瞬间弹出红色 `⚠️ DANGER` 警报，点击气泡直达对应终端/IDE。警报本身不会阻止命令。
   - 如需真正拦截，可在 Claude Code、Codex CLI 或 Gemini CLI 中启用可选的执行前 hook `hooks/guard-dangerous-command.mjs`。一条命令安装：`node hooks/install.mjs --agent claude|codex|gemini --guard --write`，会先展示改动、保留已有 hook 并备份；Codex 需在 `/hooks` 中信任后生效。
   - 它解析命令参数，能识别 `rm -fr`、`rm -r -f`、PowerShell `Remove-Item -Recurse` 等变体。手动配置见 [`examples/claude-code-guard-hook.json`](examples/claude-code-guard-hook.json)；设置 `SLIMEPULSE_GUARD_MODE=ask` 可改为请你确认后再执行。
3. **透明果冻肚皮 3 槽位暂存胶囊**：最多吞入 3 条报错日志、代码或剪贴板片段（肚内实时可见悬浮小胶囊），随时一键“吐”回系统剪贴板。
4. **代码语言染色吸收 + Commit 进化解锁**：编辑 `.rs` / `.py` / `.ts` / `.go` 文件时果冻实时混合语言光学色泽；完成任务与提交累计本地 XP（`Lv.1→Lv.5`），自动解锁小草芽 → 墨镜 → 耳机 → 巫师帽 → 小皇冠。
5. **一键导出“本周史莱姆编程战报卡 PNG”**：纯代码合成 `800×420` 暗黑玻璃战报图，展示当前史莱姆造型、等级、消耗 Token、主力语言与 Slime DNA，发 X / Discord / 朋友圈自带传播力。
6. **贴壁拍扁 & 重力滑落物理 + 多终端分裂**：甩向屏幕左右边缘会“啪叽”粘在墙上缓缓滑落；同时开多个 AI 终端时分裂出带项目标签的迷你史莱姆，点一下就跳到对应终端。
7. **偷懒捕手**：Claude Code 或 Codex 说“做完了”，却没跑测试、偷偷跳过测试或留下 `TODO` 时，史莱姆会挑眉指出来，详见[下文](#-偷懒捕手claude-code--codex)。

### 更多史莱姆玩法
- **光学取色器**：实时吸取颜色变成自身果冻光学色泽并复制 `#HEX`。
- **物理扯断分裂再融合**：拉出液桥啪地扯成两只，松手后小果冻蹦跳回来“咕噜”融回本体。
- **肚皮胶囊直点吐出**：直接点击透明肚子里漂浮的任意一颗胶囊，精准吐回剪贴板。
- **会议/录屏自动融化隐身**：复用 `sysinfo` 检测 Zoom / OBS / Teams / Loom / Screen Studio，自动融化成底边水洼并静音，防社死。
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

每个改动到应用本身的 PR 都会在 GitHub Actions 上自动构建 macOS、Windows、Linux 安装包，并附在那次构建记录里，发版前可以先下载试用。正式发布时，把 `package.json`、`src-tauri/tauri.conf.json` 和 `src-tauri/Cargo.toml` 里的版本号改好，然后推送标签，例如 `v6.2.0`。[Desktop Installers 工作流](.github/workflows/release.yml) 会把安装包上传到一个草稿版本，检查无误后点 **Publish** 即可。

## 🔒 隐私承诺

打字动画在 Rust 层收到按键后立即丢弃键码（`EventType::KeyPress(_)`）。零遥测、零账号，数据不出你的电脑：Agent 事件只发到本机 `127.0.0.1:47890`。

## ❓ 常见问题

### 不安装，能直接在网上玩 3D 史莱姆吗？
可以。[SlimePulse 官网](https://waterdolphinkiller.github.io/slimepulse/)顶部就是一个可交互的 3D 史莱姆，任何现代浏览器都能玩：戳、拉、分裂果冻，喂它 Token，切换颜色，还能打开 ASMR 音效。桌面版史莱姆桌宠在上面免费下载。

### 支持哪些 AI 编程工具？
Claude Code（托盘图标一键安装 hook，并读取会话日志）、OpenAI Codex CLI 和 OpenCode（自动读取会话日志，不用设置），以及通过内置 MCP 服务连接的 Cursor 和 Gemini CLI。仓库里的可选 hook 还能为 Claude Code、Codex CLI、Gemini CLI 拦截危险命令，并为 Claude Code 和 Codex CLI 开启偷懒捕手。

### 安装包多大？会占很多内存吗？
很小。Windows 安装包约 2 MB，macOS 约 5 MB，Linux `.deb` 约 3 MB；Linux AppImage 约 78 MB，因为它自带 WebKitGTK。SlimePulse 用 Tauri 2 和 Rust 开发，直接用系统自带的 WebView，不打包浏览器；在 Windows 上运行时约占 45 MB 内存（另加系统共用的 WebView2 进程）。

### 开会或共享屏幕时，史莱姆会被别人看到吗？
不会。它检测到 Zoom、OBS、Microsoft Teams、Loom、Screen Studio 在运行时，会自动融化成屏幕底部的一滩水并静音，会议结束后再恢复。

MIT License · [English README](./README.md)
