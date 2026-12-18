/**
 * Minimal OpenAI-compatible streaming client. Defaults to Nebius Token Factory.
 * Works with any OpenAI-compatible endpoint via LLM_BASE_URL / LLM_API_KEY / LLM_MODEL.
 */

const DEFAULT_BASE = "https://api.tokenfactory.nebius.com/v1";

// Tried in order when LLM_MODEL isn't set or isn't available on the account.
const PREFERRED = [
  "moonshotai/Kimi-K2-Instruct",
  "deepseek-ai/DeepSeek-V3-0324-fast",
  "deepseek-ai/DeepSeek-V3-0324",
  "Qwen/Qwen3-235B-A22B-Instruct-2507",
  "openai/gpt-oss-120b",
  "meta-llama/Llama-3.3-70B-Instruct-fast",
  "meta-llama/Llama-3.3-70B-Instruct",
];

const OPENUI_BASE = process.env.OPENUI_BASE_URL || "https://api.thesys.dev/v1";
const OPENUI_FREE_MODELS = ["google/gemini-4-neon-free", "google/gemini-4-carbon-free", "google/gemini-4-hydrogen-free"];
const OPENUI_FREE_MODEL = OPENUI_FREE_MODELS[0];

/**
 * Which model to use, in order:
 *   LLM_API_KEY (+ LLM_BASE_URL) → any OpenAI-compatible endpoint
 *   NEBIUS_API_KEY              → Nebius Token Factory
 *   THESYS_API_KEY              → OpenUI Cloud (free models, no card needed)
 */
export function llmConfig() {
  if (process.env.LLM_API_KEY || process.env.NEBIUS_API_KEY) {
    const baseUrl = (process.env.LLM_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
    return {
      apiKey: process.env.LLM_API_KEY || process.env.NEBIUS_API_KEY || "",
      baseUrl,
      model: process.env.LLM_MODEL || "",
      provider: baseUrl.includes("nebius") ? "Nebius" : baseUrl.includes("thesys") ? "OpenUI Cloud" : "LLM",
    };
  }
  if (process.env.THESYS_API_KEY) {
    return { apiKey: process.env.THESYS_API_KEY, baseUrl: OPENUI_BASE, model: process.env.LLM_MODEL || OPENUI_FREE_MODEL, provider: "OpenUI Cloud" };
  }
  return { apiKey: "", baseUrl: DEFAULT_BASE, model: "", provider: "none" };
}

let resolvedModel: string | null = null;

async function resolveModel(): Promise<string> {
  const { apiKey, baseUrl, model } = llmConfig();
  if (model) return model;
  if (resolvedModel) return resolvedModel;
  try {
    const res = await fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (res.ok) {
      const data = (await res.json()) as { data?: { id: string }[] };
      const ids = new Set((data.data ?? []).map((m) => m.id));
      resolvedModel = PREFERRED.find((m) => ids.has(m)) ?? data.data?.[0]?.id ?? PREFERRED[0];
      return resolvedModel;
    }
  } catch {
    /* fall through */
  }
  return PREFERRED[0];
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Streams the model's text. Throws if the request fails before any text arrives. */
let workingModel: string | null = null;

/** Models to try in order. OpenUI Cloud's free models are sometimes unavailable, so we fall through them. */
async function candidates(): Promise<string[]> {
  const cfg = llmConfig();
  if (cfg.provider === "OpenUI Cloud" && !process.env.LLM_API_KEY) {
    const first = process.env.LLM_MODEL ? [process.env.LLM_MODEL] : [];
    return [...new Set([...(workingModel ? [workingModel] : []), ...first, ...OPENUI_FREE_MODELS])];
  }
  return [await resolveModel()];
}

export async function* streamChat(messages: ChatMessage[], signal?: AbortSignal, onlyModel?: string): AsyncGenerator<string> {
  const list = onlyModel ? [onlyModel] : await candidates();
  let lastErr: unknown = null;
  for (const model of list) {
    let produced = false;
    try {
      for await (const chunk of streamOne(model, messages, signal)) {
        produced = true;
        yield chunk;
      }
      if (produced) {
        workingModel = model;
        return;
      }
      lastErr = new Error(`${model} returned no text`);
    } catch (e) {
      if (produced) throw e; // can't switch models mid-answer
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("No model available");
}

async function* streamOne(model: string, messages: ChatMessage[], signal?: AbortSignal): AsyncGenerator<string> {
  const { apiKey, baseUrl } = llmConfig();
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, stream: true, temperature: 0.3, max_tokens: 2500 }),
    signal,
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    throw new Error(`LLM ${res.status}: ${detail.slice(0, 300)}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const json = JSON.parse(data);
        if (json.error) throw new Error(`${model}: ${json.error.message ?? JSON.stringify(json.error)}`);
        const delta: string | undefined = json.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch (e) {
        if (e instanceof Error && e.message.startsWith(model)) throw e;
        /* keep-alive or partial line */
      }
    }
  }
}

export function currentModelName() {
  return workingModel || llmConfig().model || resolvedModel || PREFERRED[0];
}

/** Strips ``` fences and any prose before the first statement. */
export function cleanProgram(text: string): string {
  let t = text;
  const fenced = t.match(/```[a-zA-Z-]*\n([\s\S]*?)(```|$)/);
  if (fenced) t = fenced[1];
  t = t.replace(/```/g, "");
  // models sometimes "think" in <think> tags
  t = t.replace(/<think>[\s\S]*?<\/think>/g, "");
  const first = t.search(/^[$A-Za-z_][\w$]*\s*=/m);
  return first < 0 ? "" : t.slice(first);
}

/** One-shot JSON completion (used to fill a Monid endpoint's input). */
export async function chatJSON<T>(system: string, user: string): Promise<T | null> {
  const { apiKey, baseUrl } = llmConfig();
  if (!apiKey) return null;
  try {
    const model = workingModel ?? (await candidates())[0];
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 400,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text: string = data.choices?.[0]?.message?.content ?? "";
    const m = text.match(/\{[\s\S]*\}/);
    return m ? (JSON.parse(m[0]) as T) : null;
  } catch {
    return null;
  }
}
