import type { SlimeAccessory } from "./types.ts";

export type CodeLanguage =
  | "none"
  | "rust"
  | "python"
  | "typescript"
  | "javascript"
  | "go"
  | "cpp"
  | "java"
  | "kotlin"
  | "swift"
  | "csharp"
  | "ruby"
  | "php"
  | "shell"
  | "sql"
  | "web";

export interface EvolutionState {
  xp: number;
  level: number;
  commits: number;
  activeLanguage: CodeLanguage;
  unlockedAccessories: SlimeAccessory[];
}

export const LANGUAGE_TINTS: Record<CodeLanguage, [number, number, number] | null> = {
  none: null,
  rust: [249, 115, 22],       // Molten Rust orange
  python: [59, 130, 246],     // Python cobalt blue
  typescript: [14, 165, 233], // TypeScript ocean cyan
  javascript: [250, 204, 21], // JavaScript amber gold
  go: [6, 182, 212],          // Go sky cyan
  cpp: [99, 102, 241],        // C / C++ indigo
  java: [239, 68, 68],        // Java crimson
  kotlin: [168, 85, 247],     // Kotlin violet
  swift: [244, 63, 94],       // Swift coral
  csharp: [139, 92, 246],     // C# amethyst
  ruby: [225, 29, 72],        // Ruby gem red
  php: [129, 140, 248],       // PHP periwinkle
  shell: [34, 197, 94],       // Shell emerald
  sql: [245, 158, 11],        // SQL warm gold
  web: [236, 72, 153],        // HTML/CSS/UI rose
};

const FILENAME_TO_LANGUAGE: Record<string, CodeLanguage> = {
  "cargo.toml": "rust",
  "cargo.lock": "rust",
  "pyproject.toml": "python",
  "requirements.txt": "python",
  "tsconfig.json": "typescript",
  "go.mod": "go",
  "go.sum": "go",
  "cmakelists.txt": "cpp",
  "makefile": "cpp",
  "pom.xml": "java",
  "build.gradle": "java",
  "build.gradle.kts": "kotlin",
  "package.swift": "swift",
  "gemfile": "ruby",
  "rakefile": "ruby",
};

const EXTENSION_TO_LANGUAGE: Record<string, CodeLanguage> = {
  ".rs": "rust",
  ".py": "python",
  ".pyi": "python",
  ".ipynb": "python",
  ".ts": "typescript",
  ".tsx": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".go": "go",
  ".c": "cpp",
  ".h": "cpp",
  ".cc": "cpp",
  ".cpp": "cpp",
  ".cxx": "cpp",
  ".hpp": "cpp",
  ".hh": "cpp",
  ".java": "java",
  ".kt": "kotlin",
  ".kts": "kotlin",
  ".swift": "swift",
  ".cs": "csharp",
  ".csproj": "csharp",
  ".rb": "ruby",
  ".php": "php",
  ".sh": "shell",
  ".bash": "shell",
  ".zsh": "shell",
  ".ps1": "shell",
  ".fish": "shell",
  ".sql": "sql",
  ".prisma": "sql",
  ".html": "web",
  ".htm": "web",
  ".css": "web",
  ".scss": "web",
  ".sass": "web",
  ".vue": "web",
  ".svelte": "web",
  ".astro": "web",
};

const LEVEL_UNLOCKS: Array<{ level: number; xpRequired: number; accessory: SlimeAccessory }> = [
  { level: 1, xpRequired: 0, accessory: "sprout" },
  { level: 2, xpRequired: 50, accessory: "shades" },
  { level: 3, xpRequired: 150, accessory: "headphones" },
  { level: 4, xpRequired: 300, accessory: "wizard" },
  { level: 5, xpRequired: 500, accessory: "crown" },
];

/**
 * Innovation 3: Code Language Absorption & Commit XP Evolution
 * Detects the active programming language from file paths (tinted chromatic absorption)
 * and levels up the slime with local XP on completed tasks & commits to unlock accessories.
 */
export class SlimeEvolutionEngine {
  private state: EvolutionState;

  constructor(initial?: Partial<EvolutionState>) {
    this.state = {
      xp: initial?.xp ?? 0,
      level: initial?.level ?? 1,
      commits: initial?.commits ?? 0,
      activeLanguage: initial?.activeLanguage ?? "none",
      unlockedAccessories: initial?.unlockedAccessories ?? ["none", "sprout"],
    };
    this.recomputeLevel();
  }

  public detectLanguageFromPath(filePath?: string | null): CodeLanguage {
    if (!filePath) return this.state.activeLanguage;
    const base = filePath.replace(/\\/g, "/").split("/").pop()?.toLowerCase() ?? "";
    const byName = FILENAME_TO_LANGUAGE[base];
    const dot = base.lastIndexOf(".");
    const ext = dot >= 0 ? base.slice(dot) : "";
    const matched = byName ?? EXTENSION_TO_LANGUAGE[ext];
    if (matched) this.state.activeLanguage = matched;
    return this.state.activeLanguage;
  }

  public awardXp(points: number, isCommit = false): { leveledUp: boolean; newLevel: number; unlocked: SlimeAccessory | null } {
    const prevLevel = this.state.level;
    this.state.xp += Math.max(0, Math.round(points));
    if (isCommit) this.state.commits += 1;

    const unlocked = this.recomputeLevel();
    return {
      leveledUp: this.state.level > prevLevel,
      newLevel: this.state.level,
      unlocked,
    };
  }

  private recomputeLevel(): SlimeAccessory | null {
    let newlyUnlocked: SlimeAccessory | null = null;
    for (const tier of LEVEL_UNLOCKS) {
      if (this.state.xp >= tier.xpRequired) {
        if (tier.level > this.state.level) this.state.level = tier.level;
        if (!this.state.unlockedAccessories.includes(tier.accessory)) {
          this.state.unlockedAccessories.push(tier.accessory);
          newlyUnlocked = tier.accessory;
        }
      }
    }
    return newlyUnlocked;
  }

  public getSnapshot(): EvolutionState {
    return { ...this.state, unlockedAccessories: [...this.state.unlockedAccessories] };
  }
}
