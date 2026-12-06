/**
 * Slime Lab: the settings window. Every change saves itself (the desktop slime picks it up through
 * the shared localStorage), the jar shows a live slime, and the Connect tab wires coding agents up
 * through the bundled hook installer.
 */
import { fill, mcpSnippetJson, MCP_SNIPPET_JSON, resolveLocale, type LocaleSetting } from "./core/i18n.ts";
import { CareCoach, CARE_KINDS, CARE_STORAGE_KEY, type CareKind, type CareSaved, type CareStyle } from "./core/careNudges.ts";
import { getLabStrings, type LabKey, type LabStrings } from "./core/labStrings.ts";
import { DEFAULT_CONFIG, type AppConfig, type CostCapEvent, type PetState, type SlimeAccessory, type SlimeFlavor } from "./core/types.ts";
import {
  emitAppEvent,
  getCostCapUsd,
  getCreatorMode,
  invokeSafe,
  isTauriEnv,
  listenAppEvent,
  setCostCapUsd,
  setCreatorMode,
  writeClipboardText,
} from "./bridge/tauriBridge.ts";
import {
  cardExportFilename,
  copySlimeCardToClipboard,
  downloadSlimeCardPng,
  isWrappedSeason,
  renderSlimeCardDataUrl,
  type BustedReceiptInfo,
  type CardPreset,
} from "./core/cardExporter.ts";
import { SlimeEvolutionEngine } from "./core/evolution.ts";
import { LazyStats, type LazyStatsSnapshot } from "./core/lazyCatcher.ts";
import { MutationTracker, computeSlimeMutation, type WeeklyHabitSnapshot } from "./core/slimeIntelligence.ts";
import { TokenStomachTracker } from "./core/tokenTracker.ts";
import { clampPetScale, migratePetScale, PET_SCALE_VERSION } from "./core/petSize.ts";
import { SlimeRenderer } from "./core/renderer.ts";
import { EvidenceEngine } from "./core/evidenceEngine.ts";
import { PetStateMachine } from "./core/stateMachine.ts";
import { SLIME_PALETTES } from "./core/slimeEngine.ts";
import { decodeDna, encodeDna } from "./core/dnaCode.ts";
import { askAi, AI_TEST_SNIPPET, PROVIDER_DEFAULTS } from "./core/aiCompanion.ts";
import {
  AGENT_FEATURES,
  AGENT_IDS,
  AGENT_NAMES,
  DETECT_IDS,
  connectArgs,
  connectionLevel,
  emptyStatus,
  needsNode,
  parseInstallerReply,
  removeArgs,
  statusArgs,
  testEventBody,
  toStatus,
  type AgentId,
  type AgentStatus,
  type Feature,
  type InstallerReply,
} from "./core/connect.ts";

const CONFIG_KEY = "slimepulse_config_v20";
const TAB_KEY = "slimepulse_lab_tab";
type Tab = "look" | "connect" | "habits" | "ai";
const TABS: Tab[] = ["look", "connect", "habits", "ai"];

function loadConfig(): AppConfig {
  try {
    const parsed = JSON.parse(localStorage.getItem(CONFIG_KEY) || "{}");
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      dna: { ...DEFAULT_CONFIG.dna, ...(parsed.dna || {}) },
      petScale: migratePetScale(parsed),
      petScaleVersion: PET_SCALE_VERSION,
    };
  } catch {
    return { ...DEFAULT_CONFIG, dna: { ...DEFAULT_CONFIG.dna } };
  }
}

