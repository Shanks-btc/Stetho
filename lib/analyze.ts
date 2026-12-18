import type { Scan } from "./scan";

/**
 * The analyzer turns raw readings into ranked causes with evidence.
 * It is deterministic on purpose: the numbers on screen come from here,
 * not from the model, so the likelihood bars are grounded in the scan.
 * The model's job is to pick the right screen and explain it.
 */

export type CauseId = "overheating" | "battery" | "memory" | "disk" | "startup" | "driver" | "uptime";

export interface Vital {
  key: string;
  label: string;
  value: string;
  status: "good" | "warn" | "bad" | "unknown";
  detail: string;
}

export interface Cause {
  id: CauseId | "other";
  name: string;
  likelihood: number; // 0-100, normalized across causes
  evidence: string[];
  /** the scan actively argues against this cause */
  ruledOut?: boolean;
  question?: { id: string; text: string; options: string[]; why: string };
  part?: { query: string; label: string };
}

export interface Analysis {
  symptom: "shutdown" | "slow" | "hot" | "battery" | "general";
  vitals: Vital[];
  causes: Cause[];
  device: string;
}

export function detectSymptom(complaint: string): Analysis["symptom"] {
  const c = complaint.toLowerCase();
  if (/(shut|turn(s|ed)? off|dies|die|crash|restart|reboot|blue screen|bsod|power(s)? off)/.test(c)) {
    if (/batter|%|percent|unplug|charg/.test(c)) return "battery";
    return "shutdown";
  }
  if (/batter|charg|drain/.test(c)) return "battery";
  if (/(hot|heat|fan|loud|burn|warm|temperature)/.test(c)) return "hot";
  if (/(slow|lag|freez|hang|stuck|takes forever|sluggish|not responding)/.test(c)) return "slow";
  return "general";
}

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));

