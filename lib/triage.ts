/**
 * Quick check: a diagnosis from the symptom alone, for people who can't run the
 * scanner yet (on a phone, on someone else's laptop, or just curious).
 *
 * It is honest about what it is: likelihoods come from the symptom and the
 * user's taps, never from invented readings, and the top cause is capped
 * because only a scan can confirm it. Every screen points to the scan as proof.
 */
import type { CauseId } from "./analyze";
import type { Mode } from "./events";
import { EXPLAIN, fixesFor } from "./fixes";
import type { Scan } from "./scan";
import { fieldStmts } from "./fallback";

type Id = CauseId | "other";
type Shift = Partial<Record<Id, number>>;

export type TriageId = "shutdown" | "battery" | "slow" | "hot" | "crash" | "charge";

interface Question {
  id: string;
  text: string;
  why: string;
  options: { label: string; shift: Shift; note?: string }[];
}

interface Symptom {
  chip: string;
  complaint: string;
  priors: Shift;
  questions: [Question, Question];
}

const NAMES: Record<Id, string> = {
  overheating: "Overheating",
  battery: "Worn-out battery",
  memory: "Running out of memory",
  disk: "Drive almost full or failing",
  startup: "Too many background apps",
  driver: "A crashing driver or update",
  uptime: "Hasn't been restarted in a long time",
  other: "Something only a scan or technician can see",
};

/** Why each cause is on the board for this symptom, in plain words. */
const WHY: Partial<Record<Id, string>> = {
  overheating: "Laptops switch off on purpose when the chip gets too hot",
  battery: "A worn battery can't hold voltage, so the laptop dies early",
  memory: "When memory fills up, everything waits on the much slower disk",
  disk: "A nearly full or failing drive makes every app slow to open",
  startup: "Apps that start with the laptop keep the processor busy in the background",
  driver: "A bad driver or update can crash the whole system",
  uptime: "Sleep is not a restart; leaks build up over days",
  other: "Charger, power port, motherboard or something else hidden",
};

