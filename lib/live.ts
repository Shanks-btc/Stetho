/**
 * Live Mode. After a scan, the Windows scanner keeps a small link open on
 * 127.0.0.1 (with a random token) and serves fresh readings every couple of
 * seconds. The page polls it, draws the traces, verifies fix steps from the
 * readings and can re-scan without a new tab. Sample machines get a simulated
 * feed that responds to the steps the user ticks.
 */
import type { Scan } from "./scan";

export interface LiveVitals {
  ts: number;
  tempC: number | null;
  cpuPct: number | null;
  memPct: number | null;
  diskFreePct: number | null;
  batteryPct: number | null;
  charging: boolean | null;
  powerPlan: string | null;
  startupCount: number | null;
  topProcs: { name: string; memMB: number }[];
}

export interface LiveLink {
  port: number;
  token: string;
}

export function liveUrl(link: LiveLink, path: "vitals" | "scan") {
  return `http://127.0.0.1:${link.port}/${path}?t=${encodeURIComponent(link.token)}`;
}

export async function fetchLive(link: LiveLink, signal?: AbortSignal): Promise<LiveVitals> {
  const res = await fetch(liveUrl(link, "vitals"), { signal, cache: "no-store" });
  if (!res.ok) throw new Error(`live ${res.status}`);
  const v = (await res.json()) as Partial<LiveVitals> & { topProcs?: unknown };
  return {
    ts: Date.now(),
    tempC: num(v.tempC),
    cpuPct: num(v.cpuPct),
    memPct: num(v.memPct),
    diskFreePct: num(v.diskFreePct),
    batteryPct: num(v.batteryPct),
    charging: typeof v.charging === "boolean" ? v.charging : null,
    powerPlan: typeof v.powerPlan === "string" ? v.powerPlan : null,
    startupCount: num(v.startupCount),
    topProcs: (Array.isArray(v.topProcs) ? v.topProcs : v.topProcs ? [v.topProcs] : []) as LiveVitals["topProcs"],
  };
}

export async function fetchLiveScan(link: LiveLink): Promise<Scan> {
  const res = await fetch(liveUrl(link, "scan"), { cache: "no-store" });
  if (!res.ok) throw new Error(`live scan ${res.status}`);
  return (await res.json()) as Scan;
}

const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && Number.isFinite(+x) ? +x : null);

export function vitalsFromScan(s: Scan): LiveVitals {
  return {
    ts: Date.now(),
    tempC: s.thermal?.maxC ?? null,
    cpuPct: s.cpu?.loadPct ?? null,
    memPct: s.memory?.usedPct ?? null,
    diskFreePct: s.disks?.[0]?.freePct ?? null,
    batteryPct: s.battery?.percent ?? null,
    charging: s.battery?.charging ?? null,
    powerPlan: s.power?.plan ?? null,
    startupCount: s.startup?.length ?? null,
    topProcs: (s.topProcs ?? []).map((p) => ({ name: p.name, memMB: p.memMB })),
  };
}

/** Simulated feed for sample machines: moves from "before" toward "after" as steps get done. */
export function simulate(before: Scan, after: Scan, progress: number, t: number): LiveVitals {
  const a = vitalsFromScan(before);
  const b = vitalsFromScan(after);
  const p = Math.max(0, Math.min(1, progress));
  const wobble = (amp: number, phase: number) => Math.sin(t / 1300 + phase) * amp + Math.sin(t / 470 + phase * 2) * amp * 0.4;
  const mix = (x: number | null, y: number | null, amp: number, phase: number, lo = 0, hi = 100) =>
    x == null ? null : Math.max(lo, Math.min(hi, Math.round((x + ((y ?? x) - x) * p + wobble(amp, phase)) * 10) / 10));
  return {
    ts: Date.now(),
    tempC: mix(a.tempC, b.tempC, 1.6, 0, 25, 105),
    cpuPct: mix(a.cpuPct, b.cpuPct, 6, 1.3),
    memPct: mix(a.memPct, b.memPct, 1.2, 2.1),
    diskFreePct: mix(a.diskFreePct, b.diskFreePct, 0, 0),
    batteryPct: a.batteryPct,
    charging: p >= 0.2 ? (b.charging ?? a.charging) : a.charging,
    powerPlan: p >= 0.5 ? b.powerPlan : a.powerPlan,
    startupCount: p >= 0.5 ? b.startupCount : a.startupCount,
    topProcs: p >= 0.4 ? b.topProcs : a.topProcs,
  };
}

/**
 * Fix steps the readings can confirm. Keys are the step ids Stetho's fix plans use.
 * Returns the reason shown next to an auto-ticked step.
 */
export function verifyStep(id: string, base: LiveVitals, now: LiveVitals): string | null {
  const drop = (x: number | null, y: number | null) => (x != null && y != null ? x - y : 0);
  const heavy = (v: LiveVitals) => v.topProcs[0]?.memMB ?? 0;
  switch (id) {
    case "apps":
    case "bg":
      if (heavy(base) && heavy(now) < heavy(base) * 0.6) return `Top app down to ${(heavy(now) / 1024).toFixed(1)} GB`;
      if (drop(base.cpuPct, now.cpuPct) >= 25) return `CPU load down to ${Math.round(now.cpuPct ?? 0)}%`;
      return null;
    case "tabs":
      return drop(base.memPct, now.memPct) >= 10 && (now.memPct ?? 100) < 85 ? `Memory down to ${Math.round(now.memPct ?? 0)}%` : null;
    case "plan":
      return now.powerPlan && base.powerPlan && now.powerPlan !== base.powerPlan && !/best performance|high performance|ultimate/i.test(now.powerPlan)
        ? `Power plan is now ${now.powerPlan}`
        : null;
    case "plug":
      return now.charging && !base.charging ? "Charger connected" : null;
    case "startup":
      return base.startupCount != null && now.startupCount != null && now.startupCount <= base.startupCount - 3 ? `${now.startupCount} startup apps left` : null;
    case "cleanup":
    case "downloads":
    case "move":
      return drop(now.diskFreePct, base.diskFreePct) >= 3 ? `Free space up to ${Math.round(now.diskFreePct ?? 0)}%` : null;
    case "surface":
    case "vents":
      return drop(base.tempC, now.tempC) >= 10 ? `Temperature down ${Math.round(drop(base.tempC, now.tempC))}°C` : null;
    default:
      return null;
  }
}
