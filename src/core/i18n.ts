export type SupportedLocale = "en" | "zh" | "ja";
export type LocaleSetting = "auto" | SupportedLocale;

/** One bubble in the right-click bubble ring: a short name plus a one-line hint shown on hover. */
export interface BubbleText {
  label: string;
  hint: string;
}

export interface LocaleStrings {
  bubbles: {
    swallow: BubbleText;
    eyedropper: BubbleText;
    compress: BubbleText;
    play: BubbleText;
    split: BubbleText;
    fling: BubbleText;
    bass: BubbleText;
    focus: BubbleText;
    night: BubbleText;
    creator: BubbleText;
    card: BubbleText;
    cardWeekly: BubbleText;
    cardBusted: BubbleText;
    cardPolygraph: BubbleText;
    cardWrapped: BubbleText;
    bustClip: BubbleText;
    connect: BubbleText;
    lab: BubbleText;
    back: BubbleText;
  };
  menuHint: string;
  /** "Auto" / "On" / "Off", shown after the night and beat bubble names. */
  stateAuto: string;
  stateOn: string;
  stateOff: string;
  say: {
    swallowed: string; // {label}
    spit: string; // {label}
    compressed: string;
    split: string;
    fling: string;
    bassOn: string;
    bassOff: string;
    focusStart: string;
    focusStop: string;
    focusDone: string;
    nightAuto: string;
    nightOn: string;
    nightOff: string;
    creatorOn: string;
    creatorOff: string;
    creatorRecording: string;
    cardSaved: string;
    cardCopied: string;
    cardFailed: string;
    bustedSaved: string;
    bustedCopied: string;
    polygraphSaved: string;
    wrappedOffSeason: string;
    clipSaved: string;
    clipEmpty: string;
    clipFailed: string;
    costCapTripped: string; // {usd} {cap}
    pickStart: string;
    pickLive: string; // {hex}
    pickDone: string; // {hex}
    pickCancel: string;
    pickUnsupported: string;
  };
  onboard1: string;
  onboard2: string;
  onboard3: string;
  lockedHint: string;
  clipboardEmpty: string;
  mcpCopied: string;
}