function saveConfig(cfg: AppConfig): void {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
}

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const radioValue = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? "";
const setRadio = (name: string, value: string) => {
  for (const r of document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)) r.checked = r.value === value;
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Small DOM builder: text children are set as text, never parsed as HTML (file paths come from disk). */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | undefined> = {},
  ...children: Array<Node | string | null | false>
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === "class") el.className = String(v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

let cfg = loadConfig();
let t: LabStrings = getLabStrings(cfg.locale);

// ---------- elements ----------
const localeSel = byId<HTMLSelectElement>("locale-select");
const saveState = byId<HTMLSpanElement>("save-state");
const transInput = byId<HTMLInputElement>("translucency-range");
const bubbleInput = byId<HTMLInputElement>("bubble-range");
const dnaInput = byId<HTMLInputElement>("dna-code");
const dnaNote = byId<HTMLParagraphElement>("dna-note");
const autostartChk = byId<HTMLInputElement>("autostart-enabled");
const lockChk = byId<HTMLInputElement>("lock-position");
const ecoChk = byId<HTMLInputElement>("eco-mode");
const soundChk = byId<HTMLInputElement>("sound-enabled");
const rippleChk = byId<HTMLInputElement>("ripple-enabled");
const stealthChk = byId<HTMLInputElement>("meeting-stealth-enabled");
const nightChk = byId<HTMLInputElement>("night-glow-enabled");
const creatorChk = h("input", { id: "creator-mode-enabled", type: "checkbox", role: "switch" });
const creatorRow = h(
  "label",
  { class: "switch" },
  creatorChk,
  h("span", { class: "track", "aria-hidden": "true" }),
  h(
    "span",
    { class: "lbl" },
    h("span", { "data-t": "creatorMode" }, t.creatorMode),
    h("small", { "data-t": "creatorModeHint" }, t.creatorModeHint),
  ),
);
stealthChk.closest("label")?.after(creatorRow);
const loadInput = byId<HTMLInputElement>("load-threshold");
const budgetInput = byId<HTMLInputElement>("budget-alert-usd");
const costCapInput = h("input", { id: "max-session-usd", type: "number", min: "0", max: "500", step: "0.5" });
const costCapEnvNote = h("p", { class: "note warn" });
costCapEnvNote.hidden = true;
const costCapRow = h(
  "div",
  { class: "field-row" },
  h("label", { for: "max-session-usd", "data-t": "costCap" }, t.costCap),
  h(
    "div",
    { class: "stepper" },
    h("button", { type: "button", "data-step": "-1", "aria-label": "−1" }, "−"),
    h("span", { class: "unit" }, "$"),
    costCapInput,
    h("button", { type: "button", "data-step": "1", "aria-label": "+1" }, "+"),
  ),
);
const costCapHint = h("p", { class: "hint", "data-t": "costCapHint" }, t.costCapHint);
budgetInput.closest(".field-row")?.after(costCapRow, costCapHint, costCapEnvNote);

// Card & Clip Export Studio inside Look tab (0 paths, 0 secrets)
const wrappedOpen = isWrappedSeason();
const exportNote = h("p", { class: "note", role: "status" });
const presetRadio = (val: CardPreset, labelKey: LabKey, disabled = false) => {
  const input = h("input", {
    type: "radio",
    name: "card-preset",
    value: val,
    checked: val === "weekly",
    disabled,
  });
  return h(
    "label",
    { class: disabled ? "subdued" : undefined },
    input,
    h("span", { "data-t": labelKey }, t[labelKey]),
  );
};
const btnExportCard = h("button", { type: "button", class: "btn primary", "data-t": "exportCardPng" }, t.exportCardPng);
const btnCopyCard = h("button", { type: "button", class: "btn ghost", "data-t": "copyCardPng" }, t.copyCardPng);
const btnExportClip = h("button", { type: "button", class: "btn ghost", "data-t": "exportBustClip" }, t.exportBustClip);
const exportStudioCard = h(
  "div",
  { class: "card export-studio" },
  h("h3", { "data-t": "exportStudioTitle" }, t.exportStudioTitle),
  h("p", { class: "hint", "data-t": "exportStudioHint" }, t.exportStudioHint),
  h(
    "div",
    { class: "seg compact" },
    presetRadio("weekly", "presetWeekly"),
    presetRadio("busted", "presetBusted"),
    presetRadio("polygraph", "presetPolygraph"),
    presetRadio("wrapped", wrappedOpen ? "presetWrapped" : "presetWrappedOff", !wrappedOpen),
  ),
  h("div", { class: "actions" }, btnExportCard, btnCopyCard, btnExportClip),
  exportNote,
);
byId("panel-look").append(exportStudioCard);
const pomoInput = byId<HTMLInputElement>("pomo-minutes");
const waterInput = byId<HTMLInputElement>("water-minutes");
const cupsEl = byId<HTMLParagraphElement>("care-cups");
const endpointInput = byId<HTMLInputElement>("ai-endpoint");
const modelInput = byId<HTMLInputElement>("ai-model");
const keyInput = byId<HTMLInputElement>("ai-key");
const keyHint = byId<HTMLElement>("ai-key-hint");
const aiResult = byId<HTMLSpanElement>("ai-result");
const agentListEl = byId<HTMLDivElement>("agent-list");

function setNote(el: HTMLElement, text: string, kind: "ok" | "bad" | "warn" | "" = "") {
  el.textContent = text;
  el.className = `note${kind ? ` ${kind}` : ""}`;
}

// ---------- text ----------
function applyTexts(): void {
  document.documentElement.lang = localeSel.value === "auto" ? navigator.language || "en" : localeSel.value;
  document.title = t.title;
  for (const el of document.querySelectorAll<HTMLElement>("[data-t]")) {
    const key = el.dataset.t as LabKey;
    if (key in t) el.textContent = t[key];
  }
  updateKeyHint();
  renderCups();
  renderAllCards();
  renderMcpSnippet();
  void checkWebhook();
  renderNodeStatus();
}

// ---------- colour ----------
function applyJelly(): void {
  const pal = SLIME_PALETTES[cfg.dna.flavor] ?? SLIME_PALETTES["classic-green"];
  document.documentElement.style.setProperty("--jelly", pal.midBody.join(" "));
  document.documentElement.style.setProperty("--jelly-deep", pal.rimStroke.join(" "));
}

// ---------- form <-> config ----------
function fillForm(): void {
  localeSel.value = cfg.locale;
  setRadio("flavor", cfg.dna.flavor);
  setRadio("accessory", cfg.dna.accessory);
  setRadio("scale", String(cfg.petScale));
  transInput.value = String(cfg.dna.translucency);
  bubbleInput.value = String(cfg.dna.bubbleDensity);
  if (document.activeElement !== dnaInput) dnaInput.value = encodeDna(cfg.dna);
  lockChk.checked = cfg.lockPosition;
  ecoChk.checked = cfg.ecoMode;
  soundChk.checked = cfg.enableSoundEffects;
  rippleChk.checked = cfg.enableTypingRipples;
  setRadio("ambient", cfg.ambientSound);
  stealthChk.checked = cfg.autoMeetingStealth;
  creatorChk.checked = cfg.creatorMode;
  nightChk.checked = cfg.autoNightGlow;
  loadInput.value = String(cfg.highLoadThreshold);
  budgetInput.value = String(cfg.budgetAlertUsd);
  costCapInput.value = String(cfg.maxSessionUsd ?? 0);
  pomoInput.value = String(cfg.pomodoroMinutes);
  setRadio("care", cfg.careStyle);
  waterInput.value = String(cfg.waterMinutes);
  setRadio("provider", cfg.aiProvider);
  endpointInput.value = cfg.aiEndpoint;
  modelInput.value = cfg.aiModel;
  keyInput.value = cfg.aiApiKey;
  updateKeyHint();
}

function readForm(): void {
  cfg = {
    ...cfg,
    locale: localeSel.value as LocaleSetting,
    petScale: clampPetScale(radioValue("scale") || cfg.petScale),
    petScaleVersion: PET_SCALE_VERSION,
    dna: {
      version: 1,
      flavor: (radioValue("flavor") || cfg.dna.flavor) as SlimeFlavor,
      accessory: (radioValue("accessory") || cfg.dna.accessory) as SlimeAccessory,
      translucency: clamp(Number(transInput.value) || cfg.dna.translucency, 0.45, 0.9),
      bubbleDensity: clamp(Math.round(Number(bubbleInput.value) || cfg.dna.bubbleDensity), 3, 14),
    },
    lockPosition: lockChk.checked,
    ecoMode: ecoChk.checked,
    enableSoundEffects: soundChk.checked,
    enableTypingRipples: rippleChk.checked,
    ambientSound: (radioValue("ambient") || cfg.ambientSound) as AppConfig["ambientSound"],
    autoMeetingStealth: stealthChk.checked,
    creatorMode: creatorChk.checked,
    autoNightGlow: nightChk.checked,
    highLoadThreshold: clamp(Number(loadInput.value) || 75, 20, 99),
    budgetAlertUsd: clamp(Number(budgetInput.value) || 2, 0.5, 100),
    maxSessionUsd: clamp(Number(costCapInput.value) || 0, 0, 500),
    pomodoroMinutes: clamp(Math.round(Number(pomoInput.value) || 45), 5, 180),
    careStyle: (radioValue("care") || cfg.careStyle) as CareStyle,
    waterMinutes: clamp(Math.round(Number(waterInput.value) || 60), 15, 240),
    aiProvider: (radioValue("provider") || cfg.aiProvider) as AppConfig["aiProvider"],
    aiEndpoint: endpointInput.value.trim(),
    aiModel: modelInput.value.trim(),
    aiApiKey: keyInput.value.trim(),
  };
}

let saveTimer = 0;
let lastSaved = "";
function scheduleSave(): void {
  saveState.textContent = t.saving;
  saveState.className = "save-state";
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveConfig(cfg);
    lastSaved = JSON.stringify(cfg);
    saveState.textContent = `✓ ${t.saved}`;
    saveState.className = "save-state saved";
  }, 250);
}

