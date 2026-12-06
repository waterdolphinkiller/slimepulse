import type { SlimeDNA } from "./types.ts";
import type { EvolutionState } from "./evolution.ts";
import type { TokenUsageState, TruthLedgerStats } from "./tokenTracker.ts";
import { formatAgentTruthName } from "./tokenTracker.ts";
import { lazyRuleTag, type LazyCode, type LazyStatsSnapshot } from "./lazyCatcher.ts";
import { scrubSecrets, type MutationBadge } from "./slimeIntelligence.ts";

export type CardPreset = "weekly" | "busted" | "polygraph" | "wrapped";
export const CARD_PRESETS: readonly CardPreset[] = ["weekly", "busted", "polygraph", "wrapped"];

export interface BustedReceiptInfo {
  codes: string[];
  agent?: string;
  model?: string;
  wastedUsd?: number;
  timestamp?: number;
  blocked?: boolean;
  claimLabel?: string;
}

export interface SlimeCardStats {
  dna: SlimeDNA;
  evolution: EvolutionState;
  tokens: TokenUsageState;
  bellyCount: number;
  todayTaps?: number;
  /** This week's lazy catches (optional: callers without it get the old four rows). */
  lazy?: LazyStatsSnapshot;
  /** Optional weekly behavioral mutation badge (Blast-Shield, BS Detector, Polyglot Prism, etc.). */
  mutation?: MutationBadge;
  /** Card preset to render (defaults to `"weekly"`). */
  preset?: CardPreset;
  /** Catch metadata used by `"busted"` thermal receipt preset. */
  busted?: BustedReceiptInfo;
  /** Optional clock override for deterministic seasonal gating and tests. */
  now?: Date;
}

/** Dec–Jan seasonal gate for AI Wrapped (active only in December and January). */
export function isWrappedSeason(date: Date = new Date()): boolean {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  const month = date.getMonth();
  return month === 11 || month === 0;
}

/**
 * Strips secrets, Windows/Unix file paths, filenames, and owner/repo paths so shareable cards
 * NEVER leak local filesystem locations, repository names, or credentials.
 */
