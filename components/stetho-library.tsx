"use client";

import {
  createLibrary,
  defineAction,
  defineComponent,
  useIsStreaming,
  useTriggerAction,
} from "@openuidev/react-lang";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { z } from "zod/v4";
import { ACTION_SPECS, SPECS, type CauseItem, type CompareRow, type FixStepItem, type PartItem, type VitalItem } from "@/lib/schema";

// ── Host bridge: components talk to the page through this ──────────────────
export interface StethoHost {
  busy: boolean;
  mode: "beginner" | "expert";
  answers: Record<string, string>;
  answer: (id: string, question: string, option: string) => void;
  doneSteps: Record<string, boolean>;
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

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="copy"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

function pct(value: string, status?: string): number | null {
  const m = value.match(/(-?\d+(\.\d+)?)/);
  if (!m) return null;
  if (!/°c|%/i.test(value)) return status === "bad" ? 88 : status === "warn" ? 55 : status === "good" ? 18 : null;
  const n = parseFloat(m[1]);
  if (/°c/i.test(value)) return Math.min(100, Math.max(0, ((n - 30) / 70) * 100));
  if (/%/.test(value)) return Math.min(100, Math.max(0, n));
  return null;
}

// ── Screen ─────────────────────────────────────────────────────────────────
const Screen = defineComponent({
  ...spec("Screen"),
  component: ({ props, renderNode }) => {
    const p = props as { title: string; subtitle?: string; tone?: string; children: unknown[] };
    const tone = p.tone ?? "calm";
    return (
      <section className={`screen tone-${tone}`}>
        <header className="screen-head">
          <svg className="pulse" viewBox="0 0 200 24" preserveAspectRatio="none" aria-hidden>
            <path d="M0 12 H70 L78 3 L86 21 L94 7 L100 12 H200" />
          </svg>
          <h1>{p.title}</h1>
          {p.subtitle ? <p className="sub">{p.subtitle}</p> : null}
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
        {items.map((v, i) => {
          const fill = pct(String(v.value ?? ""), v.status);
          const r = 26;
          const c = 2 * Math.PI * r;
          return (
            <div key={`${v.label}-${i}`} className={`vital s-${v.status ?? "unknown"}`}>
              <svg viewBox="0 0 64 64" className="gauge" aria-hidden>
                <circle cx="32" cy="32" r={r} className="track" />
                <circle
                  cx="32"
                  cy="32"
                  r={r}
                  className="arc"
                  strokeDasharray={c}
                  strokeDashoffset={fill == null ? c * 0.999 : c * (1 - fill / 100)}
                />
              </svg>
              <div className="vital-text">
                <div className="vital-value">{v.value}</div>
                <div className="vital-label">{v.label}</div>
                {v.detail ? <div className="vital-detail">{v.detail}</div> : null}
              </div>
            </div>
          );
        })}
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
      <div className="card causes">
        <h2>{p.title ?? "Possible causes"}</h2>
        <ul>
          {causes.map((c) => (
            <li key={c.name} className={`cause st-${c.state ?? "possible"}`}>
              <div className="cause-row">
                <span className="cause-name">
                  {c.state === "confirmed" ? "✓ " : ""}
                  {c.name}
                </span>
                <span className="cause-pct">{Math.round(c.likelihood ?? 0)}%</span>
              </div>
              <div className="bar">
                <div className="bar-fill" style={{ width: `${Math.max(2, Math.min(100, c.likelihood ?? 0))}%` }} />
              </div>
              {c.evidence?.length ? (
                <div className="cause-evidence">
                  {c.evidence.map((e, i) => (
                    <span key={i} className="chip">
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
      <div className="card check">
        <div className="check-q">
          <span className="q-badge">?</span>
          {p.question}
        </div>
        <div className="options">
          {(p.options ?? []).map((o) => (
            <button
              key={o}
              className={`option ${picked === o ? "picked" : ""}`}
              disabled={!!picked || streaming || host?.busy}
              onClick={() => host?.answer(p.id, p.question, o)}
            >
              {o}
            </button>
          ))}
        </div>
        {p.why ? <div className="why">Why it matters: {p.why}</div> : null}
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
    const r = 30;
    const c = 2 * Math.PI * r;
    return (
      <div className={`card verdict sev-${p.severity ?? "medium"}`}>
        <div className="ring">
          <svg viewBox="0 0 72 72" aria-hidden>
            <circle cx="36" cy="36" r={r} className="track" />
            <circle cx="36" cy="36" r={r} className="arc" strokeDasharray={c} strokeDashoffset={c * (1 - conf / 100)} />
          </svg>
          <div className="ring-num">
            {conf}
            <small>%</small>
          </div>
        </div>
        <div className="verdict-text">
          <div className="kicker">
            {p.cause} <span className={`sev sev-${p.severity ?? "medium"}`}>{p.severity ?? "medium"} severity</span>
          </div>
          <div className="headline">{p.headline}</div>
          {p.summary ? <p className="summary">{p.summary}</p> : null}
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
    const done = steps.filter((s) => host?.doneSteps[s.id]).length;
    const fired = useRef(false);
    useEffect(() => {
      if (steps.length && done === steps.length && !fired.current) {
        fired.current = true;
        host?.allStepsDone(steps.map((s) => s.id));
      }
    }, [done, steps.length]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
      <div className="card plan">
        <div className="plan-head">
          <h2>{p.title}</h2>
          <span className="plan-count">
            {done}/{steps.length} done
          </span>
        </div>
        <div className="bar small">
          <div className="bar-fill" style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
        </div>
        <ol>
          {steps.map((s, i) => {
            const checked = !!host?.doneSteps[s.id];
            return (
              <li key={s.id} className={`step ${checked ? "done" : ""}`}>
                <button className="tick" aria-label={checked ? "Mark not done" : "Mark done"} onClick={() => host?.toggleStep(s.id)}>
                  {checked ? "✓" : i + 1}
                </button>
                <div className="step-body">
                  <div className="step-title">
                    {s.title}
                    <span className={`risk r-${s.risk ?? "safe"}`}>{s.risk ?? "safe"}</span>
                    {s.minutes ? <span className="mins">~{s.minutes} min</span> : null}
                  </div>
                  <div className="step-detail">{s.detail}</div>
                  {s.command ? (
                    <div className="cmd">
                      <code>{s.command}</code>
                      <CopyButton text={s.command} />
                    </div>
                  ) : null}
                </div>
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
      <div className="card evidence">
        <h2>{p.title}</h2>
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
    const icon = { info: "i", warning: "!", danger: "!", success: "✓" }[p.tone ?? "info"] ?? "i";
    return (
      <div className={`callout t-${p.tone ?? "info"}`}>
        <span className="callout-icon">{icon}</span>
        <span>{p.text}</span>
      </div>
    );
  },
});

// ── PartsCard ──────────────────────────────────────────────────────────────
const PartsCard = defineComponent({
  ...spec("PartsCard"),
  component: ({ props }) => {
    const p = props as { title: string; items?: Props<typeof PartItem>[]; source?: string };
    const items = (p.items ?? []).filter((x) => x && x.title);
    return (
      <div className="card parts">
        <div className="plan-head">
          <h2>{p.title}</h2>
          <span className="monid">Monid</span>
        </div>
        {items.length === 0 ? (
          <div className="parts-loading">
            <span className="dot" /> Stetho's agent is finding a shopping endpoint and checking prices…
          </div>
        ) : (
          <ul className="parts-list">
            {items.map((it, i) => (
              <li key={i}>
                {it.image ? <img src={it.image} alt="" /> : <div className="part-ph">🔧</div>}
                <div className="part-text">
                  <a href={it.url} target="_blank" rel="noreferrer">
                    {it.title}
                  </a>
                  <div className="part-meta">
                    {it.store ? <span>{it.store}</span> : null}
                    {it.rating ? <span>{it.rating}</span> : null}
                  </div>
                </div>
                {it.price ? <div className="price">{it.price}</div> : null}
              </li>
            ))}
          </ul>
        )}
        {p.source ? <div className="source">{p.source}</div> : null}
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
      <div className="card compare">
        <h2>{p.title}</h2>
        <table>
          <thead>
            <tr>
              <th>Reading</th>
              <th>Before</th>
              <th />
              <th>After</th>
            </tr>
          </thead>
          <tbody>
            {(p.rows ?? []).filter(Boolean).map((r, i) => (
              <tr key={i} className={r.improved ? "up" : "down"}>
                <td>{r.metric}</td>
                <td className="before">{r.before}</td>
                <td className="arrow">→</td>
                <td className="after">
                  {r.after} {r.improved ? "✓" : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
      <div className="card handoff">
        <div className="plan-head">
          <h2>{p.title}</h2>
          <CopyButton text={text} label="Copy for WhatsApp / email" />
        </div>
        <p>{p.summary}</p>
        <ul>
          {(p.points ?? []).map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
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
      </button>
    );
  },
});

export const stethoLibrary = createLibrary({
  components: [Screen, Vitals, CauseBoard, CheckCard, Verdict, FixPlan, Evidence, Callout, PartsCard, BeforeAfter, Handoff, Actions, Button],
  actions: ACTION_SPECS.map((a) => defineAction(a)),
  root: "Screen",
});

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