export const SYMPTOMS: Record<TriageId, Symptom> = {
  shutdown: {
    chip: "Shuts down by itself",
    complaint: "My laptop shuts down by itself",
    priors: { overheating: 38, battery: 24, driver: 14, other: 24 },
    questions: [
      {
        id: "when",
        text: "When does it usually switch off?",
        why: "This separates heat, battery and crashes",
        options: [
          { label: "When it's busy or warm", shift: { overheating: 26, battery: -8, driver: -6 } },
          { label: "Only on battery, never plugged in", shift: { battery: 30, overheating: -12 } },
          { label: "Randomly, even when idle", shift: { driver: 20, other: 8, overheating: -14 } },
          { label: "Not sure", shift: {} },
        ],
      },
      {
        id: "where",
        text: "Where does it usually sit while you use it?",
        why: "Soft surfaces block the air vents underneath",
        options: [
          { label: "Bed, lap or sofa", shift: { overheating: 16 } },
          { label: "Desk or table", shift: { overheating: -8, battery: 4 } },
          { label: "It varies", shift: {} },
        ],
      },
    ],
  },
  battery: {
    chip: "Battery dies too fast",
    complaint: "My battery dies too fast",
    priors: { battery: 48, startup: 18, uptime: 8, other: 26 },
    questions: [
      {
        id: "drop",
        text: "How does the battery run out?",
        why: "A sudden drop points at a worn cell, a steady drain at software",
        options: [
          { label: "It drops suddenly, e.g. 40% then off", shift: { battery: 28, startup: -8 } },
          { label: "It drains steadily but fast", shift: { startup: 18, battery: 4 } },
          { label: "Both", shift: { battery: 12, startup: 6 } },
        ],
      },
      {
        id: "age",
        text: "How old is the laptop?",
        why: "Batteries usually wear out after two to three years",
        options: [
          { label: "Over 2 years", shift: { battery: 16 } },
          { label: "1 to 2 years", shift: { battery: 4 } },
          { label: "Under a year", shift: { battery: -14, startup: 8, other: 6 } },
        ],
      },
    ],
  },
  slow: {
    chip: "Slow or freezing",
    complaint: "My laptop is slow and freezes",
    priors: { memory: 30, disk: 22, startup: 22, uptime: 12, other: 14 },
    questions: [
      {
        id: "when",
        text: "When is it slowest?",
        why: "Each answer points at a different bottleneck",
        options: [
          { label: "Right after I turn it on", shift: { startup: 26, memory: -6 } },
          { label: "With many tabs or apps open", shift: { memory: 26, startup: -4 } },
          { label: "All the time, even saving a file", shift: { disk: 26 } },
        ],
      },
      {
        id: "restart",
        text: "When did you last restart it (not just close the lid)?",
        why: "Sleep keeps every leak and stuck process alive",
        options: [
          { label: "Over a week ago", shift: { uptime: 22 } },
          { label: "In the last few days", shift: { uptime: -6 } },
          { label: "Today", shift: { uptime: -10 } },
        ],
      },
    ],
  },
  hot: {
    chip: "Gets hot or loud fan",
    complaint: "My laptop gets very hot and the fan is loud",
    priors: { overheating: 52, startup: 16, memory: 10, other: 22 },
    questions: [
      {
        id: "where",
        text: "Where does it usually sit?",
        why: "Soft surfaces block the air vents underneath",
        options: [
          { label: "Bed, lap or sofa", shift: { overheating: 18 } },
          { label: "Desk or table", shift: { overheating: -6, startup: 6 } },
          { label: "It varies", shift: {} },
        ],
      },
      {
        id: "idle",
        text: "Is the fan loud even when you're doing nothing?",
        why: "A busy fan at rest means something is working in the background",
        options: [
          { label: "Yes, even at rest", shift: { startup: 22, overheating: -4 } },
          { label: "Only when I'm using it", shift: { overheating: 10 } },
          { label: "Not sure", shift: {} },
        ],
      },
    ],
  },
  crash: {
    chip: "Blue screen or crashes",
    complaint: "My laptop crashes with a blue screen",
    priors: { driver: 44, memory: 14, disk: 14, overheating: 10, other: 18 },
    questions: [
      {
        id: "since",
        text: "Did it start after an update or a new device?",
        why: "Most crashes trace back to one driver",
        options: [
          { label: "Yes, after an update", shift: { driver: 24 } },
          { label: "After plugging in something new", shift: { driver: 20 } },
          { label: "No, it just started", shift: { disk: 10, memory: 8, driver: -8 } },
        ],
      },
      {
        id: "heat",
        text: "Is it warm when it crashes?",
        why: "Heat can look like a crash",
        options: [
          { label: "Yes, usually hot", shift: { overheating: 20, driver: -6 } },
          { label: "No", shift: { overheating: -6 } },
          { label: "Not sure", shift: {} },
        ],
      },
    ],
  },
  charge: {
    chip: "Won't charge",
    complaint: "My laptop won't charge",
    priors: { battery: 38, other: 62 },
    questions: [
      {
        id: "light",
        text: "Does the charging light come on?",
        why: "No light usually means the charger or port, not the battery",
        options: [
          { label: "No light at all", shift: { other: 24, battery: -12 }, note: "Points at the charger, cable or power port" },
          { label: "Light on, but % doesn't rise", shift: { battery: 24, other: -8 } },
          { label: "It charges only at some angles", shift: { other: 30, battery: -14 }, note: "A loose power port: a technician job" },
        ],
      },
      {
        id: "other",
        text: "Have you tried another charger?",
        why: "The quickest way to rule out the adapter",
        options: [
          { label: "Yes, same problem", shift: { battery: 14, other: 4 } },
          { label: "Yes, the other one works", shift: { other: 30, battery: -20 }, note: "Your original charger is the problem" },
          { label: "No", shift: {} },
        ],
      },
    ],
  },
};

