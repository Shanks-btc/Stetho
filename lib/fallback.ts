/**
 * The deterministic screen writer. It writes the same OpenUI Lang the model
 * would, straight from the analysis. Stetho uses it when no model key is set,
 * when the model fails, and as the reference in tests.
 */
import { analyze, compare, type Analysis, type Cause, type CauseId } from "./analyze";
import type { Mode, StethoEvent } from "./events";
import { EXPLAIN, fixesFor } from "./fixes";
import type { Scan } from "./scan";

const q = (v: unknown) => JSON.stringify(v);

function vitalsStmt(a: Analysis, skip: string[] = []) {
  return `vitals = Vitals(${q(a.vitals.filter((v) => !skip.includes(v.key)).map((v) => ({ label: v.label, value: v.value, status: v.status, detail: v.detail })))})`;
}

function causesStmt(causes: Cause[], title = "What could cause this") {
  return `causes = CauseBoard(${q(title)}, ${q(
    causes.map((c, i) => ({
      name: c.name,
      likelihood: c.likelihood,
      evidence: c.evidence,
      state: c.ruledOut || c.likelihood < 5 ? "ruled_out" : i === 0 ? ((c as Cause & { confirmed?: boolean }).confirmed ? "confirmed" : "likely") : "possible",
    })),
  )})`;
}

function verdictStmt(a: Analysis, mode: Mode, confidence?: number) {
  const top = a.causes[0];
  if (!top) {
    return `verdict = Verdict("Nothing alarming in the scan", "No clear cause", 40, "low", ${q(
      "The readings look healthy. Tell Stetho more about when the problem happens.",
    )})`;
  }
  const e = EXPLAIN[top.id as CauseId];
  const conf = confidence ?? Math.min(90, top.likelihood + 4);
  return `verdict = Verdict(${q(headline(top))}, ${q(top.name)}, ${conf}, ${q(e.severity)}, ${q(e[mode])})`;
}

function headline(c: Cause): string {
  switch (c.id) {
    case "other": return "Nothing obvious in the scan";
    case "overheating": return "It's overheating, then cutting power to protect itself";
    case "battery": return "The battery is worn out, not the laptop";
    case "memory": return "It's running out of memory";
    case "disk": return "The drive is almost full";
    case "startup": return "Too many apps start with Windows";
    case "driver": return "A driver keeps crashing Windows";
    case "uptime": return "It badly needs a real restart";
  }
}

function evidenceStmt(scan: Scan) {
  const lines: string[] = [];
  for (const e of scan.events?.recent?.slice(0, 4) ?? []) {
    lines.push(`${e.time.replace("T", " ").slice(0, 16)}  ${e.source} ${e.id}  ${e.message}`);
  }
  for (const p of scan.topProcs?.slice(0, 3) ?? []) {
    lines.push(`proc  ${p.name.padEnd(14)} ${String(p.memMB).padStart(5)} MB`);
  }
  if (!lines.length) return null;
  return `evidence = Evidence("Straight from your laptop", ${q(lines)})`;
}

/** What other owners report: Stetho's agent searches the web through Monid. */
export function fieldStmts(device: string, symptom: string) {
  const generic = !device || /your laptop/i.test(device);
  return [
    `reports = Query("fieldReports", ${q({ device: generic ? "" : device, symptom })}, {items: [], source: "", trace: []})`,
    `field = FieldReports(${q(generic ? "What others with this problem found" : `What other ${device} owners report`)}, reports.items, reports.source, reports.trace)`,
  ];
}

/** Full first screen. */
export function initialScreen(scan: Scan, complaint: string, mode: Mode): string {
  const a = analyze(scan, complaint);
  const top = a.causes[0];
  const ev = mode === "expert" ? evidenceStmt(scan) : null;
  const children = ["vitals", "verdict", "causes", ...(ev ? ["evidence"] : []), ...(top?.question ? ["check1"] : []), "field", "asks", "actions"];
  const tone = top && top.id !== "other" && EXPLAIN[top.id].severity !== "low" ? "alert" : "calm";
  const subtitle = complaint ? `“${complaint.slice(0, 90)}”` : "Stetho read your laptop's sensors and logs";
  const out = [
    `root = Screen(${q(`${a.device}: diagnosis`)}, ${q(subtitle)}, ${q(tone)}, [${children.join(", ")}])`,
    vitalsStmt(a),
    verdictStmt(a, mode),
    causesStmt(a.causes),
  ];
  if (ev) out.push(ev);
  if (top?.question) {
    out.push(`check1 = CheckCard(${q(top.question.id)}, ${q(top.question.text)}, ${q(top.question.options)}, ${q(top.question.why)})`);
  }
  out.push(...fieldStmts(a.device, a.symptom));
  out.push(
    `asks = Answers([])`,
    `actions = Actions([fixBtn, techBtn])`,
    `fixBtn = Button(${q(top ? `Fix the ${top.name.toLowerCase()}` : "Show general tune-up")}, @StartFix(${q(top?.id ?? "uptime")}), "primary")`,
    `techBtn = Button("Get a technician instead", @Escalate(), "ghost")`,
  );
  return out.join("\n") + "\n";
}

