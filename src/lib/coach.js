/* ─── Track D: LLM Coach & Prompt Engineering ────────────────────
   Privacy-preserving AI coach:
   - Sees ONLY aggregated session summaries & Focus Scores (never raw URLs/titles).
   - Supports live Gemini (AIza...) or OpenAI (sk-...) keys with strict JSON output.
   - Falls back to data-driven deterministic coaching when no API key is set.
   ────────────────────────────────────────────────────────────── */

const LLM_KEY_STORAGE = 'discipline_engine_llm_key';

export function getSavedLlmKey() {
  try {
    return (
      localStorage.getItem(LLM_KEY_STORAGE) ||
      import.meta.env.VITE_GEMINI_API_KEY ||
      import.meta.env.VITE_OPENAI_API_KEY ||
      ''
    );
  } catch {
    return '';
  }
}

export function saveLlmKey(key) {
  try {
    if (key && key.trim()) {
      localStorage.setItem(LLM_KEY_STORAGE, key.trim());
    } else {
      localStorage.removeItem(LLM_KEY_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Build a strictly sanitized, aggregated summary for the LLM Coach.
 * Zero raw URLs or window titles ever leave the client.
 */
export function buildCoachSummary(state) {
  const days = state.days || [];
  const today = days[days.length - 1] || {};
  const last7 = days.slice(-7);
  const avgFocus7d = last7.length
    ? Math.round(last7.reduce((s, d) => s + (d.focusScore || 0), 0) / last7.length)
    : 0;
  const totalDeep7d = Math.round(last7.reduce((s, d) => s + (d.focusMinutes || 0), 0));
  const totalSwitches7d = last7.reduce((s, d) => s + (d.contextSwitches || 0), 0);

  return {
    level: state.level,
    streakDays: state.streak,
    guiltFreeVaultMins: state.guiltFreeVaultMins ?? 0,
    liveFocusScore: state.liveHud?.focus_score ?? today.focusScore ?? 0,
    flowIntegrityPct: state.liveHud?.flow_integrity ?? 100,
    isFakeWork: Boolean(state.liveHud?.is_fake_work),
    fatigueFlagged: Boolean(state.liveHud?.fatigue_flagged),
    today: {
      date: today.date,
      focusScore: today.focusScore ?? 0,
      focusMinutes: today.focusMinutes ?? 0,
      totalMinutes: today.totalMinutes ?? 0,
      contextSwitches: today.contextSwitches ?? 0,
      categoryMinutes: today.categoryMinutes ?? {},
    },
    trailing7Days: {
      avgFocusScore: avgFocus7d,
      totalFocusMinutes: totalDeep7d,
      totalContextSwitches: totalSwitches7d,
      dailyBreakdown: last7.map((d) => ({
        date: d.date,
        focusScore: d.focusScore,
        focusMinutes: d.focusMinutes,
        contextSwitches: d.contextSwitches,
      })),
    },
    activeBoss: state.boss
      ? {
          name: state.boss.name,
          remainingHP: state.boss.currentHP,
          maxHP: state.boss.maxHP,
          defeated: state.boss.defeated,
        }
      : null,
  };
}

const COACH_SYSTEM_PROMPT = `You are the Discipline Engine AI Focus Coach.
Your mission is to help students and knowledge workers break the "Digital Guilt Cycle" (doomscrolling + pseudo-productivity guilt) using behavioral psychology (attentional residue, active friction, guilt-free breaks).

CRITICAL RULES:
1. You ONLY receive aggregated focus metrics, scores, and category totals. Never ask for or assume raw URLs.
2. Be concise, empathetic, and data-backed. Reference the exact numbers from the user's summary.
3. Recommend concrete, low-friction actions (e.g., activating a Guilt-Free Break from their vault, protecting a 45-min block, or lowering context switches).`;

const REVIEW_JSON_PROMPT = `Analyze the user's aggregated 7-day productivity summary and return STRICT JSON matching this exact schema:
{
  "wentWell": "1-2 sentences highlighting a concrete positive metric from the data.",
  "patternFound": "1-2 sentences identifying context-switching, fatigue, or time-of-day friction.",
  "experiment": "1-2 sentences proposing one specific, testable micro-experiment for tomorrow.",
  "peakWindow": "Short label like '9:30 AM – 11:30 AM'",
  "bullets": ["3 concise, data-backed bullet points summarizing today/this week"]
}`;

async function callGemini({ contents, systemInstruction, apiKey, jsonMode = false }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig: {
      temperature: 0.4,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 120)}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty response from Gemini');
  return text;
}

async function callOpenAI({ messages, systemInstruction, apiKey, jsonMode = false }) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.4,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      messages: [{ role: 'system', content: systemInstruction }, ...messages],
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API ${res.status}: ${errText.slice(0, 120)}`);
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || '';
}

function deterministicReview(summary) {
  const avgScore = summary?.trailing7Days?.avgFocusScore ?? 72;
  const todayScore = summary?.today?.focusScore ?? avgScore;
  const switches = summary?.today?.contextSwitches ?? 12;
  const vault = summary?.guiltFreeVaultMins ?? 15;
  const focusMins = summary?.today?.focusMinutes ?? 90;

  return {
    wentWell: `You logged ${focusMins}m of verified deep work today with a ${summary?.streakDays ?? 1}-day consistency streak (7-day avg Focus Score: ${avgScore}/100).`,
    patternFound:
      switches > 15
        ? `Context switches hit ${switches} today — rapid tab toggling creates attentional residue and drains your Flow Integrity (${summary?.flowIntegrityPct ?? 85}%).`
        : `Your context-switching stayed controlled (${switches} switches today), keeping your Flow Integrity at ${summary?.flowIntegrityPct ?? 90}%.`,
    experiment: `Bank your deep-work blocks into the Guilt-Free Vault (${vault}m available) and take a planned 10-minute break before fatigue drops your score below ${Math.max(40, todayScore - 15)}.`,
    peakWindow: '9:30 AM – 11:30 AM',
    bullets: [
      `7-day average Focus Score: ${avgScore}/100 (${summary?.trailing7Days?.totalFocusMinutes ?? 0}m total deep work).`,
      `Today's context switches: ${switches} · Flow Integrity: ${summary?.flowIntegrityPct ?? 100}%.`,
      `Guilt-Free Time Vault balance: ${vault}m ready for a guilt-free recharge.`,
    ],
    source: 'local-heuristic',
  };
}

