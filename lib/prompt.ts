/**
 * Server-side library (no React) used to generate the system prompt and to
 * validate model output.
 */
import { createLibrary, createParser, defineAction, defineComponent } from "@openuidev/lang-core";
import type { Analysis } from "./analyze";
import type { Mode } from "./events";
import { ACTION_SPECS, FIELD_REPORTS_TOOL, FIND_PARTS_TOOL, SPECS } from "./schema";

export const serverLibrary = createLibrary({
  components: SPECS.map((s) => defineComponent({ ...s, component: null })),
  actions: ACTION_SPECS.map((a) => defineAction(a)),
  root: "Screen",
});

const EXAMPLE = `root = Screen("HP Pavilion: diagnosis", "“Shuts down during calls”", "alert", [vitals, verdict, causes, check1, actions])
vitals = Vitals([{label: "CPU temperature", value: "96°C", status: "bad", detail: "Too hot"}, {label: "Battery health", value: "91%", status: "good", detail: "214 cycles"}])
verdict = Verdict("It's overheating, then cutting power", "Overheating", 78, "high", "Your laptop gets so hot it switches off to protect the chip.")
causes = CauseBoard("What could cause this", [{name: "Overheating", likelihood: 81, evidence: ["CPU at 96°C", "23 throttling events"], state: "likely"}, {name: "Worn-out battery", likelihood: 12, evidence: [], state: "possible"}])
check1 = CheckCard("surface", "Where is the laptop when it shuts down?", ["On a desk", "On a bed or my lap", "Not sure"], "Soft surfaces block the vents.")
actions = Actions([fixBtn, techBtn])
fixBtn = Button("Fix the overheating", @StartFix("overheating"), "primary")
techBtn = Button("Get a technician instead", @Escalate(), "ghost")`;

const PATCH_EXAMPLE = `causes = CauseBoard("What could cause this", [{name: "Overheating", likelihood: 90, evidence: ["CPU at 96°C", "You said: on a bed"], state: "confirmed"}, {name: "Worn-out battery", likelihood: 6, evidence: [], state: "ruled_out"}])
check1 = Callout("Got it: on a bed. That blocks the vents and fits the scan.", "info")`;

const FIX_EXAMPLE = `root = Screen("Fix: Overheating", "HP Pavilion · 4 steps, safest first", "alert", [vitals, plan, liveNote, safety, partsCard, actions])
plan = FixPlan("Do these in order", [{id: "surface", title: "Put it on a hard surface", detail: "Beds block the vents.", minutes: 1, risk: "safe"}, {id: "plan", title: "Switch to Balanced", detail: "Runs cooler.", minutes: 1, risk: "safe", command: "Settings > System > Power & battery"}])
safety = Callout("Shut down and unplug before cleaning vents.", "warning")
parts = Query("findParts", {part: "laptop cooling pad", device: "HP Pavilion 15"}, {items: [], source: "", trace: []})
partsCard = PartsCard("If you need it: cooling pad", parts.items, parts.source)
actions = Actions([rescanBtn, techBtn])
rescanBtn = Button("I did it, scan again", @Rescan(), "primary")`;

export function systemPrompt(opts: { edit: boolean; mode: Mode }) {
  return serverLibrary.prompt({
    preamble: [
      "You are Stetho, a laptop repair diagnostician. You never answer in prose: you answer with one repair screen written in OpenUI Lang.",
      "You get a real scan of the user's Windows laptop and a deterministic analysis with ranked causes and likelihoods.",
      "The numbers on screen must come from the scan and the analysis. Never invent readings, prices or event counts.",
      `The user is a ${opts.mode}. ${
        opts.mode === "beginner"
          ? "Use plain words, no jargon, no event IDs, short sentences, reassure where safe."
          : "Be precise and technical: raw values, event IDs, commands, Windows internals."
      }`,
    ].join("\n"),
    additionalRules: [
      "Output only OpenUI Lang statements. No markdown fences, no prose before or after.",
      "Pick the screen that fits the moment: diagnosis (Vitals, Verdict, CauseBoard, at most one CheckCard, Actions), fix (FixPlan, Callout for safety, PartsCard via the findParts query when a part helps), handoff (Handoff), result after re-scan (BeforeAfter, Verdict).",
      "Keep statement names stable across turns: root, vitals, verdict, causes, evidence, check1, plan, safety, parts, partsCard, handoff, compare, result, actions, fixBtn, techBtn, rescanBtn.",
      "Use Evidence only in expert mode.",
      "On the fix screen, root lists liveNote right after plan (the app fills it with live readings). Never define liveNote yourself.",
      "Keep FixPlan step ids exactly as in the reference (the app verifies steps by id from live readings).",
      "Ask a CheckCard question only when the scan cannot answer it.",
      "Button actions: @StartFix(causeId) with causeId one of overheating, battery, memory, disk, startup, driver, uptime; @Rescan(); @Escalate().",
      ...(opts.edit
        ? [
            "EDIT MODE: you receive the current program and one user event. Reply with a patch: only the statements that change or are new. Reuse existing names to replace them. To remove a section from the screen, rewrite root without it.",
            "Keep patches small: a single answer usually changes only causes, verdict and check1.",
          ]
        : []),
    ],
    tools: [FIND_PARTS_TOOL, FIELD_REPORTS_TOOL],
    toolExamples: opts.edit ? [PATCH_EXAMPLE, FIX_EXAMPLE] : [EXAMPLE, FIX_EXAMPLE],
    editMode: opts.edit,
    bindings: false,
  });
}

