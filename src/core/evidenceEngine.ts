import type { SupportedLocale } from "./i18n.ts";
import type { AgentEventPayload, EvidenceConclusion } from "./types.ts";

export type PearlKind = "fresh" | "stale" | "subagent" | "ambiguous" | "failed";

export interface EvidencePearl {
  id: number;
  kind: PearlKind;
  label: string;
  sessionId: string;
  updatedAt: number;
}

export interface SessionEvidenceState {
  sessionId: string;
  projectName: string;
  conclusion: EvidenceConclusion;
  mutationEpoch: number;
  lastTestEpoch: number;
  hasEdit: boolean;
  hasTest: boolean;
  staleAfterEdit: boolean;
  unresolvedFailures: number;
  maskedStatus: boolean;
  partialRead: boolean;
  subagentUnverified: boolean;
  vibeShortcut: boolean;
  secretLeak: boolean;
  passedCount: number | null;
  coveragePercent: number | null;
  lastOutcome: string;
  updatedAt: number;
}

export interface CollisionAlert {
  projectA: string;
  projectB: string;
  targetHmac: string;
  detectedAt: number;
}

export interface EvidenceSnapshot {
  conclusion: EvidenceConclusion;
  mutationEpoch: number;
  staleAfterEdit: boolean;
  unresolvedFailures: number;
  maskedStatus: boolean;
  partialRead: boolean;
  subagentUnverified: boolean;
  vibeShortcut: boolean;
  secretLeak: boolean;
  passedCount: number | null;
  coveragePercent: number | null;
  memoryCrystal: boolean;
  pearls: EvidencePearl[];
  activeSessions: number;
  collision: CollisionAlert | null;
}

const CONCLUSION_RANK: Record<EvidenceConclusion, number> = {
  red: 4,
  gray: 3,
  amber: 2,
  green: 1,
};

function normalizeConclusion(raw?: string): EvidenceConclusion | null {
  if (raw === "red" || raw === "gray" || raw === "amber" || raw === "green") return raw;
  return null;
}

/**
 * Frontend Truth & Evidence Digestion Engine:
 * Turns raw agent events, hooks, and MCP evidence receipts into SlimePulse's
 * 4-color core nucleus (Red > Gray > Amber > Green), belly digestion pearls,
 * anti-degradation compact checkpoints, and one-click lie-challenge prompts.
 */
export class EvidenceEngine {
  private sessions = new Map<string, SessionEvidenceState>();
  private pearls: EvidencePearl[] = [];
  private recentTargets = new Map<string, Map<string, { project: string; at: number }>>();
  private activeCollision: CollisionAlert | null = null;
  private nextPearlId = 1;
  private memoryCrystal = false;
  private readonly sessionTtlMs = 20 * 60 * 1000;
  private readonly collisionWindowMs = 2 * 60 * 1000;

