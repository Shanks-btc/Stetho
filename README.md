<div align="center">

# Stetho

**Your laptop tells the AI what's wrong. The AI builds the repair screen.**

[**Try it live →**](https://stetho-delta.vercel.app) · Burn The Chat 2026 · Application track · Best Use of Monid

<img src="docs/cover.jpg" alt="Stetho: your laptop tells the AI what's wrong. You tap. It fixes. It proves it." width="820">

</div>

---

## At a glance

| | |
| --- | --- |
| **What it does** | Reads your laptop's real health data (temperature, battery wear, crashes, sudden shutdowns), finds the cause, and builds a repair screen for it: a diagnosis, one-tap questions, fix steps that check themselves, and before/after proof. |
| **Who it's for** | People whose laptop shuts down, overheats, drains, crawls or won't charge and who can't afford guesswork, plus repair technicians who want the facts before they open the case. |
| **How to run it** | Open [stetho-delta.vercel.app](https://stetho-delta.vercel.app). To run your own copy: `npm install` then `npm run dev` ([details](#run-it-yourself)). |

## Contents

- [The problem](#the-problem)
- [Who it's for](#who-its-for)
- [What Stetho does](#what-stetho-does)
- [Try it](#try-it)
- [How it works](#how-it-works)
- [OpenUI Lang: screens, not paragraphs](#openui-lang-screens-not-paragraphs)
- [Monid: an agent on every diagnosis](#monid-an-agent-on-every-diagnosis)
- [Safe by design](#safe-by-design)
- [Run it yourself](#run-it-yourself)
- [Project map](#project-map)

---

## The problem

Ask an AI why a laptop keeps shutting down and you get 600 words, nine guesses and **not one reading from the actual machine**.

- **Chat guesses.** The answer is written for every laptop at once.
- **The cause is hidden.** Temperatures, battery wear and crash logs live inside the system. "It just turns off" is all most people can say.
- **No proof.** You try five things from a forum and hope. There's no before and after.

## Who it's for

- **Everyday laptop owners**: students, remote workers and small businesses whose laptop shuts down, overheats, drains fast, runs slow or won't charge. Stetho tells them in plain words what's wrong and whether they can fix it themselves, before they pay for a repair or a new laptop.
- **People without a laptop at hand**: anyone can start a quick check on their phone and then send the scan command to the laptop.
- **Repair technicians**: Expert mode shows the raw readings, and the handoff note arrives with the evidence and the fixes already tried.
- **Windows and macOS users**: both have a one-line scanner.

## What Stetho does

Stetho asks the machine first, then answers with the right screen for each moment instead of a wall of text.

| | |
| --- | --- |
| **Real readings** | A read-only scan collects temperature, battery wear and cycles, memory, disk, startup apps, and 14 days of sudden shutdowns, crashes and thermal throttling. |
| **A diagnosis you can see** | Live gauges, a verdict with a confidence score, ranked causes with their evidence, and the causes the scan **ruled out**. |
| **One question, one tap** | When sensors can't see something (like where the laptop sits), Stetho asks once. Your tap updates only what changed. |
| **Fix it while it watches** | Vitals stream live from the laptop. Fix steps **tick themselves** when the readings confirm them. |
| **Proof** | Scan again and Stetho shows before vs after, e.g. **96°C → 61°C ✓**, plus a share card for your fix. |
| **An agent that looks outside** | Through **Monid**, Stetho's agent finds what other owners of the exact model reported, and real parts with prices. |
| **Ask anything** | "Can I leave it charging overnight?" The AI answers by building a new section of the screen: a verdict, a checklist against your readings, a warning. |
| **Works on any phone** | No laptop nearby? Tap the symptom and get a quick-check screen in seconds, then send the scan command to your laptop. |
| **Beginner or Expert** | Every screen switches between plain words and technical detail. |
| **Technician handoff** | A one-page note with the readings and what you already tried, so you walk into a repair shop with facts. |

<p align="center">
  <img src="public/shots/diagnosis.jpg" alt="Diagnosis screen with vitals gauges and a verdict" width="49%">
  <img src="public/shots/fix.jpg" alt="Fix plan with steps verified live" width="49%">
</p>
<p align="center">
  <img src="public/shots/answer.jpg" alt="Ask Stetho answer built into the screen" width="49%">
  <img src="public/shots/compare.jpg" alt="Before and after: 96°C down to 61°C" width="49%">
</p>

## Try it

**1. On any device: quick check.** Open [stetho-delta.vercel.app](https://stetho-delta.vercel.app), tap a symptom (shuts down, battery, slow, hot, crashes, won't charge) and answer two taps. No install.

**2. Sample machines.** Four laptops with real-shaped scans, a simulated live feed and a follow-up scan:

| Sample | Symptom | Finding |
| --- | --- | --- |
| HP Pavilion 15 | Shuts down when it gets hot | 96°C, 6 sudden shutdowns |
| ThinkPad E14 | Dies at 40% battery | 58% battery health, 812 cycles |
| Dell Inspiron | Painfully slow | 93% RAM used, 4% disk free |
| MacBook Air M2 | Dies on battery | 79% battery health, 642 cycles |

**3. Your own laptop.** Paste one line. It's read-only and needs no admin or sudo.

```powershell
# Windows (PowerShell)
irm https://stetho-delta.vercel.app/scan.ps1 | iex
```

```bash
# macOS (Terminal)
curl -fsSL https://stetho-delta.vercel.app/scan.sh | bash
```

Tested on real hardware: on a Zinox Elite (Windows), Stetho found 10 sudden shutdowns and 104 throttling events, with live readings streaming.

## How it works

```mermaid
flowchart LR
  A[Scanner<br/>PowerShell / bash<br/>read-only] -->|scan in URL #hash| B[Analyzer<br/>ranked + ruled-out causes]
  B --> C[Instant screen<br/>OpenUI Lang]
  C --> D[AI rewrite<br/>OpenUI Lang patch]
  D --> E[Renderer]
  E -->|tap / ask / fix| F[Event]
  F --> G[Patch: only the<br/>statements that changed]
  G --> E
  E -->|Query| H[Monid agent<br/>owner reports, parts]
  A -.->|live link 127.0.0.1| I[Live vitals<br/>self-ticking steps]
  I --> E
```

1. **Scan.** The scanner reads sensors, battery reports and system logs:
   - On Windows, sudden shutdowns (Kernel-Power 41), blue screens (BugCheck 1001) and thermal throttling (Kernel-Processor-Power 37).
   - On macOS, the cause of every shutdown in the last 14 days, from the system log.

   It opens Stetho with the results in the link's `#hash`, which browsers never send to a server.
2. **Analyze.** A deterministic analyzer (`lib/analyze.ts`) ranks causes with evidence, rules causes out when the data contradicts them, and keeps a "something the scan can't see" option so it never over-claims.
3. **Instant screen.** An on-device writer (`lib/fallback.ts`) produces the screen in OpenUI Lang in 0 ms.
4. **AI rewrite.** The model rewrites the screen for this person as an OpenUI Lang **patch**, about 8 s on a free OpenUI Cloud model. The patch merges statement by statement as it streams. If the model's output doesn't parse, the instant screen stays, so the demo can't break.
5. **Every tap is a patch.** Answering a question, starting the fix, asking a question or re-scanning sends an event. The model replies with only the statements that changed.
6. **Live Mode.** The scanner keeps a small link open on `127.0.0.1`, guarded by a random token. Temperature, CPU and memory stream into the vitals monitor, and fix steps tick themselves when the readings prove them done (e.g. the top app closed, the power plan switched).
7. **Re-scan.** Stetho compares the new scan with the first and builds the before/after screen.

## OpenUI Lang: screens, not paragraphs

Every screen, patch and answer is OpenUI Lang, written against Stetho's own component library (`lib/schema.ts`, `components/stetho-library.tsx`):

`Screen` · `Vitals` · `Verdict` · `CauseBoard` · `CheckCard` · `Evidence` · `FixPlan` · `Callout` · `PartsCard` · `FieldReports` · `BeforeAfter` · `Handoff` · `Answers` · `Answer` · `Checklist` · `Options` · `Actions` · `Button`

**In numbers:**

- **About 4× smaller:** in one measured session (diagnosis, AI rewrite, one answer), the OpenUI Lang patches came to 3.8 KB, where re-sending each screen as JSON would have taken 14.3 KB.
- **A tap is about 130 B to 1 KB**, instead of a whole 2–3 KB screen.
- **0 ms to the first screen**, then the AI rewrite.

The sidebar shows these numbers live for your own session.

## Monid: an agent on every diagnosis

Stetho's screens call two tools as OpenUI `Query` statements. Both run one general agent loop on [Monid](https://monid.ai) (`lib/monid.ts`):

- **`fieldReports`** runs on every diagnosis. It finds what other owners of *this exact model* reported about *this symptom*. Live examples:
  - HP Support Community, Reddit and iFixit for an HP Pavilion that shuts down
  - Lenovo support pages for a ThinkPad E14 battery drain
  - Dell Community threads for a slow Inspiron
- **`findParts`** runs when a part would fix it, and returns real listings with prices.

**The loop**

1. **discover:** find candidate endpoints for the goal and rank them.
2. **inspect:** read the best endpoint's input schema.
3. **fill:** build the input with simple rules when there's an obvious query field, and with the model otherwise.
4. **run:** call it, polling if it's async. If the endpoint rejects the input, retry once with the other kind of fill, then fail over to the next endpoint.
5. **normalize:** turn the output into report or part cards.

**What the user sees**

- Every Monid card has a **"How the agent found this"** trail. Example:

  ```
  discover "google web search results" → 10 endpoints
  inspect Litescrape/google/search
  run → completed, 4 results · $0.00015
  ```

- The sidebar counts live Monid calls and spend for the session, e.g. *Agent ran 1 live call · $0.00015 spent*.
- Without a key, or if every endpoint fails, the cards show plain search links. They never show invented results.

## Safe by design

- **Read-only.** The scanner installs nothing, changes no settings and needs no admin or sudo. You can read the whole script first: [`/scan.ps1`](https://stetho-delta.vercel.app/scan.ps1) · [`/scan.sh`](https://stetho-delta.vercel.app/scan.sh).
- **Your scan stays in the link.** Only a compact summary goes to the AI, and only when you start a diagnosis.
- **A private live link.** It listens only on `127.0.0.1` behind a random token, and the Windows link closes by itself after 45 minutes.
- **Honest quick check.** Without a scan, odds come from your answers only, the top cause is capped, and no readings are ever invented.

## Run it yourself

```bash
npm install
cp .env.example .env.local
npm run dev      # http://localhost:3000
npm test         # 11 tests: screens, patches, quick check, Monid parsing
```

| Variable | What it does |
| --- | --- |
| `THESYS_API_KEY` | Free OpenUI Cloud key (free models, no card): `npx @openuidev/cli@latest generate-api-key`. |
| `NEBIUS_API_KEY` | Alternative model provider (Nebius Token Factory). |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Any OpenAI-compatible endpoint and model. |
| `OPENUI_BASE_URL` | Override the OpenUI Cloud endpoint. |
| `MONID_API_KEY` | Monid key for owner reports and parts (`monidapi` or `MONIDAPI` also work). |
| `STETHO_OFFLINE=1` | Use only the on-device writer. |

With no keys at all, Stetho still works using its own writer and plain search links.

**Deploy:** import the repo on Vercel, add the variables, deploy. The scan commands use the deployment's own address automatically. `/api/health` reports which model and keys are active.

## Project map

```
app/
  page.tsx                  landing + app: streaming, patch merging, live mode, quick check, re-scan
  api/diagnose/route.ts     streams OpenUI Lang screens and patches, validates, falls back
  api/reports/route.ts      fieldReports tool → Monid (owner reports)
  api/parts/route.ts        findParts tool → Monid (parts and prices)
  api/health/route.ts       model and key status
  scan.ps1/  scan.sh/       serve the scanners with this deployment's URL
components/
  stetho-library.tsx        OpenUI component library (React renderers)
  landing.tsx               landing page sections
  share-card.tsx            before/after share card
  visuals.tsx               scanner ring, live traces
lib/
  schema.ts                 component, action and tool schemas
  prompt.ts                 system prompt from the library, validation
  analyze.ts                scan → vitals, ranked and ruled-out causes, before/after
  fallback.ts               on-device OpenUI Lang writer (screens and patches)
  triage.ts                 quick check from the symptom alone
  fixes.ts                  fix steps per cause, Windows and macOS, beginner and expert
  monid.ts                  Monid agent: discover → inspect → fill → run → normalize
  live.ts                   live vitals and self-verifying steps
  llm.ts                    model calls and free-model fallback chain
  scanner-script.ts         Windows scanner (PowerShell)
  scanner-mac.ts            macOS scanner (bash)
tests/                      screen, patch, quick-check and Monid tests
```

---

<div align="center">

**Built with [OpenUI](https://openui.com) and [Monid](https://monid.ai)** · MIT licensed

*Burn the chat. Keep the answer.*

</div>
