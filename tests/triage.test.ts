import assert from "node:assert/strict";
import { test } from "node:test";
import { validateProgram } from "../lib/prompt";
import { mergeStatements } from "@openuidev/lang-core";
import { rank, SYMPTOM_IDS, SYMPTOMS, symptomFromText, triageAnswer, triageAsk, triageFix, triageHandoff, triageScreen, type TriageState } from "../lib/triage";

const ok = (p: string) => {
  const r = validateProgram(p);
  assert.ok(r.ok, "no root");
  assert.ok(!r.errors.some((e) => e.code === "unknown-component" || e.code === "no-root"), JSON.stringify(r.errors));
};

test("every quick-check screen and patch renders, for every answer", () => {
  for (const id of SYMPTOM_IDS) {
    const s = SYMPTOMS[id];
    for (const a of s.questions[0].options) {
      for (const b of s.questions[1].options) {
        const t: TriageState = { symptom: id, complaint: s.complaint, answers: {} };
        let prog = triageScreen(t, "beginner");
        ok(prog);
        t.answers = { [s.questions[0].id]: a.label, [s.questions[1].id]: b.label };
        prog = mergeStatements(prog, triageAnswer(t, "expert"));
        ok(prog);
        const r = rank(t);
        assert.ok(r[0].likelihood <= 72, "top cause is capped without a scan");
        assert.equal(r.reduce((x, c) => x + c.likelihood, 0) >= 95, true);
        ok(mergeStatements(prog, triageFix(t, r[0].id, "beginner")));
        ok(mergeStatements(prog, triageHandoff(t)));
        ok(mergeStatements(prog, triageAsk(t, "ask1", "Is it safe?")));
      }
    }
  }
});

test("quick check never states a reading", () => {
  for (const id of SYMPTOM_IDS) {
    const p = triageScreen({ symptom: id, complaint: SYMPTOMS[id].complaint, answers: {} }, "beginner");
    assert.doesNotMatch(p, /\d+\s?°C|\bGB\b|cycles/);
  }
});

test("free text maps to a symptom", () => {
  assert.equal(symptomFromText("it shuts down during video calls"), "shutdown");
  assert.equal(symptomFromText("battery dies at 40%"), "battery");
  assert.equal(symptomFromText("won't charge when plugged in"), "charge");
  assert.equal(symptomFromText("fan is so loud"), "hot");
  assert.equal(symptomFromText("blue screen every day"), "crash");
});

test("owner reports normalize from search output and drop links without a URL", async () => {
  const { normalizeReports } = await import("../lib/monid");
  const r = normalizeReports({
    search_metadata: {},
    organic_results: [
      { title: "HP Pavilion shuts down when hot - fixed by cleaning fan", link: "https://www.reddit.com/r/techsupport/x", snippet: "Blew out the vents and it stopped.", source: "Reddit" },
      { title: "No link entry" },
    ],
  });
  assert.equal(r.length, 1);
  assert.equal(r[0].site, "Reddit");
  assert.match(r[0].snippet ?? "", /vents/);
});
