/**
 * Slime care: the slime notices how you use the computer and pipes up, warmly or with a bit of
 * teasing. It watches only what the pet already sees: key taps, the cursor moving, the clock and
 * what the coding agent is doing. Nothing leaves the machine.
 *
 * Nudges (unprompted, at most one every 8 minutes, never over another bubble, an approval prompt
 * or a meeting):
 *   sit1/sit2/sit3  sitting too long, getting cheekier every 30 minutes
 *   water           time for a drink (tap the bubble to count a cup)
 *   agentBreak      the agent has been working a while and you are only watching: take a break,
 *                   the slime calls you back (agentBack) when it is done
 *   lateNight       still at it after 23:00
 *   meal            lunch or dinner time
 *   friday          Friday evening
 *   frenzy          typing very fast for several seconds
 * Replies: drank (you tapped the water bubble), welcomeBack (you took a real break).
 *
 * Every line is written for its language, not translated: the jokes differ.
 */
import type { SupportedLocale } from "./i18n.ts";

/** localStorage key for today's cup count (shared by the pet and Slime Lab). */
export const CARE_STORAGE_KEY = "slimepulse_care_v63";

export type CareStyle = "off" | "gentle" | "sassy";
export const CARE_STYLES: readonly CareStyle[] = ["off", "gentle", "sassy"];

export type CareKind =
  | "sit1"
  | "sit2"
  | "sit3"
  | "water"
  | "drank"
  | "agentBreak"
  | "agentBack"
  | "lateNight"
  | "meal"
  | "friday"
  | "frenzy"
  | "welcomeBack";

export const CARE_KINDS: readonly CareKind[] = [
  "sit1", "sit2", "sit3", "water", "drank", "agentBreak", "agentBack", "lateNight", "meal", "friday", "frenzy", "welcomeBack",
];

/** Placeholders a kind's lines may use. */
export const CARE_PLACEHOLDERS: Record<CareKind, readonly string[]> = {
  sit1: ["mins"],
  sit2: ["mins"],
  sit3: ["mins"],
  water: [],
  drank: ["n"],
  agentBreak: ["agent"],
  agentBack: ["agent"],
  lateNight: [],
  meal: [],
  friday: [],
  frenzy: [],
  welcomeBack: [],
};

interface Pools {
  gentle: string[];
  sassy: string[];
}