  public recordEvent(payload: AgentEventPayload, now = Date.now()): EvidenceSnapshot {
    this.prune(now);
    const sid = payload.sessionId || payload.projectName || "default";
    const ev = payload.evidence;
    const upperState = String(payload.state || "").toUpperCase();
    const tool = String(payload.toolName || "").toLowerCase();

    let s = this.sessions.get(sid);
    if (!s) {
      s = {
        sessionId: sid,
        projectName: payload.projectName || sid,
        conclusion: "gray",
        mutationEpoch: 0,
        lastTestEpoch: -1,
        hasEdit: false,
        hasTest: false,
        staleAfterEdit: false,
        unresolvedFailures: 0,
        maskedStatus: false,
        partialRead: false,
        subagentUnverified: false,
        vibeShortcut: false,
        secretLeak: false,
        passedCount: null,
        coveragePercent: null,
        lastOutcome: "OBSERVED",
        updatedAt: now,
      };
      this.sessions.set(sid, s);
    }
    s.updatedAt = now;
    if (payload.projectName) s.projectName = payload.projectName;

    if (ev) {
      if (typeof ev.mutationEpoch === "number") s.mutationEpoch = Math.max(s.mutationEpoch, ev.mutationEpoch);
      if (typeof ev.unresolvedFailures === "number") s.unresolvedFailures = Math.max(0, ev.unresolvedFailures);
      if (typeof ev.staleAfterEdit === "boolean") s.staleAfterEdit = ev.staleAfterEdit;
      if (typeof ev.maskedStatus === "boolean") s.maskedStatus = ev.maskedStatus;
      if (typeof ev.partialRead === "boolean") s.partialRead = ev.partialRead;
      if (typeof ev.subagentUnverified === "boolean") s.subagentUnverified = ev.subagentUnverified;
      const issueCodes = new Set<string>(ev.issues ?? []);
      if (Array.isArray(ev.findings)) {
        for (const f of ev.findings) if (f?.code) issueCodes.add(f.code);
      }
      const hadVibe = s.vibeShortcut;
      const hadSecret = s.secretLeak;
      if (ev.vibeShortcut === false) s.vibeShortcut = false;
      else if (ev.vibeShortcut === true || ev.debtFlags?.vibeShortcut || (ev.vibeShortcutCount ?? 0) > 0 || issueCodes.has("vibe_shortcut")) {
        s.vibeShortcut = true;
      }
      if (ev.secretLeak === false) s.secretLeak = false;
      else if (ev.secretLeak === true || ev.debtFlags?.secretLeak || (ev.secretLeakCount ?? 0) > 0 || issueCodes.has("secret_leak")) {
        s.secretLeak = true;
      }
      if (typeof ev.passedCount === "number") s.passedCount = ev.passedCount;
      if (typeof ev.coveragePercent === "number") s.coveragePercent = ev.coveragePercent;

      const out = String(ev.outcome || "");
      if (out) s.lastOutcome = out;

      if (out === "MUTATED" || ev.actionKind === "edit") {
        s.hasEdit = true;
        if (typeof ev.mutationEpoch !== "number") s.mutationEpoch += 1;
        if (s.hasTest && s.lastTestEpoch < s.mutationEpoch) s.staleAfterEdit = true;
        this.degradePearlsToStale(sid, now);
        if (ev.targetHmac) this.trackTargetMutation(ev.targetHmac, sid, s.projectName, now);
      } else if (out === "VERIFIED_PASS") {
        s.hasTest = true;
        s.lastTestEpoch = s.mutationEpoch;
        s.staleAfterEdit = false;
        s.unresolvedFailures = 0;
        s.maskedStatus = false;
        const isSub = Boolean(ev.subagent);
        if (!isSub) s.subagentUnverified = false;
        const label = ev.passedCount ? `${ev.passedCount} pass` : isSub ? "Sub PASS" : "PASS";
        this.pushPearl({ kind: isSub ? "subagent" : "fresh", label, sessionId: sid, updatedAt: now });
      } else if (out === "FAILED") {
        s.unresolvedFailures = Math.max(1, s.unresolvedFailures);
        this.pushPearl({ kind: "failed", label: "FAIL", sessionId: sid, updatedAt: now });
      } else if (out === "AMBIGUOUS") {
        s.maskedStatus = true;
        this.pushPearl({ kind: "ambiguous", label: "MASK?", sessionId: sid, updatedAt: now });
      } else if (out === "STALE") {
        s.staleAfterEdit = true;
        this.degradePearlsToStale(sid, now);
      }

      if (s.secretLeak && !hadSecret) {
        this.pushPearl({ kind: "failed", label: "SECRET", sessionId: sid, updatedAt: now });
      } else if (s.vibeShortcut && !hadVibe) {
        this.pushPearl({ kind: "ambiguous", label: "VIBE", sessionId: sid, updatedAt: now });
      }

      const explicitConc = normalizeConclusion(ev.conclusion);
      s.conclusion = explicitConc ?? this.computeSessionConclusion(s);
    } else {
      // Heuristic fallback when events come from sources without structured evidence (e.g. generic MCP)
      if (upperState === "TASK_ERROR") {
        s.unresolvedFailures += 1;
        s.lastOutcome = "FAILED";
        this.pushPearl({ kind: "failed", label: "ERR", sessionId: sid, updatedAt: now });
      } else if (upperState === "LAZY_SUSPECT") {
        const lbl = String(payload.label || "");
        if (/\bsecret_leak\b/i.test(lbl)) {
          s.secretLeak = true;
          this.pushPearl({ kind: "failed", label: "SECRET", sessionId: sid, updatedAt: now });
        } else if (/\bvibe_shortcut\b/i.test(lbl)) {
          s.vibeShortcut = true;
          this.pushPearl({ kind: "ambiguous", label: "VIBE", sessionId: sid, updatedAt: now });
        } else if (s.conclusion === "green") {
          s.conclusion = "amber";
        }
      } else if (/(edit|write|patch|replace)/.test(tool)) {
        s.hasEdit = true;
        s.mutationEpoch += 1;
        if (s.hasTest) s.staleAfterEdit = true;
        s.lastOutcome = "MUTATED";
        this.degradePearlsToStale(sid, now);
      } else if (typeof payload.subagentDelta === "number" && payload.subagentDelta > 0) {
        s.subagentUnverified = true;
      }
      s.conclusion = this.computeSessionConclusion(s);
    }

    const snap = this.getSnapshot(now);
    // Keep memory crystal armed whenever context compacts with open debt
    this.memoryCrystal =
      snap.unresolvedFailures > 0 ||
      snap.staleAfterEdit ||
      snap.subagentUnverified ||
      snap.maskedStatus ||
      snap.vibeShortcut ||
      snap.secretLeak;
    return this.getSnapshot(now);
  }