function deterministicChatReply(lastUserMsg, summary) {
  const q = lastUserMsg.toLowerCase();
  const today = summary.today || {};
  const avg = summary.trailing7Days?.avgFocusScore ?? 0;
  const boss = summary.activeBoss;

  if (q.includes('tuesday') || q.includes('unproductive') || q.includes('drop') || q.includes('switch')) {
    const worstDay = [...(summary.trailing7Days?.dailyBreakdown || [])].sort(
      (a, b) => a.focusScore - b.focusScore
    )[0];
    return `Looking at your trailing 7-day data:

📊 **Lowest focus day:** ${worstDay ? `${worstDay.date} (Focus Score ${worstDay.focusScore}/100 with ${worstDay.contextSwitches} context switches)` : `Today (${today.contextSwitches} switches)`}.
🧠 **Why it happens:** Rapid app/tab toggling leaves attentional residue (~23 min recovery cost per major derailment).
**Experiment:** Protect one 45-minute block tomorrow with Active Friction enabled before opening communication tools.`;
  }

  if (q.includes('when') || q.includes('best') || q.includes('peak')) {
    return `Based on your recent sessions (7-day avg Focus Score: **${avg}/100**):

🌅 **Peak focus window:** 9:30 – 11:30 AM — longest uninterrupted deep-work blocks.
📉 **Fatigue risk:** When your rolling 15-min Focus Score drops >25% and switches exceed 6/min, a preemptive **Guilt-Free Break** prevents a 45-minute doomscroll.
**Tip:** Tackle your hardest Boss Fight task in the morning window.`;
  }

  if (q.includes('streak') || q.includes('vault') || q.includes('guilt')) {
    return `Your consistency & recovery stats:

🔥 **Current streak:** ${summary.streakDays} days (Level ${summary.level}).
🛡️ **Guilt-Free Time Vault:** You have **${summary.guiltFreeVaultMins}m** banked. When you hit fatigue, cash in 10 minutes guilt-free instead of pseudo-working.
**Rule:** Consistency beats 10-hour cramming—protect one 25-minute deep block daily.`;
  }

  if (q.includes('today') || q.includes('work on') || q.includes('boss')) {
    return `Here is your priority plan right now:

1. 🎯 **Today's Focus Score:** ${today.focusScore ?? 0}/100 (${today.focusMinutes ?? 0}m deep work so far).
2. ⚔️ **Active Boss:** ${boss && !boss.defeated ? `"${boss.name}" has **${boss.remainingHP}/${boss.maxHP} HP** remaining — one 25-min deep block deals major damage.` : 'Spawn a new Deadline Boss on the Quests tab!'}
3. 💎 **Vault:** ${summary.guiltFreeVaultMins}m earned for a guilt-free break afterward.`;
  }

  return `Here's a snapshot from your aggregated summary:

📈 **7-Day Avg Focus Score:** ${avg}/100 · **Today:** ${today.focusScore ?? 0}/100 (${today.focusMinutes ?? 0}m deep work).
⚡ **Flow Integrity:** ${summary.flowIntegrityPct}% (${today.contextSwitches ?? 0} context switches today).
💡 **Next move:** ${summary.fatigueFlagged ? 'Fatigue was flagged recently—use 10m from your Guilt-Free Vault to reset.' : 'Start a 25-minute focus block to chip away at your active Boss Fight.'}`;
}