export const CARE_LINES: Record<SupportedLocale, Record<CareKind, Pools>> = {
  zh: {
    sit1: {
      gentle: ["已经连续坐了 {mins} 分钟啦，起来伸个懒腰吧～", "抬头看看远方，让眼睛也下班 20 秒。", "肩膀转三圈，我陪你一起转（史莱姆版）。"],
      sassy: ["坐了 {mins} 分钟，椅子都要给你发工资了。", "你的颈椎刚刚给我发消息：救命。", "再不起来，屁股要坐出包浆了。"],
    },
    sit2: {
      gentle: ["{mins} 分钟没离开座位了，站起来走两步好不好？", "腰也需要被关心一下哦。", "去窗边看看天空吧，代码不会跑掉的。"],
      sassy: ["{mins} 分钟了，你和椅子是不是已经领证了？", "腰：我真的会谢。", "再坐下去，你就要被腌入味了。"],
    },
    sit3: {
      gentle: ["{mins} 分钟了……起来动一动吧，我会担心的。", "休息五分钟，回来效率翻倍，史莱姆保证。", "今天已经很努力了，给身体放个小假吧。"],
      sassy: ["{mins} 分钟！建议直接把椅子焊在身上。", "考古队已经出发，准备发掘久坐化石。", "你不起来，我就一直吐槽，直到你起来。"],
    },
    water: {
      gentle: ["补水时间到！我 90% 是水，你也要跟上哦。", "喝口水吧，脑子也需要冷却液。", "来，干一杯（白开水版）🥛"],
      sassy: ["多喝热水。对，就是那句，但这次是认真的。", "你的水杯已经开始积灰了。", "咖啡不算水，奶茶更不算。", "保温杯里泡枸杞了吗？没有就先倒杯水。"],
    },
    drank: {
      gentle: ["第 {n} 杯，好棒！史莱姆为你骄傲 💧", "今天第 {n} 杯水，记下来啦～"],
      sassy: ["第 {n} 杯，打卡成功！奖励：继续上班。", "第 {n} 杯！含水量终于有我的零头了。"],
    },
    agentBreak: {
      gentle: ["{agent} 正在努力干活，去喝口水吧，好了我叫你～", "趁 {agent} 在思考，起来伸个懒腰吧。"],
      sassy: ["{agent} 在搬砖，你可以名正言顺地摸鱼了。", "AI 打工，人类喝水，分工明确。快去。", "盯着它想，它也不会更快。去倒杯水。"],
    },
    agentBack: {
      gentle: ["回来啦～{agent} 已经搞定了！", "{agent} 干完了，快来看看～"],
      sassy: ["摸鱼结束！{agent} 都干完了，人呢？", "{agent}：活我干完了，你还在吗？"],
    },
    lateNight: {
      gentle: ["很晚了，早点休息吧，明天的 bug 明天修。", "夜深了，给眼睛和自己留点电量。"],
      sassy: ["这个点还在修仙，修的是掉发大法吗？", "你的头发正在开会，讨论集体离职。", "还在肝？肝说它要请假。"],
    },
    meal: {
      gentle: ["饭点到了！好好吃饭，代码等你回来。", "饿着肚子容易写 bug，先去吃饭吧。"],
      sassy: ["干饭不积极，思想有问题！", "到点了还不吃？胃已经在写投诉信了。", "打包一份杂饭也好，别饿着写 bug。"],
    },
    friday: {
      gentle: ["周五傍晚啦，这周辛苦了，早点收工吧～", "周末快到了，给这周的自己点个赞。"],
      sassy: ["周五晚上还在卷？周末：我不配吗？", "下班！代码周一还在那里，它跑不了。"],
    },
    frenzy: {
      gentle: ["手速好快！记得放松一下手腕哦。", "敲得这么投入，喝口水再继续吧。"],
      sassy: ["你这是在和键盘吵架吗？", "键盘冒烟了，史莱姆闻到了。", "这手速，建议去报名电竞。"],
    },
    welcomeBack: {
      gentle: ["欢迎回来！休息得怎么样？", "回来啦～刚才世界一切正常。"],
      sassy: ["欢迎回来！腰还健在吗？", "终于舍得起来了，史莱姆欣慰。"],
    },
  },
  en: {
    sit1: {
      gentle: ["{mins} minutes straight! Stand up and stretch with me~", "Look at something far away for 20 seconds.", "Roll your shoulders. I would, but I have none."],
      sassy: ["{mins} minutes. Your chair thinks you're furniture now.", "Your spine called. It wants to speak to the manager.", "Achievement unlocked: Fused With Chair."],
    },
    sit2: {
      gentle: ["{mins} minutes without moving. Quick walk? The code will wait.", "Tiny break time. Even servers get maintenance windows.", "Go refill something. Water, tea, your soul."],
      sassy: ["{mins} minutes. The chair should start charging rent.", "git commit -m \"stood up\". Go make it true.", "Humans have legs for a reason. Allegedly."],
    },
    sit3: {
      gentle: ["{mins} minutes... I'm worried. Five minutes away, please?", "You've done great today. Your body would like a word.", "Step away a bit. Fresh eyes find bugs faster."],
      sassy: ["{mins} minutes! Archaeologists will find you here someday.", "I'm a blob of jelly and I move more than you.", "I'll keep complaining until you stand up. I have all day."],
    },
    water: {
      gentle: ["Water break! I'm 90% water. Try to keep up~", "Sip some water. Brains need coolant too.", "Cheers! 🥛 (It's water. Just water.)"],
      sassy: ["Hydrate or diedrate.", "Fun fact: your houseplant gets watered more than you.", "Coffee is not water. Energy drinks are not water."],
    },
    drank: {
      gentle: ["Cup #{n}! Proud of you 💧", "That's {n} today. Look at you, thriving."],
      sassy: ["Cup #{n}. Basically a houseplant now. A thriving one.", "Cup #{n}. Your kidneys just sent a thank-you card."],
    },
    agentBreak: {
      gentle: ["{agent} is thinking hard. Grab some water, I'll call you~", "{agent}'s got this for a bit. Perfect time to stretch."],
      sassy: ["{agent} is doing the heavy lifting. Go lift a water glass.", "Staring won't make it think faster. Touch grass, I'll yell.", "The AI is cooking. Go get a snack."],
    },
    agentBack: {
      gentle: ["Welcome back~ {agent} is done!", "{agent} finished. Come take a look~"],
      sassy: ["Break's over! {agent} finished before you did.", "{agent} is done. Hello? Anyone? 👀"],
    },
    lateNight: {
      gentle: ["It's late. Tomorrow-you will thank tonight-you for sleeping.", "Night owl mode. Remember to rest those eyes."],
      sassy: ["Past midnight. The bugs are nocturnal. You are not.", "Sleep is garbage collection for humans. Run it.", "Your future self called. They sound tired."],
    },
    meal: {
      gentle: ["Mealtime! Code compiles better on a full stomach.", "Go eat something real. The bugs will wait."],
      sassy: ["Your stomach filed a bug report: P0, starving.", "Skipping meals is not a productivity hack.", "Food o'clock. The keyboard is not a snack."],
    },
    friday: {
      gentle: ["Friday evening! Great week. Time to log off~", "The weekend's almost here. You earned it."],
      sassy: ["Friday night. The code will still be broken on Monday.", "Close the laptop. Nobody will notice. I won't tell."],
    },
    frenzy: {
      gentle: ["Fast fingers! Give your wrists a little shake.", "You're on fire! Quick sip before you burn out?"],
      sassy: ["Typing this fast should require a license.", "Easy there. The keyboard has a family.", "Is the keyboard winning, or are you?"],
    },
    welcomeBack: {
      gentle: ["Welcome back! Feeling refreshed?", "You're back~ Nothing crashed while you were gone."],
      sassy: ["Welcome back! Did you touch grass?", "You moved! Gold star. ⭐"],
    },
  },
  ja: {
    sit1: {
      gentle: ["{mins}分も座りっぱなし！ちょっと伸びしよ〜", "遠くを20秒見てみて。目も休憩だよ。"],
      sassy: ["{mins}分経過。椅子と一体化しはじめてるよ。", "首と肩が「助けて」って言ってる。"],
    },
    sit2: {
      gentle: ["{mins}分も動いてないね。少し歩こう？", "窓の外でも見て、深呼吸〜"],
      sassy: ["{mins}分！椅子から家賃を取られそう。", "腰が限界だって。聞こえない？"],
    },
    sit3: {
      gentle: ["{mins}分…さすがに心配。5分だけ休もう？", "今日はもう十分がんばったよ。"],
      sassy: ["{mins}分！そのうち化石として発掘されるよ。", "スライムの方が君より動いてるんだけど。"],
    },
    water: {
      gentle: ["水分補給タイム！スライムは90%水だよ〜", "お水飲も？脳にも冷却水が必要だよ。"],
      sassy: ["コーヒーは水じゃないからね。", "観葉植物の方が君より水をもらってるよ。"],
    },
    drank: {
      gentle: ["{n}杯目！えらい〜💧", "今日{n}杯目、記録したよ。"],
      sassy: ["{n}杯目。少しスライムに近づいたね。", "{n}杯目！腎臓からお礼状が届いたよ。"],
    },
    agentBreak: {
      gentle: ["{agent}ががんばってる間にお茶どう？呼ぶね。", "{agent}が考え中。今のうちにストレッチ〜"],
      sassy: ["見つめても速くならないよ。水を飲んできて。", "AIが働いて人間は休む。完璧な分業だね。"],
    },
    agentBack: {
      gentle: ["おかえり〜{agent}が終わったよ！", "{agent}完了！見に来て〜"],
      sassy: ["休憩終わり！{agent}の方が先に終わったよ。", "{agent}：終わったけど、誰もいない…？"],
    },
    lateNight: {
      gentle: ["もう遅いよ。続きは明日にしよ？", "夜更かしさん、目を休ませてあげてね。"],
      sassy: ["深夜だよ…バグももう寝てるよ。", "睡眠は人間のガベージコレクション。実行して。"],
    },
    meal: {
      gentle: ["ご飯の時間！腹が減っては戦はできぬ。", "ちゃんと食べてね。バグは待ってくれるから。"],
      sassy: ["お腹の音、こっちまで聞こえてるよ。", "ご飯抜きは生産性ハックじゃないよ。"],
    },
    friday: {
      gentle: ["花金だね！今週もおつかれさま〜", "週末はもうすぐ。よくがんばりました！"],
      sassy: ["金曜の夜まで働くの？週末が泣いてるよ。", "パソコン閉じよ。誰も気づかないって。"],
    },
    frenzy: {
      gentle: ["タイピング速いね！手首もほぐしてね。", "集中してるね。ひと口お水どう？"],
      sassy: ["キーボードとケンカしてる？", "キーボードが泣いてるよ。"],
    },
    welcomeBack: {
      gentle: ["おかえり！リフレッシュできた？", "おかえり〜その間、世界は平和だったよ。"],
      sassy: ["おかえり！ちゃんと外の空気吸った？", "動いた！えらい！⭐"],
    },
  },
};

