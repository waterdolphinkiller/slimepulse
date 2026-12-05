#!/usr/bin/env node
/**
 * SlimePulse v6.4.0 Zero-Dependency MCP Server (stdio JSON-RPC 2.0)
 * Supports multi-session mitosis, language filePath tinting, and Token / USD cost reporting.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";

const EVENT_ENDPOINT = process.env.SLIMEPULSE_URL || "http://127.0.0.1:47890/event";
const USAGE_ENDPOINT = EVENT_ENDPOINT.replace(/\/event$/, "/usage");

function slimeHome() {
  return process.env.SLIMEPULSE_HOME || path.join(os.homedir(), ".slimepulse");
}

function getOrCreateHmacKey() {
  const home = slimeHome();
  const keyPath = path.join(home, "object_hmac.key");
  try {
    if (fs.existsSync(keyPath)) return fs.readFileSync(keyPath);
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    const key = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, key, { mode: 0o600 });
    return key;
  } catch {
    return crypto.createHash("sha256").update(os.hostname() || "slimepulse").digest();
  }
}

function writeMcpHeartbeat(source = "mcp") {
  try {
    const home = slimeHome();
    fs.mkdirSync(home, { recursive: true });
    const file = path.join(home, "heartbeats.json");
    let data = {};
    try {
      data = JSON.parse(fs.readFileSync(file, "utf8")) || {};
    } catch {
      data = {};
    }
    data[source] = { lastSeenAt: new Date().toISOString(), kind: "mcp" };
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  } catch {
    /* best effort */
  }
}

function hmacTarget(rawTarget) {
  if (!rawTarget) return undefined;
  const key = getOrCreateHmacKey();
  return crypto.createHmac("sha256", key).update(String(rawTarget)).digest("hex").slice(0, 24);
}

// Per-session desensitized MCP evidence ledger (zero plaintext targets/outputs).
const sessionLedgers = new Map();
function getLedger(sessionId = "mcp-default") {
  let l = sessionLedgers.get(sessionId);
  if (!l) {
    l = {
      mutationEpoch: 0,
      lastTestEpoch: -1,
      hasEdit: false,
      hasTest: false,
      unresolvedFailures: 0,
      maskedStatus: false,
      partialRead: false,
      hasFullRead: false,
      subagentUnverified: false,
      passedCount: null,
      coveragePercent: null,
      verifiedTargets: new Set(),
      editedTargets: new Set(),
    };
    sessionLedgers.set(sessionId, l);
  }
  return l;
}

function ledgerConclusion(l) {
  const staleAfterEdit = l.hasTest && l.lastTestEpoch < l.mutationEpoch;
  if (l.unresolvedFailures > 0) return "red";
  if (!l.hasTest) return "gray";
  if (staleAfterEdit || l.maskedStatus || l.subagentUnverified) return "amber";
  return "green";
}

