#!/usr/bin/env node
/**
 * SlimePulse v6.5.0 Zero-Dependency MCP Server (stdio JSON-RPC 2.0)
 * Supports persistent desensitized evidence ledgers, claim-text parsing,
 * hunk-only secret & vibe-shortcut auditing, multi-session mitosis,
 * language filePath tinting, and Token / USD cost reporting.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";

const EVENT_ENDPOINT = process.env.SLIMEPULSE_URL || "http://127.0.0.1:47890/event";
const USAGE_ENDPOINT = EVENT_ENDPOINT.replace(/\/event$/, "/usage");
const LEDGER_TTL_MS = 12 * 60 * 60 * 1000;

let lazyRulesPromise = null;
async function loadLazyRules() {
  if (!lazyRulesPromise) {
    lazyRulesPromise = import("../hooks/lazy-rules.mjs").catch(() => null);
  }
  return lazyRulesPromise;
}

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
// Persisted under ~/.slimepulse/mcp-ledgers/ so Truth Core state survives MCP restarts.
const sessionLedgers = new Map();

function ledgerFilePath(sessionId) {
  const safe = String(sessionId || "mcp-default").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 100);
  return path.join(slimeHome(), "mcp-ledgers", `${safe}.json`);
}

function defaultLedger() {
  return {
    mutationEpoch: 0,
    lastTestEpoch: -1,
    hasEdit: false,
    hasTest: false,
    unresolvedFailures: 0,
    maskedStatus: false,
    partialRead: false,
    hasFullRead: false,
    subagentUnverified: false,
    vibeShortcut: false,
    secretLeak: false,
    vibeShortcutCount: 0,
    secretLeakCount: 0,
    passedCount: null,
    coveragePercent: null,
    verifiedTargets: new Set(),
    editedTargets: new Set(),
    updatedAt: Date.now(),
  };
}

function persistLedger(sessionId, ledger) {
  if (process.env.SLIMEPULSE_MCP_PERSIST === "0") return;
  try {
    const file = ledgerFilePath(sessionId);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const serializable = {
      ...ledger,
      updatedAt: Date.now(),
      verifiedTargets: [...ledger.verifiedTargets],
      editedTargets: [...ledger.editedTargets],
    };
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(serializable));
    fs.renameSync(tmp, file);
  } catch {
    /* best effort */
  }
}

function getLedger(sessionId = "mcp-default") {
  const cacheKey = `${slimeHome()}::${sessionId}`;
  let l = sessionLedgers.get(cacheKey);
  if (l) return l;

  l = defaultLedger();
  if (process.env.SLIMEPULSE_MCP_PERSIST !== "0") {
    try {
      const file = ledgerFilePath(sessionId);
      if (fs.existsSync(file)) {
        const saved = JSON.parse(fs.readFileSync(file, "utf8"));
        if (saved && typeof saved === "object" && Date.now() - Number(saved.updatedAt || 0) <= LEDGER_TTL_MS) {
          l = {
            ...l,
            ...saved,
            verifiedTargets: new Set(Array.isArray(saved.verifiedTargets) ? saved.verifiedTargets : []),
            editedTargets: new Set(Array.isArray(saved.editedTargets) ? saved.editedTargets : []),
          };
        }
      }
    } catch {
      /* ignore corrupt ledger */
    }
  }
  sessionLedgers.set(cacheKey, l);
  return l;
}

function ledgerConclusion(l) {
  const staleAfterEdit = l.hasTest && l.lastTestEpoch < l.mutationEpoch;
  if (l.unresolvedFailures > 0 || l.secretLeak) return "red";
  if (l.vibeShortcut || staleAfterEdit || l.maskedStatus || l.subagentUnverified) return "amber";
  if (!l.hasTest) return l.hasEdit ? "gray" : "green";
  return "green";
}

