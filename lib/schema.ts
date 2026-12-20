/**
 * Stetho's component vocabulary, shared by the server (prompt) and the client
 * (renderers). No React here: route handlers import this file.
 */
import { action, tagSchemaId } from "@openuidev/lang-core";
import { z } from "zod/v4";

const node = z.any();
tagSchemaId(node, "Node");
const nodes = z.array(node);

const status = z.enum(["good", "warn", "bad", "unknown"]);

export const VitalItem = z.object({
  label: z.string(),
  value: z.string(),
  status,
  detail: z.string().optional(),
});

export const CauseItem = z.object({
  name: z.string(),
  likelihood: z.number().describe("0-100, copy from the analysis"),
  evidence: z.array(z.string()).optional(),
  state: z.enum(["likely", "possible", "ruled_out", "confirmed"]).optional(),
});

export const FixStepItem = z.object({
  id: z.string(),
  title: z.string(),
  detail: z.string(),
  minutes: z.number().optional(),
  risk: z.enum(["safe", "careful", "expert"]).optional(),
  command: z.string().optional().describe("A Windows command or Settings path, only if useful"),
});

export const PartItem = z.object({
  title: z.string(),
  price: z.string().optional(),
  store: z.string().optional(),
  url: z.string().optional(),
  rating: z.string().optional(),
  image: z.string().optional(),
});

export const ReportItem = z.object({
  title: z.string(),
  snippet: z.string().optional(),
  url: z.string().optional(),
  site: z.string().optional(),
});

export const CompareRow = z.object({
  metric: z.string(),
  before: z.string(),
  after: z.string(),
  improved: z.boolean(),
});

export const CheckItem = z.object({
  text: z.string(),
  ok: z.boolean().nullable().optional().describe("true = fine, false = problem, null = unknown"),
  note: z.string().optional(),
});

export const OptionItem = z.object({
  name: z.string(),
  cost: z.string().optional(),
  time: z.string().optional(),
  note: z.string().optional(),
  pick: z.boolean().optional().describe("true for the option Stetho recommends"),
});

export interface ComponentSpec {
  name: string;
  description: string;
  props: z.ZodObject;
}

