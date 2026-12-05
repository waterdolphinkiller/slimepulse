/**
 * What Slime Lab's Connect cards can do for each coding agent, and the arguments they pass to
 * the bundled hooks/install.mjs (run by the desktop app's `run_agent_installer`).
 */
export type AgentId = "claude" | "codex" | "gemini" | "cursor" | "windsurf" | "antigravity" | "cline";
export type Feature = "events" | "guard" | "lazy" | "mcp";

export const AGENT_IDS: AgentId[] = ["claude", "codex", "gemini", "cursor", "windsurf", "antigravity", "cline"];

export const AGENT_NAMES: Record<AgentId, string> = {
  claude: "Claude Code",
  codex: "Codex",
  gemini: "Gemini CLI",
  cursor: "Cursor",
  windsurf: "Windsurf",
  antigravity: "Antigravity",
  cline: "Cline",
};

/** The ids `detect_installed_agents` uses. */
export const DETECT_IDS: Record<AgentId, string> = {
  claude: "claude-code",
  codex: "codex",
  gemini: "gemini-cli",
  cursor: "cursor",
  windsurf: "windsurf",
  antigravity: "antigravity",
  cline: "cline",
};

/** What each agent can take, in the order the card shows it. */
export const AGENT_FEATURES: Record<AgentId, Feature[]> = {
  claude: ["events", "guard", "lazy"],
  codex: ["events", "guard", "lazy"],
  gemini: ["events", "guard", "mcp"],
  cursor: ["mcp"],
  windsurf: ["mcp"],
  antigravity: ["mcp"],
  cline: ["mcp"],
};

export interface AgentStatus {
  agent: AgentId;
  file: string;
  exists: boolean;
  events: boolean;
  guard: boolean;
  lazy: boolean;
  lazyBlock: boolean;
  mcp: boolean;
  stale: string[];
  lastHeartbeatAt?: string | null;
}

export function emptyStatus(agent: AgentId): AgentStatus {
  return { agent, file: "", exists: false, events: false, guard: false, lazy: false, lazyBlock: false, mcp: false, stale: [], lastHeartbeatAt: null };
}

/** Claude Code's reactions use the desktop app's own curl hooks; everything else runs on Node.js. */
export function needsNode(agent: AgentId, feature: Feature): boolean {
  return !(agent === "claude" && feature === "events");
}

export type ConnectionLevel = "none" | "partial" | "full";

export function connectionLevel(status: AgentStatus): ConnectionLevel {
  const on = AGENT_FEATURES[status.agent].filter((f) => status[f]).length;
  if (on === 0) return "none";
  return on === AGENT_FEATURES[status.agent].length ? "full" : "partial";
}

/** Installer arguments that turn `features` on (with the lazy check sending the agent back when `block`). */
export function connectArgs(agent: AgentId, features: Feature[], block = false): string[] {
  const flags = AGENT_FEATURES[agent].filter((f) => features.includes(f)).map((f) => `--${f}`);
  if (block && features.includes("lazy") && AGENT_FEATURES[agent].includes("lazy")) flags.push("--block");
  return ["--agent", agent, ...flags, "--write", "--json"];
}

/** Installer arguments that turn `features` off; none means every SlimePulse part. */
export function removeArgs(agent: AgentId, features: Feature[] = []): string[] {
  const flags = AGENT_FEATURES[agent].filter((f) => features.includes(f)).map((f) => `--${f}`);
  return ["--agent", agent, "--remove", ...flags, "--write", "--json"];
}

export function statusArgs(agent: AgentId): string[] {
  return ["--agent", agent, "--status", "--json"];
}

export type InstallerReply =
  | { ok: true; file?: string; backup?: string | null; changed?: boolean; next?: string; [key: string]: unknown }
  | { ok: false; error: string };

/** The installer prints one JSON line with --json; anything else is reported as the error text. */
export function parseInstallerReply(stdout: string, stderr = ""): InstallerReply {
  const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop() ?? "";
  try {
    const data = JSON.parse(line) as InstallerReply;
    if (data && typeof data === "object" && typeof data.ok === "boolean") return data;
  } catch {
    /* fall through */
  }
  return { ok: false, error: (stderr || stdout).trim().slice(0, 300) || "No reply from the installer" };
}

export function toStatus(agent: AgentId, reply: InstallerReply): AgentStatus {
  if (!reply.ok) return emptyStatus(agent);
  const r = reply as Record<string, unknown>;
  return {
    agent,
    file: typeof r.file === "string" ? r.file : "",
    exists: r.exists === true,
    events: r.events === true,
    guard: r.guard === true,
    lazy: r.lazy === true,
    lazyBlock: r.lazyBlock === true,
    mcp: r.mcp === true,
    stale: Array.isArray(r.stale) ? r.stale.filter((s): s is string => typeof s === "string") : [],
    lastHeartbeatAt: typeof r.lastHeartbeatAt === "string" ? r.lastHeartbeatAt : null,
  };
}

/** A Notification event the webhook shows as a speech bubble, so Test proves the slime is listening. */
export function testEventBody(agent: AgentId, message: string): string {
  return JSON.stringify({
    hook_event_name: "Notification",
    notification_type: "slime_lab_test",
    session_id: `slime-lab-${agent}`,
    message,
  });
}
