import type { Scan } from "./scan";

/**
 * Sample machines, so anyone (judges included) can try Stetho without Windows.
 * Each has a "before" scan and an "after" scan for the re-scan moment.
 */
export interface Sample {
  id: string;
  label: string;
  complaint: string;
  blurb: string;
  before: Scan;
  after: Scan;
}

const now = () => new Date().toISOString();

const hotLaptop: Scan = {
  v: 1,
  ts: now(),
  sample: "hot",
  device: { manufacturer: "HP", model: "Pavilion 15-eg2", cpu: "Intel Core i7-1255U", cores: 10, ramGB: 16, os: "Windows 11 Home 23H2", uptimeHours: 31 },
  battery: { present: true, percent: 64, charging: true, designMWh: 41000, fullMWh: 37200, healthPct: 91, cycles: 214 },
  thermal: { maxC: 96, zonesC: [96, 71], source: "ACPI thermal zone" },
  cpu: { loadPct: 88 },
  memory: { totalGB: 16, usedPct: 74 },
  disks: [{ drive: "C:", sizeGB: 476, freeGB: 182, freePct: 38 }],
  topProcs: [
    { name: "chrome", memMB: 3420, cpuSec: 5120 },
    { name: "Teams", memMB: 1310, cpuSec: 2210 },
    { name: "MsMpEng", memMB: 410, cpuSec: 980 },
    { name: "explorer", memMB: 240, cpuSec: 120 },
  ],
  startup: [{ name: "Microsoft Teams" }, { name: "OneDrive" }, { name: "HP Support Assistant" }, { name: "Spotify" }, { name: "Realtek Audio" }],
  events: {
    unexpectedShutdowns14d: 6,
    kernelPower41_14d: 6,
    bugchecks14d: 0,
    throttling14d: 23,
    recent: [
      { time: "2026-12-17T21:42:10", id: 41, source: "Kernel-Power", message: "The system has rebooted without cleanly shutting down first." },
      { time: "2026-12-17T21:38:55", id: 37, source: "Kernel-Processor-Power", message: "The speed of processor 0 is being limited by system firmware (thermal)." },
      { time: "2026-12-16T19:05:31", id: 41, source: "Kernel-Power", message: "The system has rebooted without cleanly shutting down first." },
    ],
  },
  power: { plan: "Best performance" },
};

const hotAfter: Scan = {
  ...hotLaptop,
  ts: now(),
  thermal: { maxC: 61, zonesC: [61, 48], source: "ACPI thermal zone" },
  cpu: { loadPct: 23 },
  memory: { totalGB: 16, usedPct: 52 },
  topProcs: [{ name: "chrome", memMB: 1210, cpuSec: 300 }, { name: "Teams", memMB: 610, cpuSec: 90 }],
  events: { unexpectedShutdowns14d: 6, kernelPower41_14d: 6, bugchecks14d: 0, throttling14d: 0, recent: [] },
  power: { plan: "Balanced" },
};

const tiredBattery: Scan = {
  v: 1,
  ts: now(),
  sample: "battery",
  device: { manufacturer: "Lenovo", model: "ThinkPad E14 Gen 2", cpu: "AMD Ryzen 5 4500U", cores: 6, ramGB: 8, os: "Windows 10 Pro 22H2", uptimeHours: 9 },
  battery: { present: true, percent: 41, charging: false, designMWh: 45000, fullMWh: 26100, healthPct: 58, cycles: 812 },
  thermal: { maxC: 58, zonesC: [58], source: "ACPI thermal zone" },
  cpu: { loadPct: 19 },
  memory: { totalGB: 8, usedPct: 63 },
  disks: [{ drive: "C:", sizeGB: 238, freeGB: 71, freePct: 30 }],
  topProcs: [{ name: "msedge", memMB: 1180, cpuSec: 610 }, { name: "WINWORD", memMB: 320, cpuSec: 90 }],
  startup: [{ name: "OneDrive" }, { name: "Lenovo Vantage" }, { name: "Zoom" }],
  events: {
    unexpectedShutdowns14d: 4,
    kernelPower41_14d: 4,
    bugchecks14d: 0,
    throttling14d: 0,
    recent: [
      { time: "2026-12-18T10:12:44", id: 41, source: "Kernel-Power", message: "The system has rebooted without cleanly shutting down first. (on battery, 38%)" },
      { time: "2026-12-15T16:40:02", id: 41, source: "Kernel-Power", message: "The system has rebooted without cleanly shutting down first. (on battery, 44%)" },
    ],
  },
  power: { plan: "Balanced" },
};

const batteryAfter: Scan = {
  ...tiredBattery,
  ts: now(),
  battery: { present: true, percent: 88, charging: false, designMWh: 45000, fullMWh: 44100, healthPct: 98, cycles: 3 },
  events: { unexpectedShutdowns14d: 4, kernelPower41_14d: 4, bugchecks14d: 0, throttling14d: 0, recent: [] },
};

