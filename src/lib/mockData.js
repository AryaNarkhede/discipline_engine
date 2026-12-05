/* ─── Mock data generator ──────────────────────────────────────
   Generates 14 days of realistic productivity data on first load.
   ────────────────────────────────────────────────────────────── */

import { calcXP, focusMultiplier, levelFromTotalXP, computeMedian, focusScore } from './gamification';

// ── App definitions ──────────────────────────────────────────
export const APPS = [
  { name: 'VS Code', icon: '💻', category: 'Deep work' },
  { name: 'Figma', icon: '🎨', category: 'Deep work' },
  { name: 'Terminal', icon: '⬛', category: 'Deep work' },
  { name: 'Slack', icon: '💬', category: 'Communication' },
  { name: 'Gmail', icon: '📧', category: 'Communication' },
  { name: 'Zoom', icon: '📹', category: 'Communication' },
  { name: 'Notion', icon: '📝', category: 'Learning' },
  { name: 'Docs', icon: '📄', category: 'Learning' },
  { name: 'YouTube', icon: '▶️', category: 'Distraction' },
  { name: 'Reddit', icon: '🔴', category: 'Distraction' },
  { name: 'Twitter', icon: '🐦', category: 'Distraction' },
];

export const CATEGORY_COLORS = {
  'Deep work': '#6366f1',
  Communication: '#22d3ee',
  Learning: '#a78bfa',
  Distraction: '#f87171',
};

// ── Random helpers ───────────────────────────────────────────
function rand(min, max) {
  return Math.random() * (max - min) + min;
}
function randInt(min, max) {
  return Math.floor(rand(min, max + 1));
}
function pick(arr) {
  return arr[randInt(0, arr.length - 1)];
}

// ── Generate a single day of activity blocks ─────────────────
function generateDayBlocks(date, isWeekend) {
  const blocks = [];
  // Work hours 8-18, fewer on weekends
  const startHour = isWeekend ? 10 : 8;
  const endHour = isWeekend ? 14 : 18;
  let hour = startHour;

  while (hour < endHour) {
    const duration = randInt(10, 55); // minutes
    // Weight toward deep work during work hours
    let app;
    const r = Math.random();
    if (hour >= 9 && hour <= 12) {
      // Morning: heavy deep work
      app = r < 0.55 ? pick(APPS.filter(a => a.category === 'Deep work'))
        : r < 0.75 ? pick(APPS.filter(a => a.category === 'Communication'))
          : r < 0.88 ? pick(APPS.filter(a => a.category === 'Learning'))
            : pick(APPS.filter(a => a.category === 'Distraction'));
    } else if (hour >= 13 && hour <= 15) {
      // Afternoon slump
      app = r < 0.3 ? pick(APPS.filter(a => a.category === 'Deep work'))
        : r < 0.55 ? pick(APPS.filter(a => a.category === 'Communication'))
          : r < 0.75 ? pick(APPS.filter(a => a.category === 'Learning'))
            : pick(APPS.filter(a => a.category === 'Distraction'));
    } else {
      app = r < 0.4 ? pick(APPS.filter(a => a.category === 'Deep work'))
        : r < 0.65 ? pick(APPS.filter(a => a.category === 'Communication'))
          : r < 0.8 ? pick(APPS.filter(a => a.category === 'Learning'))
            : pick(APPS.filter(a => a.category === 'Distraction'));
    }

    blocks.push({
      app: app.name,
      icon: app.icon,
      category: app.category,
      startHour: hour,
      startMinute: randInt(0, 59),
      duration,
    });

    hour += duration / 60 + rand(0.05, 0.3); // small gaps
  }

  return blocks;
}

