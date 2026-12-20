import { analyze, compare } from "@/lib/analyze";
import { describeEvent, type Mode, type StethoEvent } from "@/lib/events";
import { initialScreen, patchFor, type PatchContext } from "@/lib/fallback";
import { cleanProgram, currentModelName, llmConfig, streamChat } from "@/lib/llm";
import { analysisBrief, compactPrompt, systemPrompt, validateProgram } from "@/lib/prompt";
import { compactScan, normalizeScan, type Scan } from "@/lib/scan";
import { rank, SYMPTOMS, triageAsk, type TriageId, type TriageState } from "@/lib/triage";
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
  /** improve an already-rendered screen: reply is a patch, never a replacement */
  refine?: boolean;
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

  const { apiKey } = llmConfig();
  const useModel = !!apiKey && !body.offline && process.env.STETHO_OFFLINE !== "1";

  if (body.refine) return refine(req, body, scan, before, complaint, mode, useModel);

  const fallbackText = edit ? patchFor(body.event!, ctx) : initialScreen(scan, complaint, mode);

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
              platformLine(scan),
              `EVENT: ${describeEvent(body.event!)}`,
              body.event!.type === "rescan" && before ? `COMPARISON ROWS (use as-is in BeforeAfter): ${JSON.stringify(compare(before, scan))}` : "",
              `ANALYSIS: ${analysisBrief(analysis)}`,
              `REFERENCE PATCH (a valid answer you may improve on, keep its numbers): \n${fallbackText}`,
              "Reply with the patch only.",
            ].filter(Boolean).join("\n\n")
          : [
              platformLine(scan),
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

/**
 * Refine: the client already shows a valid screen (written instantly on the device).
 * The model rewrites it for this user and moment and replies with a patch.
 * If the model fails, the reply is simply empty and the instant screen stays.
 */
async function refine(req: Request, body: Body, scan: Scan, before: Scan | undefined, complaint: string, mode: Mode, useModel: boolean) {
  const headers = {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "X-Stetho-Writer": useModel ? `${llmConfig().provider}:${currentModelName()}` : "none",
  };
  const tri: TriageState | null =
    scan.triage && scan.triage.symptom in SYMPTOMS
      ? { symptom: scan.triage.symptom as TriageId, complaint, answers: scan.triage.answers ?? {}, platform: scan.device?.platform }
      : null;
  const fallbackAsk = (ev: Extract<StethoEvent, { type: "ask" }>) => (tri ? triageAsk(tri, ev.id, ev.question) : patchFor(ev, { scan, complaint, mode, before }));
  if (!useModel || !body.program) {
    const text = body.event?.type === "ask" ? fallbackAsk(body.event) : "";
    return new Response(text, { headers });
  }
  const facts = tri
    ? [
        "QUICK CHECK, NO SCAN: the user described a symptom and answered taps. There are NO readings from their laptop.",
        "Never invent temperatures, percentages, battery health, cycle counts, app names or log events. Keep every likelihood on screen as it is.",
        "Where a reading would settle it, say that the 30-second scan would confirm it.",
        `THEIR ANSWERS: ${JSON.stringify(tri.answers)}`,
        `RANKED FROM THE DESCRIPTION: ${JSON.stringify(rank(tri).map((c) => ({ name: c.name, likelihood: c.likelihood })))}`,
      ].join(" ")
    : `SCAN: ${JSON.stringify(compactScan(scan))}\n\nANALYSIS: ${analysisBrief(analyze(scan, complaint))}`;
  const user = [
    `CURRENT SCREEN (valid, already shown to the user, every number is correct):\n${body.program}`,
    body.event ? `WHAT JUST HAPPENED: ${describeEvent(body.event)}` : "WHAT JUST HAPPENED: the first diagnosis screen was shown.",
    body.event?.type === "rescan" && before ? `COMPARISON ROWS: ${JSON.stringify(compare(before, scan))}` : "",
    platformLine(scan),
    `USER COMPLAINT: ${complaint || "(none)"}`,
    facts,
    body.event?.type === "ask"
      ? [
          `The user typed this question: "${body.event.question}".`,
          `Answer it by composing a UI section: define ${body.event.id} = Answer(question, verdict, summary, [children]) and its children (name them ${body.event.id}_a, ${body.event.id}_b, ...).`,
          "Pick the components that make the answer clearest: Checklist for safety or yes/no checks against the readings, Options for choices with costs (say costs are rough estimates), Vitals for relevant readings, FixPlan for steps, Callout for one warning.",
          tri ? "Answer from general repair knowledge and their answers; do not claim any reading. Reply with only these new statements. Do not change any other statement." : "Use the scan facts and name them. Reply with only these new statements. Do not change any other statement.",
        ].join(" ")
      : [
      "Improve this screen for this specific person and moment. Reply with a PATCH: only statements you change.",
      "Make the wording specific to their complaint and their readings (name their apps, their numbers, their situation).",
      "Keep every number, likelihood, step id, statement name and the root structure unless the event requires a change.",
      "Do not touch parts, partsCard, reports, field, liveNote, asks, or Query statements. 2 to 5 statements is ideal.",
    ].join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let raw = "";
      let sent = "";
      try {
        for await (const chunk of streamChat(
          [
            { role: "system", content: compactPrompt(mode) },
            { role: "user", content: user },
          ],
          req.signal,
        )) {
          raw += chunk;
          const clean = cleanProgram(raw.replace(/`{1,2}$/, ""));
          if (clean.startsWith(sent) && clean.length > sent.length) {
            controller.enqueue(encoder.encode(clean.slice(sent.length)));
            sent = clean;
          }
        }
      } catch (err) {
        console.error("[refine] model failed:", err);
      }
      // an answer must never stay a placeholder
      if (body.event?.type === "ask" && !new RegExp(`^${body.event.id}\\s*=`, "m").test(sent)) {
        controller.enqueue(encoder.encode("\n" + fallbackAsk(body.event)));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers });
}

function platformLine(scan: Scan) {
  if (scan.triage && !scan.device?.platform) return "PLATFORM: not known yet. Don't name an operating system.";
  return scan.device?.platform === "mac"
    ? "PLATFORM: macOS. Use macOS apps and System Settings paths (Activity Monitor, Login Items, Low Power Mode). Never mention Windows tools."
    : "PLATFORM: Windows. Use Windows tools and Settings paths.";
}
