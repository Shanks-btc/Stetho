# Stetho

**Your laptop tells the AI what's wrong. The AI builds the repair screen.**

Stetho is an AI laptop doctor built with [OpenUI](https://openui.com) for the Burn The Chat buildathon (Application track).
Instead of a 600-word chat answer listing nine possible causes, Stetho reads your laptop's real sensors and logs,
then answers with a screen: live readings, ranked causes, one-tap questions and a fix plan you tick off.
Once you've fixed it, you scan again and the numbers prove it worked: **96°C → 61°C ✓**.

## In numbers

- **3.8× smaller:** a full session (diagnosis, one AI rewrite, one question answered) sent 3.8 KB of OpenUI Lang patches. Re-sending each screen as JSON would have been 14.3 KB.
- **A tap is a ~130 B to 1 KB patch** instead of a whole 2–3 KB screen, merged statement by statement as it streams.
- **0 ms to first screen** (on-device writer), then the AI rewrite lands in about 8 s on a free model.
- **Real hardware tested:** a Zinox Elite on Windows (10 sudden shutdowns and 104 throttling events found, live link streaming).

## How it works

1. **Scan.** Windows (PowerShell) or macOS (Terminal):
   ```powershell
   irm https://<your-deployment>/scan.ps1 | iex
   ```
   ```bash
   curl -fsSL https://<your-deployment>/scan.sh | bash
   ```
   On a Mac it reads battery health and cycle count, CPU, memory, disk, login items and the **cause of every
   shutdown in the last 14 days** from the unified log (heat, battery fault, crash), with no sudo.
   The scanner is read-only and needs no admin rights. It reads:
   - CPU load and temperature
   - Battery design vs full-charge capacity and cycle count (`powercfg /batteryreport`)
   - Memory and disk usage
   - Top processes and startup apps
   - Sudden shutdowns (Kernel-Power 41), blue screens (BugCheck 1001) and thermal throttling (Kernel-Processor-Power 37) from the last 14 days

   It then opens Stetho with the scan in the URL `#hash`. Browsers never send the hash to a server.
2. **Analyze.** A deterministic analyzer (`lib/analyze.ts`) ranks causes with evidence, and also shows what the scan
   **ruled out**, so every bar on screen is grounded in a real reading.
3. **Generate the screen.** The model (OpenUI Cloud free models, or Nebius / any OpenAI-compatible endpoint) writes the screen in **OpenUI Lang** using
   Stetho's own component library:
   - `Vitals`, `Verdict`, `CauseBoard`, `CheckCard`
   - `FixPlan`, `Evidence`, `Callout`, `PartsCard`
   - `BeforeAfter`, `Handoff`, `Actions`, `Button`

   It streams in and renders as it arrives.
4. **Patch, don't regenerate.** Every tap is sent as an event: answering a question, starting the fix, ticking the last
   step, switching between beginner and expert, or re-scanning. The model replies with an OpenUI Lang **patch** containing
   only the statements that changed, and the client merges each statement as soon as it's complete
   (`mergeStatements`). Bars move while the rest of the patch is still streaming. The footer shows the real numbers, e.g.
   *last update 210 B of OpenUI Lang · full screen 2.1 KB · same screen as JSON 3.3 KB*.
5. **A Monid agent on every screen.** Stetho's screens call two tools as OpenUI `Query` statements, and both run one
   general agent loop on Monid (`lib/monid.ts`):
   - `fieldReports`: on every diagnosis, the agent searches the web for what other owners of *this exact model*
     report about *this symptom* (e.g. Lenovo support pages, Reddit, iFixit threads for a ThinkPad E14 battery drain).
     The screen shows the laptop's own readings and other owners' reports side by side.
   - `findParts`: when a part would fix the problem, it finds real listings with prices.

   The loop:
   1. **discover** candidate endpoints for the goal and rank them
   2. **inspect** the best one's input schema
   3. fill the input, using simple rules when there's an obvious query field and the model otherwise
   4. **run** it, polling if it's async; if the endpoint rejects the input, retry once with the other kind of fill,
      then fail over to the next endpoint
   5. normalize the output

   Every Monid card has a **"How the agent found this"** trail (e.g. `discover → 10 endpoints · inspect
   Litescrape/google/search · run → 400 · inspect MrScraper/serp/google · run → completed, 4 results · $0.001`). The
   sidebar counts live Monid calls and spend for the session. Without a key, or if every endpoint fails, the cards show
   plain store and forum search links. They never show invented results.
6. **Live Mode.** After the scan, the scanner keeps a small link open on `127.0.0.1` only, guarded by a random
   token. While you fix things, the page streams temperature, CPU and memory into the vitals monitor.
   **Fix steps tick themselves when the readings confirm them** (for example, closing Chrome, switching the
   power plan, plugging in the charger), and "Scan again" re-scans through the link without opening a new tab.
   The sample machines get a simulated feed that responds to the steps you tick.
7. **Ask Stetho.** Type any question ("Can I leave it charging overnight?") and the AI answers by **composing a
   new section of the screen**: an `Answer` with a verdict, plus whatever fits (a `Checklist` against your readings,
   `Options` with rough costs, a `FixPlan`, a warning). The answer is an OpenUI Lang patch, not a chat message.
8. **Instant screens, AI rewrite.** Every screen and patch appears instantly from the on-device writer. The model
   then rewrites it for this person in the background, as an OpenUI Lang patch that merges statement by statement.
9. **Re-scan.** Run the same command again. Stetho compares the new scan with the first one and writes the `BeforeAfter` screen.

The deterministic writer (`lib/fallback.ts`) writes the same OpenUI Lang the model would. It's used when no key is set,
as the reference the model improves on, and as a safety net: if the model's output doesn't parse, the client swaps in
the reference. The demo can't break on stage.

## Try it without Windows

The landing page has three sample machines with matching "after" scans:
- a hot HP Pavilion
- a worn-out ThinkPad battery
- a slow Dell

## Run locally

```bash
npm install
cp .env.example .env.local   # add NEBIUS_API_KEY and MONID_API_KEY (both optional)
npm run dev
npm test
```

| Variable | What it does |
| --- | --- |
| `THESYS_API_KEY` | Free OpenUI Cloud key (free Gemini models, no card). Get it with `npx @openuidev/cli@latest generate-api-key`. |
| `NEBIUS_API_KEY` | Alternative: Nebius Token Factory. With no model key at all, Stetho uses the deterministic writer. |
| `LLM_BASE_URL`, `LLM_MODEL` | Optional: any OpenAI-compatible endpoint or model. By default it picks the best available model on your Nebius account. |
| `MONID_API_KEY` | Live parts and prices. Without it, the parts card links to store searches (no made-up prices). |
| `STETHO_OFFLINE=1` | Force the deterministic writer. |

## Deploy

Import the repo on Vercel, add the env vars, and deploy. The scanner command on the landing page uses the deployment's address automatically.

## Project map

```
app/page.tsx                 the app: streaming, patch merging, re-scan flow, byte meter
app/api/diagnose/route.ts    streams OpenUI Lang (full screen or patch), validates, falls back
app/api/parts/route.ts       findParts tool → Monid
app/api/reports/route.ts     fieldReports tool → Monid (owner reports)
app/scan.ps1/route.ts        serves the Windows scanner with this deployment's URL
components/stetho-library.tsx  OpenUI component library (React renderers)
lib/schema.ts                component + action schemas shared by server and client
lib/prompt.ts                system prompt from the library, examples, validation
lib/analyze.ts               scan → vitals, ranked causes, ruled-out causes
lib/fallback.ts              deterministic OpenUI Lang writer (screens + patches)
lib/fixes.ts                 fix steps per cause, beginner and expert wording
lib/monid.ts                 Monid discover → inspect → run → normalize
lib/scanner-script.ts        the Windows (PowerShell) scanner
lib/scanner-mac.ts           the macOS (bash) scanner
```

MIT licensed.