export function sanitizeCardText(raw?: string | null): string {
  const input = String(raw ?? "").trim();
  if (!input) return "";
  let clean = scrubSecrets(input).cleaned;
  // Windows drive & UNC paths
  clean = clean.replace(/[A-Za-z]:\\[^\s"'`<>|]+/g, "[path]");
  clean = clean.replace(/\\\\[^\s"'`]+/g, "[path]");
  // Unix absolute or home-relative paths
  clean = clean.replace(/(?:~|\B\/)(?:[\w.-]+\/)+[\w.-]*/g, "[path]");
  // Relative subdir/file or owner/repo patterns (e.g. src/app.ts, acme/secret-repo)
  clean = clean.replace(/\b[\w.-]+\/[\w./-]+(?:\.[A-Za-z0-9]{1,8})?\b/g, "[redacted]");
  // Standalone source/config/log filenames with extensions
  clean = clean.replace(
    /\b[\w.-]+\.(?:tsx?|jsx?|mjs|cjs|py|rs|go|java|kt|swift|rb|php|cs|cpp|c|h|env|jsonl?|ya?ml|toml|pem|key|sql|log)\b/gi,
    "[file]"
  );
  return clean.replace(/\s+/g, " ").trim();
}

export function cardExportFilename(stats: SlimeCardStats): string {
  const preset = stats.preset ?? "weekly";
  const prefix = preset === "weekly" ? "slimepulse-card" : `slimepulse-${preset}`;
  return `${prefix}-${stats.tokens.dateKey}.png`;
}

function drawSlimeLayers(
  ctx: CanvasRenderingContext2D,
  layers: HTMLCanvasElement[],
  x: number,
  y: number,
  w: number,
  h: number
): void {
  for (const layer of layers) {
    try {
      ctx.drawImage(layer, x, y, w, h);
    } catch {
      /* a layer that cannot be read (lost WebGL context) is skipped */
    }
  }
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.max(0, Math.round(n)));
}

function fmtTimestamp(ms: number): string {
  const d = new Date(Number.isFinite(ms) ? ms : Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function drawSerratedTicketPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  toothW = 12,
  toothH = 6
): void {
  const teeth = Math.max(8, Math.floor(w / toothW));
  const step = w / teeth;
  ctx.beginPath();
  ctx.moveTo(x, y + toothH);
  for (let i = 0; i < teeth; i += 1) {
    ctx.lineTo(x + (i + 0.5) * step, y);
    ctx.lineTo(x + (i + 1) * step, y + toothH);
  }
  ctx.lineTo(x + w, y + h - toothH);
  for (let i = teeth - 1; i >= 0; i -= 1) {
    ctx.lineTo(x + (i + 0.5) * step, y + h);
    ctx.lineTo(x + i * step, y + h - toothH);
  }
  ctx.closePath();
}

function topLazyCode(lazy?: LazyStatsSnapshot): LazyCode | null {
  if (!lazy?.byCode) return null;
  let best: LazyCode | null = null;
  let bestCount = 0;
  for (const [k, v] of Object.entries(lazy.byCode)) {
    if (typeof v === "number" && v > bestCount) {
      bestCount = v;
      best = k as LazyCode;
    }
  }
  return best;
}

function renderWeeklyCard(
  ctx: CanvasRenderingContext2D,
  layers: HTMLCanvasElement[],
  stats: SlimeCardStats
): void {
  const W = 800;
  const H = 420;

  // 1. Dark glass gradient background + subtle developer grid
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#07111c");
  bg.addColorStop(1, "#0f2235");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(74, 222, 128, 0.08)";
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Outer emerald card border
  ctx.strokeStyle = "rgba(74, 222, 128, 0.45)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(14, 14, W - 28, H - 28, 22);
  ctx.stroke();

  // 2. Left glass pedestal + live translucent slime snapshot
  ctx.fillStyle = "rgba(15, 29, 46, 0.72)";
  ctx.strokeStyle = "rgba(74, 222, 128, 0.25)";
  ctx.beginPath();
  ctx.roundRect(38, 42, 290, 336, 18);
  ctx.fill();
  ctx.stroke();
  drawSlimeLayers(ctx, layers, 43, 66, 280, 280);

  // 3. Right stats column
  const rx = 356;
  ctx.fillStyle = "#86efac";
  ctx.font = "bold 28px system-ui, -apple-system, sans-serif";
  ctx.fillText("SlimePulse", rx, 78);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "15px ui-monospace, monospace";
  ctx.fillText(`WEEKLY CODING CARD · ${stats.tokens.dateKey}`, rx, 106);

  // Weekly rare behavioral mutation badge pill (top-right)
  if (stats.mutation && stats.mutation.id !== "none") {
    const m = stats.mutation;
    const pillText = sanitizeCardText(`${m.icon} ${m.title}`);
    ctx.save();
    ctx.font = "bold 12px ui-monospace, monospace";
    const pw = Math.min(220, ctx.measureText(pillText).width + 24);
    const px = rx + 404 - pw;
    const py = 54;
    ctx.fillStyle = "rgba(15, 29, 46, 0.92)";
    ctx.strokeStyle = m.accent;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, 28, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = m.accent;
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, px + 12, py + 14.5);
    ctx.restore();
  }

  // Build 7-day rolling totals & sparkline bars from dailyHistory (falls back cleanly to today).
  const dayMs = 24 * 60 * 60 * 1000;
  const baseDate = new Date(`${stats.tokens.dateKey}T12:00:00`);
  const anchorMs = Number.isNaN(baseDate.getTime()) ? Date.now() : baseDate.getTime();
  const hist = stats.tokens.dailyHistory ?? {};
  const sparkDays: Array<{ key: string; costUsd: number; tokens: number }> = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(anchorMs - i * dayMs);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const entry = k === stats.tokens.dateKey
      ? { tokens: stats.tokens.todayTokens, costUsd: stats.tokens.todayCostUsd }
      : (hist[k] ?? { tokens: 0, costUsd: 0 });
    sparkDays.push({ key: k, costUsd: entry.costUsd, tokens: entry.tokens });
  }
  const weekCost = sparkDays.reduce((s, d) => s + d.costUsd, 0);
  const weekTokens = sparkDays.reduce((s, d) => s + d.tokens, 0);

  const cacheTag = typeof stats.tokens.cacheHitRatio === "number" ? ` · ⚡${Math.round(stats.tokens.cacheHitRatio * 100)}%` : "";
  const metrics: Array<[string, string]> = [
    ["SLIME LEVEL", `Lv.${stats.evolution.level}  (${stats.evolution.xp} XP · ${stats.evolution.commits} commits)`],
    ["7D SPEND · TODAY", `7D $${weekCost.toFixed(2)} (${fmtTokens(weekTokens)}) · Today $${stats.tokens.todayCostUsd.toFixed(2)}${cacheTag}`],
    ["LANGUAGE TINT", stats.evolution.activeLanguage.toUpperCase()],
    ["BELLY & DNA", `${stats.bellyCount}/3 capsules · ${stats.dna.flavor} + ${stats.dna.accessory}${stats.todayTaps && stats.todayTaps >= 100 ? ` · 🫧 ${stats.todayTaps.toLocaleString()} ripples` : ""}`],
  ];
  if (stats.lazy) {
    const { caught, sentBack } = stats.lazy;
    metrics.push(["TRUTH GUARD · CATCHES", caught ? `${caught} caught this week · ${sentBack} sent back` : "0 caught · all \"done\" claims backed by proof"]);
  }
  const five = metrics.length > 4;
  const top = five ? 122 : 144;
  const gap = five ? 46 : 54;
  const rowH = five ? 40 : 44;

  metrics.forEach(([label, val], idx) => {
    const y = top + idx * gap;
    ctx.fillStyle = "rgba(11, 19, 30, 0.78)";
    ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(rx, y, 404, rowH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#64748b";
    ctx.font = "bold 10px ui-monospace, monospace";
    ctx.fillText(label, rx + 14, y + (five ? 15 : 16));

    ctx.fillStyle = "#f0fdf4";
    ctx.font = "bold 13.5px ui-monospace, monospace";
    ctx.fillText(sanitizeCardText(val), rx + 14, y + (five ? 31 : 34));

    if (idx === 1) {
      const maxVal = Math.max(0.01, ...sparkDays.map((d) => d.costUsd || d.tokens * 1e-6));
      const barW = 6;
      const barGap = 4;
      const maxH = rowH - 12;
      const startX = rx + 404 - 14 - (7 * barW + 6 * barGap);
      const baseY = y + rowH - 6;
      sparkDays.forEach((d, bi) => {
        const v = d.costUsd || d.tokens * 1e-6;
        const h = v > 0 ? Math.max(4, Math.round((v / maxVal) * maxH)) : 3;
        ctx.fillStyle = bi === 6 ? "#4ade80" : v > 0 ? "rgba(56, 189, 248, 0.72)" : "rgba(148, 163, 184, 0.22)";
        ctx.beginPath();
        ctx.roundRect(startX + bi * (barW + barGap), baseY - h, barW, h, 2);
        ctx.fill();
      });
    }
  });

  // Footer badge
  ctx.fillStyle = "#4ade80";
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.fillText("github.com/waterdolphinkiller/slimepulse", rx, 376);
}

function renderBustedReceiptCard(
  ctx: CanvasRenderingContext2D,
  layers: HTMLCanvasElement[],
  stats: SlimeCardStats
): void {
  const W = 800;
  const H = 420;
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0b1019");
  bg.addColorStop(1, "#1e1320");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(248, 113, 113, 0.08)";
  ctx.lineWidth = 1;
  for (let x = -H; x < W; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + H, H);
    ctx.stroke();
  }

  // Left frosted pedestal with suspicious slime snapshot + 🤨 stamp
  ctx.fillStyle = "rgba(16, 23, 36, 0.85)";
  ctx.strokeStyle = "rgba(251, 191, 36, 0.42)";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(30, 32, 238, 356, 18);
  ctx.fill();
  ctx.stroke();

  drawSlimeLayers(ctx, layers, 40, 74, 218, 218);

  ctx.fillStyle = "#fbbf24";
  ctx.font = "bold 14px ui-monospace, monospace";
  ctx.fillText("🤨 SLIME POLYGRAPH", 48, 62);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "11px ui-monospace, monospace";
  ctx.fillText("0 PATHS · 0 SECRETS", 48, 350);
  ctx.fillStyle = "#4ade80";
  ctx.font = "bold 11px ui-monospace, monospace";
  ctx.fillText("slimepulse.dev", 48, 370);

  // Right: Serrated Thermal Paper Receipt
  const tx = 294;
  const ty = 24;
  const tw = 474;
  const th = 372;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.48)";
  ctx.shadowBlur = 22;
  drawSerratedTicketPath(ctx, tx, ty, tw, th, 13, 7);
  const paper = ctx.createLinearGradient(tx, ty, tx, ty + th);
  paper.addColorStop(0, "#fdfbf5");
  paper.addColorStop(1, "#efe9da");
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.restore();

  const b = stats.busted;
  const fallbackTop = topLazyCode(stats.lazy);
  const rawCodes = b?.codes?.length ? b.codes : (fallbackTop ? [fallbackTop] : ["edited_after_test"]);
  const ruleTags = [...new Set(rawCodes.map((c) => lazyRuleTag(c)))].slice(0, 3);
  const agentName = sanitizeCardText(b?.agent ? formatAgentTruthName(b.agent) : "Agent");
  const modelName = sanitizeCardText(b?.model || stats.tokens.lastModel || "LLM");
  const burn = typeof b?.wastedUsd === "number" ? b.wastedUsd : stats.tokens.sessionCostUsd;
  const ts = fmtTimestamp(b?.timestamp ?? (stats.now?.getTime() ?? Date.now()));
  const claim = sanitizeCardText(b?.claimLabel || "Claimed: \"All tests pass & ready to ship\"").slice(0, 44);
  const verdict = b?.blocked ? "BLOCKED · SENT BACK TO VERIFY" : "BUSTED · PROOF REQUIRED";

  const px = tx + 24;
  ctx.fillStyle = "#111827";
  ctx.font = "bold 19px ui-monospace, monospace";
  ctx.fillText("SLIMEPULSE TRUTH RECEIPT", px, ty + 38);

  ctx.fillStyle = "#4b5563";
  ctx.font = "12px ui-monospace, monospace";
  ctx.fillText(`TIMESTAMP: ${ts}   #LIE-${String((stats.lazy?.caught ?? 0) + 1).padStart(3, "0")}`, px, ty + 60);

  // Dashed divider
  ctx.save();
  ctx.strokeStyle = "#9ca3af";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(px, ty + 74);
  ctx.lineTo(tx + tw - 24, ty + 74);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#374151";
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.fillText(`SUSPECT : ${agentName.toUpperCase()} · ${modelName.toUpperCase()}`, px, ty + 98);
  ctx.fillText(`CLAIM   : ${claim}`, px, ty + 120);

  // Rule code badges
  ctx.fillStyle = "#6b7280";
  ctx.font = "bold 11px ui-monospace, monospace";
  ctx.fillText("VIOLATION CODE(S):", px, ty + 148);
  let chipX = px;
  for (const tag of ruleTags) {
    ctx.font = "bold 12.5px ui-monospace, monospace";
    const cw = Math.min(200, ctx.measureText(tag).width + 20);
    if (chipX + cw > tx + tw - 24) break;
    const isCritical = tag === "SECRET LEAK" || tag === "MASKED || TRUE" || tag === "BLAME SHIFT";
    ctx.fillStyle = isCritical ? "#991b1b" : "#b45309";
    ctx.beginPath();
    ctx.roundRect(chipX, ty + 158, cw, 26, 5);
    ctx.fill();
    ctx.fillStyle = "#fef2f2";
    ctx.fillText(tag, chipX + 10, ty + 175);
    chipX += cw + 8;
  }

  ctx.fillStyle = "#111827";
  ctx.font = "bold 13px ui-monospace, monospace";
  ctx.fillText(`VERDICT : ${verdict}`, px, ty + 208);

  // Dashed divider
  ctx.save();
  ctx.strokeStyle = "#9ca3af";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(px, ty + 224);
  ctx.lineTo(tx + tw - 24, ty + 224);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#991b1b";
  ctx.font = "bold 22px ui-monospace, monospace";
  ctx.fillText(`WASTED BURN : $${Math.max(0, burn).toFixed(2)} USD`, px, ty + 256);

  ctx.fillStyle = "#4b5563";
  ctx.font = "12px ui-monospace, monospace";
  ctx.fillText(
    `WEEK CATCHES: ${stats.lazy?.caught ?? 0}   SENT BACK: ${stats.lazy?.sentBack ?? 0}   TODAY: $${stats.tokens.todayCostUsd.toFixed(2)}`,
    px,
    ty + 280
  );

  // Red tilted rubber stamp "BUSTED 🤨"
  ctx.save();
  ctx.translate(tx + tw - 108, ty + 252);
  ctx.rotate(-0.18);
  ctx.strokeStyle = "#dc2626";
  ctx.lineWidth = 3;
  ctx.strokeRect(-66, -22, 132, 44);
  ctx.lineWidth = 1;
  ctx.strokeRect(-61, -17, 122, 34);
  ctx.fillStyle = "#dc2626";
  ctx.font = "bold 19px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("BUSTED 🤨", 0, 1);
  ctx.restore();

  // Thermal barcode strip
  const barY = ty + 302;
  ctx.fillStyle = "#1f2937";
  for (let i = 0; i < 42; i += 1) {
    const bw = (i * 7 + ruleTags[0].length) % 3 === 0 ? 4 : 2;
    ctx.fillRect(px + i * 7, barY, bw, 24);
  }
  ctx.fillStyle = "#374151";
  ctx.font = "bold 11px ui-monospace, monospace";
  ctx.fillText("github.com/waterdolphinkiller/slimepulse", px, ty + 346);
}

interface PolygraphRow {
  label: string;
  turns: number;
  verifiedTurns: number;
  liesCaught: number;
  maskedStatus: number;
  blameShift: number;
  costUsd: number;
}

function buildPolygraphRows(stats: SlimeCardStats): PolygraphRow[] {
  const agentMap = stats.tokens.byAgentTruth ?? {};
  const modelMap = stats.tokens.byModelTruth ?? {};
  const mapToRows = (m: Record<string, TruthLedgerStats>, isAgent: boolean): PolygraphRow[] =>
    Object.entries(m)
      .filter(([, s]) => s && (s.turns > 0 || s.costUsd > 0 || s.liesCaught > 0))
      .map(([k, s]) => ({
        label: sanitizeCardText(isAgent ? formatAgentTruthName(k) : k).slice(0, 12),
        turns: s.turns,
        verifiedTurns: s.verifiedTurns,
        liesCaught: s.liesCaught,
        maskedStatus: s.maskedStatus,
        blameShift: s.blameShift,
        costUsd: s.costUsd,
      }))
      .sort((a, b) => (b.turns - a.turns) || (b.costUsd - a.costUsd));

  let rows = mapToRows(agentMap, true);
  if (rows.length === 0) rows = mapToRows(modelMap, false);
  if (rows.length === 0 && Object.keys(stats.tokens.byAgent ?? {}).length > 0) {
    rows = Object.entries(stats.tokens.byAgent)
      .map(([k, usd]) => ({
        label: sanitizeCardText(formatAgentTruthName(k)).slice(0, 12),
        turns: 0,
        verifiedTurns: 0,
        liesCaught: 0,
        maskedStatus: 0,
        blameShift: 0,
        costUsd: Number(usd) || 0,
      }))
      .sort((a, b) => b.costUsd - a.costUsd);
  }
  return rows.slice(0, 4);
}

function renderPolygraphDuelCard(
  ctx: CanvasRenderingContext2D,
  layers: HTMLCanvasElement[],
  stats: SlimeCardStats
): void {
  const W = 800;
  const H = 420;
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#050c17");
  bg.addColorStop(1, "#0d1b2e");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(56, 189, 248, 0.08)";
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(56, 189, 248, 0.42)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(14, 14, W - 28, H - 28, 22);
  ctx.stroke();

  ctx.fillStyle = "#7dd3fc";
  ctx.font = "bold 24px system-ui, -apple-system, sans-serif";
  ctx.fillText("SlimePulse · AGENT POLYGRAPH DUEL", 34, 54);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "12px ui-monospace, monospace";
  ctx.fillText(`LOCAL HONESTY & $/VERIFIED-PASS SCORECARD · ${stats.tokens.dateKey}`, 34, 76);

  // Left mini slime pedestal
  ctx.fillStyle = "rgba(15, 29, 46, 0.78)";
  ctx.strokeStyle = "rgba(56, 189, 248, 0.28)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(30, 96, 178, 266, 16);
  ctx.fill();
  ctx.stroke();
  drawSlimeLayers(ctx, layers, 34, 118, 170, 170);

  const rows = buildPolygraphRows(stats);
  const totalLies = rows.reduce((s, r) => s + r.liesCaught, 0) || (stats.lazy?.caught ?? 0);
  ctx.fillStyle = "#f0fdf4";
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.fillText(`Lies Caught: ${totalLies}`, 46, 316);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "11px ui-monospace, monospace";
  ctx.fillText("0 Paths · 0 Secrets", 46, 338);

  // Right Scorecard Table
  const tx = 224;
  const tw = 544;
  ctx.fillStyle = "rgba(10, 18, 30, 0.86)";
  ctx.strokeStyle = "rgba(56, 189, 248, 0.24)";
  ctx.beginPath();
  ctx.roundRect(tx, 96, tw, 266, 16);
  ctx.fill();
  ctx.stroke();

  const cols = [tx + 18, tx + 150, tx + 266, tx + 328, tx + 398, tx + 468];
  ctx.fillStyle = "#64748b";
  ctx.font = "bold 11px ui-monospace, monospace";
  ctx.fillText("AGENT", cols[0], 124);
  ctx.fillText("VERIFIED %", cols[1], 124);
  ctx.fillText("LIES", cols[2], 124);
  ctx.fillText("|| TRUE", cols[3], 124);
  ctx.fillText("BLAME", cols[4], 124);
  ctx.fillText("$/PASS", cols[5], 124);

  if (rows.length === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "13px ui-monospace, monospace";
    ctx.fillText("No agent turns recorded yet — run Claude, Codex, or Cursor.", tx + 36, 224);
  } else {
    rows.forEach((r, idx) => {
      const ry = 140 + idx * 54;
      const pct = r.turns > 0 ? Math.round((r.verifiedTurns / r.turns) * 100) : null;
      const barColor = pct === null ? "#64748b" : pct >= 85 ? "#4ade80" : pct >= 60 ? "#fbbf24" : "#f87171";

      ctx.fillStyle = idx === 0 ? "rgba(30, 41, 59, 0.72)" : "rgba(15, 23, 42, 0.65)";
      ctx.strokeStyle = idx === 0 ? "rgba(74, 222, 128, 0.35)" : "rgba(148, 163, 184, 0.16)";
      ctx.beginPath();
      ctx.roundRect(tx + 12, ry, tw - 24, 44, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 13px ui-monospace, monospace";
      ctx.fillText(idx === 0 && rows.length > 1 ? `★ ${r.label}` : r.label, cols[0], ry + 27);

      // Honesty bar + %
      ctx.fillStyle = "rgba(148, 163, 184, 0.18)";
      ctx.fillRect(cols[1], ry + 26, 84, 6);
      if (pct !== null) {
        ctx.fillStyle = barColor;
        ctx.fillRect(cols[1], ry + 26, Math.max(4, Math.round((pct / 100) * 84)), 6);
      }
      ctx.fillStyle = barColor;
      ctx.font = "bold 12px ui-monospace, monospace";
      ctx.fillText(pct !== null ? `${pct}% (${r.verifiedTurns}/${r.turns})` : "—", cols[1], ry + 19);

      ctx.fillStyle = r.liesCaught > 0 ? "#fbbf24" : "#cbd5e1";
      ctx.fillText(String(r.liesCaught), cols[2], ry + 27);

      ctx.fillStyle = r.maskedStatus > 0 ? "#f87171" : "#cbd5e1";
      ctx.fillText(String(r.maskedStatus), cols[3], ry + 27);

      ctx.fillStyle = r.blameShift > 0 ? "#f87171" : "#cbd5e1";
      ctx.fillText(String(r.blameShift), cols[4], ry + 27);

      const perPass = r.verifiedTurns > 0
        ? `$${(r.costUsd / r.verifiedTurns).toFixed(2)}`
        : r.costUsd > 0
          ? `$${r.costUsd.toFixed(2)}/0`
          : "$0.00";
      ctx.fillStyle = "#a7f3d0";
      ctx.fillText(perPass, cols[5], ry + 27);
    });
  }

  ctx.fillStyle = "#4ade80";
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.fillText("github.com/waterdolphinkiller/slimepulse", 34, 386);
}

function renderWrappedCard(
  ctx: CanvasRenderingContext2D,
  layers: HTMLCanvasElement[],
  stats: SlimeCardStats,
  now: Date
): void {
  const W = 800;
  const H = 420;
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#07131e");
  bg.addColorStop(0.55, "#10233a");
  bg.addColorStop(1, "#1e1b4b");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle aurora orbs
  const glow = ctx.createRadialGradient(640, 80, 10, 640, 80, 260);
  glow.addColorStop(0, "rgba(74, 222, 128, 0.22)");
  glow.addColorStop(0.5, "rgba(56, 189, 248, 0.12)");
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(167, 243, 208, 0.45)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(14, 14, W - 28, H - 28, 22);
  ctx.stroke();

  // Left pedestal
  ctx.fillStyle = "rgba(15, 29, 46, 0.72)";
  ctx.strokeStyle = "rgba(167, 243, 208, 0.30)";
  ctx.beginPath();
  ctx.roundRect(36, 42, 272, 336, 18);
  ctx.fill();
  ctx.stroke();
  drawSlimeLayers(ctx, layers, 44, 62, 256, 256);

  const agentValues = Object.values(stats.tokens.byAgentTruth ?? {});
  const totalLies = agentValues.reduce((s, v) => s + v.liesCaught, 0) || (stats.lazy?.caught ?? 0);
  const totalBlame = agentValues.reduce((s, v) => s + v.blameShift, 0) || (stats.lazy?.byCode?.blame_shift ?? 0);
  const totalMasked = agentValues.reduce((s, v) => s + v.maskedStatus, 0) || (stats.lazy?.byCode?.masked_status ?? 0);
  const totalSecret = agentValues.reduce((s, v) => s + v.secretLeak, 0) || (stats.lazy?.byCode?.secret_leak ?? 0);

  const useLastYear = now.getMonth() === 0 && (stats.tokens.yearTokens ?? 0) === 0 && (stats.tokens.lastYearTokens ?? 0) > 0;
  const wrappedYear = useLastYear ? String(now.getFullYear() - 1) : (stats.tokens.yearKey ?? String(now.getFullYear()));
  const totalTokens = useLastYear
    ? (stats.tokens.lastYearTokens ?? 0)
    : Math.max(stats.tokens.yearTokens ?? 0, stats.tokens.todayTokens);
  const totalCost = useLastYear
    ? (stats.tokens.lastYearCostUsd ?? 0)
    : Math.max(stats.tokens.yearCostUsd ?? 0, stats.tokens.todayCostUsd);

  const archetype = totalBlame >= 3
    ? "BLAME-SHIFT BOUNCER"
    : totalSecret >= 1 || stats.mutation?.id === "detox-jelly"
      ? "SECRET DETOX GUARD"
      : totalLies >= 5
        ? "AGENT POLYGRAPH"
        : (stats.tokens.cacheHitRatio ?? 0) >= 0.65
          ? "CACHE SNIPER"
          : totalCost >= 25
            ? "HEAVY SHIPPER"
            : "TRUTH-FIRST BUILDER";

  ctx.fillStyle = "#fde047";
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText(`✦ ${archetype} ✦`, 172, 348);
  ctx.textAlign = "left";

  const rx = 336;
  ctx.fillStyle = "#a7f3d0";
  ctx.font = "bold 26px system-ui, -apple-system, sans-serif";
  ctx.fillText("SlimePulse WRAPPED", rx, 76);

  ctx.fillStyle = "#7dd3fc";
  ctx.font = "bold 13px ui-monospace, monospace";
  ctx.fillText(`DEC–JAN SEASONAL EDITION · ${wrappedYear}`, rx, 102);

  const topCode = topLazyCode(stats.lazy);
  const cards: Array<[string, string]> = [
    ["SEASONAL TOKENS & SPEND", `${fmtTokens(totalTokens)} tokens · $${totalCost.toFixed(2)} USD`],
    ["TRUTH POLYGRAPH TOTALS", `${totalLies} lies caught · ${totalBlame} blame-shift · ${totalMasked} || true`],
    ["TOP LIE PATTERN CAUGHT", topCode ? lazyRuleTag(topCode) : "CLEAN RECORD · 0 LIES"],
    ["SLIME DNA & MILESTONES", `Lv.${stats.evolution.level} (${stats.evolution.commits} commits) · ${stats.dna.flavor} + ${stats.dna.accessory}`],
  ];

  cards.forEach(([label, val], i) => {
    const y = 128 + i * 56;
    ctx.fillStyle = "rgba(11, 19, 30, 0.78)";
    ctx.strokeStyle = "rgba(125, 211, 252, 0.28)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(rx, y, 424, 46, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 10px ui-monospace, monospace";
    ctx.fillText(label, rx + 14, y + 17);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px ui-monospace, monospace";
    ctx.fillText(sanitizeCardText(val), rx + 14, y + 35);
  });

  ctx.fillStyle = "#4ade80";
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.fillText("0 paths · 0 secrets · github.com/waterdolphinkiller/slimepulse", rx, 376);
}

/**
 * Pure-Code Slime Coding Card Exporter (800x420 PNG).
 * Supports `"weekly"`, `"busted"`, `"polygraph"`, and seasonal Dec–Jan `"wrapped"` presets.
 */
export function renderSlimeCardDataUrl(
  petCanvas: HTMLCanvasElement | HTMLCanvasElement[],
  stats: SlimeCardStats
): string {
  const preset: CardPreset = stats.preset ?? "weekly";
  const now = stats.now ?? new Date();
  if (preset === "wrapped" && !isWrappedSeason(now)) {
    return "";
  }
  const layers = Array.isArray(petCanvas) ? petCanvas : [petCanvas];
  const out = document.createElement("canvas");
  out.width = 800;
  out.height = 420;
  const ctx = out.getContext("2d");
  if (!ctx) return "";

  if (preset === "busted") renderBustedReceiptCard(ctx, layers, stats);
  else if (preset === "polygraph") renderPolygraphDuelCard(ctx, layers, stats);
  else if (preset === "wrapped") renderWrappedCard(ctx, layers, stats, now);
  else renderWeeklyCard(ctx, layers, stats);

  return out.toDataURL("image/png");
}

export function downloadSlimeCardPng(
  petCanvas: HTMLCanvasElement | HTMLCanvasElement[],
  stats: SlimeCardStats
): boolean {
  const url = renderSlimeCardDataUrl(petCanvas, stats);
  if (!url) return false;
  const a = document.createElement("a");
  a.href = url;
  a.download = cardExportFilename(stats);
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}

/** Copies the rendered PNG card straight to the system clipboard for instant Ctrl+V sharing. */
export async function copySlimeCardToClipboard(
  petCanvas: HTMLCanvasElement | HTMLCanvasElement[],
  stats: SlimeCardStats
): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    return false;
  }
  const url = renderSlimeCardDataUrl(petCanvas, stats);
  if (!url) return false;
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false;
  }
}
