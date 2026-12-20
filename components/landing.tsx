"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  ClipboardList,
  Cpu,
  EyeOff,
  FileSearch,
  Gauge,
  HelpCircle,
  Link2,
  ListOrdered,
  Lock,
  MessagesSquare,
  MousePointerClick,
  ScanLine,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";

/** Fades sections in as they scroll into view. Respects reduced motion. */
export function RevealOnScroll() {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".reveal:not(.in)"));
    if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      els.forEach((e) => e.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (en.isIntersecting) {
            en.target.classList.add("in");
            io.unobserve(en.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return null;
}

const d = (i: number) => ({ ["--d" as string]: `${i * 70}ms` }) as React.CSSProperties;

/* Static landing sections. The hero and the sample-machine list stay in page.tsx
   because they drive app state; everything here is presentational. */

export function MobileMenu({ links }: { links: { href: string; label: string; ext?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mmenu">
      <button className="mmenu-btn" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={open ? "x" : ""} />
      </button>
      {open && (
        <div className="mmenu-panel" onClick={() => setOpen(false)}>
          {links.map((l) => (
            <a key={l.href} href={l.href} target={l.ext ? "_blank" : undefined} rel={l.ext ? "noreferrer" : undefined}>
              {l.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export function TrustStrip() {
  const items = ["Built with OpenUI", "Agent powered by Monid", "Windows 10 / 11", "macOS", "Read-only scanner", "Open source · MIT"];
  return (
    <div className="trust wrap">
      {items.map((t) => (
        <span key={t}>{t}</span>
      ))}
    </div>
  );
}

export function Problem() {
  const pains = [
    {
      ic: MessagesSquare,
      k: "Guesswork",
      t: "Chat answers guess",
      p: "Ask an AI why your laptop shuts down and you get a long list of every possible cause. None of it comes from your machine.",
      stat: "0",
      unit: "readings used",
    },
    {
      ic: EyeOff,
      k: "Blind spots",
      t: "You can't describe what you can't see",
      p: "Temperatures, battery wear and crash logs are hidden inside the system. “It just turns off” is all most people can say.",
      stat: "14",
      unit: "days of logs nobody reads",
    },
    {
      ic: HelpCircle,
      k: "No proof",
      t: "You never know if the fix worked",
      p: "You try five things from a forum thread and hope. There's no before and after, so the problem comes back and you start again.",
      stat: "?",
      unit: "did it actually work",
    },
  ];
  return (
    <section className="section wrap" id="problem">
      <div className="section-head reveal">
        <div>
          <div className="eyebrow">01 — THE PROBLEM</div>
          <h2 className="display">
            Laptop help is
            <br />
            <span className="display-2">a wall of guesses.</span>
          </h2>
        </div>
        <p>
          When a laptop overheats, dies at 40% or crawls, the answers you find are written for every laptop at once. The one thing that knows what's wrong, your
          machine, never gets asked.
        </p>
      </div>
      <div className="pains">
        {pains.map((x, i) => (
          <div className="pain reveal" key={x.k} style={d(i)}>
            <div className="pain-top">
              <span className="mono-label c-red">{x.k}</span>
              <span className="pain-ic" aria-hidden>
                <x.ic size={18} strokeWidth={1.75} />
              </span>
            </div>
            <div className="pain-stat">
              {x.stat}
              <small>{x.unit}</small>
            </div>
            <h3>{x.t}</h3>
            <p>{x.p}</p>
          </div>
        ))}
      </div>
      <div className="chatwall reveal" aria-hidden>
        <div className="chatwall-q">Why does my laptop keep shutting down?</div>
        <div className="chatwall-a">
          There could be several reasons why your laptop shuts down unexpectedly. First, it may be overheating, which can happen if the vents are blocked. Second,
          your battery may be failing, or your power settings may be misconfigured. Third, outdated drivers can cause instability. Fourth, malware or a recent
          update could be responsible. Fifth, hardware issues such as faulty RAM…
        </div>
        <div className="chatwall-tag mono-label">600 words · 9 guesses · 0 readings from your laptop</div>
      </div>
    </section>
  );
}

export function HowItWorks() {
  return (
    <section className="section wrap" id="how">
      <div className="section-head reveal">
        <div>
          <div className="eyebrow">02 — THE SOLUTION</div>
          <h2 className="display">
            Scan. Read.
            <br />
            <span className="display-2">Fix and verify.</span>
          </h2>
        </div>
        <p>
          Stetho asks the machine first. A read-only scanner collects the facts, and the AI composes the right screen for each moment: a diagnosis, one question, a
          treatment plan, or proof that it worked.
        </p>
      </div>
      <div className="steps">
        <div className="step-card reveal" style={d(0)}>
          <div className="step-top">
            <div className="step-num">01</div>
            <span className="step-ic" aria-hidden>
              <ScanLine size={22} strokeWidth={1.6} />
            </span>
          </div>
          <h3>Scan the machine</h3>
          <p>
            One line in PowerShell or Terminal reads battery wear, memory, disk, startup apps and 14 days of shutdown causes (on Windows also temperature and
            throttling).
          </p>
        </div>
        <div className="step-card reveal" style={d(1)}>
          <div className="step-top">
            <div className="step-num">02</div>
            <span className="step-ic" aria-hidden>
              <Gauge size={22} strokeWidth={1.6} />
            </span>
          </div>
          <h3>Read the screen</h3>
          <p>Live gauges, ranked causes with evidence, and what the scan ruled out. One tap answers what sensors can't see.</p>
        </div>
        <div className="step-card reveal" style={d(2)}>
          <div className="step-top">
            <div className="step-num">03</div>
            <span className="step-ic" aria-hidden>
              <Activity size={22} strokeWidth={1.6} />
            </span>
          </div>
          <h3>Fix while it watches</h3>
          <p>Readings stream live while you work. Steps tick themselves when the numbers confirm them. Scan again and see the difference.</p>
        </div>
      </div>
    </section>
  );
}

const FEATURES: { i: LucideIcon; t: string; p: string }[] = [
  { i: Cpu, t: "Real readings, not guesses", p: "Temperature, battery wear and cycles, memory, disk, startup apps, throttling and every recent shutdown, read from the machine." },
  { i: ListOrdered, t: "Ranked causes with evidence", p: "Each likely cause shows the readings behind it, and the causes the scan ruled out are crossed off so you stop worrying about them." },
  { i: MousePointerClick, t: "One question, one tap", p: "When sensors can't see something, like where the laptop sits, Stetho asks once. Your tap confirms the cause and updates only what changed." },
  { i: Activity, t: "Live vitals, self-ticking steps", p: "The scanner keeps a private link open, so the monitor moves while you work and steps tick themselves when the readings prove them done." },
  { i: MessagesSquare, t: "Ask anything", p: "“Can I charge it overnight?” The AI answers inside the screen with a verdict, a checklist against your readings and any warning." },
  { i: ShoppingCart, t: "An agent that goes out and looks", p: "Through Monid, Stetho's agent finds what other owners of your exact model reported, and real parts with prices. It picks the endpoints itself, and you can see every step." },
  { i: ClipboardList, t: "Technician handoff", p: "Need a repair shop? Stetho writes a one-page note with the readings and what you already tried, so you walk in with facts." },
  { i: SlidersHorizontal, t: "Beginner or Expert", p: "Switch the language of every screen between plain words and the technical detail, without losing your place." },
];

export function Features() {
  return (
    <section className="section wrap" id="features">
      <div className="section-head reveal">
        <div>
          <div className="eyebrow">03 — FEATURES</div>
          <h2 className="display">
            Everything a repair
            <br />
            <span className="display-2">bench would check.</span>
          </h2>
        </div>
        <p>Built for people who aren't technicians, and detailed enough for people who are.</p>
      </div>
      <div className="features">
        {FEATURES.map((f, i) => (
          <div className="feature reveal" key={f.t} style={d(i % 4)}>
            <span className="feature-ic" aria-hidden>
              <f.i size={20} strokeWidth={1.75} />
            </span>
            <h3>{f.t}</h3>
            <p>{f.p}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Screens() {
  return (
    <section className="section wrap" id="screens">
      <div className="section-head reveal">
        <div>
          <div className="eyebrow">04 — THE SCREENS</div>
          <h2 className="display">
            The right screen
            <br />
            <span className="display-2">for every answer.</span>
          </h2>
        </div>
        <p>Every one of these is composed by the AI in OpenUI Lang from your scan. You tap and click; you don't scroll through a paragraph.</p>
      </div>
      <div className="bento reveal">
        <figure className="shot s-wide">
          <img src="/shots/diagnosis.jpg" alt="Stetho diagnosis screen with vitals gauges and an overheating verdict at 78% confidence" />
          <figcaption>
            <b>Diagnosis</b> Live gauges and a verdict with a confidence score.
          </figcaption>
        </figure>
        <figure className="shot s-tall dark">
          <img src="/shots/monitor.jpg" alt="Live vitals monitor showing CPU temperature falling to 68°C" />
          <figcaption>
            <b>Live monitor</b> Down 28°C while you work.
          </figcaption>
        </figure>
        <figure className="shot">
          <img src="/shots/fix.jpg" alt="Treatment plan with steps verified live" />
          <figcaption>
            <b>Treatment plan</b> Steps that verify themselves.
          </figcaption>
        </figure>
        <figure className="shot">
          <img src="/shots/answer.jpg" alt="Ask Stetho answer with a verdict, checklist and caution" />
          <figcaption>
            <b>Ask Stetho</b> Answers built into the screen.
          </figcaption>
        </figure>
        <figure className="shot">
          <img src="/shots/parts.jpg" alt="Replacement battery listings with real prices found through Monid" />
          <figcaption>
            <b>Monid agent</b> Real parts and owner reports, found live.
          </figcaption>
        </figure>
        <figure className="shot">
          <img src="/shots/compare.jpg" alt="Before and after comparison: 96°C down to 61°C" />
          <figcaption>
            <b>Proof</b> Measured before and after.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

export function Compare() {
  const rows: [string, boolean | string, boolean | string, boolean | string, boolean | string][] = [
    ["Reads your actual machine", false, false, true, true],
    ["Shows evidence for each cause", false, "Sometimes", "Sometimes", true],
    ["Says what it ruled out", false, false, "Sometimes", true],
    ["Verifies the fix with new readings", false, false, "Sometimes", true],
    ["Answers in seconds", true, false, false, true],
    ["Cost to find out", "Free", "Free", "Paid", "Free"],
  ];
  const cell = (v: boolean | string) => (v === true ? <span className="yes">✓</span> : v === false ? <span className="no">—</span> : v === "Sometimes" ? <span className="txt">Some<span className="lg">times</span></span> : <span className="txt">{v}</span>);
  return (
    <section className="section wrap" id="why">
      <div className="section-head reveal">
        <div>
          <div className="eyebrow">06 — WHY STETHO</div>
          <h2 className="display">
            Burn the chat.
            <br />
            <span className="display-2">Keep the answer.</span>
          </h2>
        </div>
        <p>A chat window can only guess. A forum thread is someone else's laptop. A repair shop starts from zero. Stetho starts from your readings.</p>
      </div>
      <div className="cmp-wrap reveal">
        <table className="cmp">
          <thead>
            <tr>
              <th />
              <th>
                <span className="lg">AI </span>chat
              </th>
              <th>Forum<span className="lg">s</span></th>
              <th>
                <span className="lg">Repair </span>shop
              </th>
              <th className="me">Stetho</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]}>
                <td>{r[0]}</td>
                <td>{cell(r[1])}</td>
                <td>{cell(r[2])}</td>
                <td>{cell(r[3])}</td>
                <td className="me">{cell(r[4])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Numbers() {
  const n = [
    { v: "0 ms", k: "to the first screen", p: "A deterministic writer shows the screen instantly, then the AI rewrites it in your words." },
    { v: "~4×", k: "smaller than JSON", p: "Taps stream only the changed statements of OpenUI Lang, a few hundred bytes each." },
    { v: "14", k: "days of shutdown history", p: "Sudden shutdowns, heat events, throttling and crashes from the system's own logs." },
    { v: "2", k: "platforms", p: "Windows in PowerShell and macOS in Terminal, tested on real hardware." },
  ];
  return (
    <section className="numbers">
      <div className="wrap numbers-in">
        {n.map((x, i) => (
          <div className="num reveal" key={x.k} style={d(i)}>
            <div className="num-v">{x.v}</div>
            <div className="mono-label c-light">{x.k}</div>
            <p>{x.p}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Privacy() {
  const items = [
    { ic: ShieldCheck, t: "Read-only", p: "The scanner only reads. It installs nothing, changes no settings and needs no admin or sudo." },
    { ic: FileSearch, t: "You can read it first", p: "The whole scanner is one short script. Open it in your browser before you run it." },
    { ic: Link2, t: "Your scan stays in the link", p: "Results travel in the page link. Only a compact summary goes to the AI, and only when you start the diagnosis." },
    { ic: Lock, t: "A private live link", p: "Live readings come from 127.0.0.1 behind a random token, and the link closes by itself after 45 minutes." },
  ];
  return (
    <section className="section wrap" id="privacy">
      <div className="privacy">
        <div>
          <div className="eyebrow">07 — SAFE BY DESIGN</div>
          <h2 className="display">
            It reads.
            <br />
            <span className="display-2">It never touches.</span>
          </h2>
          <a className="btn" href="/scan.ps1" target="_blank">
            Read the Windows scanner
          </a>{" "}
          <a className="btn ghost" href="/scan.sh" target="_blank">
            macOS scanner
          </a>
        </div>
        <ul>
          {items.map((x, i) => (
            <li key={x.t} className="reveal" style={d(i)}>
              <span className="pv-ic" aria-hidden>
                <x.ic size={18} strokeWidth={1.75} />
              </span>
              <div>
                <b>{x.t}</b>
                <p>{x.p}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const FAQ = [
  ["Is it safe to run the scanner?", "Yes. It is read-only: it reads sensors, settings and logs, and changes nothing. You can open the script in your browser and read every line before running it."],
  ["Do I need to install anything?", "No. You paste one line into PowerShell (Windows) or Terminal (macOS). There's no app, no account and no admin rights."],
  ["What data leaves my laptop?", "The scan travels in the page link to your browser. When you start a diagnosis, a compact summary of the readings is sent to the AI to write the screen. No files, names or documents are read."],
  ["Does it work on a Mac?", "Yes. The macOS scanner reads battery health and cycles, memory pressure, storage, startup items and 14 days of shutdown causes from the system log. Macs don't expose CPU temperature without admin rights, so heat is judged from shutdown causes."],
  ["What if Stetho can't find the cause?", "It says so. Every diagnosis includes a “something the scan can't see” option, and confidence is capped when the evidence is thin. If it needs a technician, Stetho writes the handoff note for you."],
  ["What is OpenUI Lang?", "A compact language for UI that the AI writes instead of prose. Each Stetho screen is a short OpenUI Lang program, and each tap streams only the lines that changed."],
  ["Is it free?", "Yes. Stetho is open source under the MIT license."],
];

export function Faq() {
  return (
    <section className="section wrap" id="faq">
      <div className="faq-grid">
        <div>
          <div className="eyebrow">08 — QUESTIONS</div>
          <h2 className="display">
            Before you
            <br />
            <span className="display-2">run it.</span>
          </h2>
        </div>
        <div className="faq reveal">
          {FAQ.map(([q, a], i) => (
            <details key={q} open={i === 0}>
              <summary>
                {q}
                <span aria-hidden>+</span>
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinalCta({ command, onCopy }: { command: string; onCopy: () => void }) {
  return (
    <section className="cta">
      <div className="cta-in reveal">
        <div className="eyebrow cta-eye">
          <span className="status-dot" /> READY WHEN YOU ARE
        </div>
        <h2>
          Let your laptop
          <br />
          <span>tell you what's wrong.</span>
        </h2>
        <div className="hero-cmd cta-cmd">
          <code>{command}</code>
          <button className="mini-btn" onClick={onCopy}>
            Copy
          </button>
        </div>
        <div className="hero-actions cta-actions">
          <a className="btn light" href="#cases">
            Try a sample machine
          </a>
          <a className="btn glass" href="https://github.com/Shanks-btc/Stetho" target="_blank" rel="noreferrer">
            View source on GitHub
          </a>
        </div>
      </div>
    </section>
  );
}

export function SiteFooter({ mark }: { mark: React.ReactNode }) {
  return (
    <footer className="site-footer">
      <div className="sf-top">
        <div className="sf-brand">
          <div className="brand sf-logo">{mark} Stetho</div>
          <p>Your laptop tells the AI what's wrong. The AI builds the repair screen.</p>
          <div className="mono-label c-light">Burn The Chat 2026 · Application track</div>
        </div>
        <div className="sf-col">
          <span className="mono-label c-light">Product</span>
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#screens">Screens</a>
          <a href="#cases">Try a machine</a>
          <a href="#faq">FAQ</a>
        </div>
        <div className="sf-col">
          <span className="mono-label c-light">Scanner</span>
          <a href="/scan.ps1" target="_blank">
            Windows · PowerShell
          </a>
          <a href="/scan.sh" target="_blank">
            macOS · Terminal
          </a>
          <a href="#privacy">Safety & privacy</a>
        </div>
        <div className="sf-col">
          <span className="mono-label c-light">Built with</span>
          <a href="https://openui.com" target="_blank" rel="noreferrer">
            OpenUI
          </a>
          <a href="https://monid.ai" target="_blank" rel="noreferrer">
            Monid
          </a>
          <a href="https://github.com/Shanks-btc/Stetho" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
      </div>
      <div className="sf-word" aria-hidden>
        Stetho
      </div>
      <div className="sf-bottom">
        <span>© 2026 Stetho · MIT license</span>
        <span>Not a substitute for a qualified technician when a repair is unsafe.</span>
      </div>
    </footer>
  );
}