function onFormChange(): void {
  readForm();
  applyJelly();
  renderer?.setDNA(cfg.dna);
  if (document.activeElement !== dnaInput) dnaInput.value = encodeDna(cfg.dna);
  scheduleSave();
}

// ---------- live preview ----------
const labCanvas = byId<HTMLCanvasElement>("lab-canvas");
const jarGlass = document.querySelector<HTMLDivElement>(".jar-glass")!;
const jarSay = byId<HTMLParagraphElement>("jar-say");
let renderer: SlimeRenderer | null = null;
try {
  renderer = new SlimeRenderer(labCanvas);
  renderer.setDNA(cfg.dna);
  renderer.enableTypingRipples = false;
} catch {
  renderer = null; // no canvas support: the Lab still works without the jar
}
// The jar is a preview: it never dozes off, so flavour and hat changes stay visible.
const fsm = new PetStateMachine(cfg.highLoadThreshold, Number.POSITIVE_INFINITY);
const labEvidence = new EvidenceEngine();
let lastFrame = performance.now();
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function frame(now: number): void {
  const dt = Math.min(64, now - lastFrame);
  lastFrame = now;
  if (renderer && !document.hidden) {
    const snap = fsm.tick(Date.now());
    renderer.render(snap, reducedMotion ? 0 : now, reducedMotion ? 0 : dt);
    const say = snap.bubbleText ?? "";
    if (jarSay.textContent !== say) jarSay.textContent = say;
    jarSay.hidden = !say;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function jarPoint(e: PointerEvent): { x: number; y: number } {
  const r = labCanvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * labCanvas.width, y: ((e.clientY - r.top) / r.height) * labCanvas.height };
}
jarGlass.addEventListener("pointermove", (e) => {
  const p = jarPoint(e);
  renderer?.setCursorLook(p.x, p.y);
});
jarGlass.addEventListener("pointerleave", () => renderer?.setCursorLook(labCanvas.width / 2, labCanvas.height * 0.56));
let petTimer = 0;
jarGlass.addEventListener("click", () => {
  fsm.setPetting(true);
  window.clearTimeout(petTimer);
  petTimer = window.setTimeout(() => fsm.setPetting(false), 1200);
});

let demoTimer = 0;
for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-demo]")) {
  btn.addEventListener("click", () => {
    const state = btn.dataset.demo as PetState;
    fsm.dismissApproval();
    const label =
      state === "TASK_DONE"
        ? t.demoDoneSay
        : state === "NEED_APPROVAL"
          ? t.demoAlertSay
          : state === "LAZY_SUSPECT"
            ? t.demoSuspectSay
            : undefined;
    if (state === "LAZY_SUSPECT") {
      const ev = labEvidence.setDemoState("amber");
      renderer?.setV2Overlay({ evidenceConclusion: ev.conclusion, evidenceActive: ev.activeSessions, evidencePearls: ev.pearls });
    }
    fsm.handleAgentEvent({ state, label, durationMs: 3500 });
    window.clearTimeout(demoTimer);
    if (state === "NEED_APPROVAL") demoTimer = window.setTimeout(() => fsm.dismissApproval(), 3500);
  });
}

