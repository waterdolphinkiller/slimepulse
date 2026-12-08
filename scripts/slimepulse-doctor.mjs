#!/usr/bin/env node
/**
 * SlimePulse v6.5.0 Zero-Dependency Environment & Multi-Agent Doctor CLI
 * Run: `npm run doctor` or `node bin/slimepulse.mjs doctor [--json]`
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { status } from "../hooks/install.mjs";

const HOME = os.homedir();
const PORT = Number(process.env.SLIMEPULSE_PORT || 47890);

function hasCmd(cmd) {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function slimeHome(env = process.env) {
  return env.SLIMEPULSE_HOME || path.join(env.HOME || env.USERPROFILE || HOME, ".slimepulse");
}

function readRecentHeartbeats(env = process.env, maxAgeMs = 15 * 60 * 1000) {
  try {
    const file = path.join(slimeHome(env), "heartbeats.json");
    if (!fs.existsSync(file)) return [];
    const data = JSON.parse(fs.readFileSync(file, "utf8")) || {};
    const now = Date.now();
    return Object.entries(data)
      .filter(([, v]) => typeof v?.lastSeenAt === "string" && now - Date.parse(v.lastSeenAt) <= maxAgeMs)
      .map(([agent, v]) => ({ agent, kind: v.kind, lastSeenAt: v.lastSeenAt }));
  } catch {
    return [];
  }
}

async function checkWebhook() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 700);
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: ctrl.signal });
    if (!res.ok) return { running: false };
    const data = await res.json();
    return { running: true, version: data.version };
  } catch (err) {
    return { running: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

function safeStatus(agent, env = process.env) {
  try {
    return status(agent, { env });
  } catch (err) {
    return { agent, exists: false, events: false, guard: false, lazy: false, mcp: false, stale: [], error: err.message };
  }
}

export async function runDoctor(env = process.env) {
  const home = env.HOME || env.USERPROFILE || HOME;
  const cargoOk = hasCmd("cargo");
  const agents = [
    { key: "claude", name: "Claude Code", paths: [path.join(home, ".claude")], mode: "Hooks + Passive Log Watcher" },
    { key: "codex", name: "OpenAI Codex CLI", paths: [path.join(env.CODEX_HOME || path.join(home, ".codex"))], mode: "Hooks + Passive Log Watcher" },
    { key: "opencode", name: "OpenCode", paths: [path.join(home, ".config", "opencode"), path.join(home, ".local", "share", "opencode")], mode: "Passive Log Watcher + MCP" },
    { key: "gemini", name: "Gemini CLI", paths: [path.join(home, ".gemini")], mode: "MCP Server + BeforeTool Guard + Events" },
    { key: "cursor", name: "Cursor", paths: [path.join(home, ".cursor")], mode: "MCP Server" },
    { key: "windsurf", name: "Windsurf", paths: [path.join(home, ".codeium", "windsurf")], mode: "MCP Server" },
    { key: "antigravity", name: "Google Antigravity", paths: [path.join(home, ".gemini", "antigravity"), path.join(home, ".gemini", "config")], mode: "MCP Server" },
    { key: "cline", name: "Cline", paths: [safeStatus("cline", env).file], mode: "MCP Server" },
  ].map((a) => {
    const st = a.key === "opencode" ? null : safeStatus(a.key, env);
    const detected = a.paths.some((p) => p && fs.existsSync(p)) || Boolean(st?.exists || st?.mcp);
    return {
      key: a.key,
      name: a.name,
      detected,
      mode: a.mode,
      connected: st ? { events: st.events, guard: st.guard, lazy: st.lazy, lazyBlock: st.lazyBlock, mcp: st.mcp, stale: st.stale } : null,
      lastHeartbeatAt: st?.lastHeartbeatAt || null,
    };
  });

  const live = await checkWebhook();
  const recentHeartbeats = readRecentHeartbeats(env);
  return {
    ok: true,
    node: process.version,
    cargo: cargoOk,
    port: PORT,
    webhook: live,
    recentHeartbeats,
    agents,
  };
}

function formatDoctor(report) {
  const lines = [];
  lines.push("🟢 SlimePulse v6.5.0 Doctor — Environment & 2026 AI Agent Check\n");
  lines.push("1. Toolchain:");
  lines.push(`   [OK]   Node.js ${report.node}`);
  lines.push(`   [${report.cargo ? "OK" : "WARN"}] Cargo / Rust ${report.cargo ? "detected (ready for `npm run tauri build`)" : "not installed (preview.html & MCP Server still work)"}`);

  lines.push("\n2. Detected AI Coding Agents (8 Supported):");
  let detectedCount = 0;
  for (const a of report.agents) {
    if (a.detected) detectedCount++;
    const parts = a.connected
      ? ["events", "guard", "lazy", "mcp"].filter((p) => a.connected[p])
      : [];
    const statusTag = parts.length ? ` [connected: ${parts.join(", ")}]` : "";
    const staleTag = a.connected?.stale?.length ? ` [STALE HOOKS: ${a.connected.stale.length}]` : "";
    lines.push(`   [${a.detected ? "FOUND" : " --  "}] ${a.name.padEnd(20)} -> ${a.mode}${statusTag}${staleTag}`);
  }
  if (detectedCount === 0) {
    lines.push("   (No local agent config folders detected yet — MCP & preview.html still work standalone.)");
  }

  lines.push("\n3. Integrations & Live App:");
  const claude = report.agents.find((a) => a.key === "claude");
  lines.push(
    `   [${claude?.connected?.events || claude?.connected?.guard || claude?.connected?.lazy ? "OK" : "INFO"}] Claude Code: ${
      claude?.connected && (claude.connected.events || claude.connected.guard || claude.connected.lazy)
        ? `Connected (${["events", "guard", "lazy"].filter((p) => claude.connected[p]).join(", ")})`
        : "Not configured yet (use SlimePulse tray -> Connect Agents...)"
    }`,
  );
  if (report.webhook.running) {
    lines.push(`   [OK] Local Webhook (127.0.0.1:${report.port}): Running (v${report.webhook.version})`);
  } else {
    const hbHint = report.recentHeartbeats.length
      ? `; recent heartbeats detected (${report.recentHeartbeats.map((h) => `${h.agent}:${h.kind}`).join(", ")}) — app may be running outside a localhost-restricted sandbox`
      : "";
    lines.push(`   [INFO] Local Webhook (127.0.0.1:${report.port}): Unreachable from this shell${hbHint}`);
  }
  lines.push("\nDone! Tip: Open preview.html in any browser to test SlimePulse in 3 seconds.");
  return lines.join("\n");
}

const isMain = Boolean(process.argv[1]) && (() => {
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
})();

if (isMain) {
  const report = await runDoctor(process.env);
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatDoctor(report));
  }
}
