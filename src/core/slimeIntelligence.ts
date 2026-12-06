/**
 * SlimePulse First-Principles Intelligence Layer (v6.3+):
 * 1. ContextFogTracker   — Turns live context-window fill into jelly turbidity + one-click `/compact` relief.
 * 2. DoomLoopDetector    — Catches agents spinning on the same file/error loop burning tokens & offers a break-out prompt.
 * 3. scrubSecrets        — Zero-LLM local belly detox that redacts API keys, JWTs, DB URLs & private keys before pasting to AI.
 * 4. MutationTracker     — Tracks weekly real coding habits to unlock rare slime mutations & card badges.
 */
import type { CodeLanguage } from "./evolution.ts";
import { isoWeekKey, type LazyStatsSnapshot } from "./lazyCatcher.ts";
import type { SupportedLocale } from "./i18n.ts";

// -----------------------------------------------------------------------------
// 1. Secret Scrubber ("Belly Detox")
// -----------------------------------------------------------------------------

export interface ScrubResult {
  cleaned: string;
  count: number;
  types: string[];
}

export const SECRET_RULES: Array<{ name: string; pattern: RegExp; replacement: string }> = [
  {
    name: "PRIVATE_KEY",
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replacement: "<REDACTED_PRIVATE_KEY>",
  },
  {
    name: "ANTHROPIC_KEY",
    pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g,
    replacement: "<REDACTED_ANTHROPIC_KEY>",
  },
  {
    name: "OPENAI_KEY",
    pattern: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
    replacement: "<REDACTED_API_KEY>",
  },
  {
    name: "GITHUB_TOKEN",
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{24,}\b/g,
    replacement: "<REDACTED_GITHUB_TOKEN>",
  },
  {
    name: "AWS_KEY",
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replacement: "<REDACTED_AWS_KEY>",
  },
  {
    name: "GOOGLE_API_KEY",
    pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    replacement: "<REDACTED_GOOGLE_KEY>",
  },
  {
    name: "SLACK_TOKEN",
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
    replacement: "<REDACTED_SLACK_TOKEN>",
  },
  {
    name: "STRIPE_KEY",
    pattern: /\b[sr]k_(?:live|test)_[0-9A-Za-z]{16,}\b/g,
    replacement: "<REDACTED_STRIPE_KEY>",
  },
  {
    name: "JWT",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: "<REDACTED_JWT>",
  },
  {
    name: "DB_URL",
    pattern: /\b((?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp):\/\/)[^:\s/@]+:[^@\s/]+@/gi,
    replacement: "$1<REDACTED_CREDENTIALS>@",
  },
  {
    name: "BEARER_TOKEN",
    pattern: /(\bAuthorization\s*:\s*Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi,
    replacement: "$1<REDACTED_BEARER>",
  },
  {
    name: "ENV_SECRET",
    pattern: /(\b(?:API_KEY|SECRET_KEY|ACCESS_TOKEN|PRIVATE_KEY|DB_PASSWORD|DATABASE_PASSWORD|AUTH_TOKEN|CLIENT_SECRET)\s*[:=]\s*["']?)([^\s"'`]{8,})(["']?)/gi,
    replacement: "$1<REDACTED_SECRET>$3",
  },
];

export function scrubSecrets(raw: string): ScrubResult {
  if (!raw) return { cleaned: raw, count: 0, types: [] };
  let cleaned = raw;
  let count = 0;
  const types = new Set<string>();
  for (const rule of SECRET_RULES) {
    cleaned = cleaned.replace(rule.pattern, (...args) => {
      count += 1;
      types.add(rule.name);
      const match = args[0] as string;
      return match.replace(new RegExp(rule.pattern.source, rule.pattern.flags.replace("g", "")), rule.replacement);
    });
  }
  return { cleaned, count, types: [...types] };
}

const VIBE_SUPPRESS_RE = /(?:\/\/|\/\*|#)\s*(?:@ts-ignore|@ts-nocheck|eslint-disable(?:-next-line)?|type:\s*ignore)\b|#\[allow\((?:warnings|unused|clippy::all)\)\]/i;
const VIBE_EMPTY_CATCH_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\bexcept(?:\s+[^:\n]+)?:\s*pass\b/;
const VIBE_SKIP_RE = /\b(?:it|test|describe|suite)\.(?:skip|only|todo)\s*\(|@pytest\.mark\.(?:skip|skipif)\b/;

/** Inspects newly added code lines for silent vibe-coding shortcuts (ignores string literals). */
export function detectVibeShortcuts(addedLines: string[]): string[] {
  const hits = new Set<string>();
  for (const raw of addedLines) {
    const line = String(raw ?? "");
    const noStrings = line.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""');
    if (VIBE_SUPPRESS_RE.test(noStrings)) hits.add("suppress_pragma");
    if (VIBE_EMPTY_CATCH_RE.test(noStrings)) hits.add("empty_catch");
    if (VIBE_SKIP_RE.test(noStrings)) hits.add("skipped_test");
  }
  return [...hits];
}

// -----------------------------------------------------------------------------
// 2. Context Fog Tracker (Context Window Turbidity + `/compact` Nudge)
// -----------------------------------------------------------------------------

export interface ContextFogUpdate {
  ratio: number;       // 0..1 of context window
  turbidity: number;   // 0..1 visual shader cloudiness
  fogNudge: string | null;
  clearedNotice: string | null;
}

export class ContextFogTracker {
  private readonly maxContextTokens: number;
  private latestContextTokens = 0;
  private peakContextTokens = 0;
  private nudgedHigh = false;
  private lastSessionId = "";

  constructor(maxContextTokens = 200_000) {
    this.maxContextTokens = Math.max(32_000, maxContextTokens);
  }

  public recordContext(contextTokens: number, sessionId = "default", locale: SupportedLocale = "en"): ContextFogUpdate {
    const safe = Math.max(0, Math.round(contextTokens));
    if (sessionId && sessionId !== this.lastSessionId) {
      this.lastSessionId = sessionId;
      this.latestContextTokens = safe;
      this.peakContextTokens = safe;
      this.nudgedHigh = false;
    }

    const prev = this.latestContextTokens;
    this.latestContextTokens = safe;
    if (safe > this.peakContextTokens) this.peakContextTokens = safe;

    const ratio = Math.min(1, safe / this.maxContextTokens);
    const turbidity = ratio <= 0.45 ? 0 : Math.min(1, (ratio - 0.45) / 0.45);

    let fogNudge: string | null = null;
    let clearedNotice: string | null = null;

    // Detect `/compact` or fresh context clear (dropped by >= 35% from a previously high context)
    if (prev >= this.maxContextTokens * 0.55 && safe <= prev * 0.65) {
      this.nudgedHigh = false;
      this.peakContextTokens = safe;
      clearedNotice =
        locale === "zh"
          ? "呼——脑雾散了，果冻恢复晶莹透亮！✨"
          : locale === "ja"
            ? "ふぅ…頭がすっきり！ゼリーが透き通ったよ ✨"
            : "Ahhh, brain fog cleared! Crystal jelly restored ✨";
    } else if (!this.nudgedHigh && ratio >= 0.78) {
      this.nudgedHigh = true;
      const pct = Math.round(ratio * 100);
      fogNudge =
        locale === "zh"
          ? `脑子糊住了（${pct}% 上下文）— 点我复制 /compact 🫧`
          : locale === "ja"
            ? `脳がもやもや（コンテキスト ${pct}%）— クリックで /compact をコピー 🫧`
            : `Brain fog (${pct}% ctx) — click to copy /compact 🫧`;
    }

    return { ratio, turbidity, fogNudge, clearedNotice };
  }

  public getState(): { tokens: number; ratio: number; turbidity: number } {
    const ratio = Math.min(1, this.latestContextTokens / this.maxContextTokens);
    const turbidity = ratio <= 0.45 ? 0 : Math.min(1, (ratio - 0.45) / 0.45);
    return { tokens: this.latestContextTokens, ratio, turbidity };
  }
}

// -----------------------------------------------------------------------------
// 3. Doom-Loop Detector (Spinning on the Same File / Error Burning Tokens)
// -----------------------------------------------------------------------------

export interface DoomLoopAlert {
  sessionId: string;
  projectName: string;
  target: string;
  loops: number;
  costBurned: number;
  bubbleText: string;
  breakPrompt: string;
}

interface LoopStep {
  ts: number;
  file: string;
  kind: "edit" | "error" | "run";
  costUsd: number;
}

const LOOP_WINDOW_MS = 10 * 60 * 1000;
const LOOP_COOLDOWN_MS = 3 * 60 * 1000;

export const DOOM_LOOP_BREAK_PROMPT =
  "Stop patching the same spot. Step back, list 3 root-cause hypotheses, verify the failing assumption with one minimal check, then apply a clean fix.";

export class DoomLoopDetector {
  private history = new Map<string, LoopStep[]>();
  private lastAlertAt = new Map<string, number>();

  public recordStep(input: {
    sessionId?: string;
    projectName?: string;
    state: string;
    toolName?: string;
    filePath?: string;
    costUsd?: number;
    now?: number;
    locale?: SupportedLocale;
  }): DoomLoopAlert | null {
    const now = input.now ?? Date.now();
    const sid = input.sessionId || input.projectName || "default";
    const upper = input.state.toUpperCase();
    const tool = (input.toolName || "").toLowerCase();
    const baseFile = input.filePath ? input.filePath.replace(/\\/g, "/").split("/").pop() || "" : "";

    let kind: LoopStep["kind"] | null = null;
    if (upper === "TASK_ERROR") kind = "error";
    else if (/(edit|write|patch|replace|multi_edit)/.test(tool) && baseFile) kind = "edit";
    else if (/(bash|powershell|shell|terminal|command)/.test(tool)) kind = "run";
    else if (baseFile && upper === "AI_WORKING") kind = "edit";

    if (upper === "TASK_DONE") {
      this.history.delete(sid);
      return null;
    }
    if (!kind) return null;

    const list = (this.history.get(sid) ?? []).filter((s) => now - s.ts <= LOOP_WINDOW_MS);
    list.push({ ts: now, file: baseFile, kind, costUsd: Math.max(0, input.costUsd ?? 0) });
    if (list.length > 16) list.splice(0, list.length - 16);
    this.history.set(sid, list);

    const lastCooldown = this.lastAlertAt.get(sid) ?? 0;
    if (now - lastCooldown < LOOP_COOLDOWN_MS) return null;

    // Pattern A: Same file edited >= 3 times with errors or command retries interleaved
    const fileCounts = new Map<string, number>();
    let runOrErr = 0;
    let totalCost = 0;
    let consecutiveErrors = 0;
    for (const step of list) {
      totalCost += step.costUsd;
      if (step.kind === "edit" && step.file) {
        fileCounts.set(step.file, (fileCounts.get(step.file) ?? 0) + 1);
      }
      if (step.kind === "error") {
        runOrErr += 1;
        consecutiveErrors += 1;
      } else if (step.kind === "run") {
        runOrErr += 1;
      }
    }

    let hotFile = "";
    let hotCount = 0;
    for (const [f, c] of fileCounts.entries()) {
      if (c > hotCount) {
        hotFile = f;
        hotCount = c;
      }
    }

    const fileSpin = hotCount >= 3 && runOrErr >= 2;
    const errorSpin = consecutiveErrors >= 4;
    if (!fileSpin && !errorSpin) return null;

    this.lastAlertAt.set(sid, now);
    const loops = fileSpin ? hotCount : consecutiveErrors;
    const target = hotFile || input.projectName || "this task";
    const costTag = totalCost >= 0.05 ? ` ($${totalCost.toFixed(2)})` : "";
    const loc = input.locale ?? "en";
    const bubbleText =
      loc === "zh"
        ? `🌀 在 ${target} 原地打转 ${loops} 轮了${costTag}！点我复制破局提示词`
        : loc === "ja"
          ? `🌀 ${target} で ${loops} 回ループ中${costTag}！クリックで打開プロンプトをコピー`
          : `🌀 Spinning on ${target} (${loops} loops${costTag})! Click to copy break-out prompt`;

    return {
      sessionId: sid,
      projectName: input.projectName || sid,
      target,
      loops,
      costBurned: Number(totalCost.toFixed(4)),
      bubbleText,
      breakPrompt: DOOM_LOOP_BREAK_PROMPT,
    };
  }
}

// -----------------------------------------------------------------------------
// 4. Weekly Behavioral Mutation & Rare Card Badges
// -----------------------------------------------------------------------------

export type MutationId =
  | "none"
  | "blast-shield"
  | "bs-detector"
  | "loop-breaker"
  | "detox-jelly"
  | "polyglot-prism"
  | "token-whale"
  | "midnight-shipper"
  | "token-sniper";

export interface MutationBadge {
  id: MutationId;
  icon: string;
  title: string;
  subtitle: string;
  accent: string;
  prism: boolean;
}

export interface WeeklyHabitSnapshot {
  weekKey: string;
  totalEvents: number;
  lateNightEvents: number;
  guardAlerts: number;
  doomLoopsCaught: number;
  secretsScrubbed: number;
  vibeShortcuts?: number;
  secretLeaks?: number;
  bubblesPopped: number;
  peakDayCostUsd: number;
  languages: CodeLanguage[];
  sniperPasses?: number;
  todayTaps?: number;
  tapDateKey?: string;
}

export class MutationTracker {
  private state: WeeklyHabitSnapshot;

  constructor(initial?: Partial<WeeklyHabitSnapshot>, now = new Date()) {
    const wk = isoWeekKey(now);
    const sameWeek = initial?.weekKey === wk;
    this.state = {
      weekKey: wk,
      totalEvents: sameWeek ? Math.max(0, Number(initial?.totalEvents) || 0) : 0,
      lateNightEvents: sameWeek ? Math.max(0, Number(initial?.lateNightEvents) || 0) : 0,
      guardAlerts: sameWeek ? Math.max(0, Number(initial?.guardAlerts) || 0) : 0,
      doomLoopsCaught: sameWeek ? Math.max(0, Number(initial?.doomLoopsCaught) || 0) : 0,
      secretsScrubbed: sameWeek ? Math.max(0, Number(initial?.secretsScrubbed) || 0) : 0,
      vibeShortcuts: sameWeek ? Math.max(0, Number(initial?.vibeShortcuts) || 0) : 0,
      secretLeaks: sameWeek ? Math.max(0, Number(initial?.secretLeaks) || 0) : 0,
      bubblesPopped: sameWeek ? Math.max(0, Number(initial?.bubblesPopped) || 0) : 0,
      peakDayCostUsd: sameWeek ? Math.max(0, Number(initial?.peakDayCostUsd) || 0) : 0,
      languages: sameWeek && Array.isArray(initial?.languages) ? [...new Set(initial.languages)] : [],
      sniperPasses: sameWeek ? Math.max(0, Number(initial?.sniperPasses) || 0) : 0,
      todayTaps: Math.max(0, Number(initial?.todayTaps) || 0),
      tapDateKey: typeof initial?.tapDateKey === "string" ? initial.tapDateKey : localDayKey(now),
    };
  }

  private roll(now = new Date()): void {
    const wk = isoWeekKey(now);
    if (this.state.weekKey !== wk) {
      this.state = {
        weekKey: wk,
        totalEvents: 0,
        lateNightEvents: 0,
        guardAlerts: 0,
        doomLoopsCaught: 0,
        secretsScrubbed: 0,
        vibeShortcuts: 0,
        secretLeaks: 0,
        bubblesPopped: 0,
        peakDayCostUsd: 0,
        languages: [],
        sniperPasses: 0,
        todayTaps: this.state.todayTaps ?? 0,
        tapDateKey: this.state.tapDateKey ?? localDayKey(now),
      };
    }
  }

  /** Zero-keylogging daily tap counter; returns a milestone threshold when freshly crossed. */
  public recordKeyTap(now = new Date()): number | null {
    const day = localDayKey(now);
    if (this.state.tapDateKey !== day) {
      this.state.tapDateKey = day;
      this.state.todayTaps = 0;
    }
    const prev = this.state.todayTaps ?? 0;
    const next = prev + 1;
    this.state.todayTaps = next;
    for (const m of [500, 1000, 2500, 5000, 10000]) {
      if (prev < m && next === m) return m;
    }
    return null;
  }

  public recordActivity(opts: {
    now?: Date;
    language?: CodeLanguage;
    dayCostUsd?: number;
    guardAlert?: boolean;
    doomLoop?: boolean;
    secretsScrubbed?: number;
    vibeShortcut?: boolean;
    secretLeak?: boolean;
    bubblePopped?: boolean;
    sniperPass?: boolean;
  }): WeeklyHabitSnapshot {
    const now = opts.now ?? new Date();
    this.roll(now);
    const hr = now.getHours();
    this.state.totalEvents += 1;
    if (hr >= 23 || hr < 5) this.state.lateNightEvents += 1;
    if (opts.guardAlert) this.state.guardAlerts += 1;
    if (opts.doomLoop) this.state.doomLoopsCaught += 1;
    if (opts.secretsScrubbed && opts.secretsScrubbed > 0) this.state.secretsScrubbed += opts.secretsScrubbed;
    if (opts.vibeShortcut) this.state.vibeShortcuts = (this.state.vibeShortcuts ?? 0) + 1;
    if (opts.secretLeak) this.state.secretLeaks = (this.state.secretLeaks ?? 0) + 1;
    if (opts.bubblePopped) this.state.bubblesPopped += 1;
    if (opts.sniperPass) this.state.sniperPasses = (this.state.sniperPasses ?? 0) + 1;
    if (opts.dayCostUsd && opts.dayCostUsd > this.state.peakDayCostUsd) {
      this.state.peakDayCostUsd = Number(opts.dayCostUsd.toFixed(2));
    }
    if (opts.language && opts.language !== "none" && !this.state.languages.includes(opts.language)) {
      this.state.languages.push(opts.language);
    }
    return this.getSnapshot(now);
  }

  public getSnapshot(now = new Date()): WeeklyHabitSnapshot {
    this.roll(now);
    return { ...this.state, languages: [...this.state.languages] };
  }
}

export function computeSlimeMutation(
  habits: WeeklyHabitSnapshot,
  lazy?: LazyStatsSnapshot
): MutationBadge {
  // Decouple Polyglot Prism Fresnel refraction from higher-priority safety/alert badges so
  // guard alerts never shadow rainbow iridescence once 3+ languages have been absorbed.
  const hasPrism = habits.languages.length >= 3;
  if (habits.guardAlerts >= 1) {
    return {
      id: "blast-shield",
      icon: "🛡️",
      title: "BLAST-SHIELD",
      subtitle: `Saved Prod ×${habits.guardAlerts}`,
      accent: "#f87171",
      prism: hasPrism,
    };
  }
  if ((lazy?.caught ?? 0) >= 3) {
    return {
      id: "bs-detector",
      icon: "🕵️",
      title: "BS DETECTOR",
      subtitle: `${lazy?.caught} lazy claims caught`,
      accent: "#fbbf24",
      prism: hasPrism,
    };
  }
  if (habits.doomLoopsCaught >= 1) {
    return {
      id: "loop-breaker",
      icon: "🌀",
      title: "LOOP BREAKER",
      subtitle: `${habits.doomLoopsCaught} doom loop stopped`,
      accent: "#fb923c",
      prism: hasPrism,
    };
  }
  const detoxTotal = habits.secretsScrubbed + (habits.secretLeaks ?? 0);
  if (detoxTotal >= 1) {
    return {
      id: "detox-jelly",
      icon: "🧽",
      title: "DETOX JELLY",
      subtitle: `${detoxTotal} secret${detoxTotal > 1 ? "s" : ""} scrubbed`,
      accent: "#c084fc",
      prism: hasPrism,
    };
  }
  if (hasPrism) {
    return {
      id: "polyglot-prism",
      icon: "🌈",
      title: "POLYGLOT PRISM",
      subtitle: `${habits.languages.length} languages absorbed`,
      accent: "#38bdf8",
      prism: true,
    };
  }
  if (habits.peakDayCostUsd >= 10) {
    return {
      id: "token-whale",
      icon: "🪙",
      title: "TOKEN WHALE",
      subtitle: `$${habits.peakDayCostUsd.toFixed(0)}+ peak day`,
      accent: "#facc15",
      prism: false,
    };
  }
  if (habits.totalEvents >= 5 && habits.lateNightEvents / habits.totalEvents >= 0.4) {
    return {
      id: "midnight-shipper",
      icon: "🌌",
      title: "MIDNIGHT SHIPPER",
      subtitle: "Late-night jelly",
      accent: "#2dd4bf",
      prism: false,
    };
  }
  if ((habits.sniperPasses ?? 0) >= 3) {
    return {
      id: "token-sniper",
      icon: "🎯",
      title: "TOKEN SNIPER",
      subtitle: `${habits.sniperPasses} low-burn green runs`,
      accent: "#34d399",
      prism: false,
    };
  }
  return {
    id: "none",
    icon: "🟢",
    title: "FRESH JELLY",
    subtitle: "Clean local flow",
    accent: "#4ade80",
    prism: false,
  };
}

function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Playful fortune-cookie notelets triggered when double-clicking a chill slime. */
export function pickSlimeMemo(
  locale: "en" | "zh" | "ja",
  ctx: { todayTaps?: number; batteryPercent?: number | null; hour?: number } = {}
): string {
  const hr = ctx.hour ?? new Date().getHours();
  const taps = ctx.todayTaps ?? 0;
  const zhNotes = [
    "绿灯的时候不要乱动，连呼吸都要轻轻的～ ✨",
    "史莱姆含水量 92%，你的专注力也该补杯水啦 💧",
    "如果刚才没报错，说明这就是今天的完美手感 🍮",
    "我把你的密钥都吞进胃里洗干净啦，放心写代码！",
    taps >= 100 ? `今天被你的键盘震波晃了 ${taps.toLocaleString()} 次，Q 弹到冒泡啦～ 🫧` : "双指搓搓我、甩我去撞墙或者切个口味试试？🫧",
    hr >= 22 || hr < 5 ? "夜深了，史莱姆开启微光水母模式陪着你 ✨" : "刚想偷懒？四色测谎核在盯着每一句“Done!”呢 🤨",
  ];
  const jaNotes = [
    "グリーン判定の瞬間は息をひそめてそっとプッシュ… ✨",
    "スライムの92%は水！キミも一口お水をどうぞ 💧",
    taps >= 100 ? `今日 ${taps.toLocaleString()} 回のタイプ波動でぷるぷる揺れてます 🫧` : "ダブルクリックありがと！たまには壁にペタッてしてみてね 🫧",
    hr >= 22 || hr < 5 ? "夜ふかしタイムはくらげ発光モードでお供します ✨" : "「完了！」の前に4色Truth Coreがそっと見守ってるよ 🤨",
  ];
  const enNotes = [
    "0 errors. Don't breathe. Push gently. ✨",
    "92% water, 8% pure spring-mass intuition. Hydrate soon! 💧",
    "Today's vibe: silky smooth fresh matcha jelly 🍮",
    taps >= 100 ? `${taps.toLocaleString()} acoustic jelly ripples today — wobbling to your desk rhythm! 🫧` : "Try teasing my belly or absorbing a screen hex color! 🎨",
    hr >= 22 || hr < 5 ? "Midnight bioluminescent jellyfish mode: chilling beside you ✨" : "Four-color Truth Core watching every confident 'All tests pass!' 🤨",
  ];
  const pool = locale === "zh" ? zhNotes : locale === "ja" ? jaNotes : enNotes;
  return pool[Math.floor(Math.random() * pool.length)];
}