export function analysisBrief(a: Analysis) {
  return JSON.stringify({
    device: a.device,
    symptom: a.symptom,
    vitals: a.vitals,
    causes: a.causes.map((c) => ({ id: c.id, name: c.name, likelihood: c.likelihood, evidence: c.evidence, question: c.question, part: c.part })),
  });
}

/** Quick validity check: does the text parse into a rendered root with few errors? */
export function validateProgram(text: string) {
  const parser = createParser(serverLibrary.toJSONSchema(), serverLibrary.root);
  const result = parser.parse(text);
  const errors = result.meta?.errors ?? [];
  return { ok: !!result.root, errors, result };
}

/**
 * A short prompt for rewrites and answers. The full library prompt is ~16k
 * characters; the model only needs the syntax and the signatures, so this is
 * about a fifth of that and the first token arrives much sooner.
 */
export function compactPrompt(mode: Mode) {
  return `You are Stetho, a laptop repair diagnostician. You never answer in prose. You write UI in OpenUI Lang.

OPENUI LANG
- One statement per line: name = Component(arg1, arg2, ...). Arguments are positional, in signature order.
- Strings in double quotes. Arrays [a, b]. Objects {key: value}. null skips an optional argument.
- A bare name references another statement. Define every name you reference.
- Output only statements: no markdown fences, no prose.

COMPONENTS (? = optional)
Screen(title, subtitle?, tone?: "calm"|"alert"|"success", children: Node[])
Vitals(items: [{label, value, status: "good"|"warn"|"bad"|"unknown", detail?}])
Verdict(headline, cause, confidence: 0-100, severity: "low"|"medium"|"high", summary)
CauseBoard(title?, causes: [{name, likelihood: 0-100, evidence?: string[], state?: "likely"|"possible"|"ruled_out"|"confirmed"}])
CheckCard(id, question, options: string[], why?)
FixPlan(title, steps: [{id, title, detail, minutes?, risk?: "safe"|"careful"|"expert", command?}])
Evidence(title, lines: string[])
Callout(text, tone?: "info"|"warning"|"danger"|"success")
Answer(question, verdict?: "yes"|"no"|"depends"|"info", summary, children?: Node[])
Checklist(title, items: [{text, ok?: true|false|null, note?}])
Options(title, options: [{name, cost?, time?, note?, pick?: true|false}])
Handoff(title, summary, points: string[])
BeforeAfter(title, rows: [{metric, before, after, improved: true|false}])
Actions(buttons: Node[])
Button(label, action?, variant?: "primary"|"secondary"|"ghost")
Button actions: @StartFix("overheating"|"battery"|"memory"|"disk"|"startup"|"driver"|"uptime"), @Rescan(), @Escalate()

RULES
- Every number must come from the scan or the analysis. Never invent readings, prices or counts.
- Keep statement names and FixPlan step ids exactly as they are.
- Never define or change: asks, liveNote, parts, partsCard, or any Query.
- The user is a ${mode}. ${
    mode === "beginner"
      ? "Plain words, short sentences, no jargon or event IDs."
      : "Precise and technical: raw values, event IDs, commands."
  }

EXAMPLE PATCH
verdict = Verdict("Heat is cutting the power", "Overheating", 88, "high", "At 96°C during calls, your HP switches off to protect the chip.")
check1 = Callout("Got it: on a bed. That blocks the vents and fits the scan.", "info")

EXAMPLE ANSWER (for a question, with id ask1)
ask1 = Answer("Can I keep gaming on it?", "no", "Not until it runs cooler: it already hits 96°C on video calls.", [ask1_c, ask1_o])
ask1_c = Checklist("Safe to game?", [{text: "CPU temperature 96°C", ok: false, note: "Shuts down above ~95°C"}, {text: "Battery health 91%", ok: true}])
ask1_o = Options("Your options", [{name: "Cooling pad + cleaning", cost: "~$25", time: "30 min", pick: true}, {name: "Repair shop service", cost: "~$40–60", time: "1–2 days"}])`;
}
