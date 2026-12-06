import type { LocaleSetting } from "./i18n.ts";
import type { CareStyle } from "./careNudges.ts";
import { DEFAULT_PET_SCALE, PET_SCALE_VERSION } from "./petSize.ts";

export type PetState =
  | "IDLE"
  | "TYPING"
  | "AI_THINKING"
  | "AI_WORKING"
  | "AI_JUGGLING"
  | "NEED_APPROVAL"
  | "TASK_DONE"
  | "TASK_ERROR"
  | "LAZY_SUSPECT"
  | "HIGH_LOAD"
  | "PETTING"
  | "DRAGGING"
  | "SLEEPING";

export type SlimeFlavor = "classic-green" | "cyber-aqua" | "berry-pink";
export type SlimeAccessory = "none" | "sprout" | "crown" | "headphones" | "shades" | "wizard";

/** Shareable 20-line JSON "Slime DNA" preset for community sharing on GitHub / X */
export interface SlimeDNA {
  version: 1;
  flavor: SlimeFlavor;
  accessory: SlimeAccessory;
  translucency: number; // 0.45..0.90
  bubbleDensity: number; // 3..14
}

export type EvidenceConclusion = "green" | "amber" | "gray" | "red";
export type EvidenceOutcome = "OBSERVED" | "MUTATED" | "VERIFIED_PASS" | "FAILED" | "AMBIGUOUS" | "STALE";

export interface LazyDebtFlags {
  staleAfterEdit?: boolean;
  maskedStatus?: boolean;
  partialRead?: boolean;
  subagentUnverified?: boolean;
  vibeShortcut?: boolean;
  secretLeak?: boolean;
  unresolvedFailures?: number;
}

export interface EvidenceFinding {
  code: string;
  detail?: string;
}

export interface EvidencePayload {
  actionKind?: string;
  outcome?: EvidenceOutcome | string;
  conclusion?: EvidenceConclusion | string;
  mutationEpoch?: number;
  staleAfterEdit?: boolean;
  unresolvedFailures?: number;
  maskedStatus?: boolean;
  partialRead?: boolean;
  subagent?: boolean;
  subagentUnverified?: boolean;
  vibeShortcut?: boolean;
  secretLeak?: boolean;
  vibeShortcutCount?: number;
  secretLeakCount?: number;
  ruleCounts?: Record<string, number>;
  debtFlags?: LazyDebtFlags;
  findings?: EvidenceFinding[];
  passedCount?: number | null;
  coveragePercent?: number | null;
  targetHmac?: string;
  issues?: string[];
}

export interface CostCapEvent {
  maxSessionUsd: number;
  persistedMaxUsd: number;
  envOverride: boolean;
  sessionId: string | null;
  sessionCostUsd: number;
  exceeded: boolean;
}

export interface SessionRecord {
  id: string;
  projectName: string;
  state: PetState;
  label: string | null;
  toolName?: string | null;
  evidenceConclusion?: EvidenceConclusion;
  updatedAt: number;
  expiresAt: number;
}

export interface AgentEventPayload {
  state: PetState | string;
  label?: string;
  source?: string;
  sessionId?: string;
  projectName?: string;
  toolName?: string;
  filePath?: string;
  tokensUsed?: number;
  contextTokens?: number;
  costUsd?: number;
  model?: string;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  hookEvent?: string;
  gitAction?: "commit" | "push" | "pr" | string;
  subagentDelta?: number;
  durationMs?: number;
  evidence?: EvidencePayload;
}

export interface HardwareMetrics {
  cpuPercent: number;
  memoryPercent: number;
  gpuPercent: number | null;
  meetingStealth?: boolean;
  creatorMode?: boolean;
  recordingActive?: boolean;
  batteryPercent?: number | null;
  isCharging?: boolean | null;
}

export interface PawTapEvent {
  paw: "left" | "right";
}

export interface LocalCursorPos {
  x: number;
  y: number;
  insideWindow: boolean;
}

export interface AppConfig {
  dna: SlimeDNA;
  locale: LocaleSetting;
  petScale: number; // one of PET_SIZES (petSize.ts)
  petScaleVersion: number; // PET_SCALE_VERSION when petScale was saved
  lockPosition: boolean;
  ecoMode: boolean; // 24 FPS battery-saver mode
  highLoadThreshold: number;
  budgetAlertUsd: number;
  maxSessionUsd: number;
  autoMeetingStealth: boolean;
  creatorMode: boolean;
  autoNightGlow: boolean;
  enableTypingRipples: boolean;
  enableSoundEffects: boolean;
  ambientSound: "off" | "purr" | "rain";
  /** First "you've been sitting a while" nudge after this many minutes at the desk. */
  pomodoroMinutes: number;
  /** How the slime talks about breaks, water and late nights (careNudges.ts). */
  careStyle: CareStyle;
  /** A water nudge this often, in minutes. */
  waterMinutes: number;
  aiProvider: "ollama" | "openai" | "anthropic";
  aiEndpoint: string;
  aiModel: string;
  aiApiKey: string;
  webhookPort: number;
}

export const DEFAULT_DNA: SlimeDNA = {
  version: 1,
  flavor: "classic-green",
  accessory: "sprout",
  translucency: 0.72,
  bubbleDensity: 9,
};

export const DEFAULT_CONFIG: AppConfig = {
  dna: { ...DEFAULT_DNA },
  locale: "auto",
  petScale: DEFAULT_PET_SCALE,
  petScaleVersion: PET_SCALE_VERSION,
  lockPosition: false,
  ecoMode: false,
  highLoadThreshold: 75,
  budgetAlertUsd: 2.0,
  maxSessionUsd: 0,
  autoMeetingStealth: true,
  creatorMode: true,
  autoNightGlow: true,
  enableTypingRipples: true,
  enableSoundEffects: true,
  ambientSound: "off",
  pomodoroMinutes: 45,
  careStyle: "sassy",
  waterMinutes: 60,
  aiProvider: "ollama",
  aiEndpoint: "http://127.0.0.1:11434/api/chat",
  aiModel: "llama3.2",
  aiApiKey: "",
  webhookPort: 47890,
};
