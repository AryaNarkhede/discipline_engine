/* ─── Coach (AI) responses ─────────────────────────────────────
   Pre-written realistic responses keyed to mock data.
   Swap `askCoach` for a real Claude API call when ready.
   ────────────────────────────────────────────────────────────── */

const COACH_RESPONSES = {
  'Why was Tuesday unproductive?': `Looking at your Tuesday data, I notice a few patterns:

📊 **Context switches were 2× your daily average** — you bounced between Slack, Gmail, and VS Code 14 times. Each switch costs ~23 minutes of recovery time.

🕐 **Your deep work didn't start until 11:30 AM** — your best focus window (9-11 AM) was spent in communication tools.

**Suggestion:** Try blocking 9-11 AM as "no-chat" time on Tuesdays. Even one protected 90-minute block could boost your focus score by 15-20 points.`,

  'When do I focus best?': `Based on your 14-day data, here's your focus rhythm:

🌅 **Peak focus: 9:00 – 11:30 AM** — Your average session length is 42 minutes during this window, vs. 18 minutes in the afternoon.

📉 **Post-lunch dip: 1:00 – 2:30 PM** — Focus score drops ~30% here. This is normal (circadian rhythm).

🌙 **Second wind: 4:00 – 5:30 PM** — You often get a solid 35-minute block here.

**Experiment:** Schedule your hardest task for 9 AM and use the post-lunch dip for email/Slack.`,

  'How can I improve my streak?': `Your current streak is strong! Here's how to protect it:

🔥 **Your streak threshold is ~${60}% of your trailing median** — that's roughly 85 minutes of focused work per day.

✅ **What's working:** Morning deep work blocks are your most reliable source.

⚠️ **Risk days:** Wednesdays (lots of meetings) and Fridays (early wrap-up). 

**Tip:** Start each day with a 25-minute focus session. That gives you a 30-minute buffer against meeting-heavy days.`,

  'What should I work on today?': `Based on your patterns and quest progress:

1. 🎯 **Start a 25-min focus session now** — it'll knock out your "Morning Focus" quest and build momentum.

2. 📊 **You're 35 minutes from completing "Deep Dive"** — two more focused blocks and you'll earn 120 XP + 15 Sparks.

3. ⚔️ **Boss Fight progress:** You're 45 minutes from victory. One strong afternoon session could clinch it!

**Priority:** Focus session → Boss fight task → Then check Slack around 11:30.`,

  default: `Great question! Let me analyze your recent data...

📈 **Overall trend:** Your focus score has improved 12% over the past week. The morning deep-work routine is paying off.

💡 **One thing I'd try:** You tend to check Slack first thing — even delaying that by 30 minutes correlates with 20% longer focus sessions in your data.

Want me to dig deeper into any specific day or pattern?`,
};

const WEEKLY_REVIEW = {
  wentWell: 'Your morning focus blocks averaged 38 minutes — up from 28 minutes two weeks ago. Three days hit 90+ focus scores.',
  patternFound: 'Context switches spike after 2 PM, especially on days with >3 meetings. Your brain seems to stay in "reactive mode" after synchronous communication.',
  experiment: 'This week, try "Meeting-Free Mornings" on Tuesday and Thursday. Block 9 AM–12 PM and track whether your afternoon context switches also decrease.',
};

const SUGGESTED_PROMPTS = [
  'Why was Tuesday unproductive?',
  'When do I focus best?',
  'How can I improve my streak?',
  'What should I work on today?',
];

/**
 * askCoach — swap this for a real Claude API call.
 * @param {Array} messages — chat history [{role: 'user'|'assistant', content: string}]
 * @param {Object} summary — aggregated activity summary for context
 * @returns {Promise<string>} — coach response
 */
export async function askCoach(messages, summary = {}) {
  // Simulate network delay
  await new Promise(r => setTimeout(r, 800 + Math.random() * 600));

  const lastUserMsg = messages.filter(m => m.role === 'user').pop()?.content ?? '';

  // Match to pre-written responses
  const key = Object.keys(COACH_RESPONSES).find(k =>
    lastUserMsg.toLowerCase().includes(k.toLowerCase().slice(0, 20))
  );

  return COACH_RESPONSES[key] || COACH_RESPONSES.default;
}

export { WEEKLY_REVIEW, SUGGESTED_PROMPTS };
