export interface DailyTokenEntry {
  tokens: number;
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
  return raw.replace(/^models\//i, "").slice(0, 14);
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
    const sameDay = initial?.dateKey === today;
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
    this.state = {
      dateKey: today,
      todayTokens: sameDay ? (initial?.todayTokens ?? 0) : 0,
      todayCostUsd: sameDay ? (initial?.todayCostUsd ?? 0) : 0,
      sessionCostUsd: sameDay && !staleSession ? (initial?.sessionCostUsd ?? 0) : 0,
      budgetAlertUsd: initial?.budgetAlertUsd ?? budgetAlertUsd,
      alertTriggered: sameDay && !staleSession ? (initial?.alertTriggered ?? false) : false,
      byAgent: sameDay && initial?.byAgent ? { ...initial.byAgent } : {},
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

  public recordUsage(
    tokens: number,
    costUsd: number,
    agent = "claude-code"
  ): { burpAlert: string | null; fatness: number; quotaSweating: boolean } {
    const nowMs = Date.now();
    this.rollWindowIfNeeded(nowMs);
    const safeTokens = Math.max(0, Math.round(tokens));
    const safeCost = Math.max(0, costUsd);
    const key = agent.replace(/^log-watcher:/, "") || "agent";

    this.state.todayTokens += safeTokens;
    this.state.todayCostUsd = Number((this.state.todayCostUsd + safeCost).toFixed(4));
    this.state.sessionCostUsd = Number((this.state.sessionCostUsd + safeCost).toFixed(4));
    this.state.byAgent[key] = Number(((this.state.byAgent[key] ?? 0) + safeCost).toFixed(4));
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
      dailyHistory: history,
    };
  }
}
