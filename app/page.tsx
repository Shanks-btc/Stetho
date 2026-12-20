"use client";

import { HostContext, stethoLibrary, type StethoHost } from "@/components/stetho-library";
import { ScannerRing, Trace, toneFor } from "@/components/visuals";
import { ShareFix } from "@/components/share-card";
import { compare } from "@/lib/analyze";
import { Compare, Faq, Features, FinalCta, HowItWorks, MobileMenu, Numbers, Privacy, Problem, RevealOnScroll, Screens, SiteFooter, TrustStrip } from "@/components/landing";
import type { Mode, StethoEvent } from "@/lib/events";
import { initialScreen, patchFor } from "@/lib/fallback";
import { fixesFor, type CauseIdLike } from "@/lib/fixes";
import { fetchLive, fetchLiveScan, simulate, verifyStep, vitalsFromScan, type LiveVitals } from "@/lib/live";
import { SAMPLES, type Sample } from "@/lib/samples";
import { decodeScan, normalizeScan, type Scan } from "@/lib/scan";
import { completePrefix, formatBytes } from "@/lib/stream";
import { SYMPTOM_IDS, SYMPTOMS, symptomFromText, triageAnswer, triageFix, triageHandoff, triageScan, triageScreen, type TriageId, type TriageState } from "@/lib/triage";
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
}

interface Update {
  label: string;
  bytes: number;
  source: "instant" | "ai" | "live";
  ms: number;
  /** size of the whole screen as JSON after this update (what a JSON UI would re-send) */
  json: number;
}

const STORE_KEY = "stetho.session.v2";
const parser = createParser(stethoLibrary.toJSONSchema(), stethoLibrary.root);
const enc = new TextEncoder();
const size = (s: string) => enc.encode(s).length;

function jsonSize(program: string) {
  try {
    const r = parser.parse(program);
    return r.root ? JSON.stringify(r.root).length : 0;
  } catch {
    return 0;
  }
}
/** A merged program is safe to show if it still has a root and no unknown components. */
function safe(program: string) {
  try {
    const r = parser.parse(program);
    const errs = r.meta?.errors ?? [];
    return !!r.root && !errs.some((e) => e.code === "unknown-component" || e.code === "no-root");
  } catch {
    return false;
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

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 26 26" aria-hidden>
      <circle cx="13" cy="13" r="11.5" />
      <path d="M5 13.5 H9.5 L11.5 8.5 L14.5 18 L16.5 11.5 L17.8 13.5 H21" />
    </svg>
  );
}