/** Second line under a water nudge. */
export const CARE_WATER_HINT: Record<SupportedLocale, string> = {
  en: "(Tap this bubble after you drink)",
  zh: "（喝完点一下这个气泡）",
  ja: "（飲んだらこの吹き出しをタップ）",
};

const AGENT_NAMES: Record<string, string> = {
  "claude-code": "Claude",
  claude: "Claude",
  codex: "Codex",
  "codex-cli": "Codex",
  gemini: "Gemini",
  "gemini-cli": "Gemini",
  cursor: "Cursor",
  opencode: "OpenCode",
};

/** "Claude", "Codex"... or "AI" for an unknown source. */
export function agentDisplayName(source: string | null | undefined): string {
  return AGENT_NAMES[String(source ?? "").toLowerCase()] ?? "AI";
}

export function fillCare(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
}

/** The lines a style may use for a kind ("off" uses none). */
export function carePool(locale: SupportedLocale, kind: CareKind, style: CareStyle): string[] {
  if (style === "off") return [];
  const pools = CARE_LINES[locale]?.[kind] ?? CARE_LINES.en[kind];
  return style === "gentle" ? pools.gentle : pools.sassy;
}

const MIN = 60_000;

/** Timings, in ms. Exported for the tests. */
export const CARE_TIMING = {
  /** This long without a key or a cursor move counts as a break. */
  breakMs: 5 * MIN,
  /** At most one unprompted nudge this often. */
  gapMs: 8 * MIN,
  /** After the first sitting nudge, another every 30 minutes (sit2, then sit3 for good). */
  sitStepMs: 30 * MIN,
  lateNightEveryMs: 45 * MIN,
  /** The agent has been busy this long, and you have not typed for handsOffMs: suggest a break. */
  agentBusyMs: 90_000,
  handsOffMs: 30_000,
  /** No agent event for this long: it stopped (or crashed) without saying so. */
  agentStaleMs: 60_000,
  /** Only suggest an agent break after you have been at the desk this long. */
  agentSessionMs: 15 * MIN,
  agentCooldownMs: 30 * MIN,
  /** A "done" this soon after an agent break calls you back. */
  agentBackWithinMs: 20 * MIN,
  /** Meal, Friday and late-night nudges wait until you have been at the desk this long. */
  settleMs: 10 * MIN,
  /** A break after a session this long (or after any nudge) earns a welcome back. */
  welcomeAfterMs: 30 * MIN,
  /** The welcome waits a moment after you come back. */
  welcomeDelayMs: 4_000,
  frenzyWindowMs: 8_000,
  frenzyTaps: 70,
  frenzyCooldownMs: 30 * MIN,
  /** How long a water bubble counts a tap as a cup. */
  waterTapMs: 3 * MIN,
};