for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-core]")) {
  btn.addEventListener("click", () => {
    const core = btn.dataset.core as "green" | "gray" | "amber" | "red";
    const ev = labEvidence.setDemoState(core);
    renderer?.setV2Overlay({ evidenceConclusion: ev.conclusion, evidenceActive: ev.activeSessions, evidencePearls: ev.pearls });
    const sayMap = {
      green: t.coreGreenSay,
      gray: t.coreGraySay,
      amber: t.coreAmberSay,
      red: t.coreRedSay,
    };
    fsm.dismissApproval();
    fsm.showBubble(sayMap[core], 4200);
  });
}

// ---------- slime care ----------
function careSaved(): CareSaved {
  try {
    return JSON.parse(localStorage.getItem(CARE_STORAGE_KEY) || "{}") as CareSaved;
  } catch {
    return {};
  }
}

/** "Water today: 2 cups" from the count the desktop slime keeps. */
function renderCups(): void {
  const coach = new CareCoach({ style: cfg.careStyle, sitMinutes: cfg.pomodoroMinutes, waterMinutes: cfg.waterMinutes }, careSaved());
  cupsEl.textContent = fill(t.cupsToday, { n: String(coach.cupsToday(new Date())) });
}

// 💬 in the jar: a random line in the chosen style and language, so you can hear what you picked.
const careSampler = new CareCoach({ style: cfg.careStyle, sitMinutes: cfg.pomodoroMinutes, waterMinutes: cfg.waterMinutes });
const DEMO_VALUES: Partial<Record<CareKind, Record<string, number>>> = { sit1: { mins: 45 }, sit2: { mins: 75 }, sit3: { mins: 105 }, drank: { n: 3 } };
let lastDemoKind: CareKind | null = null;
byId("demo-care").addEventListener("click", () => {
  careSampler.setOptions({ style: cfg.careStyle });
  const kinds = CARE_KINDS.filter((k) => k !== lastDemoKind);
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  lastDemoKind = kind;
  const line = careSampler.sample(kind, resolveLocale(cfg.locale), { agent: "Claude", ...(DEMO_VALUES[kind] ?? {}) });
  fsm.dismissApproval();
  fsm.showBubble(line, 5000);
});

// ---------- tabs ----------
const tabButtons = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];

function selectTab(tab: Tab, focus = false): void {
  for (const b of tabButtons) {
    const on = b.dataset.tab === tab;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  }
  for (const name of TABS) byId(`panel-${name}`).hidden = name !== tab;
  try {
    localStorage.setItem(TAB_KEY, tab);
  } catch {
    /* private mode: the tab just isn't remembered */
  }
  if (tab === "connect") void refreshConnect();
}

for (const b of tabButtons) {
  b.addEventListener("click", () => selectTab(b.dataset.tab as Tab));
  b.addEventListener("keydown", (e) => {
    const i = tabButtons.indexOf(b);
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    selectTab(tabButtons[(i + step + tabButtons.length) % tabButtons.length].dataset.tab as Tab, true);
  });
}

function initialTab(): Tab {
  const hash = location.hash.slice(1) as Tab;
  if (TABS.includes(hash)) return hash;
  try {
    const saved = localStorage.getItem(TAB_KEY) as Tab | null;
    if (saved && TABS.includes(saved)) return saved;
  } catch {
    /* ignore */
  }
  return "look";
}

// ---------- look: share code ----------
byId("btn-copy-dna").addEventListener("click", async () => {
  const ok = await writeClipboardText(encodeDna(cfg.dna));
  setNote(dnaNote, ok ? t.shareCopied : t.copyFailed, ok ? "ok" : "bad");
});
const applyDnaCode = () => {
  const dna = decodeDna(dnaInput.value);
  if (!dna) {
    setNote(dnaNote, t.shareBad, "bad");
    return;
  }
  cfg = { ...cfg, dna };
  fillForm();
  dnaInput.value = encodeDna(dna);
  onFormChange();
  setNote(dnaNote, t.shareApplied, "ok");
};
byId("btn-import-dna").addEventListener("click", applyDnaCode);
dnaInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") applyDnaCode();
});