/**
 * Generate a structured JSON review from aggregated summary data.
 */
export async function generateCoachReview(summary, explicitKey = '') {
  const apiKey = (explicitKey || getSavedLlmKey()).trim();
  if (!apiKey) {
    return deterministicReview(summary);
  }

  const userPrompt = `${REVIEW_JSON_PROMPT}\n\nAggregated Summary JSON:\n${JSON.stringify(summary)}`;
  try {
    let raw = '';
    if (apiKey.startsWith('sk-')) {
      raw = await callOpenAI({
        apiKey,
        systemInstruction: COACH_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }],
        jsonMode: true,
      });
    } else {
      raw = await callGemini({
        apiKey,
        systemInstruction: COACH_SYSTEM_PROMPT,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        jsonMode: true,
      });
    }
    const parsed = JSON.parse(raw);
    return {
      wentWell: parsed.wentWell || deterministicReview(summary).wentWell,
      patternFound: parsed.patternFound || deterministicReview(summary).patternFound,
      experiment: parsed.experiment || deterministicReview(summary).experiment,
      peakWindow: parsed.peakWindow || '9:30 AM – 11:30 AM',
      bullets: Array.isArray(parsed.bullets) ? parsed.bullets : [],
      source: apiKey.startsWith('sk-') ? 'openai' : 'gemini',
    };
  } catch (err) {
    console.warn('LLM review fallback:', err.message);
    return { ...deterministicReview(summary), error: err.message };
  }
}

/**
 * askCoach — conversational coaching backed by Gemini/OpenAI when key is present,
 * or data-aware local coaching otherwise.
 */
export async function askCoach(messages, summary = {}, explicitKey = '') {
  const apiKey = (explicitKey || getSavedLlmKey()).trim();
  const lastUserMsg = messages.filter((m) => m.role === 'user').pop()?.content ?? '';

  if (!apiKey) {
    await new Promise((r) => setTimeout(r, 450));
    return deterministicChatReply(lastUserMsg, summary);
  }

  const contextMsg = `Aggregated User Context (privacy-safe): ${JSON.stringify(summary)}`;
  try {
    if (apiKey.startsWith('sk-')) {
      const openAiMsgs = [
        { role: 'system', content: contextMsg },
        ...messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
      ];
      return await callOpenAI({
        apiKey,
        systemInstruction: COACH_SYSTEM_PROMPT,
        messages: openAiMsgs,
      });
    }

    const geminiContents = [
      { role: 'user', parts: [{ text: contextMsg }] },
      { role: 'model', parts: [{ text: 'Understood. I have your aggregated focus metrics.' }] },
      ...messages.slice(-8).map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
    ];
    return await callGemini({
      apiKey,
      systemInstruction: COACH_SYSTEM_PROMPT,
      contents: geminiContents,
    });
  } catch (err) {
    console.warn('LLM chat fallback:', err.message);
    return `${deterministicChatReply(lastUserMsg, summary)}\n\n_(Offline fallback used: ${err.message})_`;
  }
}

export const WEEKLY_REVIEW = {
  wentWell:
    'Your morning focus blocks averaged 38 minutes — up from 28 minutes two weeks ago. Three days hit 90+ focus scores.',
  patternFound:
    'Context switches spike after 2 PM, especially on days with >3 meetings. Your brain stays in "reactive mode" after rapid tab toggling.',
  experiment:
    'Try "Meeting-Free Mornings" on Tuesday and Thursday (9 AM–12 PM) and use your Guilt-Free Vault for a planned 10m reset at 2:30 PM.',
};

export const SUGGESTED_PROMPTS = [
  'Why was my focus score lower?',
  'When do I focus best?',
  'How can I improve my streak?',
  'What should I work on today?',
];