export interface CareOptions {
  style: CareStyle;
  /** First sitting nudge after this many minutes at the desk. */
  sitMinutes: number;
  /** A water nudge this often. */
  waterMinutes: number;
}

/** What is kept between runs: today's cup count. */
export type CareSaved = {
  cupsDay?: string;
  cups?: number;
};

export interface CareNudge {
  kind: CareKind;
  text: string;
}

export interface CareContext {
  now: number;
  locale: SupportedLocale;
  /** A meeting, an approval prompt or another bubble: nothing unprompted now (it waits). */
  quiet: boolean;
  /** Local clock; defaults to `new Date(now)`. */
  date?: Date;
}

/** Agent states that mean "still working" (PetState names). */
const BUSY_STATES = new Set(["AI_THINKING", "AI_WORKING", "AI_JUGGLING"]);

export function dayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

export class CareCoach {
  private opts: CareOptions;
  private rng: () => number;

  private sessionStart: number | null = null;
  private lastInput = 0;
  private lastKey = 0;
  private sitFired = 0;
  private sessionNudged = false;
  private lastWaterAt = 0;
  private waterTapUntil = 0;
  private lastNudgeAt = Number.NEGATIVE_INFINITY;
  private lateNightAt = Number.NEGATIVE_INFINITY;
  private welcomePending = false;

