"use client";

import {
  createLibrary,
  defineAction,
  defineComponent,
  useIsStreaming,
  useTriggerAction,
} from "@openuidev/react-lang";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { z } from "zod/v4";
import { ACTION_SPECS, SPECS, type CauseItem, type CheckItem, type CompareRow, type FixStepItem, type OptionItem, type PartItem, type ReportItem, type VitalItem } from "@/lib/schema";

// ── Host bridge: components talk to the page through this ──────────────────
export interface StethoHost {
  busy: boolean;
  mode: "beginner" | "expert";
  answers: Record<string, string>;
  answer: (id: string, question: string, option: string) => void;
  doneSteps: Record<string, boolean>;
  /** steps the live readings confirmed, with the reason */
  verified: Record<string, string>;
  toggleStep: (id: string) => void;
  allStepsDone: (ids: string[]) => void;
}
export const HostContext = createContext<StethoHost | null>(null);
const useHost = () => useContext(HostContext);

const spec = (name: string) => {
  const s = SPECS.find((x) => x.name === name);
  if (!s) throw new Error(`Unknown spec ${name}`);
  return s;
};

type Props<T> = T extends z.ZodType ? z.infer<T> : never;

const pad = (n: number) => String(n).padStart(2, "0");

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="mini-btn"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
    >
      {done ? "Copied ✓" : label}
    </button>
  );
}

function pct(value: string, status?: string): number | null {
  const m = value.match(/(-?\d+(\.\d+)?)/);
  if (!m) return null;
  if (!/°c|%/i.test(value)) return status === "bad" ? 88 : status === "warn" ? 55 : status === "good" ? 18 : null;
  const n = parseFloat(m[1]);
  if (/°c/i.test(value)) return Math.min(100, Math.max(0, ((n - 30) / 70) * 100));
  return Math.min(100, Math.max(0, n));
}

