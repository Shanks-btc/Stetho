import { analyze, compare } from "@/lib/analyze";
import { describeEvent, type Mode, type StethoEvent } from "@/lib/events";
import { initialScreen, patchFor, type PatchContext } from "@/lib/fallback";
import { cleanProgram, currentModelName, llmConfig, streamChat } from "@/lib/llm";
import { analysisBrief, systemPrompt, validateProgram } from "@/lib/prompt";
import { compactScan, normalizeScan, type Scan } from "@/lib/scan";
import { mergeStatements } from "@openuidev/lang-core";

export const runtime = "nodejs";
export const maxDuration = 60;

interface Body {
  scan: Scan;
  complaint?: string;
  mode?: Mode;
  /** present for edits */
  program?: string;
  event?: StethoEvent;
  before?: Scan;
  phase?: PatchContext["phase"];
  fixCause?: string;
  /** force the deterministic writer (demo/testing) */
  offline?: boolean;
}

/**
 * Streams OpenUI Lang. For a first diagnosis the stream is a full program;
 * for an event it is a patch the client merges into the current program.
 * Response headers say who wrote it (model or the deterministic writer).
 */
export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  if (!body?.scan) return new Response("Missing scan", { status: 400 });
  const scan = normalizeScan(body.scan);
  const before = body.before ? normalizeScan(body.before) : undefined;
  const mode: Mode = body.mode === "expert" ? "expert" : "beginner";
  const complaint = (body.complaint ?? "").slice(0, 400);
  const edit = !!(body.program && body.event);
  const ctx: PatchContext = { scan, complaint, mode, before, phase: body.phase, fixCause: body.fixCause };

  const fallbackText = edit ? patchFor(body.event!, ctx) : initialScreen(scan, complaint, mode);
  const { apiKey } = llmConfig();
  const useModel = !!apiKey && !body.offline && process.env.STETHO_OFFLINE !== "1";

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (t: string) => controller.enqueue(encoder.encode(t));
      if (!useModel) {
        await streamSlowly(fallbackText, send);
        controller.close();
        return;
      }
      try {
        const analysis = analyze(scan, complaint);
        const user = edit
          ? [
              `CURRENT PROGRAM:\n${body.program}`,
              `EVENT: ${describeEvent(body.event!)}`,
              body.event!.type === "rescan" && before ? `COMPARISON ROWS (use as-is in BeforeAfter): ${JSON.stringify(compare(before, scan))}` : "",
              `ANALYSIS: ${analysisBrief(analysis)}`,
              `REFERENCE PATCH (a valid answer you may improve on, keep its numbers): \n${fallbackText}`,
              "Reply with the patch only.",
            ].filter(Boolean).join("\n\n")
          : [
              `USER COMPLAINT: ${complaint || "(none given, diagnose from the scan)"}`,
              `SCAN: ${JSON.stringify(compactScan(scan))}`,
              `ANALYSIS: ${analysisBrief(analysis)}`,
              `REFERENCE SCREEN (valid; improve wording and layout for this user, keep the numbers):\n${fallbackText}`,
              "Write the diagnosis screen.",
            ].join("\n\n");

        let raw = "";
        let sent = "";
        for await (const chunk of streamChat(
          [
            { role: "system", content: systemPrompt({ edit, mode }) },
            { role: "user", content: user },
          ],
          req.signal,
        )) {
          raw += chunk;
          // hold back a possible half-written fence at the end
          const clean = cleanProgram(raw.replace(/`{1,2}$/, ""));
          if (clean.startsWith(sent) && clean.length > sent.length) {
            send(clean.slice(sent.length));
            sent = clean;
          }
        }
        const finalText = cleanProgram(raw);
        if (!finalText.trim()) {
          console.error("[diagnose] model returned no program. Raw start:", raw.slice(0, 300));
          send(`\n\u0000REPLACE\u0000${fallbackText}`);
          controller.close();
          return;
        }
        // validate: the merged/full program must still render
        const check = validateProgram(edit ? mergeStatements(body.program!, finalText) : finalText);
        const fatal = !check.ok || check.errors.some((e) => e.code === "unknown-component" || e.code === "no-root");
        if (fatal) {
          // tell the client to replace what it got with the reference
          send(`\n\u0000REPLACE\u0000${fallbackText}`);
        }
      } catch (err) {
        console.error("[diagnose] model failed, using deterministic writer:", err);
        send(`\n\u0000REPLACE\u0000${fallbackText}`);
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Stetho-Writer": useModel ? `${llmConfig().provider}:${currentModelName()}` : "deterministic",
    },
  });
}

/** Stream the deterministic program in small chunks so the UI still builds live. */
async function streamSlowly(text: string, send: (t: string) => void) {
  const lines = text.split(/(?<=\n)/);
  for (const line of lines) {
    for (let i = 0; i < line.length; i += 48) {
      send(line.slice(i, i + 48));
      await new Promise((r) => setTimeout(r, 14));
    }
  }
}
