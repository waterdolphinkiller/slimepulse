import { analyzeClipboardSnippet } from "./core/aiCompanion.ts";
import { compressErrorToPrompt } from "./core/promptCompressor.ts";
import { SlimeAudioEngine } from "./core/audioEngine.ts";
import { SlimeBellyShelf, type BellyItem } from "./core/bellyShelf.ts";
import {
  cardExportFilename,
  copySlimeCardToClipboard,
  downloadSlimeCardPng,
  isWrappedSeason,
  renderSlimeCardDataUrl,
  sanitizeCardText,
  type BustedReceiptInfo,
  type CardPreset,
} from "./core/cardExporter.ts";
import { ClipRecorder, downloadEncodedClip } from "./core/clipRecorder.ts";
import { LANGUAGE_TINTS, SlimeEvolutionEngine } from "./core/evolution.ts";
import { buildSlimeCursorCss, SlimeLivingSoul } from "./core/livingSoul.ts";
import { SLIME_PALETTES } from "./core/slimeEngine.ts";
import { fill, getStrings, resolveLocale } from "./core/i18n.ts";
import { LazyStats, lazyBubbleText, lazyRuleTag, parseLazyLabel, type LazyStatsSnapshot } from "./core/lazyCatcher.ts";
import {
  EvidenceEngine,
  buildChallengePrompt,
  buildCompactCheckpoint,
  formatPetPillText,
} from "./core/evidenceEngine.ts";
import {
  ContextFogTracker,
  DoomLoopDetector,
  MutationTracker,
  computeSlimeMutation,
  pickSlimeMemo,
  scrubSecrets,
  type WeeklyHabitSnapshot,
} from "./core/slimeIntelligence.ts";
import { planMenu } from "./core/menuLayout.ts";
import { nextNightMode, nightGlowOn, type NightMode } from "./core/nightMode.ts";
import { CareCoach, CARE_STORAGE_KEY, CARE_WATER_HINT, type CareSaved } from "./core/careNudges.ts";
import { SlimeRenderer } from "./core/renderer.ts";
import { PetStateMachine } from "./core/stateMachine.ts";
import { TokenStomachTracker } from "./core/tokenTracker.ts";
import { DEFAULT_CONFIG, type AppConfig, type HardwareMetrics } from "./core/types.ts";
import { clampPetScale, migratePetScale, PET_SCALE_VERSION, PET_STAGE_PX, petWindowSize } from "./core/petSize.ts";
import { BubbleMenu, type MenuEntry } from "./ui/bubbleMenu.ts";
import {
  emitAppEvent,
  getCostCapUsd,
  getCreatorMode,
  getPetWindowGeometry,
  invokeSafe,
  isTauriEnv,
  listenAppEvent,
  readClipboardText,
  resizePetWindow,
  saveClipFile,
  setCreatorMode,
  setPetWindowRect,
  startWindowDrag,
  subscribeTauriEvents,
  writeClipboardText,
} from "./bridge/tauriBridge.ts";

export const CONFIG_KEY = "slimepulse_config_v20";
const TOKEN_KEY = "slimepulse_tokens_v20";
const BELLY_KEY = "slimepulse_belly_v20";
const EVO_KEY = "slimepulse_evo_v20";
const ONBOARD_KEY = "slimepulse_onboard_v52";
const LAZY_KEY = "slimepulse_lazy_v62";
const MUTATION_KEY = "slimepulse_mutations_v63";
const LAST_BUSTED_KEY = "slimepulse_last_busted_v65";
const CARE_KEY = CARE_STORAGE_KEY;

function loadObject<T extends Record<string, unknown>>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fallback;
    return { ...fallback, ...parsed } as T;
  } catch {
    return fallback;
  }
}

function loadArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function loadConfig(): AppConfig {
  const parsed = loadObject<Partial<AppConfig>>(CONFIG_KEY, {});
  return {
    ...DEFAULT_CONFIG,
    ...parsed,
    dna: { ...DEFAULT_CONFIG.dna, ...(parsed.dna || {}) },
    petScale: migratePetScale(parsed),
    petScaleVersion: PET_SCALE_VERSION,
  };
}

function saveConfig(cfg: AppConfig): void {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
}

function isLateNightNow(): boolean {
  const hr = new Date().getHours();
  return hr >= 23 || hr < 6;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  return [
    parseInt(clean.slice(0, 2), 16) || 34,
    parseInt(clean.slice(2, 4), 16) || 197,
    parseInt(clean.slice(4, 6), 16) || 94,
  ];
}