export function analyze(scan: Scan, complaint = ""): Analysis {
  const symptom = detectSymptom(complaint);
  const b = scan.battery ?? {};
  const t = scan.thermal ?? {};
  const m = scan.memory ?? {};
  const ev = scan.events ?? {};
  const sys = scan.disks?.find((d) => /^c:?$/i.test(d.drive)) ?? scan.disks?.[0];
  const startupCount = scan.startup?.length ?? 0;
  const uptime = scan.device?.uptimeHours;
  const top = scan.topProcs?.[0];
  const mac = scan.device?.platform === "mac";
  const crashWord = mac ? "kernel panics or crash shutdowns" : "blue-screen crashes (BugCheck)";

  // ── Vitals ──────────────────────────────────────────────────────────────
  const vitals: Vital[] = [];
  vitals.push(
    t.maxC != null
      ? {
          key: "temp",
          label: "CPU temperature",
          value: `${Math.round(t.maxC)}°C`,
          status: t.maxC >= 90 ? "bad" : t.maxC >= 80 ? "warn" : "good",
          detail: t.maxC >= 90 ? "Too hot: Windows will throttle or cut power" : t.maxC >= 80 ? "Running warm" : "Normal",
        }
      : { key: "temp", label: "CPU temperature", value: "n/a", status: "unknown", detail: mac ? "macOS hides this sensor without sudo" : "Windows hides this sensor without admin" },
  );
  if (b.present !== false && b.wearUnknown) {
    vitals.push({ key: "battery", label: "Battery health", value: "n/a", status: "unknown", detail: "This laptop doesn't report battery wear" });
  } else if (b.present !== false && (b.healthPct != null || b.percent != null)) {
    vitals.push({
      key: "battery",
      label: "Battery health",
      value: b.healthPct != null ? `${b.healthPct}%` : `${b.percent}% charge`,
      status: b.healthPct == null ? "unknown" : b.healthPct < 65 ? "bad" : b.healthPct < 80 ? "warn" : "good",
      detail: b.cycles != null ? `${b.cycles} charge cycles` : "Cycle count unavailable",
    });
  }
  if (m.usedPct != null) {
    vitals.push({
      key: "memory",
      label: "Memory in use",
      value: `${m.usedPct}%`,
      status: m.usedPct >= 90 ? "bad" : m.usedPct >= 80 ? "warn" : "good",
      detail: `${m.totalGB ?? "?"} GB total${top ? ` · ${top.name} uses ${(top.memMB / 1024).toFixed(1)} GB` : ""}`,
    });
  }
  if (sys) {
    vitals.push({
      key: "disk",
      label: `Free space ${sys.drive}`,
      value: `${sys.freePct}%`,
      status: sys.freePct < 8 ? "bad" : sys.freePct < 15 ? "warn" : "good",
      detail: `${sys.freeGB} GB of ${sys.sizeGB} GB free`,
    });
  }
  vitals.push({
    key: "shutdowns",
    label: "Sudden shutdowns (14d)",
    value: String(ev.kernelPower41_14d ?? ev.unexpectedShutdowns14d ?? 0),
    status: (ev.kernelPower41_14d ?? 0) >= 3 ? "bad" : (ev.kernelPower41_14d ?? 0) >= 1 ? "warn" : "good",
    detail: ev.throttling14d ? `${ev.throttling14d} ${mac ? "heat-related shutdowns" : "thermal throttling events"}` : mac ? "macOS shutdown log" : "Event Viewer, Kernel-Power 41",
  });

  // ── Raw scores (before symptom weighting) ───────────────────────────────
  const raw: Record<CauseId, { s: number; evidence: string[] }> = {
    overheating: { s: 0, evidence: [] },
    battery: { s: 0, evidence: [] },
    memory: { s: 0, evidence: [] },
    disk: { s: 0, evidence: [] },
    startup: { s: 0, evidence: [] },
    driver: { s: 0, evidence: [] },
    uptime: { s: 0, evidence: [] },
  };

  if (t.maxC != null && t.maxC >= 80) {
    raw.overheating.s += t.maxC >= 90 ? 45 : 22;
    raw.overheating.evidence.push(`CPU at ${Math.round(t.maxC)}°C`);
  }
  if (ev.throttling14d) {
    raw.overheating.s += Math.min(30, 8 + ev.throttling14d);
    raw.overheating.evidence.push(mac ? `${ev.throttling14d} shutdowns caused by heat in 14 days (macOS log)` : `${ev.throttling14d} thermal throttling events in 14 days`);
  }
  if ((scan.cpu?.loadPct ?? 0) >= 80) {
    raw.overheating.s += 10;
    raw.overheating.evidence.push(`CPU load ${scan.cpu?.loadPct}%`);
  }

  if (b.healthPct != null && b.healthPct < 80) {
    raw.battery.s += b.healthPct < 65 ? 45 : 20;
    raw.battery.evidence.push(`Battery holds ${b.healthPct}% of its design capacity`);
  }
  if (b.cycles != null && b.cycles >= 500) {
    raw.battery.s += b.cycles >= 800 ? 20 : 10;
    raw.battery.evidence.push(`${b.cycles} charge cycles (most batteries are rated ~500)`);
  }
  if (b.wearUnknown && (symptom === "battery" || symptom === "shutdown")) {
    raw.battery.s += symptom === "battery" ? 30 : 10;
    raw.battery.evidence.push("This laptop doesn't report battery wear, so Stetho can't rule it out");
  }
  const onBatteryCrash = ev.recent?.some((e) => e.id === 41 && /battery/i.test(e.message));
  if (onBatteryCrash) {
    raw.battery.s += 20;
    raw.battery.evidence.push("Shutdowns happened while running on battery");
  }

  if (m.usedPct != null && m.usedPct >= 80) {
    raw.memory.s += m.usedPct >= 90 ? 40 : 20;
    raw.memory.evidence.push(`${m.usedPct}% of ${m.totalGB ?? "?"} GB RAM in use`);
    if (top && top.memMB > 1500) raw.memory.evidence.push(`${top.name} alone uses ${(top.memMB / 1024).toFixed(1)} GB`);
  }
  if (sys && sys.freePct < 15) {
    raw.disk.s += sys.freePct < 8 ? 40 : 18;
    raw.disk.evidence.push(`Only ${sys.freeGB} GB (${sys.freePct}%) free on ${sys.drive}`);
  }
  if (startupCount >= 10) {
    raw.startup.s += Math.min(35, startupCount * 1.5);
    raw.startup.evidence.push(`${startupCount} apps launch at startup`);
  }
  if (ev.bugchecks14d) {
    raw.driver.s += 25 + ev.bugchecks14d * 5;
    raw.driver.evidence.push(`${ev.bugchecks14d} ${crashWord} in 14 days`);
  }
  if (uptime != null && uptime >= 72) {
    raw.uptime.s += uptime >= 168 ? 20 : 10;
    raw.uptime.evidence.push(`Not restarted for ${Math.round(uptime / 24)} days`);
  }

  // ── Symptom weighting ───────────────────────────────────────────────────
  const weights: Record<Analysis["symptom"], Partial<Record<CauseId, number>>> = {
    shutdown: { overheating: 1.4, battery: 1.2, driver: 1.3, memory: 0.4, disk: 0.3, startup: 0.2, uptime: 0.4 },
    battery: { battery: 1.6, overheating: 0.8, driver: 0.6, memory: 0.3, disk: 0.2, startup: 0.4, uptime: 0.3 },
    hot: { overheating: 1.7, memory: 0.6, startup: 0.5, battery: 0.4, disk: 0.2, driver: 0.3, uptime: 0.4 },
    slow: { memory: 1.4, disk: 1.3, startup: 1.2, uptime: 1, overheating: 0.8, battery: 0.1, driver: 0.4 },
    general: {},
  };
  const w = weights[symptom];

  const meta: Record<CauseId, Omit<Cause, "likelihood" | "evidence">> = {
    overheating: {
      id: "overheating",
      name: "Overheating",
      question: { id: "surface", text: "Where is the laptop when it shuts down?", options: ["On a desk", "On a bed or my lap", "Not sure"], why: "Soft surfaces block the air vents underneath." },
      part: { query: "laptop cooling pad", label: "Cooling pad" },
    },
    battery: {
      id: "battery",
      name: "Worn-out battery",
      question: { id: "unplugged", text: "Does it die only when unplugged?", options: ["Only on battery", "Also when plugged in", "Not sure"], why: "A worn battery can't deliver power spikes, so the laptop cuts out." },
      part: { query: "replacement battery", label: "Replacement battery" },
    },
    memory: {
      id: "memory",
      name: "Running out of memory",
      question: { id: "tabs", text: "How many browser tabs do you usually keep open?", options: ["Under 10", "10 to 30", "More than 30"], why: "Each tab can take 100–500 MB of RAM." },
      part: { query: "laptop RAM upgrade", label: "RAM upgrade" },
    },
    disk: {
      id: "disk",
      name: "Disk almost full",
      question: { id: "diskuse", text: "What fills your disk most?", options: ["Photos & videos", "Games", "No idea"], why: "Windows needs ~15% free space to run smoothly." },
      part: { query: "1TB NVMe SSD", label: "Bigger SSD" },
    },
    startup: {
      id: "startup",
      name: "Too many startup apps",
      question: { id: "when", text: "When is it slowest?", options: ["Right after turning on", "After hours of use", "All the time"], why: "Startup apps compete for the CPU in the first minutes." },
    },
    driver: {
      id: "driver",
      name: "Driver or system crash",
      question: { id: "bsod", text: "Do you see a blue screen before it restarts?", options: ["Yes, blue screen", "No, it just goes black", "Not sure"], why: "A blue screen points to a driver, a black screen to power or heat." },
    },
    uptime: {
      id: "uptime",
      name: "Needs a fresh restart",
      question: { id: "restart", text: "When did you last fully restart (not sleep)?", options: ["Today", "This week", "Can't remember"], why: "Sleep keeps leaks and stuck updates alive." },
    },
  };

  // Evidence against a cause: shown faded, so the user sees what the scan ruled out.
  const against: Partial<Record<CauseId, string>> = {};
  if (b.healthPct != null && b.healthPct >= 80) against.battery = `Battery holds ${b.healthPct}% of its design capacity`;
  if (t.maxC != null && t.maxC < 80) against.overheating = `CPU at ${Math.round(t.maxC)}°C, normal`;
  else if (t.maxC == null && !ev.throttling14d) against.overheating = mac ? "No heat-related shutdowns in 14 days" : "No thermal throttling events in 14 days";
  if (!ev.bugchecks14d) against.driver = mac ? "No kernel panics in 14 days" : "No blue-screen crashes in 14 days";
  if (m.usedPct != null && m.usedPct < 80) against.memory = `${m.usedPct}% of RAM in use, fine`;
  if (sys && sys.freePct >= 15) against.disk = `${sys.freePct}% of ${sys.drive} free, fine`;
  if (startupCount < 10) against.startup = `Only ${startupCount} startup apps`;
  if (uptime != null && uptime < 72) against.uptime = `Restarted ${uptime < 24 ? `${Math.round(uptime)} h` : `${Math.round(uptime / 24)} days`} ago`;

  const positives: Cause[] = (Object.keys(raw) as CauseId[])
    .map((id) => ({ ...meta[id], likelihood: raw[id].s * (w[id] ?? 1), evidence: raw[id].evidence }))
    .filter((c) => c.likelihood > 0)
    .sort((a, b) => b.likelihood - a.likelihood)
    .slice(0, 3);

  const relevant = (Object.keys(w) as CauseId[]).filter((id) => (w[id] ?? 0) >= 0.8).sort((a, b) => (w[b] ?? 0) - (w[a] ?? 0));
  const negatives: Cause[] = relevant
    .filter((id) => against[id] && !positives.some((p) => p.id === id))
    .slice(0, Math.max(1, 4 - positives.length))
    .map((id) => ({ ...meta[id], likelihood: 3, evidence: [against[id]!], ruledOut: true }));

  const share = 100 - negatives.length * 3;
  const total = positives.reduce((a, c) => a + c.likelihood, 0);
  const scored = positives.map((c) => ({ ...c, likelihood: total ? clamp(Math.round((c.likelihood / total) * share)) : 0 }));
  // Stay honest before the user answers: the scan can't see everything.
  const CAP = 78;
  const extra: Cause[] = [];
  if (scored[0] && scored[0].likelihood > CAP) {
    extra.push({ id: "other", name: "Something the scan can't see", likelihood: scored[0].likelihood - CAP, evidence: [] });
    scored[0].likelihood = CAP;
  }
  const causes: Cause[] = [...scored, ...extra, ...negatives];

  const device = [scan.device?.manufacturer, scan.device?.model].filter(Boolean).join(" ") || "Your laptop";
  return { symptom, vitals, causes, device };
}

/** Before/after comparison for the re-scan. */
export function compare(before: Scan, after: Scan) {
  const rows: { metric: string; before: string; after: string; improved: boolean }[] = [];
  const push = (metric: string, a?: number | null, b?: number | null, unit = "", lowerIsBetter = true) => {
    if (a == null || b == null) return;
    rows.push({ metric, before: `${Math.round(a)}${unit}`, after: `${Math.round(b)}${unit}`, improved: lowerIsBetter ? b < a : b > a });
  };
  push("CPU temperature", before.thermal?.maxC, after.thermal?.maxC, "°C");
  push("CPU load", before.cpu?.loadPct, after.cpu?.loadPct, "%");
  push("Memory in use", before.memory?.usedPct, after.memory?.usedPct, "%");
  push("Battery health", before.battery?.healthPct, after.battery?.healthPct, "%", false);
  const fd = (s: Scan) => s.disks?.[0]?.freePct;
  push("Free disk space", fd(before), fd(after), "%", false);
  push("Startup apps", before.startup?.length, after.startup?.length);
  push("Throttling events", before.events?.throttling14d, after.events?.throttling14d);
  return rows.filter((r) => r.before !== r.after);
}