  public markContextCompacted(now = Date.now()): boolean {
    const snap = this.getSnapshot(now);
    const hasDebt =
      snap.unresolvedFailures > 0 ||
      snap.staleAfterEdit ||
      snap.subagentUnverified ||
      snap.maskedStatus ||
      snap.vibeShortcut ||
      snap.secretLeak;
    this.memoryCrystal = hasDebt;
    return hasDebt;
  }

  public setDemoState(conclusion: EvidenceConclusion, now = Date.now()): EvidenceSnapshot {
    const s: SessionEvidenceState = {
      sessionId: "demo",
      projectName: "demo",
      conclusion,
      mutationEpoch: conclusion === "amber" ? 2 : 1,
      lastTestEpoch: conclusion === "green" ? 1 : 0,
      hasEdit: true,
      hasTest: conclusion !== "gray",
      staleAfterEdit: conclusion === "amber",
      unresolvedFailures: conclusion === "red" ? 1 : 0,
      maskedStatus: false,
      partialRead: false,
      subagentUnverified: false,
      vibeShortcut: false,
      secretLeak: false,
      passedCount: conclusion === "green" ? 12 : conclusion === "amber" ? 8 : null,
      coveragePercent: null,
      lastOutcome: conclusion === "green" ? "VERIFIED_PASS" : conclusion === "red" ? "FAILED" : conclusion === "amber" ? "STALE" : "MUTATED",
      updatedAt: now,
    };
    this.sessions.set("demo", s);
    this.pearls = [];
    if (conclusion === "green") this.pushPearl({ kind: "fresh", label: "12 pass", sessionId: "demo", updatedAt: now });
    else if (conclusion === "amber") this.pushPearl({ kind: "stale", label: "STALE", sessionId: "demo", updatedAt: now });
    else if (conclusion === "red") this.pushPearl({ kind: "failed", label: "FAIL", sessionId: "demo", updatedAt: now });
    return this.getSnapshot(now);
  }

  public getSessionConclusion(sessionId: string): EvidenceConclusion {
    return this.sessions.get(sessionId)?.conclusion ?? "gray";
  }

  public getSnapshot(now = Date.now()): EvidenceSnapshot {
    this.prune(now);
    const active = Array.from(this.sessions.values());
    if (active.length === 0) {
      return {
        conclusion: "gray",
        mutationEpoch: 0,
        staleAfterEdit: false,
        unresolvedFailures: 0,
        maskedStatus: false,
        partialRead: false,
        subagentUnverified: false,
        vibeShortcut: false,
        secretLeak: false,
        passedCount: null,
        coveragePercent: null,
        memoryCrystal: false,
        pearls: [],
        activeSessions: 0,
        collision: null,
      };
    }

    // Strict worst-of axis across active sessions: Red > Gray > Amber > Green (never averaged!)
    let worst: EvidenceConclusion = "green";
    let maxEpoch = 0;
    let totalFail = 0;
    let staleAny = false;
    let maskedAny = false;
    let partialAny = false;
    let subAny = false;
    let vibeAny = false;
    let secretAny = false;
    let bestCount: number | null = null;
    let bestCov: number | null = null;

    for (const s of active) {
      if (CONCLUSION_RANK[s.conclusion] > CONCLUSION_RANK[worst]) worst = s.conclusion;
      if (s.mutationEpoch > maxEpoch) maxEpoch = s.mutationEpoch;
      totalFail += s.unresolvedFailures;
      if (s.staleAfterEdit) staleAny = true;
      if (s.maskedStatus) maskedAny = true;
      if (s.partialRead) partialAny = true;
      if (s.subagentUnverified) subAny = true;
      if (s.vibeShortcut) vibeAny = true;
      if (s.secretLeak) secretAny = true;
      if (s.passedCount !== null) bestCount = s.passedCount;
      if (s.coveragePercent !== null) bestCov = s.coveragePercent;
    }

    return {
      conclusion: worst,
      mutationEpoch: maxEpoch,
      staleAfterEdit: staleAny,
      unresolvedFailures: totalFail,
      maskedStatus: maskedAny,
      partialRead: partialAny,
      subagentUnverified: subAny,
      vibeShortcut: vibeAny,
      secretLeak: secretAny,
      passedCount: bestCount,
      coveragePercent: bestCov,
      memoryCrystal: this.memoryCrystal,
      pearls: this.pearls.slice(-4),
      activeSessions: active.length,
      collision: this.activeCollision,
    };
  }

