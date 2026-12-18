import type { CauseId } from "./analyze";

export interface FixStep {
  id: string;
  title: string;
  detail: string;
  expert: string;
  minutes: number;
  risk: "safe" | "careful" | "expert";
  command?: string;
}

/** Plain-language summaries for the verdict, per cause. */
export const EXPLAIN: Record<CauseId, { beginner: string; expert: string; severity: "low" | "medium" | "high" }> = {
  overheating: {
    beginner: "Your laptop gets so hot that it switches itself off to protect the chip. The air vents are probably blocked or dusty, and heavy apps are making it work hard.",
    expert: "CPU hits its thermal limit (Tjmax), firmware throttles (Kernel-Processor-Power 37), then trips a thermal shutdown logged as Kernel-Power 41 with no BugCheck.",
    severity: "high",
  },
  battery: {
    beginner: "Your battery is worn out. It still shows a percentage, but it can't give enough power anymore, so the laptop dies before it reaches 0%.",
    expert: "Full-charge capacity is well below design capacity and the cycle count is past rated life. Voltage sags under load, so the EC cuts power before the gauge reads 0%.",
    severity: "medium",
  },
  memory: {
    beginner: "Your laptop is running out of memory (RAM). When it fills up, Windows moves things to the disk, which is much slower.",
    expert: "Commit charge near physical RAM: the system pages heavily to disk, and hard faults spike input latency.",
    severity: "medium",
  },
  disk: {
    beginner: "Your main drive is almost full. Windows needs free space to work and update, so everything slows down.",
    expert: "Low free space on the system volume starves pagefile growth, Windows Update staging and SSD over-provisioning.",
    severity: "medium",
  },
  startup: {
    beginner: "Too many apps start automatically when you turn on the laptop, and they all fight for attention at once.",
    expert: "Run-key and Startup-folder entries plus scheduled tasks compete for CPU and I/O during boot and stay resident afterwards.",
    severity: "low",
  },
  driver: {
    beginner: "A piece of software that controls your hardware (a driver) keeps crashing and takes Windows down with it.",
    expert: "Repeated BugCheck events (Event 1001) point to a faulting kernel driver. Check the minidump for the module name.",
    severity: "high",
  },
  uptime: {
    beginner: "Your laptop hasn't been fully restarted in a long time. Small problems pile up until you restart.",
    expert: "Long uptime with Fast Startup and sleep keeps leaked handles, stuck services and pending updates alive.",
    severity: "low",
  },
};

