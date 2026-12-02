import type { AppConfig } from "./types.ts";

const SYSTEM_PROMPT =
  "You are SlimePulse, a concise translucent jelly slime desktop assistant. Given a pasted error log, code snippet, or foreign text, reply in AT MOST 3 short bullet lines (<= 220 chars total): either the root cause + fix, or a clear translation. No fluff.";

type Provider = AppConfig["aiProvider"];

/** What Slime Lab fills in when the provider changes (and what an empty field falls back to). */
export const PROVIDER_DEFAULTS: Record<Provider, { endpoint: string; model: string }> = {
  ollama: { endpoint: "http://127.0.0.1:11434/api/chat", model: "llama3.2" },
  openai: { endpoint: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini" },
  anthropic: { endpoint: "https://api.anthropic.com", model: "claude-haiku-5-5" },
};

/** The SDK wants the API's base URL; older settings saved the full /v1/messages address. */
export function anthropicBaseUrl(endpoint: string): string | undefined {
  const base = endpoint.trim().replace(/\/+$/, "").replace(/\/v1\/messages$/, "");
  return base || undefined;
}

/** Claude models from the 5 generation on take `output_config.effort`; older ones may reject it. */
function takesEffort(model: string): boolean {
  return /^claude-(haiku|sonnet|opus|fable|mythos)-([5-9]|\d{2})/.test(model);
}

async function askAnthropic(text: string, config: AppConfig): Promise<string> {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const model = config.aiModel.trim() || PROVIDER_DEFAULTS.anthropic.model;
  const client = new Anthropic({
    apiKey: config.aiApiKey,
    baseURL: anthropicBaseUrl(config.aiEndpoint),
    // The desktop app calls the API from its own window with the user's own key, which never
    // leaves this PC except to the API itself.
    dangerouslyAllowBrowser: true,
    maxRetries: 1,
    timeout: 30_000,
  });
  try {
    const response = await client.messages.create({
      model,
      // Thinking counts toward max_tokens on current models; the reply stays short because the
      // system prompt asks for three lines.
      max_tokens: 1024,
      ...(takesEffort(model) ? { output_config: { effort: "low" as const } } : {}),
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: text }],
    });
    if (response.stop_reason === "refusal") return "Claude declined to answer this one.";
    const reply = response.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("")
      .trim();
    if (!reply) throw new Error(response.stop_reason === "max_tokens" ? "the reply was cut off" : "empty reply");
    return reply;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error("the API key was not accepted");
    if (err instanceof Anthropic.NotFoundError) throw new Error(`model "${model}" not found`);
    if (err instanceof Anthropic.RateLimitError) throw new Error("rate limited, try again in a minute");
    if (err instanceof Anthropic.APIConnectionError) throw new Error("could not reach the Anthropic API");
    if (err instanceof Anthropic.APIError) throw new Error(`Anthropic API ${err.status ?? "error"}: ${err.message}`);
    throw err;
  }
}

/** Sends `text` to the chosen provider and returns its reply; throws with a short reason on failure. */
export async function askAi(text: string, config: AppConfig): Promise<string> {
  const trimmed = text.trim().slice(0, 3000);
  if (config.aiProvider === "anthropic") return askAnthropic(trimmed, config);
  if (config.aiProvider === "ollama") {
    const res = await fetch(config.aiEndpoint || PROVIDER_DEFAULTS.ollama.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.aiModel || PROVIDER_DEFAULTS.ollama.model,
        stream: false,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: trimmed },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = (await res.json()) as { message?: { content?: string } };
    const reply = data.message?.content?.trim();
    if (!reply) throw new Error("empty reply from Ollama");
    return reply;
  }
  const res = await fetch(config.aiEndpoint || PROVIDER_DEFAULTS.openai.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(config.aiApiKey ? { Authorization: `Bearer ${config.aiApiKey}` } : {}),
    },
    body: JSON.stringify({
      model: config.aiModel || PROVIDER_DEFAULTS.openai.model,
      max_tokens: 180,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: trimmed },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI-compatible API HTTP ${res.status}`);
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const reply = data.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new Error("empty reply");
  return reply;
}

/** A short made-up error Slime Lab's Test button sends to check the provider settings. */
export const AI_TEST_SNIPPET = "TypeError: Cannot read properties of undefined (reading 'map')\n    at renderList (src/list.ts:12:18)";

export async function analyzeClipboardSnippet(snippet: string, config: AppConfig): Promise<string> {
  if (!snippet.trim()) return "Clipboard is empty! Copy an error or snippet first.";
  try {
    return await askAi(snippet, config);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `AI unreachable (${msg}). Check Slime Lab > AI.`;
  }
}
