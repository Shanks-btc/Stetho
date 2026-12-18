import { initialScreen, patchFor } from "../lib/fallback";
import { validateProgram, systemPrompt } from "../lib/prompt";
import { SAMPLES } from "../lib/samples";
import { mergeStatements } from "@openuidev/lang-core";

const p = systemPrompt({ edit: false, mode: "beginner" });
console.log("prompt chars", p.length);
for (const s of SAMPLES) {
  let prog = initialScreen(s.before, s.complaint, "beginner");
  let v = validateProgram(prog);
  console.log(s.id, "initial ok", v.ok, "errors", v.errors.map((e:any)=>e.code+":"+e.message).slice(0,3), prog.length, "B");
  const steps: any[] = [
    { type: "answer", id: "x", question: "q", answer: "On a bed or my lap" },
    { type: "startFix", cause: "battery" },
    { type: "stepsDone", steps: ["a"] },
    { type: "rescan" },
    { type: "escalate" },
  ];
  for (const e of steps) {
    const ctx = { scan: e.type === "rescan" ? s.after : s.before, before: s.before, complaint: s.complaint, mode: "expert" as const };
    const patch = patchFor(e, ctx);
    prog = mergeStatements(prog, patch);
    v = validateProgram(prog);
    console.log("  ", e.type, "patch", patch.length, "B → full", prog.length, "B ok", v.ok, v.errors.map((x:any)=>x.code+":"+(x.message??"")).slice(0,3));
  }
}
