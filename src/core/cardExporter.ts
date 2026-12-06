import type { SlimeDNA } from "./types.ts";
import type { EvolutionState } from "./evolution.ts";
import type { TokenUsageState } from "./tokenTracker.ts";
import type { LazyStatsSnapshot } from "./lazyCatcher.ts";
import type { MutationBadge } from "./slimeIntelligence.ts";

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
}

/**
 * Pure-Code Weekly Slime Coding Card Exporter (800x420 PNG).
 * Composites the live optical translucent jelly canvas + XP/Token/Language stats
 * into a dark-glass shareable card ready for X / Reddit / Discord / GitHub README.
 */
export function renderSlimeCardDataUrl(
  petCanvas: HTMLCanvasElement | HTMLCanvasElement[],
  stats: SlimeCardStats
): string {
  // The desktop pet draws the jelly body on a WebGL canvas and the face on a 2D canvas on top;
  // pass both (body first) so the card shows the whole slime.
  const layers = Array.isArray(petCanvas) ? petCanvas : [petCanvas];
  const W = 800;
  const H = 420;
  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const ctx = out.getContext("2d");
  if (!ctx) return "";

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
  for (const layer of layers) {
    try {
      ctx.drawImage(layer, 43, 66, 280, 280);
    } catch {
      /* a layer that cannot be read (lost WebGL context) is skipped */
    }
  }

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
    const pillText = `${m.icon} ${m.title}`;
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
  const fmtTok = (n: number) =>
    n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${(n / 1_000).toFixed(1)}K` : String(n);

  const cacheTag = typeof stats.tokens.cacheHitRatio === "number" ? ` · ⚡${Math.round(stats.tokens.cacheHitRatio * 100)}%` : "";
  const metrics: Array<[string, string]> = [
    ["SLIME LEVEL", `Lv.${stats.evolution.level}  (${stats.evolution.xp} XP · ${stats.evolution.commits} commits)`],
    ["7D SPEND · TODAY", `7D $${weekCost.toFixed(2)} (${fmtTok(weekTokens)}) · Today $${stats.tokens.todayCostUsd.toFixed(2)}${cacheTag}`],
    ["LANGUAGE TINT", stats.evolution.activeLanguage.toUpperCase()],
    ["BELLY & DNA", `${stats.bellyCount}/3 capsules · ${stats.dna.flavor} + ${stats.dna.accessory}${stats.todayTaps && stats.todayTaps >= 100 ? ` · 🫧 ${stats.todayTaps.toLocaleString()} ripples` : ""}`],
  ];
  if (stats.lazy) {
    const { caught, sentBack } = stats.lazy;
    metrics.push(["TRUTH GUARD · CATCHES", caught ? `${caught} caught this week · ${sentBack} sent back` : "0 caught · all \"done\" claims backed by proof"]);
  }
  // Five rows fit above the footer when they are a little tighter.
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
    ctx.fillText(val, rx + 14, y + (five ? 31 : 34));

    // Render 7-day mini emerald sparkline bars on the right side of the 7D SPEND row.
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
  a.download = `slimepulse-card-${stats.tokens.dateKey}.png`;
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