export const SYMPTOM_IDS = Object.keys(SYMPTOMS) as TriageId[];

export function symptomFromText(text: string): TriageId {
  const c = text.toLowerCase();
  if (/(won'?t|not|doesn'?t|isn'?t|stopp?ed) charg|charger|plugged in but/.test(c)) return "charge";
  if (/blue screen|bsod|crash|restart(s|ing)? (by|on) itself/.test(c)) return "crash";
  if (/batter|drain|%|percent/.test(c)) return "battery";
  if (/(shut|turn(s|ed)? off|switch(es)? off|dies|power(s)? off)/.test(c)) return "shutdown";
  if (/(hot|heat|fan|loud|burn|warm)/.test(c)) return "hot";
  return "slow";
}

export interface TriageState {
  symptom: TriageId;
  complaint: string;
  answers: Record<string, string>;
  platform?: "windows" | "mac";
}

export function triageScan(t: TriageState): Scan {
  return {
    v: 1,
    ts: `triage-${Date.now()}`,
    device: { manufacturer: "Your laptop", platform: t.platform },
    triage: { symptom: t.symptom, answers: t.answers },
  };
}

const q = (v: unknown) => JSON.stringify(v);

interface Ranked {
  id: Id;
  name: string;
  likelihood: number;
  evidence: string[];
}

/** Rank causes from the symptom priors and the taps so far. Top cause capped at 72%: only a scan can confirm. */
export function rank(t: TriageState): Ranked[] {
  const s = SYMPTOMS[t.symptom];
  const w: Shift = { ...s.priors };
  const ev: Partial<Record<Id, string[]>> = {};
  for (const qn of s.questions) {
    const pick = t.answers[qn.id];
    const opt = qn.options.find((o) => o.label === pick);
    if (!opt) continue;
    for (const [k, v] of Object.entries(opt.shift) as [Id, number][]) {
      w[k] = Math.max(2, (w[k] ?? 0) + v);
      if (v >= 10) (ev[k] ??= []).push(`You said: ${pick.toLowerCase()}`);
    }
  }
  const ids = Object.keys(w) as Id[];
  const total = ids.reduce((a, k) => a + (w[k] ?? 0), 0) || 1;
  let out = ids.map((id) => ({ id, name: NAMES[id], likelihood: Math.round(((w[id] ?? 0) / total) * 100), evidence: [...(ev[id] ?? []), ...(WHY[id] ? [WHY[id]!] : [])] }));
  out.sort((a, b) => b.likelihood - a.likelihood);
  // cap the leader: without readings Stetho can't be sure
  if (out[0] && out[0].likelihood > 72) {
    const extra = out[0].likelihood - 72;
    out[0].likelihood = 72;
    const other = out.find((c) => c.id === "other");
    if (out[0].id === "other") {
      const rest = out.slice(1);
      if (rest.length) rest.forEach((c, i) => (c.likelihood += Math.floor(extra / rest.length) + (i < extra % rest.length ? 1 : 0)));
      else out[0].likelihood += extra;
    } else if (other) other.likelihood += extra;
    else out.push({ id: "other", name: NAMES.other, likelihood: extra, evidence: [WHY.other!] });
    out.sort((a, b) => b.likelihood - a.likelihood);
  }
  out = out.filter((c) => c.likelihood >= 3);
  return out;
}

function causesStmt(r: Ranked[], answered: number) {
  return `causes = CauseBoard(${q(answered ? "What fits what you told Stetho" : "What usually causes this")}, ${q(
    r.map((c, i) => ({ name: c.name, likelihood: c.likelihood, evidence: c.evidence.slice(0, 2), state: i === 0 ? "likely" : "possible" })),
  )})`;
}

function verdictStmt(t: TriageState, r: Ranked[], mode: Mode) {
  const top = r[0];
  const answered = Object.keys(t.answers).length;
  const conf = Math.min(70, Math.round(top.likelihood * 0.75 + answered * 8));
  const e = top.id !== "other" ? EXPLAIN[top.id] : null;
  const summary = e
    ? `${e[mode]} This is from what you told Stetho, not from readings yet.`
    : "From your answers, the cause looks like something the laptop's own software can't fix, like the charger or the power port. A scan or a technician can confirm it.";
  let headline = top.id === "other" ? "Probably not the software: check the hardware first" : `Most likely: ${top.name.toLowerCase()}`;
  let sum = summary;
  if (t.symptom === "charge" && top.id === "other") {
    const works = t.answers.other === "Yes, the other one works";
    const angle = t.answers.light === "It charges only at some angles";
    headline = works ? "It's your charger, not the laptop" : angle ? "The power port is probably loose" : "Check the charger and power port first";
    sum = works
      ? "Another charger works, so the laptop and battery are fine. Replace the original adapter or its cable."
      : angle
        ? "Charging that depends on the angle means a worn or loose power port. That's a quick job for a repair shop; don't force the plug."
        : "No charging light usually means the adapter, cable or power port, not the battery. Try another charger before anything else.";
  }
  return `verdict = Verdict(${q(headline)}, ${q(top.name)}, ${conf}, ${q(e?.severity ?? "medium")}, ${q(sum)})`;
}

function checkStmt(t: TriageState, i: 0 | 1) {
  const qn = SYMPTOMS[t.symptom].questions[i];
  const name = `check${i + 1}`;
  const pick = t.answers[qn.id];
  if (pick) {
    const note = qn.options.find((o) => o.label === pick)?.note;
    return `${name} = Callout(${q(`${qn.text} “${pick}”.${note ? ` ${note}.` : " Stetho updated the odds."}`)}, "info")`;
  }
  return `${name} = CheckCard(${q(`t-${qn.id}`)}, ${q(qn.text)}, ${q(qn.options.map((o) => o.label))}, ${q(qn.why)})`;
}

const PROOF = `proof = Callout("These odds come from your answers, not readings. Run the 30-second scan on the laptop and Stetho replaces them with real temperatures, battery wear and crash logs.", "warning")`;

/** The full quick-check screen. */
export function triageScreen(t: TriageState, mode: Mode): string {
  const r = rank(t);
  const top = r[0];
  const answered = Object.keys(t.answers).length;
  const fixable = top.id !== "other";
  return [
    `root = Screen("Quick check: no scan yet", ${q(`“${t.complaint.slice(0, 90)}”`)}, "alert", [verdict, causes, check1, check2, field, proof, asks, actions])`,
    ...fieldStmts("", t.symptom),
    verdictStmt(t, r, mode),
    causesStmt(r, answered),
    checkStmt(t, 0),
    checkStmt(t, 1),
    PROOF,
    `asks = Answers([])`,
    `actions = Actions([${fixable ? "fixBtn, " : ""}scanBtn, techBtn])`,
    ...(fixable ? [`fixBtn = Button(${q(`Try the safe fixes for ${top.name.toLowerCase()}`)}, @StartFix(${q(top.id)}), "primary")`] : []),
    `scanBtn = Button("Scan my laptop for proof", @Rescan(), ${q(fixable ? "secondary" : "primary")})`,
    `techBtn = Button("Get a technician note", @Escalate(), "ghost")`,
  ].join("\n") + "\n";
}

/** A tap on a question: only the statements that change. */
export function triageAnswer(t: TriageState, mode: Mode): string {
  const r = rank(t);
  const top = r[0];
  const fixable = top.id !== "other";
  return [
    verdictStmt(t, r, mode),
    causesStmt(r, Object.keys(t.answers).length),
    checkStmt(t, 0),
    checkStmt(t, 1),
    `actions = Actions([${fixable ? "fixBtn, " : ""}scanBtn, techBtn])`,
    ...(fixable ? [`fixBtn = Button(${q(`Try the safe fixes for ${top.name.toLowerCase()}`)}, @StartFix(${q(top.id)}), "primary")`] : []),
    `scanBtn = Button("Scan my laptop for proof", @Rescan(), ${q(fixable ? "secondary" : "primary")})`,
  ].join("\n") + "\n";
}

/** Safe steps that need no readings, plus the scan as the way to prove them. */
export function triageFix(t: TriageState, cause: string, mode: Mode): string {
  const id = (cause in EXPLAIN ? cause : rank(t)[0]?.id) as CauseId;
  const steps = fixesFor(id, t.platform).filter((s) => s.risk !== "expert").map((s) => ({
    id: s.id,
    title: s.title,
    detail: mode === "expert" ? s.expert : s.detail,
    minutes: s.minutes,
    risk: s.risk,
    ...(s.command ? { command: s.command } : {}),
  }));
  const safety =
    id === "battery"
      ? `safety = Callout("If the case bulges or the touchpad lifts, stop using it: a swollen battery is a fire risk.", "danger")`
      : id === "overheating"
        ? `safety = Callout("Always shut down and unplug before cleaning vents. Never poke inside the fan.", "warning")`
        : "";
  return [
    `root = Screen(${q(`Fix: ${NAMES[id]}`)}, ${q(`${steps.length} safe steps you can try now`)}, "alert", [plan, ${safety ? "safety, " : ""}proof, asks, actions])`,
    `plan = FixPlan(${q(mode === "expert" ? "Remediation steps" : "Do these in order")}, ${q(steps)})`,
    ...(safety ? [safety] : []),
    `proof = Callout("With the scan running, these steps tick themselves when the readings confirm them, and Stetho measures the before and after.", "info")`,
    `actions = Actions([scanBtn, techBtn])`,
    `scanBtn = Button("Scan my laptop for proof", @Rescan(), "primary")`,
    `techBtn = Button("Get a technician note", @Escalate(), "ghost")`,
  ].join("\n") + "\n";
}

export function triageHandoff(t: TriageState): string {
  const r = rank(t);
  const s = SYMPTOMS[t.symptom];
  const points = [
    ...s.questions.filter((qn) => t.answers[qn.id]).map((qn) => `${qn.text} ${t.answers[qn.id]}`),
    ...r.slice(0, 3).map((c) => `${c.name}: ${c.likelihood}% (from the description, not measured)`),
    "No scan yet: ask the technician to check temperatures, battery health and the system log",
  ];
  return [
    `root = Screen("Technician note", "Walk into the repair shop with facts, not guesses", "calm", [handoff, proof, asks, actions])`,
    `handoff = Handoff("For the technician", ${q(`Customer reports: ${t.complaint}. Stetho's quick check points to ${r[0].name.toLowerCase()}.`)}, ${q(points)})`,
    PROOF,
    `actions = Actions([scanBtn])`,
    `scanBtn = Button("Scan my laptop for proof", @Rescan(), "primary")`,
  ].join("\n") + "\n";
}

/** Offline answer for Ask Stetho in a quick check. */
export function triageAsk(t: TriageState, id: string, question: string): string {
  const r = rank(t);
  return [
    `${id} = Answer(${q(question)}, "info", ${q(`Stetho's AI is offline. From your answers the most likely cause is ${r[0].name.toLowerCase()} (${r[0].likelihood}%). A scan would answer this with your laptop's real readings.`)}, [${id}_c])`,
    `${id}_c = Checklist("What Stetho knows so far", ${q(r.slice(0, 3).map((c) => ({ text: `${c.name}: ${c.likelihood}%`, ok: null, note: c.evidence[0] })))})`,
  ].join("\n") + "\n";
}