export const SPECS: ComponentSpec[] = [
  {
    name: "Screen",
    description:
      "The whole repair screen. children are the sections in reading order. tone sets the mood: alert while a problem is open, success once fixed.",
    props: z.object({
      title: z.string(),
      subtitle: z.string().optional(),
      tone: z.enum(["calm", "alert", "success"]).optional(),
      children: nodes,
    }),
  },
  {
    name: "Vitals",
    description: "A row of live readings from the scan, as gauges. Use the vitals from the analysis.",
    props: z.object({ items: z.array(VitalItem) }),
  },
  {
    name: "CauseBoard",
    description:
      "Ranked possible causes with likelihood bars and evidence. Ruled-out causes fade. Use the analysis likelihoods; adjust them only after the user answers.",
    props: z.object({ title: z.string().optional(), causes: z.array(CauseItem) }),
  },
  {
    name: "CheckCard",
    description:
      "One quick yes/no style question the user answers with a tap. Ask only what the scan cannot tell. id is a short slug. Never more than 2 open at once.",
    props: z.object({
      id: z.string(),
      question: z.string(),
      options: z.array(z.string()),
      why: z.string().optional(),
    }),
  },
  {
    name: "Verdict",
    description: "The diagnosis: the most likely cause in one headline, with confidence and severity.",
    props: z.object({
      headline: z.string(),
      cause: z.string(),
      confidence: z.number().describe("0-100"),
      severity: z.enum(["low", "medium", "high"]),
      summary: z.string(),
    }),
  },
  {
    name: "FixPlan",
    description: "Step-by-step fix with checkboxes. The user ticks steps as they go. 3 to 6 steps, safest first.",
    props: z.object({ title: z.string(), steps: z.array(FixStepItem) }),
  },
  {
    name: "Evidence",
    description: "Raw proof from the machine (event log lines, process list) in a terminal style box.",
    props: z.object({ title: z.string(), lines: z.array(z.string()) }),
  },
  {
    name: "Callout",
    description: "A short note. Use tone danger for safety warnings (battery swelling, opening the case).",
    props: z.object({ text: z.string(), tone: z.enum(["info", "warning", "danger", "success"]).optional() }),
  },
  {
    name: "PartsCard",
    description:
      "Parts to buy, filled by the findParts query. Pass the query result fields: PartsCard(title, parts.items, parts.source, parts.trace).",
    props: z.object({
      title: z.string(),
      items: z.array(PartItem),
      source: z.string().optional(),
      trace: z.array(z.string()).optional(),
    }),
  },
  {
    name: "FieldReports",
    description:
      "What other owners of this model found, filled by the fieldReports query (Stetho's agent searches the web through Monid). Pass the query result fields: FieldReports(title, reports.items, reports.source, reports.trace).",
    props: z.object({
      title: z.string(),
      items: z.array(ReportItem),
      source: z.string().optional(),
      trace: z.array(z.string()).optional(),
    }),
  },
  {
    name: "BeforeAfter",
    description: "After a re-scan: each metric before vs after the fix. Use the comparison rows given to you.",
    props: z.object({ title: z.string(), rows: z.array(CompareRow) }),
  },
  {
    name: "Handoff",
    description: "A ready-to-send summary for a repair technician, when the fix needs a professional.",
    props: z.object({ title: z.string(), summary: z.string(), points: z.array(z.string()) }),
  },
  {
    name: "Answers",
    description: "Container for answers to questions the user typed. The app manages it: never define it yourself.",
    props: z.object({ items: nodes }),
  },
  {
    name: "Answer",
    description:
      "A section that answers one question the user asked, built from their scan. verdict gives a one-word take. children are any components that make the answer clear (Checklist, Options, Vitals, Callout, FixPlan, Evidence).",
    props: z.object({
      question: z.string(),
      verdict: z.enum(["yes", "no", "depends", "info"]).optional(),
      summary: z.string(),
      children: nodes.optional(),
    }),
  },
  {
    name: "Checklist",
    description: "Items checked against the scan, each fine, a problem, or unknown.",
    props: z.object({ title: z.string(), items: z.array(CheckItem) }),
  },
  {
    name: "Options",
    description: "Side-by-side choices (e.g. DIY vs repair shop vs replace) with cost, time and a recommended pick.",
    props: z.object({ title: z.string(), options: z.array(OptionItem) }),
  },
  {
    name: "Actions",
    description: "A row of buttons. buttons holds Button(...) calls.",
    props: z.object({ buttons: nodes }),
  },
  {
    name: "Button",
    description:
      "A button. Use @StartFix(cause) to open the fix plan, @Rescan() to measure again after fixing, @Escalate() for a technician handoff. Without an action it tells Stetho the label.",
    props: z.object({
      label: z.string(),
      action: action().optional(),
      variant: z.enum(["primary", "secondary", "ghost"]).optional(),
    }),
  },
];

export const ACTION_SPECS = [
  {
    name: "StartFix",
    description: "Switch the screen from diagnosis to the fix plan for a cause",
    params: z.object({ cause: z.string() }),
  },
  { name: "Rescan", description: "Ask the user to scan again so Stetho can measure the fix", params: z.object({}) },
  { name: "Escalate", description: "Show a technician handoff", params: z.object({}) },
] as const;

export const FIND_PARTS_TOOL = {
  name: "findParts",
  description: "Finds real parts with prices through Monid. Use it only when a part would fix the cause.",
  inputSchema: {
    type: "object",
    properties: { part: { type: "string" }, device: { type: "string" } },
    required: ["part"],
  },
  outputSchema: {
    type: "object",
    properties: { items: { type: "array" }, source: { type: "string" } },
  },
  annotations: { readOnlyHint: true },
};

export const FIELD_REPORTS_TOOL = {
  name: "fieldReports",
  description: "Searches the web through Monid for what other owners of this laptop model report about this symptom.",
  inputSchema: {
    type: "object",
    properties: { device: { type: "string" }, symptom: { type: "string" } },
    required: ["symptom"],
  },
  outputSchema: {
    type: "object",
    properties: { items: { type: "array" }, source: { type: "string" }, trace: { type: "array" } },
  },
  annotations: { readOnlyHint: true },
};
