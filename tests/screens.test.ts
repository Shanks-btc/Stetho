import { mergeStatements } from "@openuidev/lang-core";
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyze, compare } from "../lib/analyze";
import { initialScreen, patchFor } from "../lib/fallback";
import { validateProgram } from "../lib/prompt";
import { SAMPLES } from "../lib/samples";
import type { StethoEvent } from "../lib/events";
import { completePrefix } from "../lib/stream";
import { normalize } from "../lib/monid";
import { normalizeScan } from "../lib/scan";

test("analyzer ranks the right cause for each sample", () => {
  const expected: Record<string, string> = { hot: "overheating", battery: "battery", slow: "memory", mac: "battery" };
  for (const s of SAMPLES) assert.equal(analyze(s.before, s.complaint).causes[0].id, expected[s.id]);
});

test("every screen and patch renders with no errors", () => {
  for (const s of SAMPLES) {
    let prog = initialScreen(s.before, s.complaint, "beginner");
    assert.deepEqual(validateProgram(prog).errors, []);
    const flow: StethoEvent[] = [
      { type: "answer", id: "q", question: "q", answer: "Only on battery" },
      { type: "startFix", cause: analyze(s.before, s.complaint).causes[0].id },
      { type: "stepsDone", steps: ["a"] },
      { type: "mode", mode: "expert" },
      { type: "rescan" },
    ];
    for (const e of flow) {
      const scan = e.type === "rescan" ? s.after : s.before;
      prog = mergeStatements(prog, patchFor(e, { scan, before: s.before, complaint: s.complaint, mode: "beginner", phase: "fix" }));
      const v = validateProgram(prog);
      assert.ok(v.ok, `${s.id} ${e.type}`);
      assert.deepEqual(v.errors, [], `${s.id} ${e.type}`);
    }
  }
});

test("answer patches are much smaller than the screen", () => {
  const s = SAMPLES[0];
  const full = initialScreen(s.before, s.complaint, "beginner");
  const patch = patchFor({ type: "answer", id: "surface", question: "q", answer: "On a bed or my lap" }, { scan: s.before, complaint: s.complaint, mode: "beginner" });
  assert.ok(patch.length < full.length * 0.6);
});

test("re-scan shows improvements for every sample", () => {
  for (const s of SAMPLES) assert.ok(compare(s.before, s.after).some((r) => r.improved), s.id);
});

test("completePrefix only returns finished statements", () => {
  assert.equal(completePrefix('a = X("1")\nb = Y([1, 2'), 'a = X("1")\n');
  assert.equal(completePrefix('a = X("line\n2")\n'), 'a = X("line\n2")\n');
});

test("Monid output normalizes common shapes", () => {
  const items = normalize({ items: [{ title: "Battery 45Wh", price: { value: 39.99, currency: "USD" }, url: "https://x", stars: 4.5 }] });
  assert.equal(items[0].price, "$39.99");
  assert.equal(items[0].rating, "4.5★");
});

test("missing battery wear data is never treated as a healthy battery", () => {
  const s = structuredClone(SAMPLES[0].before);
  s.battery = { present: true, percent: 100, charging: true, designMWh: 40000, fullMWh: 40000, cycles: 0 };
  const a = analyze(normalizeScan(s), "Shuts down around 30% battery");
  const bat = a.causes.find((c) => c.id === "battery");
  assert.ok(bat && !bat.ruledOut, "battery stays a possible cause");
  assert.equal(a.vitals.find((v) => v.key === "battery")?.value, "n/a");
});
