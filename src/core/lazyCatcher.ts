import type { SupportedLocale } from "./i18n.ts";

/**
 * Lazy catcher, desktop side. The Stop hook (hooks/lazy-check.mjs) posts
 *   { state: "LAZY_SUSPECT", label: "lazy:claimed_untested,placeholder|blocked" }
 * when an agent's "done" does not match what it did. This turns that label into a short bubble
 * in the user's language and keeps a weekly count for the Slime Card.
 */

export const LAZY_CODES = [
  "claimed_untested",
  "edited_after_test",
  "test_tampering",
  "placeholder",
  "unfinished_todos",
] as const;
export type LazyCode = (typeof LAZY_CODES)[number];

export interface LazyLabel {
  codes: LazyCode[];
  /** The hook sent the agent back to finish (block mode). */
  blocked: boolean;
}

const isCode = (c: string): c is LazyCode => (LAZY_CODES as readonly string[]).includes(c);

/** "lazy:a,b|blocked" → { codes: [a, b], blocked: true }. Null for any other label. */
export function parseLazyLabel(label?: string | null): LazyLabel | null {
  const m = /^lazy:([^|]*)(\|blocked)?$/.exec(String(label ?? "").trim());
  if (!m) return null;
  const codes = [...new Set(m[1].split(",").map((c) => c.trim()).filter(isCode))];
  return { codes, blocked: Boolean(m[2]) };
}

interface LazyStrings {
  codes: Record<LazyCode, string>;
  unknown: string;
  more: (n: number) => string;
  sentBack: string;
}

const STRINGS: Record<SupportedLocale, LazyStrings> = {
  en: {
    codes: {
      claimed_untested: "Says the tests pass, but ran none",
      edited_after_test: "Changed code after testing, never retested",
      test_tampering: "Weakened the tests (skip / || true)",
      placeholder: "Left TODO / \"...existing code\" in new code",
      unfinished_todos: "Stopped with its to-do list unfinished",
    },
    unknown: "Something about that \"done\" doesn't add up",
    more: (n) => ` (+${n} more)`,
    sentBack: "Sent back: ",
  },
  zh: {
    codes: {
      claimed_untested: "说测试通过了，但一条测试都没跑",
      edited_after_test: "测完又改了代码，没再测就交差",
      test_tampering: "动了测试：跳过用例 / 删断言 / || true",
      placeholder: "新代码里留了 TODO 或“其余代码不变”",
      unfinished_todos: "自己列的清单还没做完就交差",
    },
    unknown: "这个“做完了”有点不对劲",
    more: (n) => `（还有 ${n} 条）`,
    sentBack: "已打回：",
  },
  ja: {
    codes: {
      claimed_untested: "テストが通ったと言うが、1つも実行していない",
      edited_after_test: "テスト後にコードを変更し、再テストなし",
      test_tampering: "テストを弱めた（skip / || true など）",
      placeholder: "新しいコードに TODO や「既存コード省略」",
      unfinished_todos: "自分の ToDo が残ったまま完了宣言",
    },
    unknown: "その「完了」、何かが合わない",
    more: (n) => `（他 ${n} 件）`,
    sentBack: "差し戻し：",
  },
};

/** The bubble for a lazy label: the first finding, how many more, and whether it was sent back. */
export function lazyBubbleText(lazy: LazyLabel, locale: SupportedLocale): string {
  const s = STRINGS[locale] ?? STRINGS.en;
  const first = lazy.codes.length ? s.codes[lazy.codes[0]] : s.unknown;
  const more = lazy.codes.length > 1 ? s.more(lazy.codes.length - 1) : "";
  return `${lazy.blocked ? s.sentBack : ""}${first}${more} 🤨`;
}

/** ISO-8601 week, e.g. "2026-W49" (weeks start on Monday, week 1 holds the first Thursday). */
export function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export interface LazyStatsSnapshot {
  weekKey: string;
  caught: number;
  sentBack: number;
  byCode: Partial<Record<LazyCode, number>>;
}

/** This week's catches. A new week starts the count again. */
export class LazyStats {
  private snap: LazyStatsSnapshot;

  constructor(saved: Partial<LazyStatsSnapshot> = {}, now = new Date()) {
    const weekKey = isoWeekKey(now);
    const valid = saved.weekKey === weekKey;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
    const byCode: Partial<Record<LazyCode, number>> = {};
    if (valid && saved.byCode && typeof saved.byCode === "object") {
      for (const c of LAZY_CODES) if (num(saved.byCode[c])) byCode[c] = num(saved.byCode[c]);
    }
    this.snap = {
      weekKey,
      caught: valid ? num(saved.caught) : 0,
      sentBack: valid ? num(saved.sentBack) : 0,
      byCode,
    };
  }

  public record(lazy: LazyLabel, now = new Date()): LazyStatsSnapshot {
    this.rollover(now);
    this.snap.caught += 1;
    if (lazy.blocked) this.snap.sentBack += 1;
    for (const c of lazy.codes) this.snap.byCode[c] = (this.snap.byCode[c] ?? 0) + 1;
    return this.getSnapshot(now);
  }

  public getSnapshot(now = new Date()): LazyStatsSnapshot {
    this.rollover(now);
    return { ...this.snap, byCode: { ...this.snap.byCode } };
  }

  private rollover(now: Date): void {
    const key = isoWeekKey(now);
    if (key !== this.snap.weekKey) this.snap = { weekKey: key, caught: 0, sentBack: 0, byCode: {} };
  }
}