export default function Home() {
  const [origin, setOrigin] = useState("https://stetho-delta.vercel.app");
  const [mode, setMode] = useState<Mode>("beginner");
  const [scan, setScan] = useState<Scan | null>(null);
  const [before, setBefore] = useState<Scan | undefined>();
  const [sample, setSample] = useState<Sample | null>(null);
  const [complaint, setComplaint] = useState("");
  const [program, setProgram] = useState("");
  const [phase, setPhase] = useState<Phase>("diagnosis");
  const [fixCause, setFixCause] = useState<string | undefined>();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [doneSteps, setDoneSteps] = useState<Record<string, boolean>>({});
  const [verified, setVerified] = useState<Record<string, string>>({});
  const [updates, setUpdates] = useState<Update[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [writer, setWriter] = useState("");
  const [error, setError] = useState("");
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [showRescan, setShowRescan] = useState(false);
  const [hist, setHist] = useState<LiveVitals[]>([]);
  const [askText, setAskText] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const askN = useRef(0);
  const [liveState, setLiveState] = useState<"off" | "real" | "sim" | "lost">("off");
  const [tri, setTri] = useState<TriageState | null>(null);
  const [triText, setTriText] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [monid, setMonid] = useState({ runs: 0, spend: 0 });
  const liveBase = useRef<LiveVitals | null>(null);
  const aiAbort = useRef<AbortController | null>(null);

  const st = useRef({ program, scan, before, complaint, mode, phase, fixCause, sample, tri });
  st.current = { program, scan, before, complaint, mode, phase, fixCause, sample, tri };

  const [os, setOs] = useState<"windows" | "mac">("windows");
  const command = os === "mac" ? `curl -fsSL ${origin}/scan.sh | bash` : `irm ${origin}/scan.ps1 | iex`;
  const hasScreen = !!program;

  // ── program updates ───────────────────────────────────────────────────────
  const commit = useCallback((next: string) => {
    st.current.program = next;
    setProgram(next);
  }, []);

  const log = useCallback((u: Omit<Update, "json">) => setUpdates((x) => [...x.slice(-40), { ...u, json: jsonSize(st.current.program) }]), []);

  /** Ask the model to improve the current screen. Streams a patch; each finished statement merges at once. */
  const refine = useCallback(
    async (event?: StethoEvent, modeOverride?: Mode) => {
      const s = st.current;
      if (!s.scan || !s.program) return;
      aiAbort.current?.abort();
      const ac = new AbortController();
      aiAbort.current = ac;
      setAiBusy(true);
      const t0 = performance.now();
      let text = "";
      let applied = "";
      try {
        const res = await fetch("/api/diagnose", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ac.signal,
          body: JSON.stringify({
            refine: true,
            scan: s.scan,
            before: s.before,
            complaint: s.complaint,
            mode: modeOverride ?? s.mode,
            program: s.program,
            event,
            phase: s.phase,
            fixCause: s.fixCause,
          }),
        });
        setWriter(res.headers.get("X-Stetho-Writer") ?? "");
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          text += dec.decode(value, { stream: true });
          const ready = completePrefix(text);
          if (ready.length > applied.length) {
            const fresh = ready.slice(applied.length);
            applied = ready;
            const next = mergeStatements(st.current.program, fresh);
            if (safe(next)) commit(next);
          }
        }
        const rest = text.slice(applied.length);
        if (rest.trim()) {
          const next = mergeStatements(st.current.program, rest);
          if (safe(next)) commit(next);
        }
        if (text.trim()) log({ label: event?.type === "ask" ? "AI answer" : "AI rewrite", bytes: size(text), source: "ai", ms: Math.round(performance.now() - t0) });
      } catch {
        /* aborted or offline: the instant screen stays */
      } finally {
        if (aiAbort.current === ac) setAiBusy(false);
        if (event?.type === "ask") setAskBusy(false);
      }
    },
    [commit, log],
  );

  /** Instant: the on-device writer produces the screen or patch now; the AI improves it after. */
  const applyLocal = useCallback(
    (label: string, text: string, isFull: boolean) => {
      const t0 = performance.now();
      const next = isFull ? text : mergeStatements(st.current.program, text);
      commit(next);
      log({ label, bytes: size(text), source: "instant", ms: Math.max(1, Math.round(performance.now() - t0)) });
    },
    [commit, log],
  );

  const ctx = () => {
    const s = st.current;
    return { scan: s.scan!, before: s.before, complaint: s.complaint, mode: s.mode, phase: s.phase, fixCause: s.fixCause };
  };

  const startDiagnosis = useCallback(
    (sc: Scan, comp: string) => {
      aiAbort.current?.abort();
      st.current = { ...st.current, scan: sc, complaint: comp, phase: "diagnosis", program: "" };
      setPhase("diagnosis");
      setAnswers({});
      setDoneSteps({});
      setVerified({});
      setUpdates([]);
      setBusy(true);
      // a short "listening" beat, then the screen appears
      setTimeout(() => {
        applyLocal("first screen", initialScreen(sc, comp, st.current.mode), true);
        setBusy(false);
        void refine();
      }, 650);
    },
    [applyLocal, refine],
  );

  const runEvent = useCallback(
    (event: StethoEvent, label: string) => {
      if (!st.current.scan) return;
      aiAbort.current?.abort();
      if (event.type === "startFix") {
        st.current = { ...st.current, phase: "fix", fixCause: event.cause };
        setPhase("fix");
        setFixCause(event.cause);
        setDoneSteps({});
        setVerified({});
        liveBase.current = hist[hist.length - 1] ?? (st.current.scan ? vitalsFromScan(st.current.scan) : null);
      }
      if (event.type === "escalate") {
        st.current = { ...st.current, phase: "handoff" };
        setPhase("handoff");
      }
      if (event.type === "rescan") {
        st.current = { ...st.current, phase: "done" };
        setPhase("done");
      }
      const t = st.current.tri;
      let patch: string;
      if (t) {
        if (event.type === "answer") {
          const qid = event.id.replace(/^t-/, "");
          const next = { ...t, answers: { ...t.answers, [qid]: event.answer } };
          const sc = { ...st.current.scan!, triage: { symptom: next.symptom, answers: next.answers } };
          st.current = { ...st.current, tri: next, scan: sc };
          setTri(next);
          setScan(sc);
          patch = triageAnswer(next, st.current.mode);
        } else if (event.type === "startFix") patch = triageFix(t, event.cause, st.current.mode);
        else if (event.type === "escalate") patch = triageHandoff(t);
        else if (event.type === "mode") patch = st.current.phase === "fix" ? triageFix(t, st.current.fixCause ?? "", event.mode) : st.current.phase === "handoff" ? triageHandoff(t) : triageScreen(t, event.mode);
        else patch = patchFor(event, { ...ctx(), phase: st.current.phase });
      } else patch = patchFor(event, { ...ctx(), phase: st.current.phase });
      if (patch.trim()) applyLocal(label, patch, false);
      if (event.type !== "stepsDone") void refine(event);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyLocal, refine, hist],
  );

  /** Ask Stetho: an instant placeholder section, then the AI composes the real answer as a patch. */
  const ask = useCallback(
    (question: string) => {
      const q = question.trim().slice(0, 200);
      if (!q || !st.current.program || askBusy) return;
      const id = `ask${++askN.current}`;
      const prog = st.current.program;
      const current = prog.match(/^asks\s*=\s*Answers\(\[(.*)\]\)/m)?.[1];
      const ids = current ? current.split(",").map((x) => x.trim()).filter(Boolean) : [];
      let patch = `asks = Answers([${[...ids, id].join(", ")}])\n${id} = Answer(${JSON.stringify(q)}, "info", "Reading your scan to build this answer…", [])\n`;
      const rootLine = prog.split("\n").find((l) => /^root\s*=/.test(l));
      if (rootLine && !/\basks\b/.test(rootLine)) {
        const withAsks = /\bactions\b/.test(rootLine) ? rootLine.replace(/\bactions\b/, "asks, actions") : rootLine.replace(/\]\)\s*$/, ", asks])");
        patch = `${withAsks}\n${patch}`;
      }
      setAskBusy(true);
      setAskText("");
      applyLocal(`ask`, patch, false);
      void refine({ type: "ask", id, question: q });
    },
    [applyLocal, refine, askBusy],
  );

  const doRescan = useCallback(
    (fresh: Scan, prev: Scan) => {
      setBefore(prev);
      setScan(fresh);
      st.current = { ...st.current, before: prev, scan: fresh };
      runEvent({ type: "rescan" }, "re-scan");
    },
    [runEvent],
  );

  // persist session
  useEffect(() => {
    if (!scan || !program || sample || scan.triage) return;
    saveSession({ scan, before, complaint, mode, program, phase, fixCause });
  }, [scan, before, complaint, mode, program, phase, fixCause, sample]);

  // ── arriving from the scanner (#scan=...) ────────────────────────────────
  useEffect(() => {
    setOrigin(window.location.origin);
    if (/Mac OS X|Macintosh/.test(navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent)) setOs("mac");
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
      if (prev && prev.program && prev.phase === "fix" && prev.scan?.ts !== fresh.ts) {
        setMode(prev.mode);
        setComplaint(prev.complaint);
        setProgram(prev.program);
        setFixCause(prev.fixCause);
        setPhase("fix");
        st.current = { ...st.current, program: prev.program, complaint: prev.complaint, mode: prev.mode, phase: "fix", fixCause: prev.fixCause, scan: prev.scan };
        setScan(prev.scan);
        setTimeout(() => doRescan(fresh, prev.scan), 50);
        return;
      }
      setSample(null);
      setTri(null);
      setScan(fresh);
      setProgram("");
      setHist([vitalsFromScan(fresh)]);
    } catch {
      setError("That scan couldn't be read. Run the scanner again.");
    }
  }

  // ── Live Mode: real link or simulated feed ───────────────────────────────
  useEffect(() => {
    if (!scan) return;
    let stop = false;
    const link = scan.live;
    if (link && !sample) {
      setLiveState("real");
      let fails = 0;
      const tick = async () => {
        if (stop) return;
        try {
          const v = await fetchLive(link);
          fails = 0;
          setLiveState("real");
          setHist((h) => [...h.slice(-59), v]);
        } catch {
          fails++;
          if (fails >= 3) setLiveState("lost");
        }
        if (!stop) setTimeout(tick, 2000);
      };
      void tick();
      return () => {
        stop = true;
      };
    }
    if (sample) {
      setLiveState("sim");
      const iv = setInterval(() => {
        const s = st.current;
        const steps = s.fixCause ? fixesFor(s.fixCause as CauseIdLike, s.scan?.device?.platform).length || 5 : 5;
        const progress = s.phase === "done" ? 1 : s.phase === "fix" ? doneRef.current / steps : 0;
        setHist((h) => [...h.slice(-59), simulate(sample.before, sample.after, progress, performance.now())]);
      }, 1200);
      return () => clearInterval(iv);
    }
    setLiveState("off");
  }, [scan?.ts, sample]); // eslint-disable-line react-hooks/exhaustive-deps

  const doneRef = useRef(0);
  doneRef.current = Object.keys({ ...Object.fromEntries(Object.entries(doneSteps).filter(([, v]) => v)), ...verified }).length;

  // verify steps from live readings
  useEffect(() => {
    if (phase !== "fix" || !fixCause || !liveBase.current || hist.length < 2) return;
    const now = hist[hist.length - 1];
    const ids = fixesFor(fixCause as CauseIdLike, scan?.device?.platform).map((s) => s.id);
    for (const id of ids) {
      if (verified[id] || doneSteps[id]) continue;
      const why = verifyStep(id, liveBase.current, now);
      if (why) {
        setVerified((v) => ({ ...v, [id]: why }));
        const note = `liveNote = Callout(${JSON.stringify(`Live reading confirmed a step: ${why}.`)}, "success")\n`;
        const rootLine = st.current.program.split("\n").find((l) => /^root\s*=/.test(l)) ?? "";
        if (/\bliveNote\b/.test(rootLine)) applyLiveNote(note);
        break;
      }
    }
  }, [hist]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyLiveNote(note: string) {
    commit(mergeStatements(st.current.program, note));
    log({ label: "live note", bytes: size(note), source: "live", ms: 1 });
  }

  // ── actions from the screen ──────────────────────────────────────────────
  const onAction = useCallback(
    (e: ActionEvent) => {
      const type = e.type as string;
      const params = (e.params ?? {}) as Record<string, unknown>;
      if (type === "StartFix") runEvent({ type: "startFix", cause: String(params.cause ?? "") }, "start fix");
      else if (type === "Escalate") runEvent({ type: "escalate" }, "technician");
      else if (type === "Rescan") void rescan();
      else if (type === "open_url") {
        const url = String(params.url ?? "");
        if (/^https?:\/\//.test(url)) window.open(url, "_blank", "noopener");
      } else if (type === "continue_conversation") {
        const msg = e.humanFriendlyMessage ?? "";
        if (/something else|start over|new diagnosis/i.test(msg)) reset();
        else runEvent({ type: "say", text: msg }, "tap");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runEvent],
  );

  async function rescan() {
    const s = st.current;
    if (!s.scan) return;
    if (s.tri) return setShowRescan(true);
    if (s.sample) return doRescan(s.sample.after, s.sample.before);
    if (s.scan.live) {
      try {
        setBusy(true);
        const fresh = normalizeScan(await fetchLiveScan(s.scan.live));
        fresh.live = s.scan.live;
        setBusy(false);
        return doRescan(fresh, s.scan);
      } catch {
        setBusy(false);
      }
    }
    setShowRescan(true);
  }

  const host: StethoHost = useMemo(
    () => ({
      busy,
      mode,
      answers,
      verified,
      answer: (id, question, option) => {
        setAnswers((a) => ({ ...a, [id]: option }));
        runEvent({ type: "answer", id, question, answer: option }, `answer`);
      },
      doneSteps,
      toggleStep: (id) => setDoneSteps((d) => ({ ...d, [id]: !d[id] })),
      allStepsDone: (ids) => runEvent({ type: "stepsDone", steps: ids }, "all steps done"),
    }),
    [busy, mode, answers, doneSteps, verified, runEvent],
  );

  const toolProvider = useMemo(() => {
    const call = (path: string) => async (args: Record<string, unknown>) => {
      const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(args) });
      const data = (await res.json()) as { live?: boolean; cost?: number };
      if (data.live) setMonid((m) => ({ runs: m.runs + 1, spend: m.spend + (data.cost ?? 0) }));
      return data;
    };
    return { findParts: call("/api/parts"), fieldReports: call("/api/reports") };
  }, []);

  function startSample(s: Sample) {
    reset(false);
    setTri(null);
    st.current.tri = null;
    setSample(s);
    setScan(s.before);
    setComplaint(s.complaint);
    setHist([vitalsFromScan(s.before)]);
    st.current = { ...st.current, sample: s, before: undefined };
    startDiagnosis(s.before, s.complaint);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startTriage(symptom: TriageId, text?: string) {
    reset(false);
    setSample(null);
    const t: TriageState = { symptom, complaint: (text?.trim() || SYMPTOMS[symptom].complaint).slice(0, 200), answers: {}, platform: os === "mac" && /Macintosh/.test(navigator.userAgent) ? "mac" : /Windows/.test(navigator.userAgent) ? "windows" : undefined };
    const sc = triageScan(t);
    setTri(t);
    setScan(sc);
    setComplaint(t.complaint);
    setHist([]);
    st.current = { ...st.current, tri: t, sample: null, before: undefined, scan: sc, complaint: t.complaint, phase: "diagnosis", program: "" };
    setPhase("diagnosis");
    setBusy(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => {
      applyLocal("first screen", triageScreen(t, st.current.mode), true);
      setBusy(false);
      void refine();
    }, 500);
  }

  async function sendToLaptop() {
    const text = `Stetho: run this on the laptop so it can read what's wrong (read-only, no admin):\n\n${command}\n\nThen open ${origin}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Run Stetho on my laptop", text });
        return;
      }
    } catch {
      /* cancelled */
    }
    try {
      await navigator.clipboard?.writeText(text);
      setShareNote("Copied. Paste it into a message or email to yourself.");
    } catch {
      setShareNote("Copy the command above and send it to yourself.");
    }
  }

  function reset(clearScan = true) {
    aiAbort.current?.abort();
    setProgram("");
    st.current.program = "";
    setPhase("diagnosis");
    setFixCause(undefined);
    setAnswers({});
    setDoneSteps({});
    setVerified({});
    setUpdates([]);
    setBefore(undefined);
    setAskBusy(false);
    askN.current = 0;
    liveBase.current = null;
    setShareNote("");
    if (clearScan) {
      setScan(null);
      setTri(null);
      setSample(null);
      setComplaint("");
      setHist([]);
      saveSession(null);
    }
  }

  function switchMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    st.current = { ...st.current, mode: next };
    if (st.current.program) runEvent({ type: "mode", mode: next }, `${next} mode`);
  }

  const device = scan ? [scan.device?.manufacturer, scan.device?.model].filter(Boolean).join(" ") || "Your laptop" : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shareRows = useMemo(() => (before && scan && phase === "done" ? compare(before, scan) : []), [before, scan, phase]);
  const lastAi = [...updates].reverse().find((u) => u.source === "ai");
  const lastSmall = [...updates].reverse().find((u) => u.label !== "first screen");
  const latest = hist[hist.length - 1];
  const first = hist[0];

  return (
    <HostContext.Provider value={host}>
      {/* ───────────── landing ───────────── */}
      {!scan && (
        <>
          <section className="hero">
            <nav className="nav dark">
              <div className="nav-in hero-nav">
                <button className="brand" onClick={() => reset()}>
                  <BrandMark /> Stetho
                </button>
                <div className="nav-links">
                  <a href="#problem">Problem</a>
                  <a href="#how">How it works</a>
                  <a href="#features">Features</a>
                  <a href="#cases">Try a machine</a>
                  <a href="#faq">FAQ</a>
                  <a href="https://github.com/Shanks-btc/Stetho" target="_blank" rel="noreferrer">
                    GitHub
                  </a>
                </div>
                <a className="btn light nav-cta" href="#quick">
                  Try it
                </a>
                <MobileMenu
                  links={[
                    { href: "#problem", label: "Problem" },
                    { href: "#how", label: "How it works" },
                    { href: "#features", label: "Features" },
                    { href: "#screens", label: "Screens" },
                    { href: "#cases", label: "Try a machine" },
                    { href: "#faq", label: "FAQ" },
                    { href: "https://github.com/Shanks-btc/Stetho", label: "GitHub", ext: true },
                  ]}
                />
              </div>
            </nav>
            <ScannerRing reading="LISTENING · 96°C · 6 SHUTDOWNS" />
            <div className="hero-grid">
              <h1>
                Every symptom
                <br />
                has a reading.
                <br />
                <span>Stetho finds it.</span>
              </h1>
              <div className="hero-side">
                <p>
                  Tell Stetho the symptom and get a repair screen in seconds, not a wall of text. Then let the scanner read your laptop's real
                  sensors and logs to prove the cause and the fix.
                </p>
                <div className="quick" id="quick">
                  <label className="mono-label" htmlFor="quick-in">
                    What's wrong with your laptop?
                  </label>
                  <form
                    className="quick-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (triText.trim()) startTriage(symptomFromText(triText), triText);
                    }}
                  >
                    <input id="quick-in" value={triText} onChange={(e) => setTriText(e.target.value)} placeholder="e.g. it shuts down during video calls" maxLength={200} />
                    <button className="btn light" disabled={!triText.trim()}>
                      Check <span aria-hidden>→</span>
                    </button>
                  </form>
                  <div className="quick-chips">
                    {SYMPTOM_IDS.map((id) => (
                      <button key={id} onClick={() => startTriage(id)}>
                        {SYMPTOMS[id].chip}
                      </button>
                    ))}
                  </div>
                  <span className="quick-note">Works on any phone or computer · no install</span>
                </div>
                <div className="or-line mono-label">Or get proof from the laptop itself</div>
                <div className="os-toggle" role="group" aria-label="Your laptop">
                  <button className={os === "windows" ? "on" : ""} onClick={() => setOs("windows")}>
                    Windows · PowerShell
                  </button>
                  <button className={os === "mac" ? "on" : ""} onClick={() => setOs("mac")}>
                    macOS · Terminal
                  </button>
                </div>
                <div className="hero-cmd">
                  <code>{command}</code>
                  <button className="mini-btn" onClick={() => void navigator.clipboard?.writeText(command)}>
                    Copy
                  </button>
                </div>
                <div className="hero-actions">
                  <a className="btn light" href="#cases">
                    Try a sample machine <span aria-hidden>↓</span>
                  </a>
                  <a className="btn glass" href={os === "mac" ? "/scan.sh" : "/scan.ps1"} target="_blank">
                    Read the scanner
                  </a>
                </div>
                {pasteMode && (
                  <div className="paste">
                    <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Paste the scan the scanner copied…" />
                    <button className="btn light" onClick={() => void receiveScan(pasteText)}>
                      Load
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="hero-strip">
              <span className="mono-label">Windows & macOS · read-only · no admin, no sudo</span>
              <span className="mono-label">Thermal · Battery · Memory · Storage · Event log · Live</span>
              <span className="mono-label">Built with OpenUI</span>
            </div>
          </section>

          <TrustStrip />
          <Problem />
          <HowItWorks />
          <Features />
          <Screens />

          <section className="section wrap" id="cases">
            <div className="section-head reveal">
              <div>
                <div className="eyebrow">05 — TRY IT NOW</div>
                <h2 className="display">
                  Four laptops,
                  <br />
                  <span className="display-2">four diagnoses.</span>
                </h2>
              </div>
              <p>No Windows laptop handy? These sample machines have real-shaped scans, a simulated live feed, and a follow-up scan to show the fix.</p>
            </div>
            <div className="cases">
              {SAMPLES.map((s, i) => (
                <button key={s.id} className="case reveal" style={{ ["--d" as string]: `${i * 70}ms` } as React.CSSProperties} onClick={() => startSample(s)}>
                  <span className="case-idx">{String(i + 1).padStart(2, "0")}</span>
                  <span className="case-name">
                    {s.label}
                    <span className="case-sub">“{s.complaint}”</span>
                  </span>
                  <span className="case-meta">{s.blurb}</span>
                  <span className="case-arrow">→</span>
                </button>
              ))}
            </div>
          </section>

          <Compare />
          <Numbers />
          <Privacy />
          <Faq />
          <FinalCta command={command} onCopy={() => void navigator.clipboard?.writeText(command)} />
          <SiteFooter mark={<BrandMark />} />
          <RevealOnScroll />
        </>
      )}

      {/* ───────────── app chrome ───────────── */}
      {scan && (
        <nav className="nav">
          <div className="wrap nav-in">
            <button className="brand" onClick={() => reset()}>
              <BrandMark /> Stetho
            </button>
            <div className="nav-links">
              <a href="#" onClick={(e) => (e.preventDefault(), reset())}>
                New diagnosis
              </a>
            </div>
            <div className="seg" role="group" aria-label="Explanation level">
              <button className={mode === "beginner" ? "on" : ""} onClick={() => switchMode("beginner")}>
                Beginner
              </button>
              <button className={mode === "expert" ? "on" : ""} onClick={() => switchMode("expert")}>
                Expert
              </button>
            </div>
          </div>
        </nav>
      )}

      {/* ───────────── scan received ───────────── */}
      {scan && !hasScreen && !busy && (
        <main className="wrap ready">
          <div className="ready-card">
            <div className="eyebrow">
              <span className="status-dot" /> SCAN RECEIVED
            </div>
            <h2 className="display" style={{ fontSize: "clamp(32px,4vw,48px)" }}>
              {device}
              <br />
              <span className="display-2">is ready to read.</span>
            </h2>
            <div className="ready-facts">
              {scan.thermal?.maxC != null && <span className="fact">{scan.thermal.maxC}°C</span>}
              {scan.battery?.healthPct != null && <span className="fact">Battery {scan.battery.healthPct}%</span>}
              {scan.memory?.usedPct != null && <span className="fact">RAM {scan.memory.usedPct}%</span>}
              {scan.disks?.[0] && <span className="fact">{scan.disks[0].freePct}% free</span>}
              <span className="fact">{scan.events?.kernelPower41_14d ?? 0} sudden shutdowns</span>
              {scan.live && <span className="fact live">◉ Live link open</span>}
            </div>
            <label htmlFor="complaint">What's wrong? (optional, helps Stetho focus)</label>
            <textarea id="complaint" value={complaint} onChange={(e) => setComplaint(e.target.value)} placeholder="e.g. It shuts down during video calls" />
            <div className="actions" style={{ marginTop: 18 }}>
              <button className="btn primary" onClick={() => startDiagnosis(scan, complaint)}>
                Read my laptop <span aria-hidden>→</span>
              </button>
              <button className="btn ghost" onClick={() => reset()}>
                Cancel
              </button>
            </div>
          </div>
        </main>
      )}

      {/* ───────────── stage ───────────── */}
      {scan && (hasScreen || busy) && (
        <main className="wrap">
          <div className="stage-bar">
            <div className="crumbs">
              Stetho / <b>{device}</b> / {phase === "fix" ? "treatment" : phase === "done" ? "follow-up" : phase === "handoff" ? "referral" : "diagnosis"}
            </div>
          </div>
          <div className="stage">
            <div className="stage-main">
              {!hasScreen ? (
                <div className="listening">
                  <div>
                    <div className="mini-scanner" style={{ position: "relative" }}>
                      <div style={{ position: "absolute", inset: 0, background: "var(--navy)", borderRadius: "50%" }} />
                      <div style={{ position: "absolute", inset: 0 }}>
                        <ScannerRing mini />
                      </div>
                    </div>
                    <div className="mono-label c-cyan">Listening to {device}…</div>
                  </div>
                </div>
              ) : (
                <div className={`render ${aiBusy ? "is-busy" : ""}`}>
                  <Renderer response={program} library={stethoLibrary} isStreaming={false} onAction={onAction} toolProvider={toolProvider} />
                </div>
              )}
              {hasScreen && phase === "done" && before && scan && !tri && <ShareFix device={device} rows={shareRows} url={origin} />}
              {hasScreen && (
                <div className="ask">
                  <span className="mono-label c-cyan">Ask Stetho · the AI builds the answer into the screen</span>
                  <form
                    className="ask-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      ask(askText);
                    }}
                  >
                    <input value={askText} onChange={(e) => setAskText(e.target.value)} placeholder="e.g. Is it safe to leave it charging overnight?" maxLength={200} />
                    <button className="btn primary" disabled={askBusy || !askText.trim()}>
                      {askBusy ? "Building…" : "Ask"}
                    </button>
                  </form>
                  <div className="ask-chips">
                    {(phase === "fix"
                      ? ["What if I skip the last step?", "How much would a repair shop charge?", "Can I keep using it today?"]
                      : phase === "done"
                        ? ["How do I stop this coming back?", "Should I still replace anything?"]
                        : ["Is it safe to keep using it?", "Can I leave it charging overnight?", "Is it worth repairing or should I replace it?"]
                    ).map((c) => (
                      <button key={c} disabled={askBusy} onClick={() => ask(c)}>
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {error && <div className="callout t-danger err">{error}</div>}
            </div>

            <aside className="monitor">
              {tri ? (
                <div className="monitor-card noscan">
                  <div className="monitor-head">
                    <span className="mono-label c-light">Vitals monitor</span>
                    <span className="live-pill">
                      <i /> NO SCAN YET
                    </span>
                  </div>
                  <div className="noscan-body">
                    <div className="noscan-dash">— °C</div>
                    <p>This is a quick check from your description. Run the 30-second scan on the laptop to see real temperatures, battery wear and crash logs here, live.</p>
                    <button className="btn light" onClick={() => setShowRescan(true)}>
                      Scan my laptop for proof
                    </button>
                  </div>
                </div>
              ) : (
              <div className="monitor-card">
                <div className="monitor-head">
                  <span className="mono-label c-light">Vitals monitor</span>
                  <span className={`live-pill ${liveState === "real" || liveState === "sim" ? "on" : ""}`}>
                    <i /> {liveState === "real" ? "LIVE" : liveState === "sim" ? "LIVE · SIMULATED" : liveState === "lost" ? "LINK LOST" : "SNAPSHOT"}
                  </span>
                </div>
                {hist.some((h) => h.tempC != null) ? (
                  <Trace label="CPU temperature" unit="°C" values={hist.map((h) => h.tempC)} tone={toneFor("temp", latest?.tempC)} min={30} max={100} />
                ) : (
                  <Trace label={latest?.charging ? "Battery · charging" : "Battery charge"} unit="%" values={hist.map((h) => h.batteryPct)} tone={(latest?.batteryPct ?? 100) < 20 ? "red" : "cyan"} />
                )}
                <Trace label="CPU load" unit="%" values={hist.map((h) => h.cpuPct)} tone={toneFor("cpu", latest?.cpuPct)} />
                <Trace label="Memory in use" unit="%" values={hist.map((h) => h.memPct)} tone={toneFor("mem", latest?.memPct)} />
                <div className="monitor-note">
                  {liveState === "real" && (
                    <>
                      Streaming from your laptop. Steps tick themselves when the readings confirm them.
                    </>
                  )}
                  {liveState === "sim" && (
                    <>
                      Sample machine: the feed responds to the steps you tick.{" "}
                      {first?.tempC != null && latest?.tempC != null && first.tempC - latest.tempC >= 3 ? <b>Down {Math.round(first.tempC - latest.tempC)}°C so far.</b> : null}
                    </>
                  )}
                  {(liveState === "off" || liveState === "lost") && <>Run the scanner and keep its window open to stream live readings.</>}
                </div>
              </div>
              )}

              <div className="meter-card">
                <span className="mono-label">OpenUI Lang on the wire</span>
                <div className="meter-big">
                  {lastSmall ? formatBytes(lastSmall.bytes) : updates[0] ? formatBytes(updates[0].bytes) : "—"}
                  <small>last update</small>
                </div>
                <div className="meter-row">
                  full screen <b>{program ? formatBytes(size(program)) : "—"}</b>
                </div>
                <div className="meter-row">
                  same screen as JSON <b>{program ? formatBytes(jsonSize(program)) : "—"}</b>
                </div>
                {updates.slice(-3).map((u, i) => (
                  <div className="meter-row" key={i}>
                    {u.source === "ai" ? "◆ " : u.source === "live" ? "◉ " : "· "}
                    {u.label} <b>{formatBytes(u.bytes)}</b>
                  </div>
                ))}
                {updates.length > 1 && (
                  <div className="meter-total">
                    This session: <b>{formatBytes(updates.reduce((a, u) => a + u.bytes, 0))}</b> of OpenUI Lang for {updates.length} updates. Re-sending the
                    screen as JSON each time: {formatBytes(updates.reduce((a, u) => a + u.json, 0))} (
                    <b>{(updates.reduce((a, u) => a + u.json, 0) / Math.max(1, updates.reduce((a, u) => a + u.bytes, 0))).toFixed(1)}× smaller</b>).
                  </div>
                )}
                <div className="monid-line">
                  <span className="tag t-cyan">Monid</span>
                  {monid.runs ? (
                    <>
                      Agent ran <b>{monid.runs}</b> live {monid.runs === 1 ? "call" : "calls"}
                      {monid.spend ? (
                        <>
                          {" "}
                          · <b>${monid.spend < 0.01 ? monid.spend.toFixed(5).replace(/0+$/, "") : monid.spend.toFixed(3)}</b> spent
                        </>
                      ) : null}
                    </>
                  ) : (
                    <>Agent finds owner reports and parts on its own</>
                  )}
                </div>
                <div className="writer-line">
                  <span className={`ai-dot ${aiBusy ? "on" : ""}`} />
                  {writer === "none"
                    ? "AI offline · instant screens only"
                    : aiBusy
                      ? "AI is rewriting the screen…"
                      : lastAi
                        ? `${lastAi.label} in ${(lastAi.ms / 1000).toFixed(1)}s`
                        : "Instant screen"}
                  {writer && writer !== "deterministic" && writer !== "none" ? ` · ${writer.split(":").pop()}` : ""}
                </div>
              </div>
            </aside>
          </div>
        </main>
      )}

      {showRescan && (
        <div className="modal" onClick={() => setShowRescan(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <span className="mono-label c-cyan">{tri ? "Get the proof" : "Follow-up scan"}</span>
            <h2>{tri ? "Let your laptop confirm it" : "Scan again to measure the fix"}</h2>
            {tri ? (
              <>
                <p>
                  On the laptop, open {os === "mac" ? "Terminal" : "PowerShell"} and paste this line. It's read-only and needs no admin. Stetho opens with real
                  readings in place of the odds.
                </p>
                <div className="os-toggle light" role="group" aria-label="Your laptop">
                  <button className={os === "windows" ? "on" : ""} onClick={() => setOs("windows")}>
                    Windows
                  </button>
                  <button className={os === "mac" ? "on" : ""} onClick={() => setOs("mac")}>
                    macOS
                  </button>
                </div>
              </>
            ) : (
              <p>Run the same command again in {os === "mac" ? "Terminal" : "PowerShell"}. Stetho compares the new readings with the first scan and shows the difference.</p>
            )}
            <div className="cmd-box">
              <code>{command}</code>
              <button className="mini-btn" onClick={() => void navigator.clipboard?.writeText(command)}>
                Copy
              </button>
            </div>
            {tri && shareNote && <p className="share-note">{shareNote}</p>}
            <div className="actions">
              {tri && (
                <button className="btn primary" onClick={() => void sendToLaptop()}>
                  Send to my laptop
                </button>
              )}
              <button className={`btn ${tri ? "ghost" : "primary"}`} onClick={() => setShowRescan(false)}>
                {tri ? "Close" : "Got it"}
              </button>
            </div>
          </div>
        </div>
      )}
    </HostContext.Provider>
  );
}
