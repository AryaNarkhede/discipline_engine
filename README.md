# Discipline Engine 🔥

**Gamified productivity tracker with AI coaching** — a clickable prototype for stakeholder demos.

![React](https://img.shields.io/badge/React-19-61DAFB)
![Vite](https://img.shields.io/badge/Vite-8-646CFF)
![Tailwind](https://img.shields.io/badge/Tailwind-4-38BDF8)

---

## Quick Start

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

For real Windows activity, run the recorder in a second PowerShell terminal from the repository root.

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r local_core/requirements.txt
.\.venv\Scripts\python -m local_core.run --no-sync
```

On **Today**, **Recorded activity** shows the saved sample count and latest event time. The recorder normally saves a sample about every 15 seconds or when the foreground app changes. The dashboard checks every five seconds. Leave **Simulate Activity** off to see device readings. The recorder stores samples locally with this command. Account history and gamification use the cloud backend when signed in.

## Screens

| Screen | Description |
|--------|-------------|
| **Today** | Live activity tracker, XP bar, focus gauge, 25-min focus sessions (60× speed in demo) |
| **Quests** | 3 daily + 1 weekly quest with progress bars, plus a boss fight card |
| **Coach** | Chat UI with pre-written AI responses, weekly review, suggested prompts |
| **Insights** | Focus heatmap, category bar chart, 14-day focus score trend |
| **Squad** | Leaderboard of 5 teammates (% of personal goal), co-op boss bar |
| **Privacy** | Category toggles, blocklist, pause button, "what the coach sees" panel |

## Demo Features

- **Simulate Activity** — Cycles through realistic apps (VS Code, Figma, Slack, YouTube…) every 3 seconds
- **Focus Session** — 25-minute countdown at 60× speed (~25 seconds real time). Ends with a reward modal showing XP breakdown and confetti on level-up
- **Reset Demo** — Bottom of sidebar. Regenerates all 14 days of mock data
- **LocalStorage** — All state persists across reloads

## Gamification Rules (`src/lib/gamification.js`)

```
XP = active_minutes × focus_multiplier(0.5-2.0) × category_weight × intent(1.0|1.25) × fatigue_factor
```

- **Fatigue**: Full XP ≤ 4h/day, half XP ≤ 6h, then zero
- **Level**: `xp_to_next(n) = 100 × n^1.5`
- **Streak**: Daily focused minutes ≥ 60% of trailing median
- **Distraction**: 0 XP, never subtracts

## Swapping the Coach for a Real LLM

Replace the `askCoach` function in `src/lib/coach.js`:

```js
export async function askCoach(messages, summary) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ messages, summary }),
  });
  const data = await response.json();
  return data.content;
}
```

## Tech Stack

- **React 19** + **Vite 8** — fast dev server & HMR
- **Tailwind CSS 4** — utility-first styling with custom dark theme
- **Recharts** — charts and data visualisation
- **Framer Motion** — smooth animations
- **Lucide React** — consistent icon set
- **canvas-confetti** — level-up celebrations