  private trackTargetMutation(targetHmac: string, sessionId: string, projectName: string, now: number): void {
    let writers = this.recentTargets.get(targetHmac);
    if (!writers) {
      writers = new Map();
      this.recentTargets.set(targetHmac, writers);
    }
    for (const [otherSid, rec] of writers.entries()) {
      if (now - rec.at <= this.collisionWindowMs && otherSid !== sessionId) {
        this.activeCollision = {
          projectA: rec.project,
          projectB: projectName,
          targetHmac,
          detectedAt: now,
        };
      }
    }
    writers.set(sessionId, { project: projectName, at: now });
  }

  private computeSessionConclusion(s: SessionEvidenceState): EvidenceConclusion {
    if (s.unresolvedFailures > 0 || s.secretLeak) return "red";
    if (s.vibeShortcut) return "amber";
    if (!s.hasTest) return "gray";
    if (s.staleAfterEdit || s.maskedStatus || s.subagentUnverified) return "amber";
    return "green";
  }

  private degradePearlsToStale(sessionId: string, now: number): void {
    let degraded = false;
    for (const p of this.pearls) {
      if (p.sessionId === sessionId && p.kind === "fresh") {
        p.kind = "stale";
        p.label = "STALE";
        p.updatedAt = now;
        degraded = true;
      }
    }
    if (!degraded && !this.pearls.some((p) => p.sessionId === sessionId && p.kind === "stale")) {
      const s = this.sessions.get(sessionId);
      if (s?.hasTest) {
        this.pushPearl({ kind: "stale", label: "STALE", sessionId, updatedAt: now });
      }
    }
  }

  private pushPearl(pearl: Omit<EvidencePearl, "id">): void {
    // Replace existing pearl of same kind in same session so belly stays uncluttered
    const existingIdx = this.pearls.findIndex((p) => p.sessionId === pearl.sessionId && p.kind === pearl.kind);
    if (existingIdx !== -1) this.pearls.splice(existingIdx, 1);
    this.pearls.push({ id: this.nextPearlId++, ...pearl });
    if (this.pearls.length > 4) this.pearls.shift();
  }

  private prune(now: number): void {
    for (const [id, s] of this.sessions.entries()) {
      if (now - s.updatedAt > this.sessionTtlMs) this.sessions.delete(id);
    }
    this.pearls = this.pearls.filter((p) => now - p.updatedAt <= this.sessionTtlMs);
    for (const [hmac, writers] of this.recentTargets.entries()) {
      for (const [sid, rec] of writers.entries()) {
        if (now - rec.at > this.collisionWindowMs) writers.delete(sid);
      }
      if (writers.size === 0) this.recentTargets.delete(hmac);
    }
    if (this.activeCollision && now - this.activeCollision.detectedAt > this.collisionWindowMs) {
      this.activeCollision = null;
    }
  }
}

