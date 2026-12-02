/**
 * Zero-Latency Local Stacktrace -> 3-Line Minimal Repro Prompt Compressor.
 * Strips noisy node_modules / internal runtime frames and packs the root error + top user frames
 * into a crisp prompt ready to paste straight into Claude Code or Codex.
 */
export function compressErrorToPrompt(rawLog: string): string {
  const lines = rawLog
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return "Fix this issue: (empty log)";

  const errorLine =
    lines.find((l) => /(error|exception|panic|failed|traceback|typeerror|referenceerror)/i.test(l)) ??
    lines[0];

  const userFrames = lines
    .filter(
      (l) =>
        (/^\s*(at\s+|File\s+"|-->\s+)/i.test(l) || /\.(ts|tsx|js|py|rs|go):\d+/i.test(l)) &&
        !/(node_modules|node:internal|site-packages|\.cargo\/registry)/i.test(l)
    )
    .slice(0, 2);

  const parts = [`Fix this error: ${errorLine.slice(0, 140)}`];
  if (userFrames.length > 0) {
    parts.push(`Location: ${userFrames.join(" | ").slice(0, 160)}`);
  }
  parts.push("Explain root cause in 1 line and provide the minimal patch.");
  return parts.join("\n");
}