function Ring({ value, size = 56, stroke = 3, tone = "cyan" }: { value: number | null; size?: number; stroke?: number; tone?: string }) {
  const r = size / 2 - stroke - 2;
  const c = 2 * Math.PI * r;
  return (
    <svg className={`ring t-${tone}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        className="ring-arc"
        strokeWidth={stroke}
        strokeDasharray={c}
        strokeDashoffset={value == null ? c * 0.995 : c * (1 - value / 100)}
      />
    </svg>
  );
}

const toneOf = (s?: string) => (s === "bad" ? "red" : s === "warn" ? "amber" : s === "good" ? "cyan" : "mute");

// ── Screen ─────────────────────────────────────────────────────────────────
const Screen = defineComponent({
  ...spec("Screen"),
  component: ({ props, renderNode }) => {
    const p = props as { title: string; subtitle?: string; tone?: string; children: unknown[] };
    const tone = p.tone ?? "calm";
    const [lead, ...rest] = String(p.title ?? "").split(":");
    const tail = rest.join(":").trim();
    const label = tone === "success" ? "Resolved" : tail ? tail : "Reading";
    return (
      <section className={`screen tone-${tone}`}>
        <header className="screen-head">
          <div className="eyebrow">
            <span className={`status-dot s-${tone}`} /> {label.toUpperCase()}
          </div>
          <h1 className="display">
            {lead}
            {tail ? (
              <>
                <br />
                <span className="display-2">{tail}.</span>
              </>
            ) : null}
          </h1>
          {p.subtitle ? <p className="lede">{p.subtitle}</p> : null}
        </header>
        <div className="screen-body">{renderNode(p.children)}</div>
      </section>
    );
  },
});

// ── Vitals ─────────────────────────────────────────────────────────────────
const Vitals = defineComponent({
  ...spec("Vitals"),
  component: ({ props }) => {
    const items = ((props as { items?: Props<typeof VitalItem>[] }).items ?? []).filter(Boolean);
    return (
      <div className="vitals">
        {items.map((v, i) => (
          <div key={`${v.label}-${i}`} className={`vital s-${v.status ?? "unknown"}`}>
            <div className="vital-top">
              <span className="mono-label">
                {pad(i + 1)} · {v.label}
              </span>
            </div>
            <div className="vital-mid">
              <span className="vital-value">{v.value}</span>
              <Ring value={pct(String(v.value ?? ""), v.status)} tone={toneOf(v.status)} size={46} stroke={3} />
            </div>
            {v.detail ? <div className="vital-detail">{v.detail}</div> : null}
          </div>
        ))}
      </div>
    );
  },
});

// ── CauseBoard ─────────────────────────────────────────────────────────────
const CauseBoard = defineComponent({
  ...spec("CauseBoard"),
  component: ({ props }) => {
    const p = props as { title?: string; causes?: Props<typeof CauseItem>[] };
    const causes = (p.causes ?? []).filter(Boolean);
    return (
      <div className="panel causes">
        <div className="panel-head">
          <span className="mono-label">Differential</span>
          <h2>{p.title ?? "What could cause this"}</h2>
        </div>
        <ul>
          {causes.map((c, i) => (
            <li key={c.name} className={`cause st-${c.state ?? "possible"}`}>
              <div className="cause-row">
                <span className="cause-idx">{pad(i + 1)}</span>
                <span className="cause-name">
                  <span className="cause-label">{c.name}</span>
                  {c.state === "confirmed" ? <span className="tag t-red">Confirmed</span> : null}
                  {c.state === "ruled_out" ? <span className="tag t-mute">Ruled out</span> : null}
                </span>
                <span className="cause-pct">{Math.round(c.likelihood ?? 0)}%</span>
              </div>
              <div className="bar">
                <div className="bar-fill" style={{ width: `${Math.max(1.5, Math.min(100, c.likelihood ?? 0))}%` }} />
              </div>
              {c.evidence?.length ? (
                <div className="evidence-chips">
                  {c.evidence.map((e, j) => (
                    <span key={j} className="chip">
                      {e}
                    </span>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    );
  },
});

// ── CheckCard ──────────────────────────────────────────────────────────────
const CheckCard = defineComponent({
  ...spec("CheckCard"),
  component: ({ props }) => {
    const p = props as { id: string; question: string; options?: string[]; why?: string };
    const host = useHost();
    const streaming = useIsStreaming();
    const picked = host?.answers[p.id];
    return (
      <div className="panel check">
        <span className="mono-label c-cyan">One question · one tap</span>
        <div className="check-q">{p.question}</div>
        <div className="options">
          {(p.options ?? []).map((o) => (
            <button
              key={o}
              className={`option ${picked === o ? "picked" : ""}`}
              disabled={!!picked || streaming || host?.busy}
              onClick={() => host?.answer(p.id, p.question, o)}
            >
              {o}
              <span aria-hidden>→</span>
            </button>
          ))}
        </div>
        {p.why ? <div className="why">{p.why}</div> : null}
      </div>
    );
  },
});

// ── Verdict ────────────────────────────────────────────────────────────────
const Verdict = defineComponent({
  ...spec("Verdict"),
  component: ({ props }) => {
    const p = props as { headline: string; cause: string; confidence?: number; severity?: string; summary?: string };
    const conf = Math.max(0, Math.min(100, Math.round(p.confidence ?? 0)));
    const tone = p.severity === "high" ? "red" : p.severity === "medium" ? "amber" : "cyan";
    return (
      <div className={`verdict sev-${p.severity ?? "medium"}`}>
        <div className="verdict-glow" aria-hidden />
        <div className="verdict-ring">
          <Ring value={conf} size={108} stroke={4} tone={tone} />
          <div className="verdict-num">
            {conf}
            <small>% sure</small>
          </div>
        </div>
        <div className="verdict-text">
          <div className="mono-label c-light">
            Finding · {p.cause} · <span className={`sev-txt t-${tone}`}>{p.severity ?? "medium"} severity</span>
          </div>
          <div className="verdict-head">{p.headline}</div>
          {p.summary ? <p>{p.summary}</p> : null}
        </div>
      </div>
    );
  },
});

// ── FixPlan ────────────────────────────────────────────────────────────────
const FixPlan = defineComponent({
  ...spec("FixPlan"),
  component: ({ props }) => {
    const p = props as { title: string; steps?: Props<typeof FixStepItem>[] };
    const steps = (p.steps ?? []).filter((s) => s && s.id);
    const host = useHost();
    const isDone = (id: string) => !!host?.doneSteps[id] || !!host?.verified[id];
    const done = steps.filter((s) => isDone(s.id)).length;
    const fired = useRef(false);
    useEffect(() => {
      if (steps.length && done === steps.length && !fired.current) {
        fired.current = true;
        host?.allStepsDone(steps.map((s) => s.id));
      }
    }, [done, steps.length]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
      <div className="panel plan">
        <div className="panel-head row">
          <div>
            <span className="mono-label">Treatment plan</span>
            <h2>{p.title}</h2>
          </div>
          <span className="plan-count">
            <b>{done}</b>/{steps.length}
          </span>
        </div>
        <div className="bar thin">
          <div className="bar-fill" style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
        </div>
        <ol>
          {steps.map((s, i) => {
            const checked = isDone(s.id);
            const auto = host?.verified[s.id];
            return (
              <li key={s.id} className={`step ${checked ? "done" : ""} ${auto ? "auto" : ""}`}>
                <span className="step-idx">{pad(i + 1)}</span>
                <div className="step-body">
                  <div className="step-title">
                    {s.title}
                    <span className={`tag r-${s.risk ?? "safe"}`}>{s.risk ?? "safe"}</span>
                    {s.minutes ? <span className="mins">~{s.minutes} min</span> : null}
                  </div>
                  <div className="step-detail">{s.detail}</div>
                  {s.command ? (
                    <div className="cmd">
                      <code>{s.command}</code>
                      <CopyButton text={s.command} />
                    </div>
                  ) : null}
                  {auto ? <div className="verified">◉ Verified live · {auto}</div> : null}
                </div>
                <button className="tick" aria-label={checked ? "Mark not done" : "Mark done"} onClick={() => host?.toggleStep(s.id)}>
                  {checked ? "✓" : ""}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    );
  },
});

// ── Evidence ───────────────────────────────────────────────────────────────
const Evidence = defineComponent({
  ...spec("Evidence"),
  component: ({ props }) => {
    const p = props as { title: string; lines?: string[] };
    return (
      <div className="panel evidence">
        <div className="panel-head">
          <span className="mono-label">Raw signal</span>
          <h2>{p.title}</h2>
        </div>
        <pre>{(p.lines ?? []).join("\n")}</pre>
      </div>
    );
  },
});

// ── Callout ────────────────────────────────────────────────────────────────
const Callout = defineComponent({
  ...spec("Callout"),
  component: ({ props }) => {
    const p = props as { text: string; tone?: string };
    const label = { info: "Note", warning: "Caution", danger: "Safety", success: "Good" }[p.tone ?? "info"] ?? "Note";
    return (
      <div className={`callout t-${p.tone ?? "info"}`}>
        <span className="mono-label">{label}</span>
        <span>{p.text}</span>
      </div>
    );
  },
});

// ── PartsCard ──────────────────────────────────────────────────────────────
const PartsCard = defineComponent({
  ...spec("PartsCard"),
  component: ({ props }) => {
    const p = props as { title: string; items?: Props<typeof PartItem>[]; source?: string; trace?: string[] };
    const items = (p.items ?? []).filter((x) => x && x.title);
    return (
      <div className="panel parts">
        <div className="panel-head row">
          <div>
            <span className="mono-label">Parts · found by Stetho's agent</span>
            <h2>{p.title}</h2>
          </div>
          <span className="tag t-cyan">Monid</span>
        </div>
        {items.length === 0 ? (
          <div className="parts-loading">
            <span className="scan-dot" /> Discovering a shopping endpoint and checking prices…
          </div>
        ) : (
          <ul className="parts-list">
            {items.map((it, i) => (
              <li key={i}>
                <span className="part-idx">{pad(i + 1)}</span>
                <div className="part-text">
                  <a href={it.url} target="_blank" rel="noreferrer">
                    {it.title}
                  </a>
                  <div className="part-meta">
                    {it.store ? <span>{it.store}</span> : null}
                    {it.rating ? <span>{it.rating}</span> : null}
                  </div>
                </div>
                {it.price ? <div className="price">{it.price}</div> : <span className="price muted">→</span>}
              </li>
            ))}
          </ul>
        )}
        {p.source ? <div className="source">{p.source}</div> : null}
        <AgentTrail trace={p.trace} />
      </div>
    );
  },
});

/** The Monid agent's steps, so you can see how a result was found. */
function AgentTrail({ trace }: { trace?: string[] }) {
  const steps = (trace ?? []).filter(Boolean);
  if (!steps.length) return null;
  return (
    <details className="agent-trail">
      <summary>
        <span className="mono-label">How the agent found this</span>
        <span className="agent-steps">{steps.length} steps</span>
      </summary>
      <ol>
        {steps.map((t, i) => {
          const [verb, ...rest] = t.split(" ");
          return (
            <li key={i}>
              <b>{verb}</b> {rest.join(" ")}
            </li>
          );
        })}
      </ol>
    </details>
  );
}

// ── FieldReports ───────────────────────────────────────────────────────────
const FieldReports = defineComponent({
  ...spec("FieldReports"),
  component: ({ props }) => {
    const p = props as { title: string; items?: Props<typeof ReportItem>[]; source?: string; trace?: string[] };
    const items = (p.items ?? []).filter((x) => x && x.title);
    return (
      <div className="panel reports">
        <div className="panel-head row">
          <div>
            <span className="mono-label">Field reports · searched by Stetho's agent</span>
            <h2>{p.title}</h2>
          </div>
          <span className="tag t-cyan">Monid</span>
        </div>
        {items.length === 0 ? (
          <div className="parts-loading">
            <span className="scan-dot" /> Discovering a search endpoint and reading what others found…
          </div>
        ) : (
          <ul className="report-list">
            {items.map((it, i) => (
              <li key={i}>
                <a href={it.url} target="_blank" rel="noreferrer">
                  <span className="report-site">{it.site ?? "web"}</span>
                  <span className="report-title">{it.title}</span>
                  {it.snippet ? <span className="report-snip">{it.snippet}</span> : null}
                </a>
              </li>
            ))}
          </ul>
        )}
        {p.source ? <div className="source">{p.source}</div> : null}
        <AgentTrail trace={p.trace} />
      </div>
    );
  },
});

// ── BeforeAfter ────────────────────────────────────────────────────────────
const BeforeAfter = defineComponent({
  ...spec("BeforeAfter"),
  component: ({ props }) => {
    const p = props as { title: string; rows?: Props<typeof CompareRow>[] };
    return (
      <div className="panel compare">
        <div className="panel-head">
          <span className="mono-label">Follow-up scan</span>
          <h2>{p.title}</h2>
        </div>
        <div className="compare-rows">
          {(p.rows ?? []).filter(Boolean).map((r, i) => (
            <div key={i} className={`compare-row ${r.improved ? "up" : "down"}`}>
              <span className="mono-label">
                {pad(i + 1)} · {r.metric}
              </span>
              <span className="c-before">{r.before}</span>
              <span className="c-arrow">→</span>
              <span className="c-after">
                {r.after}
                {r.improved ? <i>✓</i> : null}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  },
});

// ── Handoff ────────────────────────────────────────────────────────────────
const Handoff = defineComponent({
  ...spec("Handoff"),
  component: ({ props }) => {
    const p = props as { title: string; summary: string; points?: string[] };
    const text = `${p.summary}\n\n${(p.points ?? []).map((x) => `• ${x}`).join("\n")}\n\n(Scanned with Stetho)`;
    return (
      <div className="panel handoff">
        <div className="panel-head row">
          <div>
            <span className="mono-label">Referral note</span>
            <h2>{p.title}</h2>
          </div>
          <CopyButton text={text} label="Copy for WhatsApp / email" />
        </div>
        <p>{p.summary}</p>
        <ul>
          {(p.points ?? []).map((x, i) => (
            <li key={i}>
              <span className="mono-label">{pad(i + 1)}</span> {x}
            </li>
          ))}
        </ul>
      </div>
    );
  },
});

// ── Ask Stetho: answers the AI composes ─────────────────────────────────────
const Answers = defineComponent({
  ...spec("Answers"),
  component: ({ props, renderNode }) => {
    const items = ((props as { items?: unknown[] }).items ?? []).filter(Boolean);
    if (!items.length) return null;
    return <div className="answers">{renderNode(items)}</div>;
  },
});

const Answer = defineComponent({
  ...spec("Answer"),
  component: ({ props, renderNode }) => {
    const p = props as { question: string; verdict?: string; summary?: string; children?: unknown[] };
    const kids = (p.children ?? []).filter(Boolean);
    const pending = !kids.length && /reading your scan|building/i.test(p.summary ?? "");
    const v = p.verdict ?? "info";
    const word = { yes: "Yes", no: "No", depends: "It depends", info: "Answer" }[v] ?? "Answer";
    return (
      <div className={`panel answer v-${v} ${pending ? "pending" : ""}`}>
        <div className="answer-q">
          <span className="mono-label c-cyan">You asked</span>
          <div className="answer-question">{p.question}</div>
        </div>
        <div className="answer-body">
          {pending ? (
            <div className="parts-loading">
              <span className="scan-dot" /> {p.summary}
            </div>
          ) : (
            <>
              <div className="answer-head">
                <span className={`verdict-chip v-${v}`}>{word}</span>
                <span className="answer-summary">{p.summary}</span>
              </div>
              {kids.length ? <div className="answer-kids">{renderNode(kids)}</div> : null}
            </>
          )}
        </div>
      </div>
    );
  },
});

const Checklist = defineComponent({
  ...spec("Checklist"),
  component: ({ props }) => {
    const p = props as { title: string; items?: Props<typeof CheckItem>[] };
    return (
      <div className="checklist">
        <span className="mono-label">{p.title}</span>
        <ul>
          {(p.items ?? []).filter(Boolean).map((it, i) => (
            <li key={i} className={it.ok === true ? "ok" : it.ok === false ? "bad" : "unk"}>
              <span className="ck">{it.ok === true ? "✓" : it.ok === false ? "✕" : "?"}</span>
              <span>
                {it.text}
                {it.note ? <small>{it.note}</small> : null}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  },
});

const Options = defineComponent({
  ...spec("Options"),
  component: ({ props }) => {
    const p = props as { title: string; options?: Props<typeof OptionItem>[] };
    return (
      <div className="options-cmp">
        <span className="mono-label">{p.title}</span>
        <div className="opt-grid">
          {(p.options ?? []).filter(Boolean).map((o, i) => (
            <div key={i} className={`opt ${o.pick ? "pick" : ""}`}>
              {o.pick ? <span className="tag t-cyan">Stetho's pick</span> : null}
              <div className="opt-name">{o.name}</div>
              {o.cost ? <div className="opt-cost">{o.cost}</div> : null}
              {o.time ? <div className="opt-meta">{o.time}</div> : null}
              {o.note ? <div className="opt-note">{o.note}</div> : null}
            </div>
          ))}
        </div>
      </div>
    );
  },
});

// ── Actions & Button ───────────────────────────────────────────────────────
const Actions = defineComponent({
  ...spec("Actions"),
  component: ({ props, renderNode }) => <div className="actions">{renderNode((props as { buttons: unknown[] }).buttons)}</div>,
});

const Button = defineComponent({
  ...spec("Button"),
  component: ({ props }) => {
    const p = props as { label: string; action?: unknown; variant?: string };
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const host = useHost();
    return (
      <button
        className={`btn ${p.variant ?? "secondary"}`}
        disabled={streaming || host?.busy}
        onClick={() => void (p.action ? trigger(p.label, undefined, p.action as never) : trigger(p.label))}
      >
        {p.label}
        {p.variant === "primary" ? <span aria-hidden>→</span> : null}
      </button>
    );
  },
});

export const stethoLibrary = createLibrary({
  components: [Screen, Vitals, CauseBoard, CheckCard, Verdict, FixPlan, Evidence, Callout, PartsCard, FieldReports, BeforeAfter, Handoff, Answers, Answer, Checklist, Options, Actions, Button],
  actions: ACTION_SPECS.map((a) => defineAction(a)),
  root: "Screen",
});