// ---------- habits: steppers ----------
for (const btn of document.querySelectorAll<HTMLButtonElement>(".stepper button[data-step]")) {
  btn.addEventListener("click", () => {
    const input = btn.parentElement!.querySelector<HTMLInputElement>("input")!;
    const next = (Number(input.value) || 0) + Number(btn.dataset.step);
    input.value = String(clamp(Math.round(next * 10) / 10, Number(input.min), Number(input.max)));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
for (const input of [loadInput, budgetInput, costCapInput, pomoInput, waterInput]) {
  input.addEventListener("change", () => {
    const raw = Number(input.value);
    const val = Number.isFinite(raw) ? raw : Number(input.min);
    input.value = String(clamp(val, Number(input.min), Number(input.max)));
    onFormChange();
  });
}

// ---------- look: card & clip export studio ----------
function buildLabCardStats(preset: CardPreset) {
  const safeObj = <T>(key: string, fallback: T): T => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? ({ ...fallback, ...JSON.parse(raw) } as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const safeArr = (key: string): unknown[] => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const evo = new SlimeEvolutionEngine(safeObj("slimepulse_evo_v20", {})).getSnapshot();
  const tok = new TokenStomachTracker(cfg.budgetAlertUsd, safeObj("slimepulse_tokens_v20", {})).getSnapshot();
  const lazySnap = new LazyStats(safeObj<Partial<LazyStatsSnapshot>>("slimepulse_lazy_v62", {})).getSnapshot();
  const mutSnap = new MutationTracker(safeObj<Partial<WeeklyHabitSnapshot>>("slimepulse_mutations_v63", {})).getSnapshot();
  let busted: BustedReceiptInfo | undefined;
  try {
    const raw = localStorage.getItem("slimepulse_last_busted_v65");
    if (raw) busted = JSON.parse(raw) as BustedReceiptInfo;
  } catch {
    busted = undefined;
  }
  return {
    dna: cfg.dna,
    evolution: evo,
    tokens: tok,
    bellyCount: safeArr("slimepulse_belly_v20").length,
    todayTaps: mutSnap.todayTaps,
    lazy: lazySnap,
    mutation: computeSlimeMutation(mutSnap, lazySnap),
    preset,
    busted,
  };
}

function selectedCardPreset(): CardPreset {
  const v = radioValue("card-preset") as CardPreset;
  if (v === "busted" || v === "polygraph" || v === "wrapped") return v;
  return "weekly";
}

btnExportCard.addEventListener("click", async () => {
  const preset = selectedCardPreset();
  if (preset === "wrapped" && !isWrappedSeason()) {
    setNote(exportNote, t.exportFail, "warn");
    return;
  }
  const layers = renderer ? renderer.getLayers() : [labCanvas];
  const stats = buildLabCardStats(preset);
  let ok = false;
  if (tauri) {
    const dataUrl = renderSlimeCardDataUrl(layers, stats);
    if (dataUrl) {
      try {
        const saved = await invokeSafe<string>("save_card_png", {
          filename: cardExportFilename(stats),
          base64Png: dataUrl,
        });
        ok = Boolean(saved);
      } catch {
        ok = false;
      }
    }
  }
  if (!ok) ok = downloadSlimeCardPng(layers, stats);
  setNote(exportNote, ok ? t.exportDone : t.exportFail, ok ? "ok" : "bad");
});

btnCopyCard.addEventListener("click", async () => {
  const preset = selectedCardPreset();
  if (preset === "wrapped" && !isWrappedSeason()) {
    setNote(exportNote, t.exportFail, "warn");
    return;
  }
  const layers = renderer ? renderer.getLayers() : [labCanvas];
  const ok = await copySlimeCardToClipboard(layers, buildLabCardStats(preset));
  setNote(exportNote, ok ? t.exportCopied : t.copyFailed, ok ? "ok" : "bad");
});

btnExportClip.addEventListener("click", async () => {
  if (tauri) {
    await emitAppEvent("slimepulse://export-clip", { format: "gif" });
    setNote(exportNote, t.clipRequested, "ok");
  } else {
    setNote(exportNote, t.desktopOnly, "warn");
  }
});

// ---------- AI ----------
function updateKeyHint(): void {
  const provider = radioValue("provider") || cfg.aiProvider;
  keyHint.textContent = provider === "ollama" ? t.apiKeyNone : t.apiKeyHint;
  keyInput.placeholder = provider === "anthropic" ? "sk-ant-…" : provider === "openai" ? "sk-…" : "";
  endpointInput.placeholder = PROVIDER_DEFAULTS[provider as AppConfig["aiProvider"]]?.endpoint ?? "";
  modelInput.placeholder = PROVIDER_DEFAULTS[provider as AppConfig["aiProvider"]]?.model ?? "";
}

for (const r of document.querySelectorAll<HTMLInputElement>('input[name="provider"]')) {
  r.addEventListener("change", () => {
    // Swap in the new provider's defaults unless the user typed their own endpoint or model.
    const known = Object.values(PROVIDER_DEFAULTS);
    const next = PROVIDER_DEFAULTS[r.value as AppConfig["aiProvider"]];
    const legacyAnthropic = "https://api.anthropic.com/v1/messages";
    if (!endpointInput.value.trim() || known.some((d) => d.endpoint === endpointInput.value.trim()) || endpointInput.value.trim() === legacyAnthropic) {
      endpointInput.value = next.endpoint;
    }
    if (!modelInput.value.trim() || known.some((d) => d.model === modelInput.value.trim())) modelInput.value = next.model;
    updateKeyHint();
    setNote(aiResult, "");
  });
}

byId<HTMLButtonElement>("btn-ai-test").addEventListener("click", async (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  readForm();
  btn.disabled = true;
  setNote(aiResult, t.aiTesting);
  try {
    const reply = await askAi(AI_TEST_SNIPPET, cfg);
    const short = reply.replace(/\s+/g, " ").slice(0, 140);
    setNote(aiResult, fill(t.aiOk, { reply: short + (reply.length > 140 ? "…" : "") }), "ok");
  } catch (err) {
    setNote(aiResult, fill(t.aiFail, { error: err instanceof Error ? err.message : String(err) }), "bad");
  } finally {
    btn.disabled = false;
  }
});

// ---------- connect ----------
const tauri = isTauriEnv();
const AGENT_LOOK: Record<AgentId, { mono: string; color: string }> = {
  claude: { mono: "CC", color: "#b4552d" },
  codex: { mono: "Cx", color: "#3f6fd8" },
  gemini: { mono: "G", color: "#7c4dce" },
  cursor: { mono: "Cu", color: "#3a4452" },
  windsurf: { mono: "Ws", color: "#0f766e" },
  antigravity: { mono: "Ag", color: "#2563eb" },
  cline: { mono: "Cl", color: "#9333ea" },
};

let nodeVersion: string | null = null;
let nodeChecked = false;
let mcpPath: string | null = null;
const statuses = new Map<AgentId, AgentStatus>(AGENT_IDS.map((a) => [a, emptyStatus(a)]));
const detected = new Map<AgentId, boolean>();
const cardNotes = new Map<AgentId, { text: string; kind: "ok" | "bad" | "warn" | "" }>();
const backups = new Map<AgentId, string>();
const busy = new Set<AgentId>();

interface InstallerRun {
  ok: boolean;
  stdout: string;
  stderr: string;
}

async function runInstaller(args: string[]): Promise<InstallerReply> {
  try {
    const out = await invokeSafe<InstallerRun>("run_agent_installer", { args });
    if (!out) return { ok: false, error: t.desktopOnly };
    return parseInstallerReply(out.stdout, out.stderr);
  } catch (err) {
    const msg = String(err);
    return { ok: false, error: msg === "node-missing" ? t.nodeMissing : msg };
  }
}

async function refreshStatus(agent: AgentId): Promise<void> {
  if (!tauri) return;
  if (nodeVersion) {
    const reply = await runInstaller(statusArgs(agent));
    statuses.set(agent, toStatus(agent, reply));
    if (!reply.ok) cardNotes.set(agent, { text: fill(t.changeFailed, { error: reply.error }), kind: "bad" });
  } else if (agent === "claude") {
    const on = await invokeSafe<boolean>("check_claude_code_hooks").catch(() => false);
    statuses.set(agent, { ...emptyStatus(agent), events: Boolean(on) });
  }
}

let connectLoaded = false;
async function refreshConnect(): Promise<void> {
  if (connectLoaded) return;
  connectLoaded = true;
  void checkWebhook();
  if (!tauri) {
    byId("desktop-only").hidden = false;
    renderAllCards();
    return;
  }
  const [version, path, agents] = await Promise.all([
    invokeSafe<string | null>("node_version").catch(() => null),
    invokeSafe<string | null>("mcp_server_path").catch(() => null),
    invokeSafe<Array<{ id: string; detected: boolean }>>("detect_installed_agents").catch(() => null),
  ]);
  nodeVersion = version ?? null;
  nodeChecked = true;
  mcpPath = path ?? null;
  for (const a of AGENT_IDS) detected.set(a, Boolean(agents?.find((d) => d.id === DETECT_IDS[a])?.detected));
  byId("opencode-note").hidden = !agents?.find((d) => d.id === "opencode")?.detected;
  renderNodeStatus();
  renderMcpSnippet();
  renderAllCards();
  await Promise.all(AGENT_IDS.map(refreshStatus));
  renderAllCards();
}

async function checkWebhook(): Promise<void> {
  const pill = byId("hook-status");
  const text = pill.querySelector(".txt")!;
  const port = cfg.webhookPort;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) throw new Error(String(res.status));
    pill.className = "pill ok";
    text.textContent = fill(t.listening, { port: String(port) });
  } catch {
    pill.className = "pill bad";
    text.textContent = fill(t.notListening, { port: String(port) });
  }
}

function renderNodeStatus(): void {
  const pill = byId("node-status");
  if (!nodeChecked) {
    pill.hidden = true;
    return;
  }
  pill.hidden = false;
  pill.className = nodeVersion ? "pill ok" : "pill warn";
  pill.querySelector(".txt")!.textContent = nodeVersion ? fill(t.nodeOk, { version: nodeVersion }) : t.nodeMissing;
  byId("node-get").hidden = Boolean(nodeVersion);
}

function renderMcpSnippet(): void {
  byId("mcp-snippet").textContent = mcpPath ? mcpSnippetJson(mcpPath) : MCP_SNIPPET_JSON;
}

/** Turns one part on or off for one agent. Claude Code's reactions use the app's own curl hooks. */
async function setFeature(agent: AgentId, feature: Feature, on: boolean, block = false): Promise<InstallerReply> {
  if (agent === "claude" && feature === "events" && (on || !nodeVersion)) {
    try {
      if (on) {
        const res = await invokeSafe<{ settingsPath: string; backupPath?: string | null }>("install_claude_code_hooks", { port: cfg.webhookPort });
        return { ok: true, file: res?.settingsPath, backup: res?.backupPath ?? null, changed: true };
      }
      await invokeSafe("uninstall_claude_code_hooks");
      return { ok: true, changed: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }
  return runInstaller(on ? connectArgs(agent, [feature], block) : removeArgs(agent, [feature]));
}

async function act(agent: AgentId, work: () => Promise<InstallerReply[]>, connecting: boolean): Promise<void> {
  busy.add(agent);
  cardNotes.set(agent, { text: connecting ? t.connecting : "…", kind: "" });
  renderCard(agent);
  const replies = await work();
  const failed = replies.find((r): r is { ok: false; error: string } => !r.ok);
  const backup = replies.map((r) => (r.ok && typeof r.backup === "string" ? r.backup : "")).find(Boolean);
  if (backup) backups.set(agent, backup);
  await refreshStatus(agent);
  if (failed) cardNotes.set(agent, { text: fill(t.changeFailed, { error: failed.error }), kind: "bad" });
  else if (connecting) cardNotes.set(agent, { text: t[`next.${agent}` as LabKey], kind: agent === "codex" ? "warn" : "ok" });
  else cardNotes.delete(agent);
  busy.delete(agent);
  renderCard(agent);
}

/** Features the card can switch on right now (Node.js permitting). */
function available(agent: AgentId): Feature[] {
  return AGENT_FEATURES[agent].filter((f) => nodeVersion || !needsNode(agent, f));
}

function connectAll(agent: AgentId): Promise<void> {
  const status = statuses.get(agent)!;
  return act(agent, async () => {
    const replies: InstallerReply[] = [];
    let missing = available(agent).filter((f) => !status[f]);
    if (status.stale.length) {
      // Hooks pointing at moved files: take SlimePulse out and put back what was on, with new paths.
      const wasOn = available(agent).filter((f) => status[f]);
      replies.push(await runInstaller(removeArgs(agent)));
      missing = [...new Set([...wasOn, ...missing])];
    }
    if (agent === "claude" && missing.includes("events")) {
      replies.push(await setFeature(agent, "events", true));
      missing = missing.filter((f) => f !== "events");
    }
    if (missing.length) replies.push(await runInstaller(connectArgs(agent, missing, status.lazyBlock)));
    return replies;
  }, true);
}

function disconnectAll(agent: AgentId): Promise<void> {
  return act(agent, async () => {
    if (agent === "claude" && !nodeVersion) return [await setFeature(agent, "events", false)];
    return [await runInstaller(removeArgs(agent))];
  }, false);
}

async function sendTest(agent: AgentId): Promise<void> {
  try {
    const res = await fetch(`http://127.0.0.1:${cfg.webhookPort}/claude-hook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: testEventBody(agent, fill(t.testSay, { agent: AGENT_NAMES[agent] })),
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) throw new Error(String(res.status));
    cardNotes.set(agent, { text: t.testSent, kind: "ok" });
  } catch {
    cardNotes.set(agent, { text: t.testFail, kind: "bad" });
  }
  renderCard(agent);
}

function featureSwitch(agent: AgentId, feature: Feature | "block", status: AgentStatus): HTMLLIElement {
  const nodeBlocked = tauri && nodeChecked && feature !== "block" && !nodeVersion && needsNode(agent, feature);
  const checked = feature === "block" ? status.lazyBlock : status[feature];
  const input = h("input", {
    type: "checkbox",
    role: "switch",
    checked: checked,
    disabled: !tauri || busy.has(agent) || nodeBlocked || (feature === "block" && !nodeVersion),
  });
  input.addEventListener("change", () => {
    const on = input.checked;
    void act(agent, async () => {
      if (feature === "block") return [await runInstaller(connectArgs(agent, ["lazy"], on))];
      return [await setFeature(agent, feature, on, feature === "lazy" && status.lazyBlock)];
    }, on && feature !== "block");
  });
  return h(
    "li",
    { class: feature === "block" ? "sub" : undefined },
    h(
      "label",
      { class: "switch" },
      input,
      h("span", { class: "track", "aria-hidden": "true" }),
      h(
        "span",
        { class: "lbl" },
        h("span", {}, t[`feat.${feature}` as LabKey], nodeBlocked ? h("span", { class: "tag" }, ` · ${t.needsNode}`) : null),
        h("small", {}, t[`featHint.${feature}` as LabKey]),
      ),
    ),
  );
}

function renderCard(agent: AgentId): void {
  const status = statuses.get(agent)!;
  const level = connectionLevel(status);
  const look = AGENT_LOOK[agent];
  const isBusy = busy.has(agent);
  const feats = h("ul", { class: "feats" });
  for (const f of AGENT_FEATURES[agent]) {
    feats.append(featureSwitch(agent, f, status));
    if (f === "lazy" && status.lazy) feats.append(featureSwitch(agent, "block", status));
  }

  const actions = h("div", { class: "actions" });
  const canAdd = available(agent).some((f) => !status[f]);
  if (tauri && (canAdd || status.stale.length)) {
    const btn = h("button", { type: "button", class: "btn primary", disabled: !tauri || isBusy }, status.stale.length ? t.reconnect : t.connect);
    btn.addEventListener("click", () => void connectAll(agent));
    actions.append(btn);
  }
  if (level !== "none" && AGENT_FEATURES[agent].includes("events")) {
    const btn = h("button", { type: "button", class: "btn ghost", disabled: isBusy }, t.test);
    btn.addEventListener("click", () => void sendTest(agent));
    actions.append(btn);
  }
  if (level !== "none") {
    const btn = h("button", { type: "button", class: "btn ghost danger", disabled: !tauri || isBusy }, t.disconnect);
    btn.addEventListener("click", () => void disconnectAll(agent));
    actions.append(btn);
  }

  const note = cardNotes.get(agent) ?? (status.stale.length ? { text: t.stale, kind: "warn" as const } : null);
  const backup = backups.get(agent);
  const found = detected.get(agent);
  let heartbeatNode: HTMLElement | null = null;
  if (level !== "none") {
    if (status.lastHeartbeatAt) {
      const parsedMs = /^\d+$/.test(status.lastHeartbeatAt) ? Number(status.lastHeartbeatAt) * 1000 : Date.parse(status.lastHeartbeatAt);
      const mins = Number.isFinite(parsedMs) ? Math.max(0, Math.round((Date.now() - parsedMs) / 60_000)) : 0;
      const ago = mins < 1 ? "<1m" : mins < 60 ? `${mins}m` : `${Math.round(mins / 60)}h`;
      heartbeatNode = h("p", { class: "note ok" }, `💓 ${fill(t.heartbeatLive, { ago })}`);
    } else {
      heartbeatNode = h("p", { class: "note" }, `○ ${t.heartbeatNone}`);
    }
  }
  const card = h(
    "article",
    { class: `agent${isBusy ? " busy" : ""}`, "data-agent": agent, "data-level": level, "aria-busy": isBusy ? "true" : undefined },
    h(
      "header",
      {},
      h("span", { class: "agent-icon", style: `--agent-color: ${look.color}`, "aria-hidden": "true" }, look.mono),
      h("div", {}, h("h3", {}, AGENT_NAMES[agent]), found === undefined ? null : h("span", { class: "found" }, found ? `● ${t.found}` : `○ ${t.notFound}`)),
      h("span", { class: "level" }, level === "full" ? t.levelFull : level === "partial" ? t.levelPartial : t.levelNone),
    ),
    feats,
    actions.childElementCount ? actions : null,
    heartbeatNode,
    note ? h("p", { class: `note ${note.kind}`, role: "status" }, note.text) : null,
    status.file ? h("p", { class: "file" }, `${t.configFile}: `, h("code", {}, status.file)) : null,
    backup ? h("p", { class: "file" }, `${t.backupFile}: `, h("code", {}, backup)) : null,
  );
  const old = agentListEl.querySelector(`[data-agent="${agent}"]`);
  if (old) old.replaceWith(card);
  else agentListEl.append(card);
}

function renderAllCards(): void {
  for (const a of AGENT_IDS) renderCard(a);
}

byId("btn-copy-mcp").addEventListener("click", async () => {
  const ok = await writeClipboardText(byId("mcp-snippet").textContent || "");
  setNote(byId("mcp-note"), ok ? t.mcpCopied : t.copyFailed, ok ? "ok" : "bad");
});

// ---------- wiring ----------
localeSel.addEventListener("change", () => {
  readForm();
  t = getLabStrings(cfg.locale);
  applyTexts();
  scheduleSave();
});

autostartChk.disabled = !tauri;
if (tauri) {
  void invokeSafe<boolean>("get_autostart_enabled")
    .then((on) => {
      if (typeof on === "boolean") autostartChk.checked = on;
    })
    .catch(() => {});
}
autostartChk.addEventListener("change", (e) => {
  e.stopPropagation();
  const want = autostartChk.checked;
  autostartChk.disabled = true;
  void invokeSafe<boolean>("set_autostart_enabled", { enabled: want })
    .then((actual) => {
      autostartChk.checked = typeof actual === "boolean" ? actual : want;
      saveState.textContent = `✓ ${t.saved}`;
      saveState.className = "save-state saved";
    })
    .catch(() => {
      autostartChk.checked = !want;
    })
    .finally(() => {
      autostartChk.disabled = false;
    });
});

for (const panel of ["panel-look", "panel-habits", "panel-ai"]) {
  byId(panel).addEventListener("input", (e) => {
    if (e.target === dnaInput || e.target === autostartChk || (e.target as HTMLInputElement)?.name === "card-preset") return;
    onFormChange();
  });
  byId(panel).addEventListener("change", (e) => {
    if (e.target === dnaInput || e.target === autostartChk || (e.target as HTMLInputElement)?.name === "card-preset") return;
    onFormChange();
  });
}

// The desktop slime changes the config too (night mode, absorbed colours): follow along.
window.addEventListener("storage", (e) => {
  if (e.key === CARE_STORAGE_KEY) {
    renderCups(); // a cup was counted on the desktop
    return;
  }
  if (e.key !== CONFIG_KEY || !e.newValue || e.newValue === lastSaved) return;
  cfg = loadConfig();
  t = getLabStrings(cfg.locale);
  fillForm();
  applyJelly();
  renderer?.setDNA(cfg.dna);
});

void listenAppEvent<{ tab?: string }>("slimepulse://lab-tab", (payload) => {
  const tab = payload?.tab as Tab;
  if (TABS.includes(tab)) selectTab(tab);
});

if (tauri) {
  void getCreatorMode()
    .then((on) => {
      if (typeof on === "boolean" && on !== cfg.creatorMode) {
        cfg = { ...cfg, creatorMode: on };
        creatorChk.checked = on;
        saveConfig(cfg);
        lastSaved = JSON.stringify(cfg);
      }
    })
    .catch(() => {});
  void listenAppEvent<boolean>("slimepulse://creator-mode", (enabled) => {
    const on = Boolean(enabled);
    if (on === cfg.creatorMode && creatorChk.checked === on) return;
    cfg = { ...cfg, creatorMode: on };
    creatorChk.checked = on;
    saveConfig(cfg);
    lastSaved = JSON.stringify(cfg);
  });
  void getCostCapUsd()
    .then((cap) => {
      if (typeof cap === "number" && Number.isFinite(cap) && cap >= 0) {
        cfg = { ...cfg, maxSessionUsd: cap };
        costCapInput.value = String(cap);
        saveConfig(cfg);
        lastSaved = JSON.stringify(cfg);
      }
    })
    .catch(() => {});
  void listenAppEvent<CostCapEvent>("slimepulse://cost-cap", (cap) => {
    if (!cap || typeof cap.persistedMaxUsd !== "number") return;
    cfg = { ...cfg, maxSessionUsd: cap.persistedMaxUsd };
    costCapInput.value = String(cap.persistedMaxUsd);
    if (cap.envOverride) {
      costCapEnvNote.textContent = fill(t.costCapEnvNote, { cap: cap.maxSessionUsd.toFixed(2) });
      costCapEnvNote.hidden = false;
    } else {
      costCapEnvNote.hidden = true;
    }
    saveConfig(cfg);
    lastSaved = JSON.stringify(cfg);
  });
}
creatorChk.addEventListener("change", () => {
  if (tauri) void setCreatorMode(creatorChk.checked);
});
const syncCostCapToBackend = () => {
  if (!tauri) return;
  const val = clamp(Number(costCapInput.value) || 0, 0, 500);
  void setCostCapUsd(val);
};
costCapInput.addEventListener("change", syncCostCapToBackend);
costCapInput.addEventListener("input", syncCostCapToBackend);

fillForm();
applyJelly();
applyTexts();
selectTab(initialTab());