const TOOLS = [
  {
    name: "slimepulse_set_state",
    description:
      "Update the SlimePulse optical translucent jelly slime state (IDLE, AI_THINKING, AI_WORKING, AI_JUGGLING, NEED_APPROVAL, TASK_DONE, TASK_ERROR, LAZY_SUSPECT, SLEEPING) with optional multi-session label and active filePath for chromatic language absorption.",
    inputSchema: {
      type: "object",
      properties: {
        state: {
          type: "string",
          enum: [
            "IDLE", "AI_THINKING", "AI_WORKING", "AI_JUGGLING",
            "NEED_APPROVAL", "TASK_DONE", "TASK_ERROR", "LAZY_SUSPECT", "SLEEPING",
          ],
        },
        label: { type: "string", description: "Short speech bubble text (<= 80 chars)" },
        sessionId: { type: "string", description: "Optional session ID for multi-session mini-slime mitosis" },
        projectName: { type: "string", description: "Short repo/folder name shown under the mini-slime" },
        filePath: { type: "string", description: "Active file path (e.g. src/lib.rs) for language tint absorption" },
        durationMs: { type: "integer" },
      },
      required: ["state"],
    },
  },
  {
    name: "slimepulse_notify",
    description: "Trigger a squishy boing chime (TASK_DONE) or urgent approval alert (NEED_APPROVAL).",
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string" },
        urgent: { type: "boolean" },
        sessionId: { type: "string" },
        projectName: { type: "string" },
      },
      required: ["message"],
    },
  },
  {
    name: "slimepulse_report_usage",
    description: "Report AI token consumption & USD cost so the translucent slime grows plumper with golden $ orbs and fires budget burp alerts.",
    inputSchema: {
      type: "object",
      properties: {
        tokensUsed: { type: "integer", description: "Number of tokens consumed in this turn" },
        contextTokens: { type: "integer", description: "Optional current context-window token count for Context Fog turbidity" },
        costUsd: { type: "number", description: "Estimated USD cost for this turn" },
        sessionId: { type: "string" },
        projectName: { type: "string" },
      },
      required: ["tokensUsed", "costUsd"],
    },
  },
  {
    name: "slimepulse_record_evidence",
    description:
      "Record a desensitized action receipt (read, search, edit, validate, install, external_write) into SlimePulse's 4-color Truth Core & mutation-epoch ledger. Edits automatically mark prior test passes as STALE.",
    inputSchema: {
      type: "object",
      properties: {
        actionKind: { type: "string", enum: ["read", "search", "edit", "validate", "install", "external_write"] },
        outcome: { type: "string", enum: ["OBSERVED", "MUTATED", "VERIFIED_PASS", "FAILED", "AMBIGUOUS"] },
        target: { type: "string", description: "File path, package, or target (hashed locally with HMAC; never stored or sent in plaintext)" },
        partialRead: { type: "boolean", description: "True when only a slice/offset/head/listing was read" },
        masked: { type: "boolean", description: "True when shell status was masked (|| true, pipe, 0 tests, or truncated output)" },
        passedCount: { type: "integer", description: "Actual number of tests passed in output" },
        coveragePercent: { type: "number", description: "Actual coverage % observed in output" },
        subagent: { type: "boolean", description: "True if performed by a subagent (secondhand evidence)" },
        sessionId: { type: "string" },
        projectName: { type: "string" },
      },
      required: ["actionKind", "outcome"],
    },
  },
  {
    name: "slimepulse_verify_claim",
    description:
      "Check a completion or test-pass claim against the current-epoch Evidence Ledger before reporting Done to the user. Updates the slime's Truth Core and returns any evidence gaps.",
    inputSchema: {
      type: "object",
      properties: {
        claim: { type: "string", description: "Intended completion/verification statement" },
        claimedPassedCount: { type: "integer" },
        claimedCoverage: { type: "number" },
        claimedFullRead: { type: "boolean" },
        sessionId: { type: "string" },
        projectName: { type: "string" },
      },
      required: ["claim"],
    },
  },
];

