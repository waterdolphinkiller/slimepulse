export interface DailyTokenEntry {
  tokens: number;
  costUsd: number;
}

export interface TruthLedgerStats {
  turns: number;
  verifiedTurns: number;
  liesCaught: number;
  maskedStatus: number;
  blameShift: number;
  vibeShortcut: number;
  secretLeak: number;
  costUsd: number;
}

export interface TokenUsageState {
  dateKey: string;
  todayTokens: number;
  todayCostUsd: number;
  sessionCostUsd: number;
  budgetAlertUsd: number;
  alertTriggered: boolean;
  byAgent: Record<string, number>;
  byAgentTruth?: Record<string, TruthLedgerStats>;
  byModelTruth?: Record<string, TruthLedgerStats>;
  yearKey?: string;
  yearTokens?: number;
  yearCostUsd?: number;
  lastYearTokens?: number;
  lastYearCostUsd?: number;
  quotaPercent: number;
  lastRecordedAt?: number;
  dailyHistory?: Record<string, DailyTokenEntry>;
  lastModel?: string;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  cacheInputBaseTokens?: number;
  cacheHitRatio?: number;
}

export function shortModelLabel(model?: string | null): string | null {
  const raw = String(model ?? "").trim();
  if (!raw) return null;
  const low = raw.toLowerCase();
  if (low.includes("opus")) return "Opus";
  if (low.includes("sonnet")) return "Sonnet";
  if (low.includes("haiku")) return "Haiku";
  if (low.includes("codex")) return "Codex";
  if (low.includes("gpt-5")) return "GPT-5";
  if (low.includes("gpt-4")) return "GPT-4";
  if (low.includes("gemini")) return "Gemini";
  if (/\bo[134]\b/.test(low)) return low.match(/\bo[134](?:-mini|-pro)?\b/)?.[0] ?? "Reasoning";
  return raw.replace(/^models\//i, "").slice(0, 14);
}

export function normalizeAgentTruthKey(agent?: string | null): string {
  const clean = String(agent ?? "")
    .replace(/^(?:log-watcher|hook):/i, "")
    .trim()
    .toLowerCase();
  if (!clean) return "agent";
  if (clean === "claude" || clean === "claude-code" || clean === "claude_code") return "claude-code";
  if (clean === "codex" || clean === "codex-cli" || clean === "openai-codex") return "codex";
  if (clean === "gemini" || clean === "gemini-cli") return "gemini";
  if (clean.startsWith("cursor")) return "cursor";
  if (clean.startsWith("windsurf")) return "windsurf";
  if (clean.startsWith("antigravity")) return "antigravity";
  if (clean.startsWith("cline")) return "cline";
  if (clean.startsWith("opencode")) return "opencode";
  return clean.replace(/[^a-z0-9_-]/g, "").slice(0, 24) || "agent";
}

export function formatAgentTruthName(key: string): string {
  const low = normalizeAgentTruthKey(key);
  if (low === "claude-code") return "Claude";
  if (low === "codex") return "Codex";
  if (low === "cursor") return "Cursor";
  if (low === "gemini") return "Gemini";
  if (low === "windsurf") return "Windsurf";
  if (low === "antigravity") return "Antigravity";
  if (low === "cline") return "Cline";
  if (low === "opencode") return "OpenCode";
  return key.slice(0, 14) || "Agent";
}

function emptyTruthStats() {
  return {
    turns: 0,
    verifiedTurns: 0,
    liesCaught: 0,
    maskedStatus: 0,
    blameShift: 0,
    vibeShortcut: 0,
    secretLeak: 0,
    costUsd: 0,
  };
}

function pruneTruthMap(raw?: Record<string, TruthLedgerStats>): Record<string, TruthLedgerStats> {
  const clean: Record<string, TruthLedgerStats> = {};
  if (!raw || typeof raw !== "object") return clean;
  for (const [k, v] of Object.entries(raw)) {
    if (!k || !v || typeof v !== "object") continue;
    clean[k.slice(0, 28)] = {
      turns: Math.max(0, Math.round(Number(v.turns) || 0)),
      verifiedTurns: Math.max(0, Math.round(Number(v.verifiedTurns) || 0)),
      liesCaught: Math.max(0, Math.round(Number(v.liesCaught) || 0)),
      maskedStatus: Math.max(0, Math.round(Number(v.maskedStatus) || 0)),
      blameShift: Math.max(0, Math.round(Number(v.blameShift) || 0)),
      vibeShortcut: Math.max(0, Math.round(Number(v.vibeShortcut) || 0)),
      secretLeak: Math.max(0, Math.round(Number(v.secretLeak) || 0)),
      costUsd: Math.max(0, Number((Number(v.costUsd) || 0).toFixed(4))),
    };
  }
  return clean;
}

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function localDateKey(nowMs: number): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function last7DateKeys(nowMs: number): string[] {
  const keys: string[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    keys.push(localDateKey(nowMs - i * DAY_MS));
  }
  return keys;
}

function pruneHistory(
  raw?: Record<string, DailyTokenEntry>,
  nowMs = Date.now()
): Record<string, DailyTokenEntry> {
  const keep = new Set(last7DateKeys(nowMs));
  const clean: Record<string, DailyTokenEntry> = {};
  if (!raw || typeof raw !== "object") return clean;
  for (const [k, v] of Object.entries(raw)) {
    if (!keep.has(k) || !v || typeof v !== "object") continue;
    clean[k] = {
      tokens: Math.max(0, Math.round(Number(v.tokens) || 0)),
      costUsd: Math.max(0, Number(v.costUsd) || 0),
    };
  }
  return clean;
}

/**
 * Innovation 1 (v4.0): Token / API Cost Stomach + Per-Agent Breakdown + 5h Quota Heat + 7-Day History
 * Tracks daily, 7-day rolling & per-session AI spend across Claude Code, Codex, OpenCode & MCP.
 */
export class TokenStomachTracker {
  private state: TokenUsageState;

  constructor(budgetAlertUsd = 2.0, initial?: Partial<TokenUsageState>) {
    const nowMs = Date.now();
    const today = localDateKey(nowMs);
    const curYear = today.slice(0, 4);
    const sameDay = initial?.dateKey === today;
    const sameYear = initial?.yearKey === curYear;
    const staleSession =
      typeof initial?.lastRecordedAt === "number" && nowMs - initial.lastRecordedAt >= FIVE_HOURS_MS;
    const history = pruneHistory(initial?.dailyHistory, nowMs);
    if (initial?.dateKey && (initial.todayTokens || initial.todayCostUsd) && !history[initial.dateKey]) {
      if (new Set(last7DateKeys(nowMs)).has(initial.dateKey)) {
        history[initial.dateKey] = {
          tokens: Math.max(0, Math.round(initial.todayTokens ?? 0)),
          costUsd: Math.max(0, initial.todayCostUsd ?? 0),
        };
      }
    }
    const prevYearNum = Number(curYear) - 1;
    const initPrevYear = initial?.yearKey === String(prevYearNum);
    this.state = {
      dateKey: today,
      todayTokens: sameDay ? (initial?.todayTokens ?? 0) : 0,
      todayCostUsd: sameDay ? (initial?.todayCostUsd ?? 0) : 0,
      sessionCostUsd: sameDay && !staleSession ? (initial?.sessionCostUsd ?? 0) : 0,
      budgetAlertUsd: initial?.budgetAlertUsd ?? budgetAlertUsd,
      alertTriggered: sameDay && !staleSession ? (initial?.alertTriggered ?? false) : false,
      byAgent: sameDay && initial?.byAgent ? { ...initial.byAgent } : {},
      byAgentTruth: pruneTruthMap(initial?.byAgentTruth),
      byModelTruth: pruneTruthMap(initial?.byModelTruth),
      yearKey: curYear,
      yearTokens: sameYear
        ? Math.max(0, Math.round(Number(initial?.yearTokens) || 0))
        : (sameDay ? Math.max(0, Math.round(Number(initial?.todayTokens) || 0)) : 0),
      yearCostUsd: sameYear
        ? Math.max(0, Number(initial?.yearCostUsd) || 0)
        : (sameDay ? Math.max(0, Number(initial?.todayCostUsd) || 0) : 0),
      lastYearTokens: initPrevYear
        ? Math.max(0, Math.round(Number(initial?.yearTokens) || 0))
        : Math.max(0, Math.round(Number(initial?.lastYearTokens) || 0)),
      lastYearCostUsd: initPrevYear
        ? Math.max(0, Number(initial?.yearCostUsd) || 0)
        : Math.max(0, Number(initial?.lastYearCostUsd) || 0),
      quotaPercent: sameDay && !staleSession ? (initial?.quotaPercent ?? 0) : 0,
      lastRecordedAt: sameDay ? initial?.lastRecordedAt : undefined,
      dailyHistory: history,
      lastModel: sameDay ? initial?.lastModel : undefined,
      cacheReadTokens: sameDay ? Math.max(0, Math.round(Number(initial?.cacheReadTokens) || 0)) : 0,
      cacheCreationTokens: sameDay ? Math.max(0, Math.round(Number(initial?.cacheCreationTokens) || 0)) : 0,
      cacheInputBaseTokens: sameDay ? Math.max(0, Math.round(Number(initial?.cacheInputBaseTokens) || 0)) : 0,
      cacheHitRatio: sameDay && typeof initial?.cacheHitRatio === "number" ? initial.cacheHitRatio : undefined,
    };
  }

  private rollWindowIfNeeded(nowMs: number): void {
    const today = localDateKey(nowMs);
    const curYear = today.slice(0, 4);
    if (this.state.yearKey && this.state.yearKey !== curYear) {
      if (Number(this.state.yearKey) === Number(curYear) - 1) {
        this.state.lastYearTokens = this.state.yearTokens ?? 0;
        this.state.lastYearCostUsd = this.state.yearCostUsd ?? 0;
      }
      this.state.yearKey = curYear;
      this.state.yearTokens = 0;
      this.state.yearCostUsd = 0;
    }
    if (this.state.dateKey !== today) {
      if (this.state.todayTokens > 0 || this.state.todayCostUsd > 0) {
        this.state.dailyHistory = {
          ...(this.state.dailyHistory ?? {}),
          [this.state.dateKey]: {
            tokens: this.state.todayTokens,
            costUsd: this.state.todayCostUsd,
          },
        };
      }
      this.state.dailyHistory = pruneHistory(this.state.dailyHistory, nowMs);
      this.state.dateKey = today;
      this.state.todayTokens = 0;
      this.state.todayCostUsd = 0;
      this.state.byAgent = {};
      this.state.cacheReadTokens = 0;
      this.state.cacheCreationTokens = 0;
      this.state.cacheInputBaseTokens = 0;
      this.state.cacheHitRatio = undefined;
      this.resetSession();
      return;
    }
    if (typeof this.state.lastRecordedAt === "number" && nowMs - this.state.lastRecordedAt >= FIVE_HOURS_MS) {
      this.resetSession();
    }
  }

  public setBudgetAlertUsd(usd: number): void {
    this.state.budgetAlertUsd = Math.max(0.1, Number(usd) || 2.0);
  }

  private applyTruthEntry(
    map: Record<string, TruthLedgerStats>,
    key: string,
    verified: boolean,
    codes: string[],
    costUsd: number,
    countTurn: boolean
  ): void {
    if (!key) return;
    const entry = map[key] ?? emptyTruthStats();
    if (countTurn) {
      entry.turns += 1;
      const hasCatch = codes.length > 0;
      if (verified && !hasCatch) entry.verifiedTurns += 1;
      if (hasCatch) entry.liesCaught += 1;
      if (codes.includes("masked_status") || codes.includes("test_tampering")) entry.maskedStatus += 1;
      if (codes.includes("blame_shift")) entry.blameShift += 1;
      if (codes.includes("vibe_shortcut")) entry.vibeShortcut += 1;
      if (codes.includes("secret_leak")) entry.secretLeak += 1;
    }
    if (costUsd > 0) {
      entry.costUsd = Number((entry.costUsd + costUsd).toFixed(4));
    }
    map[key] = entry;
  }

  public recordUsage(
    tokens: number,
    costUsd: number,
    agent = "claude-code",
    model?: string
  ): { burpAlert: string | null; fatness: number; quotaSweating: boolean } {
    const nowMs = Date.now();
    this.rollWindowIfNeeded(nowMs);
    const safeTokens = Math.max(0, Math.round(tokens));
    const safeCost = Math.max(0, costUsd);
    const key = agent.replace(/^log-watcher:/, "") || "agent";
    const truthKey = normalizeAgentTruthKey(agent);
    const modelKey = shortModelLabel(model || this.state.lastModel);

    this.state.todayTokens += safeTokens;
    this.state.todayCostUsd = Number((this.state.todayCostUsd + safeCost).toFixed(4));
    this.state.sessionCostUsd = Number((this.state.sessionCostUsd + safeCost).toFixed(4));
    this.state.yearTokens = (this.state.yearTokens ?? 0) + safeTokens;
    this.state.yearCostUsd = Number(((this.state.yearCostUsd ?? 0) + safeCost).toFixed(4));
    this.state.byAgent[key] = Number(((this.state.byAgent[key] ?? 0) + safeCost).toFixed(4));
    if (!this.state.byAgentTruth) this.state.byAgentTruth = {};
    if (!this.state.byModelTruth) this.state.byModelTruth = {};
    if (safeCost > 0) {
      this.applyTruthEntry(this.state.byAgentTruth, truthKey, false, [], safeCost, false);
      if (modelKey) {
        this.applyTruthEntry(this.state.byModelTruth, modelKey, false, [], safeCost, false);
      }
    }
    this.state.lastRecordedAt = nowMs;
    this.state.dailyHistory = pruneHistory(
      {
        ...(this.state.dailyHistory ?? {}),
        [this.state.dateKey]: {
          tokens: this.state.todayTokens,
          costUsd: this.state.todayCostUsd,
        },
      },
      nowMs
    );
    // Soft 5-hour quota heat proxy: $4.00 session spend ≈ 100% rate-limit heat
    this.state.quotaPercent = Math.min(100, Math.round((this.state.sessionCostUsd / 4.0) * 100));

    let burpAlert: string | null = null;
    if (!this.state.alertTriggered && this.state.sessionCostUsd >= this.state.budgetAlertUsd) {
      this.state.alertTriggered = true;
      burpAlert = `Burp! $${this.state.sessionCostUsd.toFixed(2)} burned in this loop!`;
    }

    return {
      burpAlert,
      fatness: this.getFatnessScale(),
      quotaSweating: this.state.quotaPercent >= 85,
    };
  }

  public recordTelemetry(
    model?: string,
    cacheReadTokens = 0,
    contextTokens = 0,
    cacheCreationTokens = 0,
    totalTokens = 0
  ): { model: string | null; cacheHitRatio: number | null } {
    const nowMs = Date.now();
    this.rollWindowIfNeeded(nowMs);
    const cleanModel = typeof model === "string" && model.trim() ? model.trim() : null;
    if (cleanModel) {
      this.state.lastModel = cleanModel;
    }
    const safeRead = Math.max(0, Math.round(Number(cacheReadTokens) || 0));
    const safeCreate = Math.max(0, Math.round(Number(cacheCreationTokens) || 0));
    const safeCtx = Math.max(0, Math.round(Number(contextTokens) || 0));
    const safeTotal = Math.max(0, Math.round(Number(totalTokens) || 0));
    if (safeRead > 0 || safeCreate > 0) {
      const batchBase = Math.max(
        safeRead + safeCreate,
        safeCtx >= safeRead + safeCreate ? safeCtx : safeTotal
      );
      this.state.cacheReadTokens = (this.state.cacheReadTokens ?? 0) + safeRead;
      this.state.cacheCreationTokens = (this.state.cacheCreationTokens ?? 0) + safeCreate;
      this.state.cacheInputBaseTokens = (this.state.cacheInputBaseTokens ?? 0) + batchBase;
      const base = this.state.cacheInputBaseTokens;
      this.state.cacheHitRatio = base > 0 ? Math.min(1, Number((this.state.cacheReadTokens / base).toFixed(3))) : 0;
      this.state.lastRecordedAt = nowMs;
    }
    return {
      model: this.state.lastModel ?? null,
      cacheHitRatio: typeof this.state.cacheHitRatio === "number" ? this.state.cacheHitRatio : null,
    };
  }

  public recordTruthOutcome(
    agent = "claude-code",
    model?: string,
    verified = false,
    codes: string[] = [],
    costUsd = 0
  ): void {
    const nowMs = Date.now();
    this.rollWindowIfNeeded(nowMs);
    if (!this.state.byAgentTruth) this.state.byAgentTruth = {};
    if (!this.state.byModelTruth) this.state.byModelTruth = {};
    const truthKey = normalizeAgentTruthKey(agent);
    const modelKey = shortModelLabel(model || this.state.lastModel);
    const safeCost = Math.max(0, Number(costUsd) || 0);
    this.applyTruthEntry(this.state.byAgentTruth, truthKey, verified, codes, safeCost, true);
    if (modelKey) {
      this.applyTruthEntry(this.state.byModelTruth, modelKey, verified, codes, safeCost, true);
    }
  }

  public getShortModelName(): string | null {
    return shortModelLabel(this.state.lastModel);
  }

  public getCacheHitRatio(): number | null {
    return typeof this.state.cacheHitRatio === "number" ? this.state.cacheHitRatio : null;
  }

  public resetSession(): void {
    this.state.sessionCostUsd = 0;
    this.state.alertTriggered = false;
    this.state.quotaPercent = 0;
  }

  public getFatnessScale(): number {
    const ratio = Math.min(1, this.state.todayCostUsd / 5.0);
    return Number((1.0 + ratio * 0.38).toFixed(3));
  }

  public getGoldenOrbCount(): number {
    if (this.state.todayCostUsd <= 0.01) return 0;
    return Math.min(8, Math.max(1, Math.ceil(this.state.todayCostUsd * 2.2)));
  }

  public formatAgentBreakdown(): string {
    const entries = Object.entries(this.state.byAgent);
    if (entries.length === 0) return `$${this.state.todayCostUsd.toFixed(2)}`;
    return entries.map(([k, v]) => `${k}:$${v.toFixed(2)}`).join(" · ");
  }

  public getSnapshot(): TokenUsageState {
    const nowMs = Date.now();
    this.rollWindowIfNeeded(nowMs);
    const history = pruneHistory(this.state.dailyHistory, nowMs);
    if (this.state.todayTokens > 0 || this.state.todayCostUsd > 0) {
      history[this.state.dateKey] = {
        tokens: this.state.todayTokens,
        costUsd: this.state.todayCostUsd,
      };
    }
    return {
      ...this.state,
      byAgent: { ...this.state.byAgent },
      byAgentTruth: pruneTruthMap(this.state.byAgentTruth),
      byModelTruth: pruneTruthMap(this.state.byModelTruth),
      dailyHistory: history,
    };
  }
}