  private agentBusySince: number | null = null;
  private agentLastEventAt = 0;
  private agentName = "AI";
  private agentBreakAt: number | null = null;
  private lastAgentBreakAt = Number.NEGATIVE_INFINITY;

  private keyTimes: number[] = [];
  private lastFrenzyAt = Number.NEGATIVE_INFINITY;

  private doneToday = new Set<string>();
  private cupsDay = "";
  private cups = 0;
  private lastLine = new Map<string, string>();

  constructor(opts: CareOptions, saved: CareSaved = {}, rng: () => number = Math.random) {
    this.opts = { ...opts };
    this.rng = rng;
    if (typeof saved.cupsDay === "string" && Number.isFinite(saved.cups)) {
      this.cupsDay = saved.cupsDay;
      this.cups = Math.max(0, Math.floor(saved.cups as number));
    }
  }

  setOptions(opts: Partial<CareOptions>): void {
    this.opts = { ...this.opts, ...opts };
  }

  get style(): CareStyle {
    return this.opts.style;
  }

  /** Cups counted today (0 on a new day). */
  cupsToday(date: Date): number {
    return this.cupsDay === dayKey(date) ? this.cups : 0;
  }

  saved(): CareSaved {
    return { cupsDay: this.cupsDay, cups: this.cups };
  }

  /** Minutes at the desk since the last break. */
  activeMinutes(now: number): number {
    if (this.sessionStart === null || now - this.lastInput >= CARE_TIMING.breakMs) return 0;
    return Math.floor((now - this.sessionStart) / MIN);
  }