/** Patches: only the statements that change. */
export interface PatchContext {
  scan: Scan;
  complaint: string;
  mode: Mode;
  before?: Scan;
  phase?: "diagnosis" | "fix" | "handoff" | "done";
  fixCause?: string;
}

export function patchFor(event: StethoEvent, ctx: PatchContext): string {
  const a = analyze(ctx.scan, ctx.complaint);
  const top = a.causes[0];
  switch (event.type) {
    case "answer": {
      const supports = !/not sure|no idea|desk|also when|today|under 10|no,/i.test(event.answer);
      const causes = a.causes.map((c) => ({ ...c }));
      const top0 = causes.find((c) => !c.ruledOut && c.id !== "other");
      if (top0) {
        // move points between the top cause and the rest (the "can't see" bucket first)
        const pool = causes.filter((c) => c !== top0 && !c.ruledOut).sort((x, y) => (x.id === "other" ? -1 : y.id === "other" ? 1 : 0));
        let move = supports ? 14 : -10;
        if (move > 0) {
          for (const c of pool) {
            const take = Math.min(c.likelihood - (c.id === "other" ? 0 : 2), move);
            if (take <= 0) continue;
            c.likelihood -= take;
            top0.likelihood += take;
            move -= take;
            if (!move) break;
          }
        } else if (pool[0]) {
          const give = Math.min(-move, top0.likelihood - 10);
          top0.likelihood -= give;
          pool[0].likelihood += give;
        }
        top0.evidence = [...top0.evidence, `You said: ${event.answer.toLowerCase()}`];
        if (supports && top0.likelihood >= 85) (top0 as Cause & { confirmed?: boolean }).confirmed = true;
      }
      if (supports) for (const c of causes) if (c.id === "other" && c.likelihood <= 0) c.ruledOut = true;
      const conf = Math.min(96, (top0?.likelihood ?? 50) + (supports ? 6 : 0));
      return [
        causesStmt(causes),
        `check1 = Callout(${q(`Got it: “${event.answer}”. ${supports ? "That fits the scan." : "Noted, Stetho kept the other causes open."}`)}, "info")`,
        verdictStmt(a, ctx.mode, conf),
      ].join("\n") + "\n";
    }
    case "startFix": {
      const cause = a.causes.find((c) => c.id === event.cause) ?? top;
      const id: CauseId = cause && cause.id !== "other" ? cause.id : "uptime";
      const steps = fixesFor(id, ctx.scan.device?.platform).map((s) => ({
        id: s.id,
        title: s.title,
        detail: ctx.mode === "expert" ? s.expert : s.detail,
        minutes: s.minutes,
        risk: s.risk,
        ...(s.command ? { command: s.command } : {}),
      }));
      const part = cause?.part;
      const children = ["vitals", "plan", "liveNote", ...(id === "battery" || id === "overheating" ? ["safety"] : []), ...(part ? ["partsCard"] : []), "asks", "actions"];
      const out = [
        `root = Screen(${q(`Fix: ${cause?.name ?? "Tune-up"}`)}, ${q(`${a.device} · ${steps.length} steps, safest first`)}, "alert", [${children.join(", ")}])`,
        `plan = FixPlan(${q(ctx.mode === "expert" ? "Remediation steps" : "Do these in order")}, ${q(steps)})`,
      ];
      if (id === "battery") out.push(`safety = Callout("If the case bulges or the touchpad lifts, stop using it: a swollen battery is a fire risk.", "danger")`);
      if (id === "overheating") out.push(`safety = Callout("Always shut down and unplug before cleaning vents. Never poke inside the fan.", "warning")`);
      if (part) {
        out.push(
          `parts = Query("findParts", ${q({ part: part.query, device: a.device })}, {items: [], source: "", trace: []})`,
          `partsCard = PartsCard(${q(`If you need it: ${part.label.toLowerCase()}`)}, parts.items, parts.source, parts.trace)`,
        );
      }
      out.push(`actions = Actions([rescanBtn, techBtn])`, `rescanBtn = Button("I did it, scan again", @Rescan(), "primary")`);
      return out.join("\n") + "\n";
    }
    case "stepsDone":
      return [
        `actions = Actions([doneNote, rescanBtn])`,
        `doneNote = Callout("All steps ticked. Run the scan again and Stetho will measure the difference.", "success")`,
        `rescanBtn = Button("Scan again now", @Rescan(), "primary")`,
      ].join("\n") + "\n";
    case "escalate": {
      const points = [
        `${a.device}${ctx.scan.device?.cpu ? ` · ${ctx.scan.device.cpu}` : ""}${ctx.scan.device?.os ? ` · ${ctx.scan.device.os}` : ""}`,
        ...a.vitals.filter((v) => v.status === "bad" || v.status === "warn").map((v) => `${v.label}: ${v.value} (${v.detail})`),
        ...(top ? [`Most likely: ${top.name} (${top.likelihood}%)`] : []),
      ];
      return [
        `root = Screen(${q(`${a.device}: technician handoff`)}, "Walk into the repair shop with facts, not guesses", "calm", [verdict, handoff, asks, actions])`,
        verdictStmt(a, ctx.mode),
        `handoff = Handoff("For the technician", ${q(complaint(ctx.complaint, top))}, ${q(points)})`,
        `actions = Actions([backBtn])`,
        `backBtn = Button(${q(top ? `Try fixing it myself` : "Back")}, @StartFix(${q(top?.id ?? "uptime")}), "secondary")`,
      ].join("\n") + "\n";
    }
    case "rescan": {
      const rows = ctx.before ? compare(ctx.before, ctx.scan) : [];
      const fixed = rows.length > 0 && rows.filter((r) => r.improved).length >= Math.ceil(rows.length / 2);
      const after = analyze(ctx.scan, ctx.complaint);
      return [
        `root = Screen(${q(fixed ? `${a.device}: fixed` : `${a.device}: re-scan`)}, ${q(fixed ? "Measured, not guessed: here's the difference" : "Some readings are still off")}, ${q(fixed ? "success" : "alert")}, [result, compare, vitals, asks, actions])`,
        `result = Verdict(${q(fixed ? "Fixed. The readings are back to healthy" : "Better, but not done yet")}, ${q(fixed ? "Problem resolved" : after.causes[0]?.name ?? "Still checking")}, ${fixed ? 95 : 60}, ${q(fixed ? "low" : "medium")}, ${q(
          fixed ? "Stetho compared your new scan with the first one. Keep the habits from the fix plan and it should stay this way." : "Some numbers improved. Try the remaining steps, or get a technician.",
        )})`,
        `compare = BeforeAfter("Before vs after", ${q(rows)})`,
        vitalsStmt(after, ["shutdowns"]),
        `actions = Actions([${fixed ? "newBtn" : "techBtn"}])`,
        fixed ? `newBtn = Button("Diagnose something else", null, "secondary")` : `techBtn = Button("Get a technician", @Escalate(), "secondary")`,
      ].join("\n") + "\n";
    }
    case "mode": {
      const next = { ...ctx, mode: event.mode };
      if (ctx.phase === "fix") return patchFor({ type: "startFix", cause: ctx.fixCause ?? top?.id ?? "uptime" }, next);
      if (ctx.phase === "handoff") return patchFor({ type: "escalate" }, next);
      if (ctx.phase === "done") return "";
      return initialScreen(ctx.scan, ctx.complaint, event.mode);
    }
    case "say":
      return `actions = Actions([note, fixBtn])\nnote = Callout(${q(`You tapped “${event.text}”.`)}, "info")\n`;
    case "ask": {
      const items = a.vitals.map((v) => ({ text: `${v.label}: ${v.value}`, ok: v.status === "good" ? true : v.status === "bad" || v.status === "warn" ? false : null, note: v.detail }));
      return [
        `${event.id} = Answer(${q(event.question)}, "info", ${q(
          top ? `Stetho's AI is offline, so here are the readings that matter. The most likely issue is ${top.name.toLowerCase()} (${top.likelihood}%).` : "Stetho's AI is offline, so here are the readings that matter.",
        )}, [${event.id}_c])`,
        `${event.id}_c = Checklist("From your scan", ${q(items)})`,
      ].join("\n") + "\n";
    }
  }
}

function complaint(text: string, top?: Cause) {
  const base = text ? `Customer reports: ${text}` : "Customer reports a problem.";
  return top ? `${base} Stetho's scan points to ${top.name.toLowerCase()}: ${top.evidence.join("; ")}.` : base;
}