// ── Generate full 14 days ────────────────────────────────────
export function generateMockData() {
  const days = [];
  const today = new Date();
  let totalXP = 0;

  for (let i = 13; i >= 0; i--) {
    const date = new Date(today);
    date.setDate(date.getDate() - i);
    const dayOfWeek = date.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const blocks = generateDayBlocks(date, isWeekend);

    // Compute day stats
    const categoryMinutes = { 'Deep work': 0, Communication: 0, Learning: 0, Distraction: 0 };
    let totalMinutes = 0;
    let contextSwitches = 0;
    let lastCategory = null;

    blocks.forEach(b => {
      categoryMinutes[b.category] += b.duration;
      totalMinutes += b.duration;
      if (lastCategory && lastCategory !== b.category) contextSwitches++;
      lastCategory = b.category;
    });

    const focusMinutes = categoryMinutes['Deep work'] + categoryMinutes['Learning'];
    const avgSession = blocks.length > 0 ? totalMinutes / blocks.length : 0;
    const score = focusScore(avgSession, contextSwitches, totalMinutes);

    // Compute XP for the day
    let dayXP = 0;
    let activeHours = 0;
    blocks.forEach(b => {
      const fm = focusMultiplier(b.duration, contextSwitches / (totalMinutes / 60));
      const xp = calcXP({
        activeMinutes: b.duration,
        focusMult: fm,
        category: b.category,
        intentional: Math.random() > 0.5,
        activeHoursToday: activeHours,
      });
      dayXP += xp;
      activeHours += b.duration / 60;
    });

    totalXP += dayXP;

    days.push({
      date: date.toISOString().split('T')[0],
      dayOfWeek,
      blocks,
      categoryMinutes,
      totalMinutes,
      focusMinutes,
      contextSwitches,
      focusScore: score,
      xpEarned: dayXP,
      totalXPSoFar: totalXP,
    });
  }

  // Compute streaks
  const focusMinArr = days.map(d => d.focusMinutes);
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const median = computeMedian(focusMinArr.slice(0, i + 1));
    if (days[i].focusMinutes >= median * 0.6) {
      streak++;
    } else {
      break;
    }
  }

  const levelInfo = levelFromTotalXP(totalXP);

  return {
    days,
    totalXP,
    streak,
    sparks: Math.floor(totalXP / 50),
    freezeTokens: 2,
    ...levelInfo,
  };
}

// ── Heatmap data (hours × weekdays) ──────────────────────────
export function buildHeatmapData(days) {
  // 7 weekdays × 24 hours, value = avg focus minutes
  const grid = [];
  const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  for (let hour = 6; hour <= 20; hour++) {
    for (let dow = 0; dow < 7; dow++) {
      const matchingDays = days.filter(d => {
        const dDow = d.dayOfWeek ?? new Date(`${d.date}T12:00:00`).getDay();
        return dDow === dow;
      });
      let totalFocus = 0;
      let count = 0;
      matchingDays.forEach(d => {
        (d.blocks || []).forEach(b => {
          if (Math.floor(b.startHour) === hour && (b.category === 'Deep work' || b.category === 'Learning')) {
            totalFocus += b.duration;
            count++;
          }
        });
      });
      grid.push({
        day: weekdayNames[dow],
        hour: `${hour}:00`,
        hourNum: hour,
        dayNum: dow,
        value: count > 0 ? Math.round(totalFocus / matchingDays.length) : 0,
      });
    }
  }
  return grid;
}

// ── Squad (fake teammates) ───────────────────────────────────
export const SQUAD_MEMBERS = [
  { name: 'Arya', avatar: '🧑‍💻', goalPct: 92, role: 'Frontend' },
  { name: 'Kasi', avatar: '👩‍🎨', goalPct: 87, role: 'Design' },
  { name: 'Sai', avatar: '🧑‍🔬', goalPct: 78, role: 'Data' },
  { name: 'Rushikesh', avatar: '👨‍💼', goalPct: 71, role: 'PM' },
  { name: 'Aditya', avatar: '👩‍💻', goalPct: 65, role: 'Backend' },
  { name: 'Anurag', avatar: '🧑‍🔧', goalPct: 60, role: 'DevOps' },
  { name: 'Raghunath', avatar: '👨‍🏫', goalPct: 55, role: 'QA' },
  { name: 'Arun', avatar: '🧑‍💼', goalPct: 50, role: 'Full Stack' },
];

// ── Quest definitions ────────────────────────────────────────
export function generateQuests(todayData) {
  const fm = todayData?.focusMinutes ?? 0;
  return {
    daily: [
      {
        id: 'q1',
        title: 'Morning Focus',
        description: 'Complete a 25-minute focus session before noon',
        difficulty: 'easy',
        xpReward: 50,
        sparksReward: 5,
        progress: Math.min(fm > 25 ? 100 : (fm / 25) * 100, 100),
        completed: fm >= 25,
      },
      {
        id: 'q2',
        title: 'Deep Dive',
        description: 'Two 45-minute deep work blocks',
        difficulty: 'medium',
        xpReward: 120,
        sparksReward: 15,
        progress: Math.min((fm / 90) * 100, 100),
        completed: fm >= 90,
      },
      {
        id: 'q3',
        title: 'Distraction-Free Streak',
        description: 'Keep distraction time under 15 minutes today',
        difficulty: 'stretch',
        xpReward: 200,
        sparksReward: 25,
        progress: todayData ? Math.min(100, ((15 - Math.min(todayData.categoryMinutes?.Distraction ?? 0, 15)) / 15) * 100) : 0,
        completed: (todayData?.categoryMinutes?.Distraction ?? 100) <= 15,
      },
    ],
    weekly: {
      id: 'qw1',
      title: 'Consistency Champion',
      description: 'Maintain a focus score above 60 for 5 days this week',
      xpReward: 500,
      sparksReward: 50,
      progress: 60,
      completed: false,
    },
  };
}