  /** Normalized 0..1 typing cadence over the last 4s with smooth idle decay after typing stops. */
  typingCadence(now = Date.now()): number {
    if (this.sessionStart === null || this.keyTimes.length === 0) return 0;
    const idleMs = Math.max(0, now - this.lastKey);
    if (idleMs >= 3200) return 0;
    const cutoff = now - 4000;
    let count = 0;
    for (let i = this.keyTimes.length - 1; i >= 0; i -= 1) {
      const t = this.keyTimes[i];
      if (t < cutoff) break;
      if (t <= now) count += 1;
    }
    if (count === 0) return 0;
    const rateNorm = Math.min(1, count / 28);
    const fade = idleMs <= 900 ? 1 : 1 - (idleMs - 900) / 2300;
    return Number((rateNorm * fade).toFixed(3));
  }

  /** A key tap (`key`) or a cursor move. */
  recordInput(now: number, key: boolean): void {
    const T = CARE_TIMING;
    if (this.sessionStart === null || now - this.lastInput >= T.breakMs) {
      // Back from a break (or the first input): a new session. A real break after a long
      // stretch, or after the slime nagged, earns a welcome back.
      if (this.sessionStart !== null && (this.sessionNudged || this.lastInput - this.sessionStart >= T.welcomeAfterMs)) {
        this.welcomePending = true;
      }
      this.sessionStart = now;
      this.sitFired = 0;
      this.sessionNudged = false;
      this.lastWaterAt = now; // a break is a chance to drink; start the water clock again
      this.keyTimes = [];
    }
    this.lastInput = now;
    if (key) {
      this.lastKey = now;
      this.keyTimes.push(now);
      const cutoff = now - T.frenzyWindowMs;
      if (this.keyTimes.length > T.frenzyTaps * 2 || this.keyTimes[0] < cutoff) {
        this.keyTimes = this.keyTimes.filter((t) => t >= cutoff);
      }
    }
  }

  /**
   * An agent event (after the state machine named it). Returns the call-back line when the agent
   * finishes after the slime sent you on a break.
   */
  agentEvent(state: string, source: string | null | undefined, ctx: { now: number; locale: SupportedLocale }): CareNudge | null {
    const { now } = ctx;
    this.agentLastEventAt = now;
    if (source) this.agentName = agentDisplayName(source);
    if (BUSY_STATES.has(state)) {
      if (this.agentBusySince === null) this.agentBusySince = now;
      return null;
    }
    this.agentBusySince = null;
    if (state === "TASK_DONE" && this.agentBreakAt !== null) {
      const recent = now - this.agentBreakAt <= CARE_TIMING.agentBackWithinMs;
      this.agentBreakAt = null;
      if (recent) return this.say("agentBack", ctx.locale, { agent: this.agentName });
    }
    return null;
  }

  /** True while a tap on the bubble counts as a cup of water. */
  waterTapOpen(now: number): boolean {
    return now <= this.waterTapUntil;
  }

  /** You drank: count the cup and say something about it. */
  drink(now: number, locale: SupportedLocale, date: Date = new Date(now)): CareNudge {
    const today = dayKey(date);
    if (this.cupsDay !== today) {
      this.cupsDay = today;
      this.cups = 0;
    }
    this.cups += 1;
    this.lastWaterAt = now;
    this.waterTapUntil = 0;
    const style = this.opts.style === "off" ? "gentle" : this.opts.style;
    const text = this.pick(locale, "drank", style, { n: this.cups });
    return { kind: "drank", text };
  }