export const FIXES: Record<CauseId, FixStep[]> = {
  overheating: [
    { id: "surface", title: "Put it on a hard, flat surface", detail: "Beds, pillows and laps block the vents underneath. Raise the back a little with a book.", expert: "Restore intake airflow: bottom intake vents, 1–2 cm rear lift.", minutes: 1, risk: "safe" },
    { id: "apps", title: "Close the heavy apps", detail: "Chrome and Teams are using the most power. Close the tabs and apps you don't need right now.", expert: "Kill top CPU consumers; enable Chrome Memory Saver and Efficiency mode.", minutes: 2, risk: "safe", command: "taskmgr" },
    { id: "plan", title: "Switch to the Balanced power mode", detail: "\"Best performance\" lets the chip run hotter. Balanced is cooler and you won't notice the difference.", expert: "Set power mode to Balanced; cap max processor state at 90% to remove turbo spikes.", minutes: 1, risk: "safe", command: "Settings > System > Power & battery > Power mode" },
    { id: "vents", title: "Blow the dust out of the vents", detail: "With the laptop off and unplugged, blow short bursts of air into the side and back vents.", expert: "Compressed air through exhaust grilles, hold the fan still to avoid overspeed.", minutes: 5, risk: "careful" },
    { id: "paste", title: "Replace the thermal paste (only if it's still hot)", detail: "If it still overheats after cleaning, the paste on the chip has dried out. A repair shop does this for little money.", expert: "Repaste CPU/GPU dies; check heatsink contact and fan bearing.", minutes: 45, risk: "expert" },
  ],
  battery: [
    { id: "plug", title: "Keep it plugged in for important work", detail: "Until the battery is replaced, plugged-in power is reliable.", expert: "AC power bypasses the degraded cell under load.", minutes: 0, risk: "safe" },
    { id: "report", title: "Save the battery report", detail: "This file proves the battery is worn, useful for warranty or the repair shop.", expert: "Generate the report to confirm FCC vs design capacity and cycle count.", minutes: 1, risk: "safe", command: "powercfg /batteryreport" },
    { id: "saver", title: "Turn on battery saver at 50%", detail: "It lowers power spikes, so a worn battery is less likely to cut out.", expert: "Raise the battery saver threshold to 50% to reduce peak draw.", minutes: 1, risk: "safe", command: "Settings > System > Power & battery > Battery saver" },
    { id: "swell", title: "Check for swelling", detail: "If the touchpad is lifting or the case bulges, stop using it and replace the battery now.", expert: "Inspect for chassis deformation; swollen Li-ion cells are a fire risk.", minutes: 1, risk: "careful" },
    { id: "replace", title: "Replace the battery", detail: "A new battery brings back full runtime. Many models let you swap it with a screwdriver, or a shop does it in 20 minutes.", expert: "Replace with an OEM-spec cell matching the model's part number.", minutes: 20, risk: "expert" },
  ],
  memory: [
    { id: "tabs", title: "Close extra browser tabs", detail: "Each tab uses memory. Bookmark the ones you need later and close the rest.", expert: "Reduce working set; enable browser memory saver.", minutes: 2, risk: "safe" },
    { id: "restart", title: "Restart the laptop", detail: "A full restart (not sleep) clears memory that apps forgot to give back.", expert: "Cold restart to clear leaked commit and stale processes.", minutes: 3, risk: "safe", command: "shutdown /r /t 0" },
    { id: "bg", title: "Stop background apps you don't use", detail: "Some apps keep running in the background. Turn off the ones you don't need.", expert: "Trim resident background processes and their tray agents.", minutes: 3, risk: "safe", command: "Settings > Apps > Installed apps" },
    { id: "ram", title: "Add more RAM", detail: "If you often use many apps at once, more memory is the real fix.", expert: "Upgrade to 16 GB if the board has a free or replaceable SO-DIMM slot.", minutes: 20, risk: "expert" },
  ],
  disk: [
    { id: "cleanup", title: "Run Disk Cleanup", detail: "Removes temporary and update files Windows no longer needs.", expert: "Clean system files, including Windows Update cleanup and delivery-optimization cache.", minutes: 5, risk: "safe", command: "cleanmgr /sageset:1" },
    { id: "downloads", title: "Empty Downloads and the Recycle Bin", detail: "Old installers and videos in Downloads often take many gigabytes.", expert: "Purge Downloads and the Recycle Bin; check with Storage Sense.", minutes: 5, risk: "safe", command: "Settings > System > Storage" },
    { id: "move", title: "Move photos and videos off the laptop", detail: "Put them on an external drive or cloud storage.", expert: "Offload large media to external or cloud storage with Files On-Demand.", minutes: 15, risk: "safe" },
    { id: "ssd", title: "Upgrade to a bigger SSD", detail: "If you're always full, a larger drive is the lasting fix.", expert: "Clone to a larger NVMe SSD.", minutes: 45, risk: "expert" },
  ],
  startup: [
    { id: "startup", title: "Turn off startup apps", detail: "Open Task Manager, go to Startup apps, and disable everything you don't need the moment you log in.", expert: "Disable non-essential Run entries and startup tasks.", minutes: 3, risk: "safe", command: "taskmgr /0 /startup" },
    { id: "uninstall", title: "Uninstall apps you never use", detail: "Old game launchers and trial antivirus slow everything down.", expert: "Remove unused launchers and duplicate AV (Defender is enough).", minutes: 5, risk: "safe", command: "Settings > Apps > Installed apps" },
    { id: "restart", title: "Restart and check the difference", detail: "Restart once so the changes take effect.", expert: "Cold boot and compare boot time.", minutes: 3, risk: "safe" },
  ],
  driver: [
    { id: "update", title: "Run Windows Update", detail: "Install all updates, including the optional driver updates.", expert: "Install pending quality and driver updates.", minutes: 15, risk: "safe", command: "Settings > Windows Update" },
    { id: "gpu", title: "Update the graphics driver", detail: "Get the latest driver from your laptop maker's support page.", expert: "Clean-install the OEM GPU driver; DDU if it keeps crashing.", minutes: 10, risk: "careful" },
    { id: "sfc", title: "Repair Windows system files", detail: "This checks Windows for damaged files and fixes them.", expert: "Run SFC, then DISM RestoreHealth if SFC reports issues.", minutes: 15, risk: "careful", command: "sfc /scannow" },
  ],
  uptime: [
    { id: "restart", title: "Do a full restart", detail: "Use Restart, not Shut down or Sleep, so Windows starts fresh.", expert: "Restart (bypasses Fast Startup hibernation of the kernel session).", minutes: 3, risk: "safe", command: "shutdown /r /t 0" },
    { id: "weekly", title: "Restart once a week", detail: "A weekly restart keeps things fast and lets updates install.", expert: "Weekly reboot cadence for updates and leak recovery.", minutes: 0, risk: "safe" },
  ],
};
