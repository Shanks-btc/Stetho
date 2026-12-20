/**
 * The scan: what the Windows scanner (scan.ps1) reads from the laptop.
 * Every field is optional, because Windows hides some readings on some machines
 * (temperature especially). The analyzer treats a missing value as "unknown",
 * never as "fine".
 */

export interface ScanEvent {
  time: string;
  id: number;
  source: string;
  message: string;
}

export interface Scan {
  v: 1;
  ts: string;
  sample?: string;
  device?: {
    /** "windows" (default) or "mac" */
    platform?: "windows" | "mac";
    manufacturer?: string;
    model?: string;
    cpu?: string;
    cores?: number;
    ramGB?: number;
    os?: string;
    uptimeHours?: number;
  };
  battery?: {
    present?: boolean;
    percent?: number;
    charging?: boolean;
    designMWh?: number;
    fullMWh?: number;
    healthPct?: number;
    cycles?: number;
    /** firmware reported no wear data (e.g. 0 cycles and 100% health) */
    wearUnknown?: boolean;
  };
  thermal?: { maxC?: number | null; zonesC?: number[]; source?: string };
  cpu?: { loadPct?: number };
  memory?: { totalGB?: number; usedPct?: number };
  disks?: { drive: string; sizeGB: number; freeGB: number; freePct: number }[];
  topProcs?: { name: string; memMB: number; cpuSec?: number }[];
  startup?: { name: string; command?: string }[];
  events?: {
    unexpectedShutdowns14d?: number;
    kernelPower41_14d?: number;
    bugchecks14d?: number;
    throttling14d?: number;
    recent?: ScanEvent[];
  };
  power?: { plan?: string };
  /** Live Mode link the scanner keeps open on 127.0.0.1 */
  live?: { port: number; token: string };
  /** present for a quick check from the symptom alone: there are no readings */
  triage?: { symptom: string; answers?: Record<string, string> };
}

// ── Transport: the scanner opens the app with #scan=<base64url(gzip(json))> ──
// The hash never reaches a server, so the raw scan stays in the browser until
// the user asks for a diagnosis.

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function decodeScan(payload: string): Promise<Scan> {
  const bytes = b64urlToBytes(payload.trim());
  let text: string;
  // gzip magic 1f 8b, otherwise plain JSON
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
    text = await new Response(stream).text();
  } else {
    text = new TextDecoder().decode(bytes);
  }
  // PowerShell may write a UTF-8 BOM
  const scan = JSON.parse(text.replace(/^\uFEFF/, "")) as Scan;
  if (!scan || typeof scan !== "object") throw new Error("Not a Stetho scan");
  return normalizeScan(scan);
}

const num = (x: unknown): number | undefined => {
  const n = typeof x === "string" ? parseFloat(x) : (x as number);
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};

/** PowerShell's ConvertTo-Json gives a lone object where we expect an array. */
function arr<T>(x: unknown): T[] {
  if (x == null) return [];
  return Array.isArray(x) ? (x as T[]) : [x as T];
}

export function normalizeScan(s: Scan): Scan {
  if (s.device) {
    const tidy = (x?: string) => x?.replace(/_/g, " ").replace(/\s+/g, " ").trim();
    s.device.manufacturer = tidy(s.device.manufacturer?.replace(/\b(Technologies|Technology|Limited|Ltd\.?|Inc\.?|Corporation|Corp\.?|Co\.?)\b/gi, ""));
    s.device.model = tidy(s.device.model);
    // "Zinox" + "Zinox Elite" → "Zinox Elite"
    if (s.device.manufacturer && s.device.model?.toLowerCase().startsWith(s.device.manufacturer.toLowerCase())) s.device.manufacturer = "";
  }
  const b = s.battery;
  if (b) {
    b.designMWh = num(b.designMWh);
    b.fullMWh = num(b.fullMWh);
    b.cycles = num(b.cycles);
    b.percent = num(b.percent);
    if (b.healthPct == null && b.designMWh && b.fullMWh) {
      b.healthPct = Math.round((b.fullMWh / b.designMWh) * 100);
    }
    // Many laptops report 0 cycles and full = design: that's missing data, not a new battery.
    if ((b.cycles === 0 && (b.healthPct ?? 100) >= 99) || (b.healthPct != null && b.healthPct > 105)) {
      b.wearUnknown = true;
      b.healthPct = undefined;
      b.cycles = undefined;
    }
  }
  if (s.thermal) {
    s.thermal.zonesC = arr<number>(s.thermal.zonesC).map(Number).filter((n) => n > 0 && n < 130);
    if (s.thermal.maxC == null && s.thermal.zonesC.length) s.thermal.maxC = Math.max(...s.thermal.zonesC);
  }
  s.disks = arr(s.disks);
  s.topProcs = arr(s.topProcs);
  s.startup = arr(s.startup);
  if (s.events) s.events.recent = arr(s.events.recent);
  return s;
}

/** A short, prompt-friendly view of the scan (drops noise, caps lists). */
export function compactScan(s: Scan) {
  return {
    device: s.device,
    battery: s.battery,
    thermal: s.thermal ? { maxC: s.thermal.maxC ?? null, source: s.thermal.source } : undefined,
    cpu: s.cpu,
    memory: s.memory,
    disks: s.disks,
    topProcs: s.topProcs?.slice(0, 6),
    startupCount: s.startup?.length ?? 0,
    startup: s.startup?.slice(0, 12).map((x) => x.name),
    events: s.events ? { ...s.events, recent: s.events.recent?.slice(0, 5) } : undefined,
    power: s.power,
  };
}
