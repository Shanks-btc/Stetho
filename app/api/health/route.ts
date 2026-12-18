import { currentModelName, llmConfig, streamChat } from "@/lib/llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Checks the model connection without revealing any key. */
export async function GET() {
  const cfg = llmConfig();
  const out: Record<string, unknown> = {
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    model: cfg.model || "(auto)",
    hasModelKey: !!cfg.apiKey,
    hasMonidKey: !!process.env.MONID_API_KEY,
  };
  if (!cfg.apiKey) return Response.json({ ...out, ok: false, note: "No model key: using the built-in writer" });
  const t0 = Date.now();
  try {
    let text = "";
    for await (const chunk of streamChat([
      { role: "system", content: "Reply with exactly: root = Callout(\"ok\")" },
      { role: "user", content: "ping" },
    ])) {
      text += chunk;
      if (text.length > 200) break;
    }
    return Response.json({ ...out, model: currentModelName(), ok: text.length > 0, ms: Date.now() - t0, sample: text.slice(0, 200) });
  } catch (e) {
    return Response.json({ ...out, model: currentModelName(), ok: false, ms: Date.now() - t0, error: String((e as Error).message).slice(0, 500) });
  }
}