const DICT: Record<SupportedLocale, LocaleStrings> = {
  en: {
    bubbles: {
      swallow: { label: "Swallow clipboard", hint: "Click my belly later to spit it back" },
      eyedropper: { label: "Pick a screen colour", hint: "Rest the cursor on a colour for 1 second" },
      compress: { label: "Error → 3-line prompt", hint: "Shrinks the error you copied" },
      play: { label: "Play", hint: "Split, fling, beat wobble" },
      split: { label: "Split and merge", hint: "Boing" },
      fling: { label: "Fling to the wall", hint: "Splat, then slide down" },
      bass: { label: "Beat wobble", hint: "Wobbles to a steady beat (it doesn't listen to music)" },
      focus: { label: "Focus 25m", hint: "Fills the lower belly like a calm water timer" },
      night: { label: "Night glow", hint: "Auto glows from 23:00 to 06:00" },
      creator: { label: "Creator mode", hint: "Stay visible in OBS & Screen Studio" },
      card: { label: "Cards & 8s clip", hint: "Weekly, BUSTED receipt, Polygraph & GIF clip" },
      cardWeekly: { label: "Weekly card", hint: "Saves an 800×420 PNG to Downloads" },
      cardBusted: { label: "BUSTED receipt", hint: "Thermal lie receipt PNG (0 paths, 0 secrets)" },
      cardPolygraph: { label: "Agent Polygraph", hint: "Local honesty & $/verified-pass duel card" },
      cardWrapped: { label: "AI Wrapped", hint: "Dec–Jan seasonal AI Wrapped PNG" },
      bustClip: { label: "8s Bust Clip", hint: "Saves rolling 8s GIF89a clip to Desktop" },
      connect: { label: "Connect agents", hint: "Claude Code, Codex, Gemini, Cursor" },
      lab: { label: "Slime Lab", hint: "Look, size, habits and AI" },
      back: { label: "Back", hint: "" },
    },
    menuHint: "Pick a bubble · Esc closes",
    stateAuto: "auto",
    stateOn: "on",
    stateOff: "off",
    say: {
      swallowed: "Stored \"{label}\". Click my belly to spit it out",
      spit: "Spat \"{label}\" back to the clipboard",
      compressed: "3-line prompt copied",
      split: "Boing! Splitting and merging...",
      fling: "Splat! Sliding down...",
      bassOn: "Beat wobble on",
      bassOff: "Beat wobble off",
      focusStart: "⏱️ 25m Focus water timer started!",
      focusStop: "Focus timer paused",
      focusDone: "🫧 25m Focus Complete! Stretch & sip some water ✨",
      nightAuto: "Night glow: auto (23:00 to 06:00)",
      nightOn: "Night glow on",
      nightOff: "Night glow off",
      creatorOn: "Creator Mode on — staying visible in OBS & Screen Studio",
      creatorOff: "Creator Mode off — hiding during screen recording too",
      creatorRecording: "🎥 Creator Mode active — staying visible while recording",
      cardSaved: "Weekly card saved to Downloads",
      cardCopied: "Weekly card saved & copied to clipboard!",
      cardFailed: "Couldn't save the card",
      bustedSaved: "🧾 BUSTED Receipt saved (0 paths, 0 secrets)",
      bustedCopied: "🧾 BUSTED Receipt saved & copied — ready to paste!",
      polygraphSaved: "📊 Agent Polygraph Duel card saved!",
      wrappedOffSeason: "AI Wrapped unlocks during Dec–Jan only",
      clipSaved: "🎬 8s Bust Clip (GIF) saved to Desktop!",
      clipEmpty: "No clip frames buffered yet (paused in idle/eco/low-battery)",
      clipFailed: "Couldn't export the 8s clip",
      costCapTripped: "🛑 Session cap reached (${usd} / ${cap}) — agent paused!",
      pickStart: "Rest the cursor on a colour for 1 second (Esc cancels)",
      pickLive: "{hex} · hold still to pick it",
      pickDone: "Absorbed {hex}, copied",
      pickCancel: "Colour pick cancelled",
      pickUnsupported: "Colour picking works on Windows & macOS (grant Screen Recording on macOS)",
    },
    onboard1: "Hi! Sweep your cursor across me to poke the jelly~",
    onboard2: "Right-click me for the bubble menu",
    onboard3: "Open Slime Lab to connect Claude Code, Codex, Gemini or Cursor in one click",
    lockedHint: "Position locked (unlock it in Slime Lab to drag)",
    clipboardEmpty: "The clipboard is empty",
    mcpCopied: "MCP JSON copied. Paste it into Cursor, OpenCode or Gemini CLI",
  },
  zh: {
    bubbles: {
      swallow: { label: "吞下剪贴板", hint: "之后点我的肚子就吐出来" },
      eyedropper: { label: "吸屏幕颜色", hint: "鼠标在颜色上停 1 秒" },
      compress: { label: "报错 → 3 行提示词", hint: "把复制的报错压短" },
      play: { label: "玩耍", hint: "分裂、甩墙、节拍抖抖" },
      split: { label: "分裂再合体", hint: "啵嘤" },
      fling: { label: "甩到墙上", hint: "啪叽，然后滑下来" },
      bass: { label: "节拍抖抖", hint: "跟着固定节拍抖（不会听音乐）" },
      focus: { label: "专注水杯 25m", hint: "果冻底部液位慢升，满杯提醒起身" },
      night: { label: "夜光", hint: "自动：23:00 到 06:00 发光" },
      creator: { label: "创作者模式", hint: "OBS / Screen Studio 录屏时保持可见" },
      card: { label: "卡片与 8 秒片段", hint: "周卡、打假小票、测谎对决与 8s GIF" },
      cardWeekly: { label: "导出周卡", hint: "800×420 PNG 存到“下载”文件夹" },
      cardBusted: { label: "打假热敏小票", hint: "零路径零密钥 BUSTED 测谎小票 PNG" },
      cardPolygraph: { label: "代理测谎对决卡", hint: "本地 Claude/Codex/Cursor 诚实率与单次绿灯成本" },
      cardWrapped: { label: "年度 AI Wrapped", hint: "12–1 月限时年度总结卡片" },
      bustClip: { label: "8 秒打假片段", hint: "导出最近 8 秒纯本地 GIF89a 动图到桌面" },
      connect: { label: "连接助手", hint: "Claude Code、Codex、Gemini、Cursor" },
      lab: { label: "史莱姆实验室", hint: "外观、大小、习惯和 AI" },
      back: { label: "返回", hint: "" },
    },
    menuHint: "选一个泡泡 · Esc 关闭",
    stateAuto: "自动",
    stateOn: "开",
    stateOff: "关",
    say: {
      swallowed: "吞下了“{label}”，点肚子就吐出来",
      spit: "把“{label}”吐回剪贴板了",
      compressed: "3 行提示词已复制",
      split: "啵嘤！分裂再合体…",
      fling: "啪叽！慢慢滑下来…",
      bassOn: "节拍抖抖：开",
      bassOff: "节拍抖抖：关",
      focusStart: "⏱️ 25 分钟专注水杯计时开始！",
      focusStop: "专注水杯已暂停",
      focusDone: "🫧 25 分钟专注完成！喝口水伸个懒腰吧 ✨",
      nightAuto: "夜光：自动（23:00 到 06:00）",
      nightOn: "夜光：开",
      nightOff: "夜光：关",
      creatorOn: "创作者模式：开 — OBS / Screen Studio 录屏时保持可见",
      creatorOff: "创作者模式：关 — 录屏或直播时也会融化隐藏",
      creatorRecording: "🎥 创作者模式生效中 — 录屏时保持史莱姆可见",
      cardSaved: "周卡已存到“下载”文件夹",
      cardCopied: "周卡已保存并复制到剪贴板，可直接粘贴分享！",
      cardFailed: "周卡保存失败",
      bustedSaved: "🧾 BUSTED 打假小票已保存（零路径·零密钥）",
      bustedCopied: "🧾 打假小票已保存并复制，直接粘贴分享！",
      polygraphSaved: "📊 代理测谎对决卡已保存！",
      wrappedOffSeason: "AI Wrapped 仅在每年 12–1 月开放",
      clipSaved: "🎬 8 秒打假动图（GIF）已保存到桌面！",
      clipEmpty: "暂无缓冲帧（空闲/省电/低电量时会自动暂停录制）",
      clipFailed: "8 秒片段导出失败",
      costCapTripped: "🛑 已触发单会话费用熔断（${usd} / ${cap}），已拦截工具调用！",
      pickStart: "把鼠标停在要吸的颜色上 1 秒（Esc 取消）",
      pickLive: "{hex} · 停住就吸进来",
      pickDone: "吸到了 {hex}，已复制",
      pickCancel: "取消吸色",
      pickUnsupported: "吸色支持 Windows 与 macOS（macOS 需授录屏权限）",
    },
    onboard1: "嗨！把鼠标划过我，试试果冻凹陷的手感~",
    onboard2: "右键我会弹出泡泡菜单",
    onboard3: "打开史莱姆实验室，一键连接 Claude Code、Codex、Gemini 或 Cursor",
    lockedHint: "位置已锁定（在史莱姆实验室里解锁才能拖）",
    clipboardEmpty: "剪贴板是空的，先复制点东西吧",
    mcpCopied: "已复制 MCP 配置，可以贴进 Cursor、OpenCode 或 Gemini CLI",
  },
  ja: {
    bubbles: {
      swallow: { label: "クリップボードを飲む", hint: "あとでお腹をクリックすると吐き出します" },
      eyedropper: { label: "画面の色を吸う", hint: "色の上でカーソルを 1 秒止める" },
      compress: { label: "エラー → 3 行プロンプト", hint: "コピーしたエラーを短くします" },
      play: { label: "あそぶ", hint: "分裂・壁にペタッ・ビートでぷるぷる" },
      split: { label: "分裂して合体", hint: "ぼよん" },
      fling: { label: "壁にペタッ", hint: "ペタッとして、すべり落ちる" },
      bass: { label: "ビートでぷるぷる", hint: "一定のビートで揺れます（音楽は聞きません）" },
      focus: { label: "集中タイマー 25m", hint: "ゼリーの下部に水位がゆるく溜まります" },
      night: { label: "夜光", hint: "自動：23:00〜06:00 に光る" },
      creator: { label: "クリエイター", hint: "OBS / Screen Studio 録画中も表示したままにする" },
      card: { label: "カード＆8秒クリップ", hint: "週間・レシート・ポリグラフ・8秒GIF" },
      cardWeekly: { label: "週間カード", hint: "800×420 PNG をダウンロードに保存" },
      cardBusted: { label: "BUSTED レシート", hint: "パス・機密ゼロの嘘発見レシート PNG" },
      cardPolygraph: { label: "エージェント対決", hint: "ローカル誠実率＆$/合格スコアカード" },
      cardWrapped: { label: "AI Wrapped", hint: "12〜1月限定の年間まとめカード" },
      bustClip: { label: "8秒バストクリップ", hint: "直近8秒の GIF89a をデスクトップに保存" },
      connect: { label: "エージェント連携", hint: "Claude Code・Codex・Gemini・Cursor" },
      lab: { label: "スライム研究室", hint: "見た目・サイズ・習慣・AI" },
      back: { label: "もどる", hint: "" },
    },
    menuHint: "泡を選んでね · Esc で閉じる",
    stateAuto: "自動",
    stateOn: "オン",
    stateOff: "オフ",
    say: {
      swallowed: "「{label}」を飲み込みました。お腹をクリックで吐き出します",
      spit: "「{label}」をクリップボードに戻しました",
      compressed: "3 行プロンプトをコピーしました",
      split: "ぼよん！分裂して合体…",
      fling: "ペタッ！すべり落ちる…",
      bassOn: "ビートでぷるぷる：オン",
      bassOff: "ビートでぷるぷる：オフ",
      focusStart: "⏱️ 25分の集中タイマーをスタート！",
      focusStop: "集中タイマーを止めました",
      focusDone: "🫧 25分の集中おつかれさま！一息いれよう ✨",
      nightAuto: "夜光：自動（23:00〜06:00）",
      nightOn: "夜光：オン",
      nightOff: "夜光：オフ",
      creatorOn: "クリエイターモード ON — OBS / Screen Studio 録画中も表示します",
      creatorOff: "クリエイターモード OFF — 録画・配信中も溶けて隠れます",
      creatorRecording: "🎥 クリエイターモード有効 — 録画中も表示したままです",
      cardSaved: "週間カードをダウンロードに保存しました",
      cardCopied: "週間カードを保存＆コピーしました（そのまま貼り付けOK）",
      cardFailed: "カードを保存できませんでした",
      bustedSaved: "🧾 BUSTED レシートを保存しました（パス・機密ゼロ）",
      bustedCopied: "🧾 BUSTED レシートを保存＆コピーしました！",
      polygraphSaved: "📊 エージェント対決カードを保存しました！",
      wrappedOffSeason: "AI Wrapped は 12〜1 月のみ有効です",
      clipSaved: "🎬 8秒バストクリップ（GIF）をデスクトップに保存しました！",
      clipEmpty: "録画フレームがまだありません（待機・省電力・低電池時は自動停止）",
      clipFailed: "8秒クリップを保存できませんでした",
      costCapTripped: "🛑 セッション上限に達しました（${usd} / ${cap}）— ツール実行を停止！",
      pickStart: "吸いたい色の上でカーソルを 1 秒止めてね（Esc で中止）",
      pickLive: "{hex} · 止めると吸い込みます",
      pickDone: "{hex} を吸ってコピーしました",
      pickCancel: "色の吸い取りを中止しました",
      pickUnsupported: "色の吸い取りは Windows と macOS に対応しています",
    },
    onboard1: "こんにちは！カーソルでなでてゼリーをぷにぷにしてみて〜",
    onboard2: "右クリックで泡のメニューが出ます",
    onboard3: "スライム研究室から Claude Code・Codex・Gemini・Cursor をワンクリック連携",
    lockedHint: "位置ロック中（スライム研究室で解除するとドラッグできます）",
    clipboardEmpty: "クリップボードが空です",
    mcpCopied: "MCP JSON をコピーしました。Cursor・OpenCode・Gemini CLI に貼り付けてください",
  },
};

export function resolveLocale(setting: LocaleSetting = "auto", navLang?: string): SupportedLocale {
  if (setting !== "auto" && setting in DICT) return setting;
  const raw = (navLang ?? (typeof navigator !== "undefined" ? navigator.language : "en")).toLowerCase();
  if (raw.startsWith("zh")) return "zh";
  if (raw.startsWith("ja")) return "ja";
  return "en";
}

export function getStrings(setting: LocaleSetting = "auto", navLang?: string): LocaleStrings {
  return DICT[resolveLocale(setting, navLang)];
}

/** Fills {name} placeholders. */
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? values[k] : m));
}

/** MCP config for any client; `scriptPath` is the bundled server (the placeholder only shows when it is unknown). */
export function mcpSnippetJson(scriptPath = "/ABSOLUTE/PATH/TO/slimepulse/mcp-server/index.mjs"): string {
  return JSON.stringify({ mcpServers: { slimepulse: { command: "node", args: [scriptPath] } } }, null, 2);
}

export const MCP_SNIPPET_JSON = mcpSnippetJson();
