"use client";

import { HostContext, stethoLibrary, type StethoHost } from "@/components/stetho-library";
import type { Mode, StethoEvent } from "@/lib/events";
import { SAMPLES, type Sample } from "@/lib/samples";
import { decodeScan, type Scan } from "@/lib/scan";
import { completePrefix, formatBytes, resolveReplace } from "@/lib/stream";
import { mergeStatements } from "@openuidev/lang-core";
import { createParser, Renderer, type ActionEvent } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Phase = "diagnosis" | "fix" | "handoff" | "done";

interface Session {
  scan: Scan;
  before?: Scan;
  complaint: string;
  mode: Mode;
  program: string;
  phase: Phase;
  fixCause?: string;
  sampleId?: string;
}

interface Update {
  label: string;
  bytes: number;
  full: number;
  json: number;
  ms: number;
}

const STORE_KEY = "stetho.session.v1";
const parser = createParser(stethoLibrary.toJSONSchema(), stethoLibrary.root);

function jsonSize(program: string) {
  try {
    const r = parser.parse(program);
    return r.root ? JSON.stringify(r.root).length : 0;
  } catch {
    return 0;
  }
}

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}
function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(STORE_KEY, JSON.stringify(s));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    /* private mode */
  }
}

export default function Home() {
  const [origin, setOrigin] = useState("https://stetho.vercel.app");
  const [mode, setMode] = useState<Mode>("beginner");
  const [scan, setScan] = useState<Scan | null>(null);
  const [before, setBefore] = useState<Scan | undefined>();
  const [sample, setSample] = useState<Sample | null>(null);
  const [complaint, setComplaint] = useState("");
  const [program, setProgram] = useState("");
  const [live, setLive] = useState(""); // what the Renderer shows
  const [streaming, setStreaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>("diagnosis");
  const [fixCause, setFixCause] = useState<string | undefined>();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [doneSteps, setDoneSteps] = useState<Record<string, boolean>>({});
  const [updates, setUpdates] = useState<Update[]>([]);
  const [writer, setWriter] = useState("");
  const [error, setError] = useState("");
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [showRescan, setShowRescan] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const stateRef = useRef({ program, scan, before, complaint, mode, phase, fixCause, sample });
  stateRef.current = { program, scan, before, complaint, mode, phase, fixCause, sample };

  const command = `irm ${origin}/scan.ps1 | iex`;

  // ── streaming core ────────────────────────────────────────────────────────
  const request = useCallback(
    async (opts: { event?: StethoEvent; label: string; scanOverride?: Scan; beforeOverride?: Scan; modeOverride?: Mode }) => {
      const st = stateRef.current;
      const useScan = opts.scanOverride ?? st.scan;
      if (!useScan) return "";
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      const isEdit = !!opts.event && !!st.program;
      const base = isEdit ? st.program : "";
      setBusy(true);
      setStreaming(!isEdit);
      setError("");
      if (!isEdit) setLive("");
      const t0 = performance.now();
      let text = "";
      try {
        const res = await fetch("/api/diagnose", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ac.signal,
          body: JSON.stringify({
            scan: useScan,
            before: opts.beforeOverride ?? st.before,
            complaint: st.complaint,
            mode: opts.modeOverride ?? st.mode,
            program: isEdit ? base : undefined,
            event: isEdit ? opts.event : undefined,
            phase: st.phase,
            fixCause: st.fixCause,
          }),
        });
        if (!res.ok || !res.body) throw new Error(`Server said ${res.status}`);
        setWriter(res.headers.get("X-Stetho-Writer") ?? "");
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          text += dec.decode(value, { stream: true });
          const usable = resolveReplace(text);
          if (isEdit) {
            const ready = completePrefix(usable);
            if (ready.trim()) setLive(mergeStatements(base, ready));
          } else {
            setLive(usable);
          }
        }
        const finalPatch = resolveReplace(text);
        const merged = isEdit ? mergeStatements(base, finalPatch) : finalPatch;
        setProgram(merged);
        setLive(merged);
        setUpdates((u) => [
          ...u.slice(-7),
          { label: opts.label, bytes: new TextEncoder().encode(finalPatch).length, full: new TextEncoder().encode(merged).length, json: jsonSize(merged), ms: Math.round(performance.now() - t0) },
        ]);
        return merged;
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError((e as Error).message || "Something went wrong");
        return "";
      } finally {
        setBusy(false);
        setStreaming(false);
      }
    },
    [],
  );

  // persist session after each finished update
  useEffect(() => {
    if (!scan || !program || busy) return;
    saveSession({ scan, before, complaint, mode, program, phase, fixCause, sampleId: sample?.id });
  }, [scan, before, complaint, mode, program, phase, fixCause, sample, busy]);

  // ── arriving from the scanner (#scan=...) ────────────────────────────────
  useEffect(() => {
    setOrigin(window.location.origin);
    const hash = window.location.hash;
    if (hash.startsWith("#paste")) setPasteMode(true);
    const m = hash.match(/#scan=([\w-]+)/);
    if (m) {
      history.replaceState(null, "", window.location.pathname);
      void receiveScan(m[1]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function receiveScan(payload: string) {
    try {
      const fresh = await decodeScan(payload);
      const prev = loadSession();
      if (prev && prev.program && (prev.phase === "fix" || prev.phase === "diagnosis") && prev.scan?.ts !== fresh.ts && !prev.sampleId) {
        // second scan after a fix: the re-scan moment
        setMode(prev.mode);
        setComplaint(prev.complaint);
        setProgram(prev.program);
        setLive(prev.program);
        setPhase(prev.phase);
        setFixCause(prev.fixCause);
        setBefore(prev.scan);
        setScan(fresh);
        stateRef.current = { ...stateRef.current, program: prev.program, complaint: prev.complaint, mode: prev.mode, phase: prev.phase };
        const out = await request({ event: { type: "rescan" }, label: "re-scan", scanOverride: fresh, beforeOverride: prev.scan });
        if (out) setPhase("done");
        return;
      }
      setScan(fresh);
      setSample(null);
      setProgram("");
      setLive("");
    } catch {
      setError("That scan couldn't be read. Run the scanner again.");
    }
  }

  // ── actions from the screen ──────────────────────────────────────────────
  const runEvent = useCallback(
    async (event: StethoEvent, label: string) => {
      const out = await request({ event, label });
      if (!out) return;
      if (event.type === "startFix") {
        setPhase("fix");
        setFixCause(event.cause);
        setDoneSteps({});
      }
      if (event.type === "escalate") setPhase("handoff");
    },
    [request],
  );

  const onAction = useCallback(
    (e: ActionEvent) => {
      const type = e.type as string;
      const params = (e.params ?? {}) as Record<string, unknown>;
      if (type === "StartFix") void runEvent({ type: "startFix", cause: String(params.cause ?? "") }, "start fix");
      else if (type === "Escalate") void runEvent({ type: "escalate" }, "technician");
      else if (type === "Rescan") {
        const s = stateRef.current.sample;
        if (s) {
          setBefore(s.before);
          setScan(s.after);
          void request({ event: { type: "rescan" }, label: "re-scan", scanOverride: s.after, beforeOverride: s.before }).then((o) => o && setPhase("done"));
        } else setShowRescan(true);
      } else if (type === "open_url") {
        const url = String(params.url ?? "");
        if (/^https?:\/\//.test(url)) window.open(url, "_blank", "noopener");
      } else if (type === "continue_conversation") {
        const msg = e.humanFriendlyMessage ?? "";
        if (/something else|start over|new diagnosis/i.test(msg)) reset();
        else void runEvent({ type: "say", text: msg }, "tap");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runEvent, request],
  );

  const host: StethoHost = useMemo(
    () => ({
      busy,
      mode,
      answers,
      answer: (id, question, option) => {
        setAnswers((a) => ({ ...a, [id]: option }));
        void runEvent({ type: "answer", id, question, answer: option }, `answer: ${option}`);
      },
      doneSteps,
      toggleStep: (id) => setDoneSteps((d) => ({ ...d, [id]: !d[id] })),
      allStepsDone: (ids) => void runEvent({ type: "stepsDone", steps: ids }, "all steps done"),
    }),
    [busy, mode, answers, doneSteps, runEvent],
  );

  const toolProvider = useMemo(
    () => ({
      findParts: async (args: Record<string, unknown>) => {
        const res = await fetch("/api/parts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(args) });
        return res.json();
      },
    }),
    [],
  );

  function startSample(s: Sample) {
    reset(false);
    setSample(s);
    setScan(s.before);
    setComplaint(s.complaint);
    stateRef.current = { ...stateRef.current, scan: s.before, complaint: s.complaint, program: "", sample: s };
    void request({ label: "first screen", scanOverride: s.before });
  }

  function diagnose() {
    setPhase("diagnosis");
    setAnswers({});
    setDoneSteps({});
    void request({ label: "first screen" });
  }

  function reset(clearScan = true) {
    abortRef.current?.abort();
    setProgram("");
    setLive("");
    setPhase("diagnosis");
    setFixCause(undefined);
    setAnswers({});
    setDoneSteps({});
    setUpdates([]);
    setBefore(undefined);
    if (clearScan) {
      setScan(null);
      setSample(null);
      setComplaint("");
      saveSession(null);
    }
  }

  function switchMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    stateRef.current = { ...stateRef.current, mode: next };
    if (program && !busy) void request({ event: { type: "mode", mode: next }, label: `${next} mode`, modeOverride: next });
  }

  const last = updates[updates.length - 1];
  const hasScreen = !!live;

  return (
    <HostContext.Provider value={host}>
      <div className="app">
        <nav className="top">
          <button className="brand" onClick={() => reset()}>
            <svg viewBox="0 0 40 24" aria-hidden>
              <path d="M0 12 H12 L16 3 L21 21 L25 8 L28 12 H40" />
            </svg>
            Stetho
          </button>
          <div className="seg" role="group" aria-label="Explanation level">
            <button className={mode === "beginner" ? "on" : ""} onClick={() => switchMode("beginner")}>
              Beginner
            </button>
            <button className={mode === "expert" ? "on" : ""} onClick={() => switchMode("expert")}>
              Expert
            </button>
          </div>
        </nav>

        {!scan && !hasScreen && (
          <main className="landing">
            <section className="hero">
              <div className="eyebrow">AI laptop diagnosis · built with OpenUI</div>
              <h1>
                Your laptop tells the AI what's wrong.
                <br />
                <span>The AI builds the repair screen.</span>
              </h1>
              <p className="lede">
                Stetho reads your laptop's real sensors and logs (temperature, battery wear, memory, crash events), then answers with a
                screen, not a wall of text: live readings, ranked causes, one-tap questions and a fix plan you can tick off. Fix it, scan
                again, and watch the numbers prove it.
              </p>

              <div className="steps3">
                <div>
                  <b>1</b> Open <kbd>PowerShell</kbd> on your Windows laptop
                </div>
                <div>
                  <b>2</b> Paste this and press Enter
                </div>
                <div>
                  <b>3</b> Stetho opens with your scan
                </div>
              </div>
              <div className="command">
                <code>{command}</code>
                <button onClick={() => void navigator.clipboard?.writeText(command)}>Copy</button>
              </div>
              <p className="fine">
                Read-only, no admin, nothing installed. Your scan travels in the link's <code>#hash</code>, which browsers never send to a
                server, until you press Diagnose. <a href="/scan.ps1" target="_blank">Read the script</a>.
              </p>
              {pasteMode && (
                <div className="paste">
                  <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Paste the scan the scanner copied…" />
                  <button className="btn primary" onClick={() => void receiveScan(pasteText)}>
                    Load scan
                  </button>
                </div>
              )}
            </section>

            <section className="samples">
              <h2>No Windows laptop handy? Try a sample machine</h2>
              <div className="sample-grid">
                {SAMPLES.map((s) => (
                  <button key={s.id} className="sample" onClick={() => startSample(s)}>
                    <span className="sample-label">{s.label}</span>
                    <span className="sample-blurb">{s.blurb}</span>
                    <span className="sample-quote">“{s.complaint}”</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="vs">
              <div className="vs-col">
                <div className="vs-tag">Typical AI chat</div>
                <p>
                  “There could be several reasons why your laptop shuts down: overheating, battery problems, power settings, driver issues,
                  malware or hardware faults. First, try checking…” <em>(600 more words, 9 possible causes)</em>
                </p>
              </div>
              <div className="vs-col on">
                <div className="vs-tag">Stetho</div>
                <p>
                  Reads <b>96°C</b> and <b>23 throttling events</b> from your laptop, shows <b>Overheating 81%</b>, asks one question, and gives
                  you 5 steps to tick off. Then it re-scans: <b>96°C → 61°C ✓</b>
                </p>
              </div>
            </section>
          </main>
        )}

        {scan && !hasScreen && !busy && (
          <main className="ready">
            <div className="card ready-card">
              <div className="kicker">Scan received</div>
              <h2>
                {[scan.device?.manufacturer, scan.device?.model].filter(Boolean).join(" ") || "Your laptop"}
              </h2>
              <div className="ready-facts">
                {scan.thermal?.maxC != null && <span>{scan.thermal.maxC}°C</span>}
                {scan.battery?.healthPct != null && <span>Battery {scan.battery.healthPct}%</span>}
                {scan.memory?.usedPct != null && <span>RAM {scan.memory.usedPct}%</span>}
                {scan.disks?.[0] && <span>{scan.disks[0].freePct}% free</span>}
                <span>{scan.events?.kernelPower41_14d ?? 0} sudden shutdowns</span>
              </div>
              <label htmlFor="complaint">What's the problem? (optional, helps Stetho focus)</label>
              <textarea
                id="complaint"
                value={complaint}
                onChange={(e) => setComplaint(e.target.value)}
                placeholder="e.g. It shuts down during video calls"
              />
              <div className="actions">
                <button className="btn primary" onClick={diagnose}>
                  Diagnose my laptop
                </button>
                <button className="btn ghost" onClick={() => reset()}>
                  Cancel
                </button>
              </div>
            </div>
          </main>
        )}

        {(hasScreen || busy) && scan && (
          <main className="stage">
            {!hasScreen && (
              <div className="listening">
                <svg className="pulse big" viewBox="0 0 200 24" preserveAspectRatio="none" aria-hidden>
                  <path d="M0 12 H70 L78 3 L86 21 L94 7 L100 12 H200" />
                </svg>
                Listening to your laptop…
              </div>
            )}
            {hasScreen && (
              <div className={`render ${busy ? "is-busy" : ""}`}>
                <Renderer
                  response={live}
                  library={stethoLibrary}
                  isStreaming={streaming}
                  onAction={onAction}
                  toolProvider={toolProvider}
                />
              </div>
            )}
            {error && <div className="callout t-danger">{error}</div>}
          </main>
        )}

        {(hasScreen || busy) && (
          <footer className="meter">
            <span className={`live-dot ${busy ? "on" : ""}`} />
            {busy ? (
              <span>{streaming ? "Building the screen…" : "Updating only what changed…"}</span>
            ) : last ? (
              <span>
                Last update <b>{formatBytes(last.bytes)}</b> of OpenUI Lang in {last.ms} ms · full screen {formatBytes(last.full)}
                {last.json ? <> · same screen as JSON {formatBytes(last.json)}</> : null}
              </span>
            ) : null}
            {writer && <span className="writer">{writer === "deterministic" ? "offline writer" : writer}</span>}
            {updates.length > 1 && (
              <span className="history">
                {updates.slice(-5).map((u, i) => (
                  <span key={i} title={`${u.label}: ${u.bytes} B`}>
                    {u.label} {formatBytes(u.bytes)}
                  </span>
                ))}
              </span>
            )}
          </footer>
        )}

        {showRescan && (
          <div className="modal" onClick={() => setShowRescan(false)}>
            <div className="card modal-card" onClick={(e) => e.stopPropagation()}>
              <h2>Scan again to measure the fix</h2>
              <p>Run the same command in PowerShell. Stetho will open, compare the new readings with the first scan and show the difference.</p>
              <div className="command">
                <code>{command}</code>
                <button onClick={() => void navigator.clipboard?.writeText(command)}>Copy</button>
              </div>
              <button className="btn secondary" onClick={() => setShowRescan(false)}>
                Got it
              </button>
            </div>
          </div>
        )}
      </div>
    </HostContext.Provider>
  );
}