  /** Call about once a second. Returns a nudge to show, or null. */
  tick(ctx: CareContext): CareNudge | null {
    const T = CARE_TIMING;
    const { now, locale } = ctx;
    if (this.opts.style === "off" || this.sessionStart === null) return null;
    if (now - this.lastInput >= T.breakMs) return null; // away from the desk
    if (ctx.quiet) return null;

    if (this.welcomePending && now - this.sessionStart >= T.welcomeDelayMs) {
      this.welcomePending = false;
      return this.say("welcomeBack", locale, {});
    }
    if (now - this.lastNudgeAt < T.gapMs) return null;

    const date = ctx.date ?? new Date(now);
    const hour = date.getHours();
    const day = dayKey(date);
    const active = now - this.sessionStart;
    const nudge = (kind: CareKind, values: Record<string, string | number> = {}): CareNudge => {
      this.lastNudgeAt = now;
      this.sessionNudged = true;
      return this.say(kind, locale, values);
    };

    // 1. The agent is busy and you are only watching it: take a break now, it is the best moment.
    if (
      this.agentBusySince !== null &&
      now - this.agentLastEventAt < T.agentStaleMs &&
      now - this.agentBusySince >= T.agentBusyMs &&
      now - this.lastKey >= T.handsOffMs &&
      active >= T.agentSessionMs &&
      now - this.lastAgentBreakAt >= T.agentCooldownMs
    ) {
      this.lastAgentBreakAt = now;
      this.agentBreakAt = now;
      return nudge("agentBreak", { agent: this.agentName });
    }

    // 2. Sitting too long, a little cheekier each time.
    const sitMs = Math.max(5, this.opts.sitMinutes) * MIN;
    if (active >= sitMs + this.sitFired * T.sitStepMs) {
      this.sitFired += 1;
      const kind: CareKind = this.sitFired === 1 ? "sit1" : this.sitFired === 2 ? "sit2" : "sit3";
      return nudge(kind, { mins: Math.floor(active / MIN) });
    }

    // 3. Water.
    const waterMs = Math.max(5, this.opts.waterMinutes) * MIN;
    if (now - this.lastWaterAt >= waterMs) {
      this.lastWaterAt = now;
      this.waterTapUntil = now + T.waterTapMs;
      return nudge("water");
    }

    if (active < T.settleMs) return null;

    // 4. Late at night.
    if ((hour >= 23 || hour < 5) && now - this.lateNightAt >= T.lateNightEveryMs) {
      this.lateNightAt = now;
      return nudge("lateNight");
    }

    // 5. Lunch and dinner, once each a day.
    const meal = hour >= 12 && hour < 14 ? "lunch" : hour >= 18 && hour < 20 ? "dinner" : null;
    if (meal && !this.doneToday.has(`${day}:${meal}`)) {
      this.doneToday.add(`${day}:${meal}`);
      return nudge("meal");
    }

    // 6. Friday evening, once.
    if (date.getDay() === 5 && hour >= 18 && hour < 23 && !this.doneToday.has(`${day}:friday`)) {
      this.doneToday.add(`${day}:friday`);
      return nudge("friday");
    }

    // 7. Typing very fast for a while.
    if (now - this.lastFrenzyAt >= T.frenzyCooldownMs) {
      const recent = this.keyTimes.filter((t) => t >= now - T.frenzyWindowMs).length;
      if (recent >= T.frenzyTaps) {
        this.lastFrenzyAt = now;
        return nudge("frenzy");
      }
    }
    return null;
  }

  /** A random line of a kind in the current style (for the Slime Lab demo). */
  sample(kind: CareKind, locale: SupportedLocale, values: Record<string, string | number> = {}): string {
    const style = this.opts.style === "off" ? "gentle" : this.opts.style;
    return this.pick(locale, kind, style, values);
  }

  private say(kind: CareKind, locale: SupportedLocale, values: Record<string, string | number>): CareNudge {
    return { kind, text: this.pick(locale, kind, this.opts.style, values) };
  }

  private pick(locale: SupportedLocale, kind: CareKind, style: CareStyle, values: Record<string, string | number>): string {
    const pool = carePool(locale, kind, style);
    if (pool.length === 0) return "";
    const key = `${locale}:${kind}:${style}`;
    const last = this.lastLine.get(key);
    const options = pool.length > 1 ? pool.filter((l) => l !== last) : pool;
    const line = options[Math.min(options.length - 1, Math.floor(this.rng() * options.length))];
    this.lastLine.set(key, line);
    return fillCare(line, { agent: "AI", ...values });
  }
}
