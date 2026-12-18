"use client";

import type { LiveVitals } from "@/lib/live";

/** The hero: a laptop inside a glowing scanner ring. Pure SVG + CSS. */
export function ScannerRing({ reading, mini }: { reading?: string; mini?: boolean }) {
  return (
    <div className={`scanner ${mini ? "mini" : ""}`} aria-hidden>
      <svg viewBox="0 0 600 600" className="scanner-svg">
        <defs>
          <radialGradient id="glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#7ff3f8" stopOpacity="0.55" />
            <stop offset="45%" stopColor="#3cc9d6" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0b2230" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sweep" x1="0" x2="1">
            <stop offset="0%" stopColor="#8ff7fb" stopOpacity="0" />
            <stop offset="100%" stopColor="#8ff7fb" stopOpacity="0.9" />
          </linearGradient>
          <filter id="blur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>
        <circle cx="300" cy="300" r="290" fill="url(#glow)" />
        <circle cx="300" cy="300" r="250" className="ring-o1" />
        <circle cx="300" cy="300" r="214" className="ring-o2" />
        <circle cx="300" cy="300" r="214" className="ring-o2-glow" filter="url(#blur)" />
        <circle cx="300" cy="300" r="176" className="ring-o3" />
        {/* ticks */}
        <g className="ticks">
          {Array.from({ length: 72 }).map((_, i) => {
            const a = (i / 72) * Math.PI * 2;
            const r1 = 252;
            const r2 = i % 6 === 0 ? 266 : 259;
            return <line key={i} x1={300 + Math.cos(a) * r1} y1={300 + Math.sin(a) * r1} x2={300 + Math.cos(a) * r2} y2={300 + Math.sin(a) * r2} />;
          })}
        </g>
        {/* rotating sweep */}
        <g className="sweep">
          <path d="M300 300 L300 86 A214 214 0 0 1 451 149 Z" fill="url(#sweep)" opacity="0.18" />
          <line x1="300" y1="300" x2="451" y2="149" className="sweep-line" />
        </g>
        {/* laptop */}
        <g className="laptop" transform="translate(300 318)">
          <rect x="-96" y="-82" width="192" height="122" rx="9" className="lp-lid" />
          <rect x="-84" y="-71" width="168" height="100" rx="4" className="lp-screen" />
          <path d="M-70 -10 H-38 L-30 -30 L-20 12 L-10 -18 L-4 -10 H70" className="lp-pulse" />
          <path d="M-124 44 H124 L110 58 H-110 Z" className="lp-base" />
        </g>
      </svg>
      {reading ? <div className="scanner-reading">{reading}</div> : null}
    </div>
  );
}

/** One live trace (ECG style) for the monitor panel. */
export function Trace({
  label,
  unit,
  values,
  tone,
  max = 100,
  min = 0,
}: {
  label: string;
  unit: string;
  values: (number | null)[];
  tone: "cyan" | "amber" | "red";
  max?: number;
  min?: number;
}) {
  const pts = values.filter((v): v is number => v != null);
  const last = pts[pts.length - 1];
  const first = pts[0];
  const W = 240;
  const H = 44;
  const n = Math.max(2, values.length);
  const path = values
    .map((v, i) => (v == null ? null : `${(i / (n - 1)) * W},${H - ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * (H - 4) - 2}`))
    .filter(Boolean)
    .map((p, i) => `${i ? "L" : "M"}${p}`)
    .join(" ");
  const delta = last != null && first != null ? Math.round((last - first) * 10) / 10 : null;
  return (
    <div className={`trace t-${tone}`}>
      <div className="trace-head">
        <span className="mono-label c-light">{label}</span>
        <span className="trace-val">
          {last == null ? "n/a" : Math.round(last)}
          <small>{last == null ? "" : unit}</small>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="trace-svg">
        {path ? <path d={path} /> : <line x1="0" y1={H / 2} x2={W} y2={H / 2} className="flat" />}
      </svg>
      {delta != null && Math.abs(delta) >= 1 ? (
        <div className={`trace-delta ${delta < 0 ? "down" : "up"}`}>
          {delta < 0 ? "▼" : "▲"} {Math.abs(delta)}
          {unit} since start
        </div>
      ) : (
        <div className="trace-delta">steady</div>
      )}
    </div>
  );
}

export function toneFor(kind: "temp" | "cpu" | "mem", v: number | null | undefined): "cyan" | "amber" | "red" {
  if (v == null) return "cyan";
  if (kind === "temp") return v >= 90 ? "red" : v >= 80 ? "amber" : "cyan";
  return v >= 90 ? "red" : v >= 80 ? "amber" : "cyan";
}

export type History = LiveVitals[];