const slowLaptop: Scan = {
  v: 1,
  ts: now(),
  sample: "slow",
  device: { manufacturer: "Dell", model: "Inspiron 3511", cpu: "Intel Core i5-1135G7", cores: 8, ramGB: 8, os: "Windows 11 Home 23H2", uptimeHours: 214 },
  battery: { present: true, percent: 100, charging: true, designMWh: 41000, fullMWh: 36900, healthPct: 90, cycles: 160 },
  thermal: { maxC: null, zonesC: [], source: "unavailable without admin" },
  cpu: { loadPct: 71 },
  memory: { totalGB: 8, usedPct: 93 },
  disks: [{ drive: "C:", sizeGB: 238, freeGB: 9, freePct: 4 }],
  topProcs: [
    { name: "chrome", memMB: 2380, cpuSec: 9800 },
    { name: "OneDrive", memMB: 640, cpuSec: 4200 },
    { name: "SearchIndexer", memMB: 410, cpuSec: 3900 },
    { name: "McAfee", memMB: 380, cpuSec: 2100 },
  ],
  startup: [
    "OneDrive", "Spotify", "Discord", "Steam", "Epic Games", "Zoom", "Skype", "Dropbox", "Adobe Updater",
    "McAfee", "Dell SupportAssist", "WhatsApp", "Teams", "uTorrent", "CCleaner", "Google Drive", "Cortana", "Realtek Audio", "iTunesHelper",
  ].map((name) => ({ name })),
  events: { unexpectedShutdowns14d: 0, kernelPower41_14d: 0, bugchecks14d: 0, throttling14d: 0, recent: [] },
  power: { plan: "Power saver" },
};

const slowAfter: Scan = {
  ...slowLaptop,
  ts: now(),
  device: { ...slowLaptop.device, uptimeHours: 0.2 },
  cpu: { loadPct: 14 },
  memory: { totalGB: 8, usedPct: 48 },
  disks: [{ drive: "C:", sizeGB: 238, freeGB: 61, freePct: 26 }],
  topProcs: [{ name: "chrome", memMB: 820, cpuSec: 40 }],
  startup: ["OneDrive", "Realtek Audio", "WhatsApp", "Teams", "Dell SupportAssist"].map((name) => ({ name })),
  power: { plan: "Balanced" },
};

const macAir: Scan = {
  v: 1,
  ts: now(),
  sample: "mac",
  device: { platform: "mac", manufacturer: "Apple", model: "MacBook Air", cpu: "Apple M2", cores: 8, ramGB: 8, os: "macOS 14.5", uptimeHours: 25 },
  battery: { present: true, percent: 34, charging: false, designMWh: 4382, fullMWh: 3460, healthPct: 79, cycles: 642 },
  thermal: { maxC: null, zonesC: [], source: "macOS hides temperature without sudo" },
  cpu: { loadPct: 52 },
  memory: { totalGB: 8, usedPct: 86 },
  disks: [{ drive: "Macintosh HD", sizeGB: 251, freeGB: 57, freePct: 22 }],
  topProcs: [
    { name: "Google Chrome", memMB: 2210 },
    { name: "Slack", memMB: 640 },
    { name: "WindowServer", memMB: 410 },
  ],
  startup: ["Google Updater", "Zoom", "Dropbox", "Adobe Creative Cloud", "Spotify"].map((name) => ({ name })),
  events: {
    unexpectedShutdowns14d: 3,
    kernelPower41_14d: 3,
    bugchecks14d: 0,
    throttling14d: 2,
    recent: [
      { time: "2026-12-17T21:42:10", id: -95, source: "macOS shutdown log", message: "Shut down because a temperature limit was exceeded (cause -95)" },
      { time: "2026-12-15T19:05:31", id: -103, source: "macOS shutdown log", message: "Shut down because of a battery or power fault (cause -103)" },
    ],
  },
  power: { plan: "Normal" },
};

const macAfter: Scan = {
  ...macAir,
  ts: now(),
  battery: { present: true, percent: 91, charging: false, designMWh: 4382, fullMWh: 4330, healthPct: 99, cycles: 2 },
  cpu: { loadPct: 18 },
  memory: { totalGB: 8, usedPct: 58 },
  topProcs: [{ name: "Google Chrome", memMB: 910 }],
  events: { unexpectedShutdowns14d: 3, kernelPower41_14d: 3, bugchecks14d: 0, throttling14d: 2, recent: [] },
  power: { plan: "Low Power Mode" },
};

export const SAMPLES: Sample[] = [
  {
    id: "hot",
    label: "Shuts down when it gets hot",
    complaint: "My laptop keeps shutting down randomly, usually during video calls.",
    blurb: "HP Pavilion · 96°C · 6 sudden shutdowns",
    before: hotLaptop,
    after: hotAfter,
  },
  {
    id: "battery",
    label: "Dies at 40% battery",
    complaint: "The battery says 40% and then the laptop just dies.",
    blurb: "ThinkPad E14 · 58% battery health · 812 cycles",
    before: tiredBattery,
    after: batteryAfter,
  },
  {
    id: "slow",
    label: "Painfully slow",
    complaint: "Everything is so slow. Opening Chrome takes forever.",
    blurb: "Dell Inspiron · 93% RAM used · 4% disk free",
    before: slowLaptop,
    after: slowAfter,
  },
  {
    id: "mac",
    label: "MacBook that dies on battery",
    complaint: "My MacBook shuts off on battery even when it says 30% left.",
    blurb: "MacBook Air M2 · 79% battery health · 642 cycles · macOS",
    before: macAir,
    after: macAfter,
  },
];