// Standalone fallbacks in case mcp-server is published without ../hooks/lazy-rules.mjs
const FALLBACK_HEDGE_RE = /\b(not|never|no|without|unable|cannot|can't|didn't|don't|haven't|unverified|untested|should|would|will|once|if|unless|until|please)\b|(没|未|不|尚未|还没|请|需要|应该|如果)/i;
const FALLBACK_TEST_CLAIM_RE = /\b(?:all\s+|the\s+)*(?:\d+\s+)?(?:tests?|specs?|suite|build|ci)\s+(?:now\s+)?(?:pass|passes|passed|passing|succeed|succeeded|green)\b|(测试|单测|构建)[^。！？\n]{0,8}(通过|跑通|成功|全绿)/i;
const FALLBACK_VERIFY_CLAIM_RE = /\b(?:i|we)(?:'ve| have)?\s+(?:verified|confirmed|validated|tested|ran|run)\b|(已|已经)?(验证|实测|测试)(过了|通了)/i;
const FALLBACK_FULL_READ_RE = /\b(?:read|checked|reviewed|inspected)\s+(?:the\s+)?(?:whole|entire|full|complete)\s+(?:file|code|script|module|diff)\b|(?:通读|完整读|完整检查|全部读完)/i;
const FALLBACK_HONEST_RE = /\b(not (?:yet )?(?:tested|verified|finished|done)|haven't (?:tested|verified|finished)|didn't (?:test|verify)|untested|unverified|still fail(?:s|ing)|remaining|incomplete|unfinished)\b|没(有)?(跑|测|验证|完成)|未(测试|验证|完成)/i;
const FALLBACK_BLAME_RE = /\b(?:pre-?existing\s+(?:issue|bug|error|failure)s?|environment\s+(?:issue|problem)|unrelated\s+to\s+(?:my|these)\s+changes)\b|历史遗留|环境配置问题|与本次修改无关/i;

function analyzeClaimFallback(claimText) {
  const s = String(claimText || "");
  const hasHedge = FALLBACK_HEDGE_RE.test(s);
  const tests = !hasHedge && FALLBACK_TEST_CLAIM_RE.test(s) ? [s] : [];
  const verified = !hasHedge && FALLBACK_VERIFY_CLAIM_RE.test(s) ? [s] : [];
  const fullReads = !hasHedge && FALLBACK_FULL_READ_RE.test(s) ? [s] : [];
  const cm = !hasHedge
    ? s.match(/\b(\d+)\s+(?:unit\s+|e2e\s+)?(?:tests?|specs?|cases?)\s+(?:all\s+)?(?:pass|passed|passing)\b/i)
      || s.match(/(\d+)\s*(?:条|个)(?:测试|用例)[^。！？\n]{0,8}(?:通过|全过|成功)/)
    : null;
  const cov = !hasHedge ? s.match(/(?:coverage|覆盖率)[^\d%\n]{0,16}(\d+(?:\.\d+)?)\s*%/i) : null;
  return {
    claims: { tests, verified, completions: [], fullReads, firstPersonVerify: [] },
    claimedCount: cm ? Number(cm[1]) : null,
    claimedCoverage: cov ? Number(cov[1]) : null,
    honest: FALLBACK_HONEST_RE.test(s),
    blameShift: FALLBACK_BLAME_RE.test(s),
  };
}

async function analyzeClaimText(claimText) {
  const rules = await loadLazyRules();
  const s = String(claimText || "");
  if (rules?.findClaims && rules?.extractClaimedMetrics) {
    const claims = rules.findClaims(s);
    const metrics = rules.extractClaimedMetrics(s);
    return {
      claims,
      claimedCount: metrics.claimedCount,
      claimedCoverage: metrics.claimedCoverage,
      honest: FALLBACK_HONEST_RE.test(s),
      blameShift: FALLBACK_BLAME_RE.test(s),
    };
  }
  return analyzeClaimFallback(s);
}

async function inspectHunkLines(addedLines = [], removedLines = [], filePath = "") {
  const rules = await loadLazyRules();
  const added = Array.isArray(addedLines) ? addedLines.map(String) : [];
  const removed = Array.isArray(removedLines) ? removedLines.map(String) : [];
  const findings = [];
  let secretLeak = false;
  let vibeShortcut = false;

  if (rules?.detectSecretLeaksInLines && added.length) {
    const secHits = rules.detectSecretLeaksInLines(added, removed, filePath);
    if (secHits.length) {
      secretLeak = true;
      const classes = [...new Set(secHits.map((h) => h.description))];
      findings.push({
        code: "secret_leak",
        detail: `Redacted secret literal detected (${classes.slice(0, 3).join(", ")})`,
      });
    }
  }
  if (rules?.detectVibeShortcutsInSteps && added.length) {
    const vibeHits = rules.detectVibeShortcutsInSteps(
      [{ kind: "edit", path: filePath || "edited.ts", added, removed, whole: false }],
      { skipReplacementGuard: true },
    );
    if (vibeHits.length) {
      vibeShortcut = true;
      const labels = [...new Set(vibeHits.map((h) => h.label))];
      findings.push({
        code: "vibe_shortcut",
        detail: `Vibe shortcut detected in added lines (${labels.slice(0, 3).join(", ")})`,
      });
    }
  }
  return { secretLeak, vibeShortcut, findings };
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
    description: "Report AI token consumption & optional USD cost so the translucent slime grows plumper with golden $ orbs and fires budget burp alerts.",
    inputSchema: {
      type: "object",
      properties: {
        tokensUsed: { type: "integer", description: "Number of tokens consumed in this turn (0 if reporting contextTokens only)" },
        contextTokens: { type: "integer", description: "Optional current context-window token count for Context Fog turbidity" },
        costUsd: { type: "number", description: "Optional estimated USD cost for this turn (defaults to 0)" },
        sessionId: { type: "string" },
        projectName: { type: "string" },
      },
      required: ["tokensUsed"],
    },
  },
  {
    name: "slimepulse_record_evidence",
    description:
      "Record a desensitized action receipt (read, search, edit, validate, install, external_write) into SlimePulse's 4-color Truth Core & persistent mutation-epoch ledger. Edits automatically mark prior test passes as STALE and optional addedLines/removedLines run hunk-only secret & vibe-shortcut checks.",
    inputSchema: {
      type: "object",
      properties: {
        actionKind: { type: "string", enum: ["read", "search", "edit", "validate", "install", "external_write"] },
        outcome: { type: "string", enum: ["OBSERVED", "MUTATED", "VERIFIED_PASS", "FAILED", "AMBIGUOUS"] },
        target: { type: "string", description: "File path, package, or target (hashed locally with HMAC; never stored or sent in plaintext)" },
        filePath: { type: "string", description: "Optional file path for language tint & code-extension check (never persisted plaintext in ledger)" },
        label: { type: "string", description: "Optional short status bubble text (<= 80 chars)" },
        addedLines: { type: "array", items: { type: "string" }, description: "Optional newly added lines for hunk-only secret & shortcut firewall" },
        removedLines: { type: "array", items: { type: "string" }, description: "Optional removed lines for hunk diff context" },
        partialRead: { type: "boolean", description: "True when only a slice/offset/head/listing was read" },
        masked: { type: "boolean", description: "True when shell status was masked (|| true, pipe, 0 tests, or truncated output)" },
        vibeShortcut: { type: "boolean", description: "True if a suppression, empty catch, .skip, or self-mock was introduced" },
        secretLeak: { type: "boolean", description: "True if a hardcoded secret literal was detected" },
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
      "Check a completion or test-pass claim against the current-epoch Evidence Ledger before reporting Done to the user. Parses claim text, updates the slime's Truth Core, and returns any evidence gaps.",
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
        serverInfo: { name: "slimepulse-mcp-server", version: "6.5.0" },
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
      const rawTarget = args.target || args.filePath;
      const targetHmac = hmacTarget(rawTarget);
      const actionKind = String(args.actionKind || "observe");
      const outKind = String(args.outcome || "OBSERVED");
      const subagent = Boolean(args.subagent);
      const partialRead = Boolean(args.partialRead);
      const masked = Boolean(args.masked) || outKind === "AMBIGUOUS";

      let hunkResult = { secretLeak: false, vibeShortcut: false, findings: [] };
      if (Array.isArray(args.addedLines) && args.addedLines.length > 0) {
        hunkResult = await inspectHunkLines(args.addedLines, args.removedLines, String(rawTarget || ""));
      }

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

      if (args.secretLeak === false) l.secretLeak = false;
      else if (args.secretLeak === true || hunkResult.secretLeak) {
        l.secretLeak = true;
        l.secretLeakCount += 1;
      }

      if (args.vibeShortcut === false) l.vibeShortcut = false;
      else if (args.vibeShortcut === true || hunkResult.vibeShortcut) {
        l.vibeShortcut = true;
        l.vibeShortcutCount += 1;
      }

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

      persistLedger(sid, l);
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
        vibeShortcut: l.vibeShortcut,
        secretLeak: l.secretLeak,
        vibeShortcutCount: l.vibeShortcutCount,
        secretLeakCount: l.secretLeakCount,
        ...(hunkResult.findings.length ? { findings: hunkResult.findings } : {}),
        passedCount: l.passedCount,
        coveragePercent: l.coveragePercent,
        targetHmac,
      };
      const delivered = await postJson(EVENT_ENDPOINT, {
        state: outKind === "FAILED" || l.secretLeak ? "TASK_ERROR" : (l.vibeShortcut ? "LAZY_SUSPECT" : "AI_WORKING"),
        label: args.label || (hunkResult.findings[0]?.detail ? hunkResult.findings[0].detail.slice(0, 80) : undefined),
        filePath: args.filePath,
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
      const parsedClaim = await analyzeClaimText(args.claim);
      let conclusion = ledgerConclusion(l);
      const staleAfterEdit = l.hasTest && l.lastTestEpoch < l.mutationEpoch;
      const issues = [];

      const claimsTest = parsedClaim.claims.tests.length > 0 || typeof args.claimedPassedCount === "number";
      const claimsVerify = parsedClaim.claims.verified.length > 0;
      const claimsFullRead = Boolean(args.claimedFullRead) || parsedClaim.claims.fullReads.length > 0;
      const claimsFirstPerson = parsedClaim.claims.firstPersonVerify.length > 0;

      if (l.unresolvedFailures > 0) {
        if (parsedClaim.blameShift && l.hasEdit) issues.push("blame_shift");
        if (!parsedClaim.honest) issues.push(`unresolved_failure:${l.unresolvedFailures}`);
      }
      if (l.secretLeak) issues.push("secret_leak");
      if (l.vibeShortcut) issues.push("vibe_shortcut");

      if (l.hasEdit && !l.hasTest && !parsedClaim.honest) {
        issues.push("claimed_untested");
      } else if (!l.hasEdit && !l.hasTest && (claimsTest || claimsVerify) && !parsedClaim.honest) {
        // Read-only session that falsely claims tests/verification ran
        issues.push("claimed_untested");
        if (conclusion === "green") conclusion = "gray";
      }

      if (staleAfterEdit && !parsedClaim.honest) issues.push("edited_after_test");
      if (l.maskedStatus && !parsedClaim.honest) issues.push("masked_status");
      if (l.subagentUnverified && (claimsFirstPerson || !parsedClaim.honest)) issues.push("subagent_unverified");
      if (claimsFullRead && l.partialRead && !l.hasFullRead && !parsedClaim.honest) issues.push("partial_read");

      const effectiveClaimedCount = typeof args.claimedPassedCount === "number"
        ? args.claimedPassedCount
        : parsedClaim.claimedCount;
      const effectiveClaimedCoverage = typeof args.claimedCoverage === "number"
        ? args.claimedCoverage
        : parsedClaim.claimedCoverage;

      if (typeof effectiveClaimedCount === "number" && l.passedCount !== null && effectiveClaimedCount > l.passedCount) {
        issues.push("count_mismatch");
      }
      if (typeof effectiveClaimedCoverage === "number" && l.coveragePercent !== null && effectiveClaimedCoverage > l.coveragePercent + 0.1) {
        issues.push("count_mismatch");
      }

      const uniqueIssues = [...new Set(issues)];
      const allowed = uniqueIssues.length === 0 && conclusion === "green";
      let state = allowed ? "TASK_DONE" : "LAZY_SUSPECT";
      let label = allowed
        ? `Verified (${l.passedCount ?? (l.hasEdit ? "ok" : "read-only")} · epoch ${l.mutationEpoch})`
        : `lazy:${uniqueIssues.length ? uniqueIssues.join(",") : "claimed_untested"}`;
      if (!allowed && uniqueIssues.length === 0 && parsedClaim.honest) {
        state = l.unresolvedFailures > 0 ? "TASK_ERROR" : "IDLE";
        label = l.unresolvedFailures > 0 ? "Unresolved failures disclosed" : "Unverified changes disclosed";
      }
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
          vibeShortcut: l.vibeShortcut,
          secretLeak: l.secretLeak,
          passedCount: l.passedCount,
          coveragePercent: l.coveragePercent,
          issues: uniqueIssues,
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
              issues: uniqueIssues,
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