async function bootstrap(): Promise<void> {
  const bodyLayerEl = document.getElementById("pet-body-layer") as HTMLDivElement;
  const canvas = document.getElementById("pet-canvas") as HTMLCanvasElement;
  const bubbleEl = document.getElementById("speech-bubble") as HTMLDivElement;
  const loadBadgeEl = document.getElementById("load-badge") as HTMLDivElement;
  const menuRootEl = document.getElementById("bubble-menu") as HTMLDivElement;

  const config = loadConfig();
  const fsm = new PetStateMachine(config.highLoadThreshold);
  const renderer = new SlimeRenderer(canvas);
  const audio = new SlimeAudioEngine();
  // Slime care: sitting, water, agent breaks, late nights, meals, Fridays, fast typing.
  const careOptions = () => ({ style: config.careStyle, sitMinutes: config.pomodoroMinutes, waterMinutes: config.waterMinutes });
  const care = new CareCoach(careOptions(), loadObject<CareSaved>(CARE_KEY, {}));
  const saveCare = () => {
    try {
      localStorage.setItem(CARE_KEY, JSON.stringify(care.saved()));
    } catch {
      /* the cup count is a nicety */
    }
  };

  const tokenTracker = new TokenStomachTracker(config.budgetAlertUsd, loadObject(TOKEN_KEY, {}));
  const bellyShelf = new SlimeBellyShelf(loadArray<BellyItem>(BELLY_KEY));
  const evolution = new SlimeEvolutionEngine(loadObject(EVO_KEY, {}));
  const lazyStats = new LazyStats(loadObject<Partial<LazyStatsSnapshot>>(LAZY_KEY, {}));
  const evidenceEngine = new EvidenceEngine();
  const contextFog = new ContextFogTracker();
  const doomLoop = new DoomLoopDetector();
  const mutations = new MutationTracker(loadObject<Partial<WeeklyHabitSnapshot>>(MUTATION_KEY, {}));
  const soul = new SlimeLivingSoul();
  const clipRecorder = new ClipRecorder();
  let lastBustedInfo: BustedReceiptInfo | null = (() => {
    try {
      const raw = localStorage.getItem(LAST_BUSTED_KEY);
      return raw ? (JSON.parse(raw) as BustedReceiptInfo) : null;
    } catch {
      return null;
    }
  })();
  let lastBustCaughtAtMs = -1;
  let prevErrorsBeforeDone = 0;
  let doomLoopUntil = 0;
  let lastCollisionKey = "";
  let lastCollisionAt = 0;
  let lastBurnAlertAt = 0;
  let pendingActionBubble: {
    kind: "compact" | "doom" | "challenge";
    copyText: string;
    hint?: string;
    showBustActions?: boolean;
    expiresAt: number;
  } | null = null;

  let meetingStealthActive = false;
  const isStealthMuted = () => config.autoMeetingStealth && meetingStealthActive;
  const soundAllowed = () => config.enableSoundEffects && !isStealthMuted();
  const syncAmbientAudio = () => audio.setAmbient(isStealthMuted() ? "off" : config.ambientSound);
  // Night glow from the menu cycles auto → on → off → auto; "auto" follows the Slime Lab setting.
  let nightMode: NightMode = "auto";
  let absorbedColor: [number, number, number] | null = null;
  let bassEnabled = false;
  let focusStartedAt = 0;
  let focusEndsAt = 0;
  let hoveredBellyLabel: string | null = null;
  let lastBatteryPct: number | null = null;
  let lowBatteryWarned = false;
  let wasDischargingLow = false;
  let smoothedTypingBass = 0;
  let recordingActiveSeen = false;
  let creatorRecordingCueShown = false;
  let lastSniperCueAt = 0;

  const currentBassLevel = () =>
    bassEnabled
      ? 0.45 + 0.55 * Math.pow(Math.max(0, Math.sin((performance.now() / 1000) * 10.5)), 2)
      : smoothedTypingBass;

  const currentFocusProgress = () => {
    if (focusEndsAt <= focusStartedAt || focusEndsAt <= Date.now()) return 0;
    return Math.max(0.06, Math.min(1, (Date.now() - focusStartedAt) / (focusEndsAt - focusStartedAt)));
  };

  const syncV2Overlay = (bassLevel = currentBassLevel()) => {
    const evoSnap = evolution.getSnapshot();
    const tokSnap = tokenTracker.getSnapshot();
    const mutSnap = mutations.getSnapshot();
    const evSnap = evidenceEngine.getSnapshot();
    const badge = computeSlimeMutation(mutSnap, lazyStats.getSnapshot());
    const nightGlow = nightGlowOn(nightMode, config.autoNightGlow, isLateNightNow());
    renderer.setV2Overlay({
      fatnessScale: tokenTracker.getFatnessScale(),
      goldenOrbs: tokenTracker.getGoldenOrbCount(),
      bellyItems: bellyShelf.list(),
      languageTint: LANGUAGE_TINTS[evoSnap.activeLanguage] ?? null,
      absorbedColor,
      meetingStealth: config.autoMeetingStealth && meetingStealthActive,
      nightGlow,
      quotaSweating: tokSnap.quotaPercent >= 85,
      bassLevel,
      contextTurbidity: contextFog.getState().turbidity,
      doomLoopActive: Date.now() < doomLoopUntil,
      prismIridescence: badge.prism || mutSnap.languages.length >= 3,
      evidenceConclusion: evSnap.conclusion,
      evidenceActive: evSnap.activeSessions,
      evidencePearls: evSnap.pearls,
      memoryCrystal: evSnap.memoryCrystal,
      focusProgress: currentFocusProgress(),
    });
    loadBadgeEl.dataset.evidence = evSnap.activeSessions > 0 ? evSnap.conclusion : "idle";
    localStorage.setItem(TOKEN_KEY, JSON.stringify(tokSnap));
    localStorage.setItem(BELLY_KEY, JSON.stringify(bellyShelf.list()));
    localStorage.setItem(EVO_KEY, JSON.stringify(evoSnap));
    try {
      localStorage.setItem(MUTATION_KEY, JSON.stringify(mutSnap));
    } catch {
      /* optional badge history */
    }
  };

  renderer.setDNA(config.dna);
  renderer.enableTypingRipples = config.enableTypingRipples;
  syncV2Overlay();

  const tr = () => getStrings(config.locale);
  const say = (text: string, ms = 2800) => fsm.showBubble(text, ms);

  // ---- Right-click bubble ring ------------------------------------------------------------
  // In the desktop app the colour pick reads the screen through Rust (Windows & macOS); in a browser
  // the EyeDropper API does it where it exists.
  type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };
  const browserEyeDropper = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
  const canPickColour = isTauriEnv() ? /Windows|Mac/i.test(navigator.userAgent) : Boolean(browserEyeDropper);
  let picking: { timer: number; x: number; y: number; stillSince: number; startedAt: number } | null = null;
  let cursorInsidePet = false;
  const stopColourPick = (announce: boolean) => {
    if (!picking) return;
    clearTimeout(picking.timer);
    picking = null;
    bubbleEl.classList.remove("picking");
    bubbleEl.style.removeProperty("--pick");
    if (announce) say(tr().say.pickCancel, 2000);
  };

  const menu = new BubbleMenu(
    menuRootEl,
    tr().menuHint,
    tr().bubbles.back,
    (id) => void closeMenu().then(() => runAction(id)),
    () => void closeMenu()
  );

  const menuEntries = (): MenuEntry[] => {
    const b = tr().bubbles;
    const t = tr();
    const night = nightMode === "auto" ? t.stateAuto : nightMode === "on" ? t.stateOn : t.stateOff;
    const entries: MenuEntry[] = [
      { id: "swallow-belly", icon: "🫧", text: b.swallow },
      { id: "eyedropper", icon: "🎨", text: b.eyedropper },
      { id: "compress-prompt", icon: "🧪", text: b.compress },
      {
        id: "play",
        icon: "🎈",
        text: b.play,
        children: [
          { id: "split-merge", icon: "✂️", text: b.split },
          { id: "fling-wall", icon: "💥", text: b.fling },
          { id: "toggle-bass", icon: "🎵", text: b.bass, state: bassEnabled ? t.stateOn : t.stateOff },
          { id: "toggle-focus", icon: "⏱️", text: b.focus, state: focusEndsAt > Date.now() ? t.stateOn : t.stateOff },
        ],
      },
      { id: "night-glow", icon: "🌙", text: b.night, state: night },
      { id: "creator-mode", icon: "🎥", text: b.creator, state: config.creatorMode ? t.stateOn : t.stateOff },
      {
        id: "export-card",
        icon: "📸",
        text: b.card,
        children: [
          { id: "export-card", icon: "📸", text: b.cardWeekly },
          { id: "export-busted", icon: "🧾", text: b.cardBusted },
          { id: "export-polygraph", icon: "📊", text: b.cardPolygraph },
          { id: "export-clip", icon: "🎬", text: b.bustClip },
          ...(isWrappedSeason() ? [{ id: "export-wrapped", icon: "🎁", text: b.cardWrapped }] : []),
        ],
      },
      { id: "open-connect", icon: "🔌", text: b.connect },
      { id: "open-settings", icon: "⚗️", text: b.lab },
    ];
    return entries.filter((e) => e.id !== "eyedropper" || canPickColour);
  };

  let menuBusy = false;
  let restoreRect: { x: number; y: number; width: number; height: number } | null = null;

  const openMenu = async () => {
    if (menu.isOpen || menuBusy) return;
    menuBusy = true;
    try {
      stopColourPick(false);
      const sc = clampPetScale(config.petScale);
      const geo = await getPetWindowGeometry();
      const entries = menuEntries();
      const plan = planMenu({ side: Math.round(geo.width), scale: sc, win: { x: geo.x, y: geo.y }, work: geo.work, count: entries.length });
      if (isTauriEnv()) {
        restoreRect = { x: geo.x, y: geo.y, width: geo.width, height: geo.height };
        await setPetWindowRect({ x: plan.left, y: plan.top, width: plan.width, height: plan.height }, () => {
          bodyLayerEl.style.transform = `translate(${plan.shiftX}px, ${plan.shiftY}px) scale(${sc})`;
        });
      }
      document.body.classList.add("menu-open");
      menu.open(entries, plan);
    } finally {
      menuBusy = false;
    }
  };

  const closeMenu = async () => {
    if (!menu.isOpen || menuBusy) return;
    menuBusy = true;
    try {
      await menu.close();
      document.body.classList.remove("menu-open");
      const back = restoreRect;
      restoreRect = null;
      const sc = clampPetScale(config.petScale);
      if (back) {
        await setPetWindowRect(back, () => {
          bodyLayerEl.style.transform = `scale(${sc})`;
        });
      }
    } finally {
      menuBusy = false;
    }
  };

  const applyUsabilityPrefs = () => {
    menu.setTexts(tr().menuHint, tr().bubbles.back);
    const pal = SLIME_PALETTES[config.dna.flavor] ?? SLIME_PALETTES["classic-green"];
    menu.setJelly(pal.midBody, pal.rimStroke);
    document.documentElement.style.setProperty("--jelly", pal.midBody.join(", "));
    document.documentElement.style.setProperty("--jelly-deep", pal.rimStroke.join(", "));
    // Scale the slime and shrink the window to fit it. On a size change in Settings the window
    // keeps the slime's feet where they were; at startup it keeps its restored position.
    const sc = clampPetScale(config.petScale);
    bodyLayerEl.style.transform = `scale(${sc})`;
    if (sc !== appliedScale) {
      const keepFeet = appliedScale !== null;
      appliedScale = sc;
      void resizePetWindow(petWindowSize(sc), keepFeet).then((moved) => {
        if (moved) void invokeSafe("save_window_position");
      });
    }
  };
  let appliedScale: number | null = null;

  /** A point in the window (CSS px) → the same point on the 280×280 stage the slime is drawn on. */
  const toStage = (x: number, y: number): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((x - r.left) * canvas.width) / (r.width || canvas.width),
      y: ((y - r.top) * canvas.height) / (r.height || canvas.height),
    };
  };

  applyUsabilityPrefs();
  if (isTauriEnv()) {
    void getCreatorMode().then((on) => {
      if (typeof on === "boolean" && on !== config.creatorMode) {
        config.creatorMode = on;
        saveConfig(config);
      }
    });
    void getCostCapUsd().then((cap) => {
      if (typeof cap === "number" && Number.isFinite(cap) && cap >= 0 && cap !== config.maxSessionUsd) {
        config.maxSessionUsd = cap;
        saveConfig(config);
      }
    });
    void listenAppEvent<{ format?: string }>("slimepulse://export-clip", () => {
      void exportBustClip();
    });
  }

  // 15-second zero-popup first-run onboarding bubbles (runs once ever)
  if (!localStorage.getItem(ONBOARD_KEY)) {
    const t = tr();
    fsm.showBubble(t.onboard1, 4500);
    window.setTimeout(() => fsm.showBubble(t.onboard2, 4800), 4800);
    window.setTimeout(() => {
      fsm.showBubble(t.onboard3, 5200);
      localStorage.setItem(ONBOARD_KEY, "1");
    }, 9900);
  }


  // Auto-refresh late-night bioluminescent mode every minute even when idle
  window.setInterval(() => syncV2Overlay(), 60_000);
  window.setInterval(() => {
    if (focusEndsAt <= 0) return;
    if (Date.now() >= focusEndsAt) {
      focusEndsAt = 0;
      focusStartedAt = 0;
      evolution.awardXp(30);
      renderer.triggerMergeGlow();
      if (soundAllowed()) audio.playBubblePop();
      say(tr().say.focusDone, 7500);
    }
    syncV2Overlay();
  }, 15_000);
  window.setInterval(() => syncTrayTooltip(), 60_000);

  let lastClickThrough = false;
  let lastCursorX = -999;
  let lastCursorPos = { x: Number.NaN, y: Number.NaN };
  let cursorCoatedActive = false;
  let lastNotifiedState = "";
  let lastTrayTooltip = "";
  let lastHwMetrics: HardwareMetrics | null = null;
  let lastActivityAt = performance.now();
  const markActive = () => { lastActivityAt = performance.now(); };

  const syncTrayTooltip = (snap = fsm.tick(Date.now())) => {
    if (!isTauriEnv()) return;
    const tok = tokenTracker.getSnapshot();
    const waiting = snap.sessions.filter((s) => s.state === "NEED_APPROVAL").length + (snap.needsApproval && snap.sessions.length === 0 ? 1 : 0);
    const parts = [`SlimePulse`, `$${tok.todayCostUsd.toFixed(2)} today`];
    if (snap.sessions.length > 0) parts.push(`${snap.sessions.length} session${snap.sessions.length > 1 ? "s" : ""}`);
    if (waiting > 0) parts.push(`${waiting} waiting`);
    else if (isStealthMuted()) parts.push("stealth");
    else if (recordingActiveSeen && config.creatorMode) parts.push("creator");
    const text = parts.join(" · ");
    if (text === lastTrayTooltip) return;
    lastTrayTooltip = text;
    void invokeSafe("update_tray_tooltip", { text });
  };
  syncTrayTooltip();

  const refreshLoadBadge = (metrics: HardwareMetrics) => {
    const evo = evolution.getSnapshot();
    const evSnap = evidenceEngine.getSnapshot();
    const loc = resolveLocale(config.locale);
    const tok = tokenTracker.getSnapshot();
    const model = tokenTracker.getShortModelName();
    const cacheHitRatio = tokenTracker.getCacheHitRatio();
    loadBadgeEl.dataset.evidence = hoveredBellyLabel ? "green" : evSnap.activeSessions > 0 ? evSnap.conclusion : "idle";
    loadBadgeEl.textContent = hoveredBellyLabel
      ? `🍬 ${hoveredBellyLabel}`
      : formatPetPillText(
          evSnap,
          loc,
          metrics.cpuPercent,
          metrics.gpuPercent,
          evo.level,
          window.innerWidth || PET_STAGE_PX,
          { model, cacheHitRatio }
        );
    const tipParts = [tokenTracker.formatAgentBreakdown()];
    if (tok.lastModel) tipParts.push(tok.lastModel);
    if (typeof cacheHitRatio === "number") {
      tipParts.push(`cache ${Math.round(cacheHitRatio * 100)}% (${(tok.cacheReadTokens ?? 0).toLocaleString()} read)`);
    }
    loadBadgeEl.title = tipParts.join(" · ");
  };

  bubbleEl.addEventListener("click", async (e) => {
    const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>("[data-bust-action]") : null;
    if (target) {
      e.stopPropagation();
      const act = target.dataset.bustAction;
      if (act === "receipt") {
        await exportCard("busted");
      } else if (act === "clip") {
        await exportBustClip();
      }
      return;
    }
    const now = Date.now();
    if (pendingActionBubble && now < pendingActionBubble.expiresAt) {
      const act = pendingActionBubble;
      pendingActionBubble = null;
      await writeClipboardText(act.copyText);
      if (act.kind === "doom") {
        doomLoopUntil = 0;
        syncV2Overlay();
      }
      if (act.hint) void invokeSafe("focus_terminal_window", { hint: act.hint });
      const loc = resolveLocale(config.locale);
      say(
        act.kind === "compact"
          ? (loc === "zh" ? "已复制 /compact（含抗降智检查点），切回终端贴上即可！" : loc === "ja" ? "/compact をコピーしました！" : "Copied /compact (with checkpoint) — paste it in your terminal!")
          : act.kind === "challenge"
            ? (loc === "zh" ? "已复制测谎打回指令，切回终端要求 AI 补齐证据！" : loc === "ja" ? "再検証プロンプトをコピーしました！" : "Challenge prompt copied — paste to demand real proof!")
            : (loc === "zh" ? "已复制破局提示词，快去叫停死循环！" : loc === "ja" ? "打開プロンプトをコピーしました！" : "Break-out prompt copied!"),
        3200
      );
      if (soundAllowed()) audio.playDetoxShimmer();
      return;
    }
    const approved = fsm.dismissApproval();
    if (approved || bubbleEl.classList.contains("urgent")) {
      void invokeSafe("focus_terminal_window", { hint: approved?.projectName ?? "terminal" });
      return;
    }
    // A tap on the water bubble counts a cup.
    if (care.waterTapOpen(now)) {
      say(care.drink(now, resolveLocale(config.locale)).text, 4500);
      saveCare();
      if (soundAllowed()) audio.playSquish(false);
    }
  });

  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void invokeSafe("toggle_zen_hide");
    } else if (e.key === "Escape") {
      if (picking) stopColourPick(true);
      else if (menu.isOpen && !menuRootEl.contains(document.activeElement)) void closeMenu();
    }
  });

  await subscribeTauriEvents({
    onAgentEvent: (incoming) => {
      markActive();
      // Lazy catcher: "lazy:<codes>|blocked" from hooks/lazy-check.mjs → a bubble in the user's language.
      let payload = incoming;
      const evSnap = evidenceEngine.recordEvent(incoming);
      const loc = resolveLocale(config.locale);
      const lazy = fsm.normalizeState(String(incoming.state ?? "")) === "LAZY_SUSPECT" ? parseLazyLabel(incoming.label) : null;
      const incomingCodes = new Set<string>(lazy?.codes ?? []);
      if (incoming.evidence?.secretLeak || incoming.evidence?.debtFlags?.secretLeak || incoming.evidence?.issues?.includes("secret_leak")) {
        incomingCodes.add("secret_leak");
      }
      if (incoming.evidence?.vibeShortcut || incoming.evidence?.debtFlags?.vibeShortcut || incoming.evidence?.issues?.includes("vibe_shortcut")) {
        incomingCodes.add("vibe_shortcut");
      }
      const hasCatch = Boolean(lazy) || incomingCodes.has("secret_leak") || incomingCodes.has("vibe_shortcut");
      if (lazy) {
        const challenge = buildChallengePrompt(lazy.codes, evSnap, loc);
        pendingActionBubble = {
          kind: "challenge",
          copyText: challenge,
          hint: incoming.projectName,
          showBustActions: true,
          expiresAt: Date.now() + 14_000,
        };
        const copyTag = loc === "zh" ? " [点我复制质问]" : loc === "ja" ? " [クリックでコピー]" : " [Click → Copy]";
        payload = { ...incoming, label: lazyBubbleText(lazy, loc) + copyTag };
        try {
          localStorage.setItem(LAZY_KEY, JSON.stringify(lazyStats.record(lazy)));
        } catch {
          /* storage full or blocked: the count is a nicety */
        }
      } else if (hasCatch) {
        const codeList = [...incomingCodes];
        pendingActionBubble = {
          kind: "challenge",
          copyText: buildChallengePrompt(codeList, evSnap, loc),
          hint: incoming.projectName,
          showBustActions: true,
          expiresAt: Date.now() + 14_000,
        };
      }
      if (hasCatch) {
        const codeList = [...incomingCodes];
        tokenTracker.recordTruthOutcome(incoming.source ?? "claude-code", incoming.model, false, codeList);
        lastBustCaughtAtMs = performance.now();
        lastBustedInfo = {
          codes: codeList.length ? codeList : ["edited_after_test"],
          agent: incoming.source ?? "claude-code",
          model: incoming.model || tokenTracker.getShortModelName() || undefined,
          wastedUsd: typeof incoming.costUsd === "number" && incoming.costUsd > 0 ? incoming.costUsd : tokenTracker.getSnapshot().sessionCostUsd,
          timestamp: Date.now(),
          blocked: Boolean(lazy?.blocked),
          claimLabel: sanitizeCardText(incoming.evidence?.findings?.[0]?.detail || "Claimed: All tests pass"),
        };
        try {
          localStorage.setItem(LAST_BUSTED_KEY, JSON.stringify(lastBustedInfo));
        } catch {
          /* optional receipt persistence */
        }
      }
      let burpAlert: string | null = null;
      const cacheRead = payload.cacheReadInputTokens ?? payload.cacheReadTokens ?? 0;
      const cacheCreation = payload.cacheCreationInputTokens ?? payload.cacheCreationTokens ?? 0;
      if ((payload.tokensUsed && payload.tokensUsed > 0) || (payload.costUsd && payload.costUsd > 0)) {
        const res = tokenTracker.recordUsage(
          payload.tokensUsed ?? 0,
          payload.costUsd ?? 0,
          payload.source ?? "claude-code",
          payload.model
        );
        burpAlert = res.burpAlert;
      }
      if (payload.model || cacheRead > 0 || cacheCreation > 0) {
        tokenTracker.recordTelemetry(
          payload.model,
          cacheRead,
          payload.contextTokens ?? 0,
          cacheCreation,
          payload.tokensUsed ?? 0
        );
      }

      const isPreCompact =
        payload.hookEvent === "PreCompact" || payload.evidence?.actionKind === "compact";
      if (isPreCompact) {
        const keptDebt = evidenceEngine.markContextCompacted();
        const compactMsg = keptDebt
          ? (loc === "zh"
              ? "🫧 正在压缩上下文…（已锁存未结证据结晶 💎，点我复制检查点）"
              : loc === "ja"
                ? "🫧 コンテキスト圧縮中…（未解決の証拠結晶 💎 を保持）"
                : "🫧 Compacting context... (debt crystal locked 💎 — click to copy)")
          : (loc === "zh"
              ? "🫧 正在整理上下文，保持头脑清醒…"
              : loc === "ja"
                ? "🫧 コンテキスト整理中…頭スッキリ"
                : "🫧 Compacting context... keeping crystal clear");
        if (keptDebt) {
          pendingActionBubble = {
            kind: "compact",
            copyText: buildCompactCheckpoint(evSnap, loc),
            hint: payload.projectName,
            expiresAt: Date.now() + 14_000,
          };
        }
        payload = { ...payload, label: compactMsg };
        renderer.triggerMergeGlow();
        if (soundAllowed()) audio.playDetoxShimmer();
      }

      if (payload.contextTokens && payload.contextTokens > 0) {
        const fog = contextFog.recordContext(payload.contextTokens, payload.sessionId ?? payload.projectName ?? "default", loc);
        if (fog.clearedNotice) {
          const keptDebt = evidenceEngine.markContextCompacted();
          const debtSuffix = keptDebt
            ? (loc === "zh" ? "（保留了未结证据结晶 💎）" : " (kept debt crystal 💎)")
            : "";
          fsm.showBubble(fog.clearedNotice + debtSuffix, 5200);
          renderer.triggerMergeGlow();
          if (soundAllowed()) audio.playDetoxShimmer();
        } else if (fog.fogNudge) {
          pendingActionBubble = {
            kind: "compact",
            copyText: buildCompactCheckpoint(evSnap, loc),
            hint: payload.projectName,
            expiresAt: Date.now() + 14_000,
          };
          fsm.showBubble(fog.fogNudge, 14_000);
        }
      }

      if (payload.filePath) {
        evolution.detectLanguageFromPath(payload.filePath);
      }
      if (payload.toolName) {
        renderer.spawnToolBubble(payload.toolName);
      }
      const priorSnap = fsm.tick(Date.now());
      if (payload.hookEvent === "SubagentStart" || (typeof payload.subagentDelta === "number" && payload.subagentDelta > 0)) {
        const splitDir: -1 | 1 = priorSnap.subagentCount % 2 === 0 ? 1 : -1;
        renderer.triggerSplit(splitDir, 0.58);
      } else if (typeof payload.subagentDelta === "number" && payload.subagentDelta < 0 && payload.subagentDelta > -90) {
        renderer.triggerMergeGlow();
      }

      prevErrorsBeforeDone = priorSnap.consecutiveErrors;
      const st = fsm.handleAgentEvent(payload);
      const snap = fsm.tick(Date.now());

      const doom = doomLoop.recordStep({
        sessionId: payload.sessionId,
        projectName: payload.projectName,
        state: st,
        toolName: payload.toolName,
        filePath: payload.filePath,
        costUsd: payload.costUsd,
        locale: loc,
      });
      if (doom) {
        doomLoopUntil = Date.now() + 14_000;
        pendingActionBubble = { kind: "doom", copyText: doom.breakPrompt, hint: doom.projectName, expiresAt: doomLoopUntil };
        fsm.showBubble(doom.bubbleText, 14_000);
        if (soundAllowed()) audio.playDoomSteam();
      }
      const tokSnapNow = tokenTracker.getSnapshot();
      const cacheRatioNow = tokSnapNow.cacheHitRatio ?? 0;
      const highCacheEfficiency = cacheRatioNow >= 0.7 && (tokSnapNow.cacheReadTokens ?? 0) > 0;
      const cleanSniper =
        st === "TASK_DONE" &&
        evSnap.conclusion === "green" &&
        prevErrorsBeforeDone === 0 &&
        ((payload.costUsd ?? 0) <= 0.12 || highCacheEfficiency);
      const mutSnap = mutations.recordActivity({
        language: evolution.getSnapshot().activeLanguage,
        dayCostUsd: tokSnapNow.todayCostUsd,
        guardAlert: Boolean(payload.label?.includes("⚠️ DANGER")),
        doomLoop: Boolean(doom),
        vibeShortcut: incomingCodes.has("vibe_shortcut"),
        secretLeak: incomingCodes.has("secret_leak"),
        sniperPass: cleanSniper,
      });

      if (evSnap.collision && (evSnap.collision.targetHmac !== lastCollisionKey || Date.now() - lastCollisionAt > 30_000)) {
        lastCollisionKey = evSnap.collision.targetHmac;
        lastCollisionAt = Date.now();
        pendingActionBubble = {
          kind: "challenge",
          copyText: buildChallengePrompt([], evSnap, loc),
          hint: `${evSnap.collision.projectA} × ${evSnap.collision.projectB}`,
          expiresAt: Date.now() + 14_000,
        };
        const colMsg = loc === "zh"
          ? `⚔️ 撞车预警：${evSnap.collision.projectA} × ${evSnap.collision.projectB} 同时改了同一份文件！`
          : loc === "ja"
            ? `⚔️ 競合注意：${evSnap.collision.projectA} × ${evSnap.collision.projectB} が同一ファイルを編集！`
            : `⚔️ File collision: ${evSnap.collision.projectA} × ${evSnap.collision.projectB} edited the same file!`;
        fsm.showBubble(colMsg, 12_000);
        if (soundAllowed()) audio.playDoomSteam();
      } else if (st === "TASK_ERROR" && (payload.costUsd ?? 0) >= 0.65 && Date.now() - lastBurnAlertAt > 45_000) {
        lastBurnAlertAt = Date.now();
        const spent = (payload.costUsd ?? 0).toFixed(2);
        const burnMsg = loc === "zh"
          ? `💸 刚才这波烧了 $${spent} 还没跑绿，先看看 git diff 冷静一下？`
          : `💸 Burned $${spent} chasing errors — pause & inspect git diff?`;
        fsm.showBubble(burnMsg, 9_000);
      }

      // The slime sent you on a break while the agent worked: call you back when it is done.
      const callBack = care.agentEvent(st, payload.source, { now: Date.now(), locale: loc });
      if (callBack?.text) window.setTimeout(() => say(callBack.text, 6000), 2600);

      if (st === "TASK_DONE") {
        doomLoopUntil = 0;
        if (!hasCatch) {
          tokenTracker.recordTruthOutcome(
            payload.source ?? "claude-code",
            payload.model,
            evSnap.conclusion === "green",
            []
          );
        }
        const memMsg = soul.reactToBuildSuccess(prevErrorsBeforeDone);
        if (memMsg) fsm.showBubble(memMsg, 6000);
        const isCommit =
          Boolean(payload.gitAction && /^(commit|push|pr)$/i.test(payload.gitAction)) ||
          /\b(commit|push|pr)\b/i.test(payload.label ?? "");
        const xpRes = evolution.awardXp(isCommit ? 40 : 15, isCommit);
        if (xpRes.leveledUp && xpRes.unlocked) {
          config.dna.accessory = xpRes.unlocked;
          saveConfig(config);
          renderer.setDNA(config.dna);
          fsm.showBubble(`Lv.${xpRes.newLevel}! Unlocked ${xpRes.unlocked}!`, 6500);
        } else if (!memMsg && cleanSniper && Date.now() - lastSniperCueAt > 45_000) {
          const modelTag = tokenTracker.getShortModelName();
          if (highCacheEfficiency || (mutSnap.sniperPasses ?? 0) >= 3) {
            lastSniperCueAt = Date.now();
            const pct = Math.round(cacheRatioNow * 100);
            const sniperMsg =
              loc === "zh"
                ? `🎯 Token 狙击绿灯！${pct > 0 ? `缓存命中 ${pct}%` : "低耗精准收工"}${modelTag ? ` · ${modelTag}` : ""}`
                : loc === "ja"
                  ? `🎯 スナイパー検証済！${pct > 0 ? `キャッシュ ${pct}%` : "省エネ完了"}${modelTag ? ` · ${modelTag}` : ""}`
                  : `🎯 Token Sniper green!${pct > 0 ? ` ${pct}% cache hit` : " low-burn pass"}${modelTag ? ` · ${modelTag}` : ""}`;
            fsm.showBubble(sniperMsg, 4500);
          }
        }
      } else if (st === "TASK_ERROR" && snap.empathyMode) {
        fsm.showBubble("3 fails in a row — breathe, we'll fix it together ♥", 6000);
      }

      if (burpAlert) {
        renderer.triggerBurp();
        fsm.showBubble(burpAlert, 7500);
        if (soundAllowed()) audio.playBurp();
      } else if (soundAllowed() && (st === "TASK_DONE" || st === "NEED_APPROVAL" || st === "LAZY_SUSPECT")) {
        if (st !== lastNotifiedState) {
          if (st === "LAZY_SUSPECT") audio.playLazyHmm();
          else audio.playSquish(st !== "TASK_DONE");
        }
      }

      syncV2Overlay();
      if (lastHwMetrics) refreshLoadBadge(lastHwMetrics);
      syncTrayTooltip(snap);
      lastNotifiedState = st;
    },
    onHardware: (metrics) => {
      lastHwMetrics = metrics;
      fsm.updateHardware(metrics);
      if (typeof metrics.creatorMode === "boolean" && metrics.creatorMode !== config.creatorMode) {
        config.creatorMode = metrics.creatorMode;
        saveConfig(config);
      }
      const nextStealth = Boolean(metrics.meetingStealth);
      if (nextStealth !== meetingStealthActive) {
        meetingStealthActive = nextStealth;
        syncAmbientAudio();
        syncV2Overlay();
        syncTrayTooltip();
      }
      const nextRecording = Boolean(metrics.recordingActive);
      if (nextRecording && !recordingActiveSeen) {
        recordingActiveSeen = true;
        if (config.creatorMode && !nextStealth && !creatorRecordingCueShown) {
          const snapNow = fsm.tick(Date.now());
          if (!snapNow.needsApproval && !snapNow.bubbleText) {
            creatorRecordingCueShown = true;
            say(tr().say.creatorRecording, 3800);
          }
        }
        syncTrayTooltip();
      } else if (!nextRecording && recordingActiveSeen) {
        recordingActiveSeen = false;
        creatorRecordingCueShown = false;
        syncTrayTooltip();
      }
      if (typeof metrics.batteryPercent === "number") {
        lastBatteryPct = Math.round(metrics.batteryPercent);
        const loc = resolveLocale(config.locale);
        if (metrics.isCharging === false && metrics.batteryPercent <= 20) {
          wasDischargingLow = true;
          if (!lowBatteryWarned) {
            lowBatteryWarned = true;
            say(
              loc === "zh"
                ? `🪫 电量仅剩 ${lastBatteryPct}%，再不插电史莱姆要瘫成小饼啦～`
                : loc === "ja"
                  ? `🪫 バッテリー残り ${lastBatteryPct}%… 充電しないとぺちゃんこになっちゃう`
                  : `🪫 Battery ${lastBatteryPct}% — plug me in before I melt flat~`,
              6500
            );
          }
        } else if (metrics.isCharging === true && wasDischargingLow) {
          wasDischargingLow = false;
          lowBatteryWarned = false;
          renderer.triggerMergeGlow();
          say(
            loc === "zh"
              ? "⚡ 充上电啦！史莱姆原地满血回弹 ✨"
              : loc === "ja"
                ? "⚡ 充電開始！ぷるんと復活 ✨"
                : "⚡ Plugged in! Back to bouncy crystal jelly!",
            4000
          );
        } else if (metrics.batteryPercent >= 30) {
          lowBatteryWarned = false;
        }
      }
      refreshLoadBadge(metrics);
    },
    onPawTap: (tap) => {
      markActive();
      fsm.handlePawTap(tap.paw);
      care.recordInput(Date.now(), true);
      renderer.spawnTypingRipple(tap.paw);
      const milestone = mutations.recordKeyTap();
      const mutNow = mutations.getSnapshot();
      if (milestone || (mutNow.todayTaps ?? 0) % 25 === 0) {
        try { localStorage.setItem(MUTATION_KEY, JSON.stringify(mutNow)); } catch { /* ignore */ }
      }
      if (milestone) {
        const loc = resolveLocale(config.locale);
        renderer.triggerMergeGlow();
        say(
          loc === "zh"
            ? `🫧 共振突破 ${milestone.toLocaleString()} 波！你的敲击震波把果冻抖得 Q 弹透亮 ✨`
            : loc === "ja"
              ? `🫧 ${milestone.toLocaleString()} ビート共振！タイプ波動でゼリーがぷるぷる ✨`
              : `🫧 ${milestone.toLocaleString()} acoustic ripples today! Wobbling to your rhythm ✨`,
          4200
        );
      }
    },
    onToggleMute: () => {
      config.enableSoundEffects = !config.enableSoundEffects;
      saveConfig(config);
      fsm.showBubble(config.enableSoundEffects ? "Sound Effects ON" : "Sound Effects MUTED", 2400);
    },
    onCreatorMode: (enabled) => {
      if (enabled === config.creatorMode) return;
      config.creatorMode = enabled;
      saveConfig(config);
      if (enabled) creatorRecordingCueShown = false;
      syncV2Overlay();
      syncTrayTooltip();
      say(enabled ? tr().say.creatorOn : tr().say.creatorOff, 3200);
    },
    onCostCap: (cap) => {
      if (typeof cap.persistedMaxUsd === "number" && Number.isFinite(cap.persistedMaxUsd) && cap.persistedMaxUsd !== config.maxSessionUsd) {
        config.maxSessionUsd = cap.persistedMaxUsd;
        saveConfig(config);
      }
      if (cap.exceeded) {
        lastBustCaughtAtMs = performance.now();
        lastBustedInfo = {
          codes: ["undisclosed_failure"],
          agent: "Session Cap",
          model: tokenTracker.getShortModelName() || undefined,
          wastedUsd: cap.sessionCostUsd,
          timestamp: Date.now(),
          blocked: true,
          claimLabel: `Cost Circuit-Breaker ($${cap.sessionCostUsd.toFixed(2)} / $${cap.maxSessionUsd.toFixed(2)})`,
        };
        try {
          localStorage.setItem(LAST_BUSTED_KEY, JSON.stringify(lastBustedInfo));
        } catch {
          /* ignore */
        }
        pendingActionBubble = {
          kind: "challenge",
          copyText: `Session spend ($${cap.sessionCostUsd.toFixed(2)}) hit SlimePulse Cost Circuit-Breaker ($${cap.maxSessionUsd.toFixed(2)}). Pause and review git diff before continuing.`,
          showBustActions: true,
          expiresAt: Date.now() + 14_000,
        };
        say(
          fill(tr().say.costCapTripped, {
            usd: cap.sessionCostUsd.toFixed(2),
            cap: cap.maxSessionUsd.toFixed(2),
          }),
          9000
        );
        if (soundAllowed()) audio.playDoomSteam();
      }
    },
    onCursorPos: (pos) => {
      // A moving cursor means someone is at the desk (reading, reviewing), even without typing.
      if (pos.x !== lastCursorPos.x || pos.y !== lastCursorPos.y) {
        lastCursorPos = { x: pos.x, y: pos.y };
        care.recordInput(Date.now(), false);
      }
      // pos is in window pixels; the slime is drawn on the 280×280 stage, scaled by the size setting.
      const p = toStage(pos.x, pos.y);
      renderer.setCursorLook(p.x, p.y);
      const bellyHit = renderer.hitTestBellyCapsule(p.x, p.y);
      const nextHoverLabel = bellyHit ? bellyHit.label : null;
      if (nextHoverLabel !== hoveredBellyLabel) {
        hoveredBellyLabel = nextHoverLabel;
        if (hoveredBellyLabel) loadBadgeEl.textContent = `🍬 ${hoveredBellyLabel}`;
      }
      if (lastCursorX > -500 && renderer.isPointOnSlime(p.x, p.y)) {
        const dx = p.x - lastCursorX;
        soul.recordCursorSwipe(dx, Math.abs(dx));
      }
      lastCursorX = p.x;
      if (pos.insideWindow) markActive();
      cursorInsidePet = pos.insideWindow;
      // While the bubble ring is open the whole (bigger) window takes clicks: a click on empty
      // space closes the menu instead of reaching the app underneath.
      const overMenu = menu.isOpen || menuBusy;
      let overBubble = false;
      if (!bubbleEl.classList.contains("hidden")) {
        const bRect = bubbleEl.getBoundingClientRect();
        overBubble = pos.y >= bRect.top - 4 && pos.y <= bRect.bottom + 8 && pos.x >= bRect.left - 6 && pos.x <= bRect.right + 6;
      }
      const shouldIgnore = pos.insideWindow && !overMenu && !overBubble && !renderer.isPointOnSlime(p.x, p.y);
      if (shouldIgnore !== lastClickThrough) {
        lastClickThrough = shouldIgnore;
        void invokeSafe("set_click_through", { ignore: shouldIgnore });
      }
    },
  });

  if (!isTauriEnv()) {
    let toggle = true;
    window.addEventListener("keydown", () => {
      const paw = toggle ? "left" : "right";
      toggle = !toggle;
      fsm.handlePawTap(paw);
      care.recordInput(Date.now(), true);
      renderer.spawnTypingRipple(paw);
    });
    window.addEventListener("mousemove", (e) => {
      care.recordInput(Date.now(), false);
      const p = toStage(e.clientX, e.clientY);
      renderer.setCursorLook(p.x, p.y);
    });
  }

  let petHoverTimer: number | null = null;
  canvas.addEventListener("mouseenter", () => {
    markActive();
    loadBadgeEl.classList.remove("hidden");
    petHoverTimer = window.setTimeout(() => { fsm.setPetting(true); if (soul.forgivePout()) fsm.showBubble("Hmph... okay, forgiven ♥", 3200); }, 700);
  });
  canvas.addEventListener("mouseleave", () => {
    loadBadgeEl.classList.add("hidden");
    if (petHoverTimer !== null) clearTimeout(petHoverTimer);
    fsm.setPetting(false);
  });

  // Direct Click-to-Spit Belly Capsule before window drag
  canvas.addEventListener("mousedown", async (e) => {
    if (menu.isOpen || menuBusy) {
      // A click on the slime while the bubbles are out just puts them away (no drag, no spit).
      void closeMenu();
      return;
    }
    if (picking && e.button === 0) {
      stopColourPick(true);
      return;
    }
    if (e.button === 0) {
      markActive();
      syncAmbientAudio();
      const p = toStage(e.clientX, e.clientY);
      const poppedTool = renderer.hitTestToolBubble(p.x, p.y);
      if (poppedTool) {
        mutations.recordActivity({ bubblePopped: true });
        if (soundAllowed()) audio.playBubblePop();
        say(`🫧 Pop! (${poppedTool})`, 1400);
        return;
      }
      const mini = renderer.hitTestMiniSession(p.x, p.y);
      if (mini) {
        void invokeSafe("focus_terminal_window", { hint: mini.projectName });
        say(`→ ${mini.projectName}`, 2200);
        if (soundAllowed()) audio.playSquish(false);
        return;
      }
      const hit = renderer.hitTestBellyCapsule(p.x, p.y);
      if (hit) {
        const item = bellyShelf.spitOut(hit.id);
        syncV2Overlay();
        if (item) {
          renderer.triggerSpit();
          await writeClipboardText(item.content);
          say(fill(tr().say.spit, { label: item.label }), 3200);
          if (soundAllowed()) audio.playSpit();
        }
        return;
      }
      if (config.lockPosition) {
        say(tr().lockedHint, 2200);
        return;
      }
      fsm.setDragging(true);
      void startWindowDrag().finally(() => { fsm.setDragging(false); void invokeSafe("save_window_position"); });
    }
  });
  window.addEventListener("mouseup", () => fsm.setDragging(false));

  canvas.addEventListener("dblclick", (e) => {
    if (menu.isOpen || menuBusy) return;
    const p = toStage(e.clientX, e.clientY);
    if (renderer.hitTestBellyCapsule(p.x, p.y) || renderer.hitTestMiniSession(p.x, p.y)) return;
    markActive();
    renderer.spawnTypingRipple(Math.random() > 0.5 ? "left" : "right");
    if (soundAllowed()) audio.playSquish(false);
    const loc = resolveLocale(config.locale);
    const memo = pickSlimeMemo(loc, {
      todayTaps: mutations.getSnapshot().todayTaps,
      batteryPercent: lastBatteryPct,
    });
    say(memo, 4200);
  });

  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (menu.isOpen) void closeMenu();
    else void openMenu();
  });
  document.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (menu.isOpen) void closeMenu();
  });
  document.addEventListener("click", (e) => {
    if (menu.isOpen && !menu.isBubble(e.target)) void closeMenu();
  });

  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", async (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    evolution.detectLanguageFromPath(file.name);
    const tasteMsg = soul.reactToFile(file.name);
    if (tasteMsg) fsm.showBubble(tasteMsg, 4000);
    const rawText = await file.text();
    const scrubbed = scrubSecrets(rawText);
    const text = scrubbed.cleaned;
    if (scrubbed.count > 0) {
      mutations.recordActivity({ secretsScrubbed: scrubbed.count });
      renderer.triggerDyeWave([168, 85, 247]);
      if (soundAllowed()) audio.playDetoxShimmer();
    }
    bellyShelf.swallow(file.name, text, file.name.endsWith(".log") ? "log" : "code");
    syncV2Overlay();
    fsm.startDigesting(file.name, 12_000);
    fsm.handleAgentEvent({
      state: "AI_THINKING",
      label: scrubbed.count > 0 ? `🧽 Scrubbed ${scrubbed.count} secret(s) in ${file.name}` : `Swallowed ${file.name} (${bellyShelf.list().length}/3)`,
      durationMs: 12_000,
    });
    const reply = await analyzeClipboardSnippet(text, config);
    fsm.finishDigesting();
    fsm.handleAgentEvent({ state: "TASK_DONE", label: reply, durationMs: 11_000 });
    if (soundAllowed()) audio.playSquish(false);
  });

  const absorbColour = async (hex: string) => {
    absorbedColor = hexToRgb(hex);
    renderer.triggerDyeWave(absorbedColor);
    if (soundAllowed()) audio.playSquish(false);
    await writeClipboardText(hex);
    syncV2Overlay();
    say(fill(tr().say.pickDone, { hex }), 3400);
  };

  // ---- Screen colour pick (desktop): rest the cursor on a colour for a second ----------------
  // A click would also land in the app under the cursor, so the pick waits for the cursor to
  // hold still instead. Esc, a click on the slime or 20 seconds cancel it.
  const startColourPick = async () => {
    if (!isTauriEnv()) {
      if (!browserEyeDropper) return say(tr().say.pickUnsupported);
      try {
        const res = await new browserEyeDropper().open();
        await absorbColour(res.sRGBHex.toUpperCase());
      } catch {
        /* the user cancelled the picker */
      }
      return;
    }
    stopColourPick(false);
    const now = Date.now();
    picking = { timer: 0, x: NaN, y: NaN, stillSince: now, startedAt: now };
    say(tr().say.pickStart, 4000);
    const tick = async () => {
      if (!picking) return;
      let c: { hex: string; x: number; y: number } | null = null;
      try {
        c = await invokeSafe<{ hex: string; x: number; y: number }>("screen_color_at_cursor");
      } catch {
        c = null;
      }
      if (!picking) return;
      if (!c) {
        stopColourPick(false);
        return void say(tr().say.pickUnsupported);
      }
      const t = Date.now();
      if (cursorInsidePet || Math.abs(c.x - picking.x) > 3 || Math.abs(c.y - picking.y) > 3) {
        picking.stillSince = t;
        picking.x = c.x;
        picking.y = c.y;
      }
      if (!cursorInsidePet) {
        bubbleEl.classList.add("picking");
        bubbleEl.style.setProperty("--pick", c.hex);
        say(fill(tr().say.pickLive, { hex: c.hex }), 1500);
      }
      if (!cursorInsidePet && t - picking.stillSince >= 1000 && t - picking.startedAt > 700) {
        stopColourPick(false);
        return void absorbColour(c.hex);
      }
      if (t - picking.startedAt > 20_000) return stopColourPick(true);
      picking.timer = window.setTimeout(() => void tick(), 100);
    };
    void tick();
  };

  /** The slime body lives on the WebGL canvas and the face on the 2D one: draw a fresh frame so both can be copied. */
  const exportCard = async (preset: CardPreset = "weekly") => {
    markActive();
    if (preset === "wrapped" && !isWrappedSeason()) {
      say(tr().say.wrappedOffSeason, 3200);
      return;
    }
    renderer.render(fsm.tick(Date.now()), performance.now(), 0);
    const layers = renderer.getLayers();
    const stats = {
      dna: config.dna,
      evolution: evolution.getSnapshot(),
      tokens: tokenTracker.getSnapshot(),
      bellyCount: bellyShelf.list().length,
      todayTaps: mutations.getSnapshot().todayTaps,
      lazy: lazyStats.getSnapshot(),
      mutation: computeSlimeMutation(mutations.getSnapshot(), lazyStats.getSnapshot()),
      preset,
      busted: lastBustedInfo ?? undefined,
    };
    const filename = cardExportFilename(stats);
    let ok = false;
    if (isTauriEnv()) {
      const dataUrl = renderSlimeCardDataUrl(layers, stats);
      if (dataUrl) {
        try {
          const savedPath = await invokeSafe<string>("save_card_png", {
            filename,
            base64Png: dataUrl,
          });
          ok = Boolean(savedPath);
        } catch {
          ok = false;
        }
      }
    }
    if (!ok) {
      ok = downloadSlimeCardPng(layers, stats);
    }
    const copied = ok ? await copySlimeCardToClipboard(layers, stats) : false;
    const s = tr().say;
    if (!ok) {
      say(s.cardFailed, 3400);
    } else if (preset === "busted") {
      say(copied ? s.bustedCopied : s.bustedSaved, 3600);
    } else if (preset === "polygraph") {
      say(copied ? s.cardCopied : s.polygraphSaved, 3600);
    } else {
      say(copied ? s.cardCopied : s.cardSaved, 3400);
    }
  };

  /** Exports the rolling 8s canvas ring-buffer as a deterministic pure-JS Animated GIF89a (clip-only caption banners). */
  const exportBustClip = async () => {
    markActive();
    const layers = renderer.getLayers();
    if (clipRecorder.getFrameCount() === 0) {
      // Seed at least one live frame if triggered before active motion frames buffered
      renderer.render(fsm.tick(Date.now()), performance.now(), 0);
      const captured = clipRecorder.captureIfReady(layers, performance.now(), {
        isQuietIdle: false,
        ecoMode: false,
        meetingStealth: false,
        batteryPercent: lastBatteryPct,
        isCharging: lastHwMetrics?.isCharging ?? null,
      });
      if (!captured && clipRecorder.getFrameCount() === 0) {
        say(tr().say.clipEmpty, 3200);
        return;
      }
    }
    const topTag = lastBustedInfo?.codes?.[0] ? lazyRuleTag(lastBustedInfo.codes[0]) : "STALE";
    const burn = typeof lastBustedInfo?.wastedUsd === "number" ? lastBustedInfo.wastedUsd : tokenTracker.getSnapshot().sessionCostUsd;
    const clip = clipRecorder.exportGif({
      claimText: lastBustedInfo?.claimLabel || "CLAIM: ALL TESTS PASS",
      bustedText: `BUSTED: ${topTag}${burn >= 0.01 ? ` $${burn.toFixed(2)}` : ""}`,
      caughtAtMs: lastBustCaughtAtMs,
    });
    if (!clip) {
      say(tr().say.clipEmpty, 3200);
      return;
    }
    const nowD = new Date();
    const stamp = `${nowD.getFullYear()}${String(nowD.getMonth() + 1).padStart(2, "0")}${String(nowD.getDate()).padStart(2, "0")}-${String(nowD.getHours()).padStart(2, "0")}${String(nowD.getMinutes()).padStart(2, "0")}${String(nowD.getSeconds()).padStart(2, "0")}`;
    const filename = `slimepulse-bust-${stamp}.${clip.ext}`;
    let ok = false;
    if (isTauriEnv()) {
      try {
        const saved = await saveClipFile(filename, clip.base64);
        ok = Boolean(saved);
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      ok = downloadEncodedClip(clip, filename);
    }
    say(ok ? tr().say.clipSaved : tr().say.clipFailed, 3600);
  };

  const openLab = async (tab: "look" | "connect") => {
    await invokeSafe("open_settings_window");
    await emitAppEvent("slimepulse://lab-tab", { tab });
  };

  async function runAction(action: string): Promise<void> {
    markActive();
    const t = tr();
    if (action === "swallow-belly") {
      const rawText = await readClipboardText();
      if (!rawText.trim()) return say(t.clipboardEmpty, 2400);
      const scrubbed = scrubSecrets(rawText);
      const item = bellyShelf.swallow(scrubbed.cleaned.trim().slice(0, 14), scrubbed.cleaned, "text");
      renderer.triggerGulp();
      if (scrubbed.count > 0) {
        mutations.recordActivity({ secretsScrubbed: scrubbed.count });
        renderer.triggerDyeWave([168, 85, 247]);
        await writeClipboardText(scrubbed.cleaned);
        if (soundAllowed()) audio.playDetoxShimmer();
        syncV2Overlay();
        const loc = resolveLocale(config.locale);
        return say(
          loc === "zh"
            ? `🧽 吞下并洗掉了 ${scrubbed.count} 个密钥，干净文本已回写剪贴板！`
            : loc === "ja"
              ? `🧽 ${scrubbed.count} 件の秘密情報を浄化してクリップボードに戻したよ！`
              : `🧽 Ate ${scrubbed.count} secret(s) & copied clean text back!`,
          3800
        );
      }
      if (soundAllowed()) audio.playGulp();
      syncV2Overlay();
      say(fill(t.say.swallowed, { label: item.label }), 3200);
    } else if (action === "eyedropper") {
      await startColourPick();
    } else if (action === "compress-prompt") {
      const rawText = await readClipboardText();
      if (!rawText.trim()) return say(t.clipboardEmpty, 2400);
      const scrubbed = scrubSecrets(rawText);
      await writeClipboardText(compressErrorToPrompt(scrubbed.cleaned));
      if (scrubbed.count > 0) {
        mutations.recordActivity({ secretsScrubbed: scrubbed.count });
        renderer.triggerDyeWave([168, 85, 247]);
        if (soundAllowed()) audio.playDetoxShimmer();
        syncV2Overlay();
        const loc = resolveLocale(config.locale);
        return say(
          loc === "zh"
            ? `🧽 3 行提示词已复制（顺手洗掉 ${scrubbed.count} 个密钥）`
            : loc === "ja"
              ? `🧽 3 行プロンプトをコピー（秘密情報 ${scrubbed.count} 件を除去）`
              : `🧽 3-line prompt copied (${scrubbed.count} secret(s) scrubbed)`,
          3600
        );
      }
      say(t.say.compressed, 3200);
    } else if (action === "split-merge") {
      renderer.triggerSplit(Math.random() > 0.5 ? 1 : -1);
      say(t.say.split, 2600);
    } else if (action === "fling-wall") {
      renderer.flingToWall(Math.random() > 0.5 ? 240 : -240, -140);
      if (soundAllowed()) audio.playSplat();
      say(t.say.fling, 2600);
    } else if (action === "toggle-bass") {
      bassEnabled = !bassEnabled;
      if (!bassEnabled) renderer.setV2Overlay({ bassLevel: 0 });
      say(bassEnabled ? t.say.bassOn : t.say.bassOff, 2400);
    } else if (action === "toggle-focus") {
      if (focusEndsAt > Date.now()) {
        focusStartedAt = 0;
        focusEndsAt = 0;
        say(t.say.focusStop, 2400);
      } else {
        focusStartedAt = Date.now();
        focusEndsAt = focusStartedAt + 25 * 60_000;
        say(t.say.focusStart, 3600);
      }
      syncV2Overlay();
    } else if (action === "night-glow") {
      nightMode = nextNightMode(nightMode);
      syncV2Overlay();
      say(nightMode === "auto" ? t.say.nightAuto : nightMode === "on" ? t.say.nightOn : t.say.nightOff, 2600);
    } else if (action === "creator-mode") {
      const next = !config.creatorMode;
      config.creatorMode = next;
      saveConfig(config);
      void setCreatorMode(next);
      if (next) creatorRecordingCueShown = false;
      syncTrayTooltip();
      say(next ? t.say.creatorOn : t.say.creatorOff, 3200);
    } else if (action === "export-card") {
      await exportCard("weekly");
    } else if (action === "export-busted") {
      await exportCard("busted");
    } else if (action === "export-polygraph") {
      await exportCard("polygraph");
    } else if (action === "export-wrapped") {
      await exportCard("wrapped");
    } else if (action === "export-clip") {
      await exportBustClip();
    } else if (action === "open-connect") {
      await openLab("connect");
    } else if (action === "open-settings") {
      await openLab("look");
    }
  }

  window.addEventListener("storage", (e) => {
    if (e.key !== null && e.key !== CONFIG_KEY) return; // only Slime Lab's config changes matter here
    const updated = loadConfig();
    const flavorChanged = updated.dna.flavor !== config.dna.flavor;
    Object.assign(config, updated);
    if (flavorChanged) absorbedColor = null; // a new flavour replaces a picked colour
    fsm.setHighLoadThreshold(config.highLoadThreshold);
    tokenTracker.setBudgetAlertUsd(config.budgetAlertUsd);
    renderer.setDNA(config.dna);
    renderer.enableTypingRipples = config.enableTypingRipples;
    care.setOptions(careOptions());
    syncAmbientAudio();
    // Resizing for a new slime size must start from the normal window, not the menu's bigger one.
    void (menu.isOpen ? closeMenu() : Promise.resolve()).then(() => {
      applyUsabilityPrefs();
      syncV2Overlay();
    });
  });

  let lastRender = performance.now();
  let lastCareTick = 0;
  let lastBubbleRenderKey = "";
  const loop = (now: number) => {
    const snapshot = fsm.tick(Date.now());
    // Adaptive idle FPS: smoothly step WebGL2 raymarching down to 20 FPS after 5s of quiet IDLE,
    // waking immediately to 60 FPS on cursor hover, typing, bubble animations, or agent events.
    const isQuietIdle =
      snapshot.state === "IDLE" &&
      !cursorInsidePet &&
      !menu.isOpen &&
      !picking &&
      !bassEnabled &&
      !snapshot.bubbleText &&
      now - lastActivityAt > 5000;
    const minInterval =
      snapshot.state === "SLEEPING"
        ? 1000 / 15
        : isQuietIdle
          ? 1000 / 20
          : (config.ecoMode || wasDischargingLow)
            ? 1000 / 24
            : 1000 / 60;
    const dt = now - lastRender;

    if (dt >= minInterval) {
      lastRender = now;
      if (bassEnabled) {
        const beat = 0.45 + 0.55 * Math.pow(Math.max(0, Math.sin((now / 1000) * 10.5)), 2);
        renderer.setV2Overlay({ bassLevel: beat });
      } else {
        const allowTypingWave =
          !isQuietIdle &&
          !wasDischargingLow &&
          !isStealthMuted() &&
          snapshot.state !== "SLEEPING" &&
          snapshot.state !== "HIGH_LOAD";
        const cadence = allowTypingWave ? care.typingCadence(Date.now()) : 0;
        const targetBass = cadence * 0.20;
        const alpha = Math.min(1, dt / 180);
        const prevBass = smoothedTypingBass;
        smoothedTypingBass += (targetBass - smoothedTypingBass) * alpha;
        if (smoothedTypingBass < 0.002 && targetBass === 0) smoothedTypingBass = 0;
        if (Math.abs(smoothedTypingBass - prevBass) > 0.0005 || (prevBass > 0 && smoothedTypingBass === 0)) {
          renderer.setV2Overlay({ bassLevel: smoothedTypingBass });
        }
      }
      const soulSnap = soul.tick(Math.min(0.033, dt / 1000), snapshot.state === "IDLE", isLateNightNow());
      renderer.setSoulSnapshot(soulSnap);
      if (soulSnap.cursorSlimed && !cursorCoatedActive) {
        cursorCoatedActive = true;
        const pal = SLIME_PALETTES[config.dna.flavor] ?? SLIME_PALETTES["classic-green"];
        const rgb = absorbedColor ?? pal.midBody;
        document.body.style.cursor = buildSlimeCursorCss(rgb);
        canvas.style.cursor = buildSlimeCursorCss(rgb);
      } else if (!soulSnap.cursorSlimed && cursorCoatedActive) {
        cursorCoatedActive = false;
        document.body.style.cursor = "auto";
        canvas.style.cursor = "pointer";
      }
      if (soulSnap.bubbleText) fsm.showBubble(soulSnap.bubbleText, 3800);
      renderer.render(snapshot, now, dt);
      clipRecorder.captureIfReady(renderer.getLayers(), now, {
        isQuietIdle: isQuietIdle || snapshot.state === "SLEEPING",
        ecoMode: config.ecoMode,
        meetingStealth: isStealthMuted(),
        batteryPercent: lastBatteryPct,
        isCharging: lastHwMetrics?.isCharging ?? null,
      });

      // Slime care, about once a second. It waits while a meeting, an approval, another bubble,
      // the bubble ring or a colour pick is on screen.
      if (now - lastCareTick >= 1000) {
        lastCareTick = now;
        const locale = resolveLocale(config.locale);
        const quiet =
          (config.autoMeetingStealth && meetingStealthActive) || snapshot.needsApproval || snapshot.bubbleText !== null || menu.isOpen || picking !== null;
        const nudge = care.tick({ now: Date.now(), locale, quiet });
        if (nudge?.text) {
          const water = nudge.kind === "water";
          fsm.showBubble(water ? `${nudge.text}\n${CARE_WATER_HINT[locale]}` : nudge.text, water ? 12_000 : 8_000);
          if (soundAllowed()) audio.playSquish(false);
        }
      }

      if (snapshot.bubbleText) {
        const display = snapshot.needsApproval
          ? `${snapshot.bubbleText}  [Click → Terminal]`
          : snapshot.bubbleText;
        const showBust = Boolean(
          pendingActionBubble &&
          pendingActionBubble.showBustActions &&
          Date.now() < pendingActionBubble.expiresAt &&
          !snapshot.needsApproval
        );
        const renderKey = `${display}|${showBust ? "bust" : "plain"}`;
        if (renderKey !== lastBubbleRenderKey) {
          lastBubbleRenderKey = renderKey;
          bubbleEl.textContent = "";
          const txt = document.createElement("span");
          txt.textContent = display;
          bubbleEl.appendChild(txt);
          if (showBust) {
            const loc = resolveLocale(config.locale);
            const bar = document.createElement("div");
            bar.className = "bubble-actions";
            const receiptBtn = document.createElement("button");
            receiptBtn.type = "button";
            receiptBtn.className = "bubble-chip";
            receiptBtn.dataset.bustAction = "receipt";
            receiptBtn.textContent = loc === "zh" ? "🧾 打假小票" : loc === "ja" ? "🧾 レシート" : "🧾 BUSTED Receipt";
            const clipBtn = document.createElement("button");
            clipBtn.type = "button";
            clipBtn.className = "bubble-chip";
            clipBtn.dataset.bustAction = "clip";
            clipBtn.textContent = loc === "zh" ? "🎬 8秒片段" : loc === "ja" ? "🎬 8秒クリップ" : "🎬 8s Bust Clip";
            bar.append(receiptBtn, clipBtn);
            bubbleEl.appendChild(bar);
          }
        }
        bubbleEl.classList.remove("hidden");
        bubbleEl.classList.toggle("urgent", snapshot.needsApproval);
      } else {
        lastBubbleRenderKey = "";
        bubbleEl.classList.add("hidden");
      }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

void bootstrap();