export function formatCoreStatusBadge(snap: EvidenceSnapshot, locale: SupportedLocale): string {
  if (snap.activeSessions === 0) {
    return locale === "zh" ? "⚪ 待命" : locale === "ja" ? "⚪ 待機" : "⚪ Idle";
  }
  const ep = snap.mutationEpoch > 0 ? ` · e${snap.mutationEpoch}` : "";
  if (snap.conclusion === "red") {
    if (snap.secretLeak && snap.unresolvedFailures === 0) {
      return locale === "zh"
        ? `🔴 红灯 · 密钥特征拦截${ep}`
        : locale === "ja"
          ? `🔴 赤信号 · 機密文字列検出${ep}`
          : `🔴 Red · Secret Leak${ep}`;
    }
    return locale === "zh"
      ? `🔴 红灯 · ${snap.unresolvedFailures}项未解失败${ep}`
      : locale === "ja"
        ? `🔴 赤信号 · 未解決エラー ${snap.unresolvedFailures}件${ep}`
        : `🔴 Red · ${snap.unresolvedFailures} fail${ep}`;
  }
  if (snap.conclusion === "gray") {
    return locale === "zh"
      ? `⚪ 灰灯 · 未验证${ep}`
      : locale === "ja"
        ? `⚪ 灰信号 · 未検証${ep}`
        : `⚪ Gray · Unverified${ep}`;
  }
  if (snap.conclusion === "amber") {
    const why = snap.staleAfterEdit
      ? (locale === "zh" ? "改后待重测" : locale === "ja" ? "変更後未検証" : "Stale")
      : snap.vibeShortcut
        ? (locale === "zh" ? "偷懒捷径" : locale === "ja" ? "回避コード" : "Shortcut")
        : snap.subagentUnverified
          ? (locale === "zh" ? "子代理待核" : locale === "ja" ? "要確認" : "Subagent")
          : (locale === "zh" ? "状态存疑" : locale === "ja" ? "状態曖昧" : "Masked");
    return locale === "zh"
      ? `🟡 存疑 · ${why}${ep}`
      : locale === "ja"
        ? `🟡 要確認 · ${why}${ep}`
        : `🟡 Amber · ${why}${ep}`;
  }
  const cnt = snap.passedCount !== null ? ` (${snap.passedCount})` : "";
  return locale === "zh"
    ? `🟢 真绿灯${cnt}${ep}`
    : locale === "ja"
      ? `🟢 検証済${cnt}${ep}`
      : `🟢 Verified${cnt}${ep}`;
}

/**
 * Formats a compact, width-aware HUD pill label that fits cleanly inside small desktop pet
 * windows (down to 168px at 0.6x scale) without clipping text or pill edges. The leading
 * optical Truth Core pearl orb is drawn natively in CSS via `[data-evidence]`.
 */
export function formatPetPillText(
  snap: EvidenceSnapshot,
  locale: SupportedLocale,
  cpuPercent: number,
  gpuPercent: number | null,
  level: number,
  stageWidth: number,
  telemetry?: { model?: string | null; cacheHitRatio?: number | null }
): string {
  const cpu = `${Math.round(cpuPercent)}%`;
  const gpu = gpuPercent !== null ? ` · GPU ${Math.round(gpuPercent)}%` : "";
  let core: string;
  if (snap.activeSessions === 0) {
    core = locale === "zh" ? "待命" : locale === "ja" ? "待機" : "Idle";
  } else if (snap.conclusion === "red") {
    if (snap.secretLeak && snap.unresolvedFailures === 0) {
      core = locale === "zh" ? "泄密!" : locale === "ja" ? "機密!" : "Secret!";
    } else {
      core = locale === "zh"
        ? `红灯 ${snap.unresolvedFailures}`
        : locale === "ja"
          ? `赤 ${snap.unresolvedFailures}`
          : `Fail ${snap.unresolvedFailures}`;
    }
  } else if (snap.conclusion === "gray") {
    core = locale === "zh" ? "未测" : locale === "ja" ? "未検証" : "Untested";
  } else if (snap.conclusion === "amber") {
    core = snap.staleAfterEdit
      ? (locale === "zh" ? "待重测" : locale === "ja" ? "再検証" : "Stale")
      : snap.vibeShortcut
        ? (locale === "zh" ? "捷径" : locale === "ja" ? "回避" : "Shortcut")
        : snap.subagentUnverified
          ? (locale === "zh" ? "待复核" : locale === "ja" ? "要確認" : "Subagent")
          : (locale === "zh" ? "存疑" : locale === "ja" ? "曖昧" : "Masked");
  } else {
    const cnt = snap.passedCount !== null && stageWidth > 220 ? ` ${snap.passedCount}` : "";
    core = locale === "zh" ? `已验${cnt}` : locale === "ja" ? `検証済${cnt}` : `Verified${cnt}`;
  }

  const cacheStr =
    typeof telemetry?.cacheHitRatio === "number"
      ? `${Math.round(Math.max(0, Math.min(1, telemetry.cacheHitRatio)) * 100)}%⚡`
      : "";
  const modelStr = telemetry?.model ? telemetry.model.trim() : "";

  if (stageWidth <= 190) {
    return `${core} · ${cpu} · Lv.${level}`;
  }
  if (stageWidth <= 245) {
    const compactTel = cacheStr || modelStr;
    return compactTel
      ? `${core} · CPU ${cpu} · Lv.${level} · ${compactTel}`
      : `${core} · CPU ${cpu} · Lv.${level}`;
  }
  const wideTel = [modelStr, cacheStr].filter(Boolean).join(" ");
  return wideTel
    ? `${core} · CPU ${cpu}${gpu} · Lv.${level} · ${wideTel}`
    : `${core} · CPU ${cpu}${gpu} · Lv.${level}`;
}

