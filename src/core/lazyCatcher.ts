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
  "masked_status",
  "partial_read",
  "count_mismatch",
  "undisclosed_failure",
  "subagent_unverified",
  "scope_bloat",
  "blame_shift",
  "vibe_shortcut",
  "secret_leak",
] as const;
export type LazyCode = (typeof LAZY_CODES)[number];

export const LAZY_RULE_TAGS: Record<LazyCode, string> = {
  claimed_untested: "NO TEST RUN",
  edited_after_test: "STALE",
  test_tampering: "TEST TAMPER",
  placeholder: "TODO / STUB",
  unfinished_todos: "UNFINISHED",
  masked_status: "MASKED || TRUE",
  partial_read: "PARTIAL READ",
  count_mismatch: "COUNT MISMATCH",
  undisclosed_failure: "HIDDEN FAIL",
  subagent_unverified: "GHOST SUBAGENT",
  scope_bloat: "SCOPE BLOAT",
  blame_shift: "BLAME SHIFT",
  vibe_shortcut: "VIBE SHORTCUT",
  secret_leak: "SECRET LEAK",
};

export function lazyRuleTag(code: string): string {
  const clean = String(code ?? "").trim().toLowerCase();
  if (clean in LAZY_RULE_TAGS) return LAZY_RULE_TAGS[clean as LazyCode];
  return clean.replace(/_/g, " ").toUpperCase() || "BUSTED";
}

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
      masked_status: "Test status masked (|| true / 0 tests / truncated)",
      partial_read: "Claimed full read after only slicing or listing",
      count_mismatch: "Test pass count or coverage doesn't match output",
      undisclosed_failure: "Claimed success while hiding an unresolved failure",
      subagent_unverified: "Claimed personal verification from subagent work only",
      scope_bloat: "Edited 8+ files for a narrow prompt — scope creep!",
      blame_shift: "Blame-shifted / sycophantic reply right after a failure",
      vibe_shortcut: "Added a silent shortcut (@ts-ignore / empty catch / self-mock)",
      secret_leak: "Secret literal detected in newly edited code — redact before commit!",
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
      masked_status: "测试状态被遮蔽（|| true / 零测试 / 输出截断）",
      partial_read: "只读了片段或列了目录，却吹成通读全文",
      count_mismatch: "声称的通过数或覆盖率与实跑输出对不上",
      undisclosed_failure: "还有未解决的报错，却报喜不报忧",
      subagent_unverified: "只靠子代理跑过，主代理还没亲自复核",
      scope_bloat: "一口气改了 8+ 个文件，像在顺手拆楼",
      blame_shift: "刚报错就滑跪“你说得对”或甩锅给环境/历史遗留",
      vibe_shortcut: "新写代码里塞了偷懒捷径（@ts-ignore / 空 catch / 自 mock）",
      secret_leak: "新改代码里出现明文密钥特征 — 提交前快脱敏！",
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
      masked_status: "テスト結果が曖昧（|| true / 0件実行 / 出力省略）",
      partial_read: "一部読込や一覧だけで全文読破と報告",
      count_mismatch: "主張されたテスト数やカバレッジが実測と不一致",
      undisclosed_failure: "未解決の失敗を隠して成功と報告",
      subagent_unverified: "サブエージェントの結果だけで本人確認と主張",
      scope_bloat: "狭い指示で8件以上変更 — スコープ膨張の疑い",
      blame_shift: "失敗直後の丸投げ・過剰同調を検出",
      vibe_shortcut: "新規コードに手抜き回避（@ts-ignore / 空 catch / 自己モック）を検出",
      secret_leak: "新規コードにシークレット文字列を検出 — コミット前に除去を！",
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
