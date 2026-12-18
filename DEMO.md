# Demo video (about 60 seconds)

Record at 1080p with the browser zoomed to about 110%. Use the **hot laptop** sample if your own laptop is healthy.

| Time | Show | Say (or caption) |
| --- | --- | --- |
| 0–6s | A typical chat answer: a wall of text | "Ask an AI why your laptop shuts down and you get 600 words and nine guesses." |
| 6–14s | PowerShell: paste `irm …/scan.ps1 \| iex`, the coloured readings appear | "Stetho reads your actual laptop: temperature, battery wear, crash logs." |
| 14–24s | The browser opens and the diagnosis screen streams in (gauges fill, causes rank) | "Then it answers with a screen, not text. Every number comes from the scan, including what it ruled out." |
| 24–32s | Tap "On a bed or my lap". The bar jumps to 92% ✓ and the footer shows the patch size | "Answer with a tap. Only what changed is sent: a few hundred bytes of OpenUI Lang." |
| 32–38s | Toggle Beginner → Expert. Evidence log and commands appear | "Same diagnosis, written for an expert." |
| 38–48s | "Fix the overheating" → fix plan, tick steps, the Monid parts card loads with prices | "A fix plan you tick off, and real parts found live through Monid." |
| 48–58s | "Scan again" → before/after: 96°C → 61°C ✓, screen turns green | "Then scan again. Measured, not guessed." |
| 58–60s | Logo plus the URL | "Stetho. Built with OpenUI." |

# Post for X / LinkedIn (tag @openuidev)

I built Stetho with @openuidev for #BurnTheChat 🔥

Ask an AI why your laptop keeps shutting down and you get 600 words and 9 guesses.

Stetho reads your actual laptop instead: temperature, battery wear, crash logs. Then it answers with a repair screen.

🩺 Live readings and ranked causes, including what the scan ruled out
👆 Answer with one tap. Only the changed part of the screen is sent (~200 B of OpenUI Lang vs a 3 KB JSON screen)
🔧 A fix plan you tick off, plus real parts and prices found live through Monid
✅ Scan again and the numbers prove the fix: 96°C → 61°C

Try it: <your-vercel-url>
Code: https://github.com/Shanks-btc/Stetho