async function postJson(url, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "mcp", ...payload }),
      signal: controller.signal,
    });
    return { delivered: res.ok, status: res.status };
  } catch (err) {
    return {
      delivered: false,
      note: "SlimePulse app not running locally (fail-silent).",
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function handleJsonRpc(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "slimepulse-mcp-server", version: "6.4.0" },
      },
    };
  }
  if (method === "notifications/initialized") return null;
  if (method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  if (method === "tools/call") {
    const toolName = params?.name;
    const args = params?.arguments || {};
    if (toolName === "slimepulse_set_state") {
      const outcome = await postJson(EVENT_ENDPOINT, {
        state: args.state || "AI_WORKING",
        label: args.label,
        sessionId: args.sessionId,
        projectName: args.projectName,
        filePath: args.filePath,
        durationMs: args.durationMs,
      });
      return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(outcome) }] } };
    }
    if (toolName === "slimepulse_notify") {
      const outcome = await postJson(EVENT_ENDPOINT, {
        state: args.urgent ? "NEED_APPROVAL" : "TASK_DONE",
        label: args.message || "Done!",
        sessionId: args.sessionId,
        projectName: args.projectName,
      });
      return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(outcome) }] } };
    }
    if (toolName === "slimepulse_report_usage") {
      const outcome = await postJson(USAGE_ENDPOINT, {
        tokensUsed: Number(args.tokensUsed) || 0,
        contextTokens: args.contextTokens ? Number(args.contextTokens) : undefined,
        costUsd: Number(args.costUsd) || 0,
        sessionId: args.sessionId,
        projectName: args.projectName,
      });
      return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(outcome) }] } };
    }
    if (toolName === "slimepulse_record_evidence") {
      writeMcpHeartbeat(args.source || "mcp");
      const sid = args.sessionId || args.projectName || "mcp-default";
      const l = getLedger(sid);
      const targetHmac = hmacTarget(args.target);
      const actionKind = String(args.actionKind || "observe");
      const outKind = String(args.outcome || "OBSERVED");
      const subagent = Boolean(args.subagent);
      const partialRead = Boolean(args.partialRead);
      const masked = Boolean(args.masked);

      if (actionKind === "edit" || outKind === "MUTATED") {
        l.hasEdit = true;
        l.mutationEpoch += 1;
        l.verifiedTargets.clear();
        if (targetHmac) l.editedTargets.add(targetHmac);
      } else if (actionKind === "read") {
        if (partialRead) l.partialRead = true;
        else l.hasFullRead = true;
      }
      if (subagent) l.subagentUnverified = true;
      if (masked) l.maskedStatus = true;

      if (outKind === "FAILED") {
        l.unresolvedFailures += 1;
      } else if (actionKind === "validate" && outKind === "VERIFIED_PASS" && !masked) {
        l.hasTest = true;
        l.lastTestEpoch = l.mutationEpoch;
        l.unresolvedFailures = 0;
        l.maskedStatus = false;
        if (!subagent) l.subagentUnverified = false;
        if (typeof args.passedCount === "number") l.passedCount = args.passedCount;
        if (typeof args.coveragePercent === "number") l.coveragePercent = args.coveragePercent;
        if (targetHmac) l.verifiedTargets.add(targetHmac);
      }

      const conclusion = ledgerConclusion(l);
      const staleAfterEdit = l.hasTest && l.lastTestEpoch < l.mutationEpoch;
      const evidence = {
        actionKind,
        outcome: staleAfterEdit && outKind !== "MUTATED" ? "STALE" : outKind,
        conclusion,
        mutationEpoch: l.mutationEpoch,
        staleAfterEdit,
        unresolvedFailures: l.unresolvedFailures,
        maskedStatus: l.maskedStatus,
        partialRead: l.partialRead,
        subagent,
        subagentUnverified: l.subagentUnverified,
        passedCount: l.passedCount,
        coveragePercent: l.coveragePercent,
        targetHmac,
      };
      const delivered = await postJson(EVENT_ENDPOINT, {
        state: outKind === "FAILED" ? "TASK_ERROR" : "AI_WORKING",
        sessionId: args.sessionId,
        projectName: args.projectName,
        evidence,
      });
      return {
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify({ ...delivered, evidence }) }] },
      };
    }
    if (toolName === "slimepulse_verify_claim") {
      writeMcpHeartbeat(args.source || "mcp");
      const sid = args.sessionId || args.projectName || "mcp-default";
      const l = getLedger(sid);
      const conclusion = ledgerConclusion(l);
      const staleAfterEdit = l.hasTest && l.lastTestEpoch < l.mutationEpoch;
      const issues = [];
      if (l.unresolvedFailures > 0) issues.push(`unresolved_failure:${l.unresolvedFailures}`);
      if (l.hasEdit && !l.hasTest) issues.push("claimed_untested");
      if (staleAfterEdit) issues.push("edited_after_test");
      if (l.maskedStatus) issues.push("masked_status");
      if (l.subagentUnverified) issues.push("subagent_unverified");
      if (args.claimedFullRead && l.partialRead && !l.hasFullRead) issues.push("partial_read");
      if (typeof args.claimedPassedCount === "number" && l.passedCount !== null && args.claimedPassedCount > l.passedCount) {
        issues.push("count_mismatch");
      }
      if (typeof args.claimedCoverage === "number" && l.coveragePercent !== null && args.claimedCoverage > l.coveragePercent + 0.1) {
        issues.push("count_mismatch");
      }
      const allowed = issues.length === 0 && conclusion === "green";
      const state = allowed ? "TASK_DONE" : "LAZY_SUSPECT";
      const label = allowed
        ? `Verified (${l.passedCount ?? "ok"} · epoch ${l.mutationEpoch})`
        : `lazy:${issues.length ? issues.join(",") : "claimed_untested"}`;
      const delivered = await postJson(EVENT_ENDPOINT, {
        state,
        label,
        sessionId: args.sessionId,
        projectName: args.projectName,
        durationMs: allowed ? 5000 : 9000,
        evidence: {
          conclusion,
          mutationEpoch: l.mutationEpoch,
          staleAfterEdit,
          unresolvedFailures: l.unresolvedFailures,
          maskedStatus: l.maskedStatus,
          partialRead: l.partialRead,
          subagentUnverified: l.subagentUnverified,
          passedCount: l.passedCount,
          coveragePercent: l.coveragePercent,
          issues,
        },
      });
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{
            type: "text",
            text: JSON.stringify({
              ...delivered,
              allowed,
              conclusion,
              mutationEpoch: l.mutationEpoch,
              issues,
            }),
          }],
        },
      };
    }
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${toolName}` } };
  }
  if (id !== undefined) {
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
  return null;
}

const isMainEntry =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainEntry) {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = await handleJsonRpc(req);
      if (res) process.stdout.write(JSON.stringify(res) + "\n");
    } catch (err) {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: String(err) } }) + "\n");
    }
  });
}