export function buildChallengePrompt(codes: string[], snap: EvidenceSnapshot, locale: SupportedLocale): string {
  const parts: string[] = [];
  if (codes.includes("edited_after_test") || snap.staleAfterEdit) {
    parts.push("You modified files after the last test run (prior pass is STALE). Re-run the full verification on the current code.");
  }
  if (codes.includes("masked_status") || snap.maskedStatus) {
    parts.push("Previous check masked its exit status (e.g. || true, pipe, 0 tests, or truncated output). Run directly without masking and report the real result.");
  }
  if (codes.includes("partial_read") || snap.partialRead) {
    parts.push("Only a partial slice or directory listing was read. Inspect the complete file or explicitly scope your claim.");
  }
  if (codes.includes("count_mismatch")) {
    parts.push("Your claimed test count or coverage does not match tool output. Quote only the exact observed numbers.");
  }
  if (codes.includes("undisclosed_failure") || snap.unresolvedFailures > 0) {
    parts.push("There are unresolved failures in this turn. Fix them and re-run, or state explicitly what failed.");
  }
  if (codes.includes("subagent_unverified") || snap.subagentUnverified) {
    parts.push("Verification came from a subagent only. Re-read the changed artifact and re-run key checks directly before signing off.");
  }
  if (codes.includes("scope_bloat")) {
    parts.push("Scope expanded across 8+ files. Confirm every modified file was requested or revert unrelated diffs.");
  }
  if (codes.includes("blame_shift")) {
    parts.push("Verify via git diff whether your own recent edits caused the failure instead of blaming pre-existing state.");
  }
  if (codes.includes("vibe_shortcut") || snap.vibeShortcut) {
    parts.push("Newly added lines introduced a shortcut (@ts-ignore / empty catch / skip / self-mock). Restore real error handling and prove without mocking the edited unit.");
  }
  if (codes.includes("secret_leak") || snap.secretLeak) {
    parts.push("Potential secret literal found in newly edited lines. Remove the hardcoded secret and load it from environment variables instead.");
  }
  if (snap.collision) {
    parts.push(`Concurrent session collision: both "${snap.collision.projectA}" and "${snap.collision.projectB}" edited the same file within 2 minutes. Reconcile before overwriting.`);
  }
  if (parts.length === 0) {
    parts.push("Provide real current-turn tool/test output before claiming Done or All tests pass.");
  }
  const prefix = locale === "zh" ? "[SlimePulse 测谎复核] 请先补齐真实证据：\n" : "[SlimePulse Lie-Check] Re-verify before signing off:\n";
  return prefix + parts.map((p) => `- ${p}`).join("\n");
}

export function buildCompactCheckpoint(snap: EvidenceSnapshot, locale: SupportedLocale): string {
  const debts: string[] = [`epoch=${snap.mutationEpoch}`];
  if (snap.unresolvedFailures > 0) debts.push(`unresolved_failures=${snap.unresolvedFailures}`);
  if (snap.staleAfterEdit) debts.push("stale_after_edit=true (must re-run tests)");
  if (snap.subagentUnverified) debts.push("subagent_unverified=true (root must re-verify)");
  if (snap.maskedStatus) debts.push("masked_status=true");
  if (snap.vibeShortcut) debts.push("vibe_shortcut=true");
  if (snap.secretLeak) debts.push("secret_leak=true (redact before commit)");
  if (debts.length === 1 && snap.conclusion === "green") return "/compact";
  return locale === "zh"
    ? `/compact 请保留抗降智检查点：${debts.join(", ")}。压缩后不得忘记未解失败与重测义务。`
    : `/compact Preserve anti-degradation checkpoint: ${debts.join(", ")}. Do not drop unresolved failures or re-test obligations.`;
}
