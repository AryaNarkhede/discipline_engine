import { useState, useRef, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Brain,
  Send,
  Sparkles,
  TrendingUp,
  Lightbulb,
  AlertCircle,
  KeyRound,
  RefreshCw,
  Clock,
} from 'lucide-react';
import { useStore } from '../lib/store';
import {
  askCoach,
  buildCoachSummary,
  generateCoachReview,
  getSavedLlmKey,
  saveLlmKey,
  WEEKLY_REVIEW,
  SUGGESTED_PROMPTS,
} from '../lib/coach';

function ChatBubble({ message, index }) {
  const isUser = message.role === 'user';
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.04, 0.3) }}
      className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-4`}
    >
      <div
        className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed
          ${isUser
            ? 'bg-forge-accent text-white rounded-br-md'
            : 'bg-forge-surface-2 text-forge-text border border-forge-border rounded-bl-md'
          }`}
      >
        <div className="whitespace-pre-line">{message.content}</div>
      </div>
    </motion.div>
  );
}

export default function CoachPage() {
  const { state, dispatch } = useStore();
  const [input, setInput] = useState('');
  const [llmKey, setLlmKey] = useState(() => getSavedLlmKey());
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [review, setReview] = useState(() => ({ ...WEEKLY_REVIEW, peakWindow: '9:30 AM – 11:30 AM', bullets: [], source: 'default' }));
  const [reviewLoading, setReviewLoading] = useState(false);
  const [customReviewSet, setCustomReviewSet] = useState(false);
  const chatEndRef = useRef(null);

  const summary = useMemo(() => buildCoachSummary(state), [state]);

  useEffect(() => {
    if (!customReviewSet && state.coachInsights?.length > 0) {
      const latest = state.coachInsights[0];
      setReview({
        wentWell: `Tracked avg Focus Score: ${latest.avg_focus_score}/100 (${latest.date}).`,
        patternFound:
          latest.fatigue_window && latest.fatigue_window !== 'None detected'
            ? `Fatigue detected at ${latest.fatigue_window}: ${latest.summary_text}`
            : latest.summary_text,
        experiment: latest.experiment_suggestion,
        peakWindow: '9:30 AM – 11:30 AM',
        bullets: [],
        source: 'track-c',
      });
    }
  }, [state.coachInsights, customReviewSet]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [state.chatMessages.length]);

  const handleGenerateReview = async () => {
    setReviewLoading(true);
    try {
      const result = await generateCoachReview(summary, llmKey);
      setReview(result);
      setCustomReviewSet(true);
    } finally {
      setReviewLoading(false);
    }
  };

  const handleSaveKey = (e) => {
    e.preventDefault();
    saveLlmKey(llmKey);
    setShowKeyInput(false);
  };

  const handleSend = async (text) => {
    const msg = text || input.trim();
    if (!msg || state.coachLoading) return;

    dispatch({ type: 'ADD_CHAT_MESSAGE', payload: { role: 'user', content: msg } });
    dispatch({ type: 'SET_COACH_LOADING', payload: true });
    setInput('');

    const allMessages = [...state.chatMessages, { role: 'user', content: msg }];
    const response = await askCoach(allMessages, summary, llmKey);

    dispatch({ type: 'ADD_CHAT_MESSAGE', payload: { role: 'assistant', content: response } });
    dispatch({ type: 'SET_COACH_LOADING', payload: false });
  };

  const activeLlmLabel = llmKey
    ? llmKey.startsWith('sk-')
      ? 'OpenAI Live'
      : 'Gemini Live'
    : 'Smart Local Coach';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:h-[calc(100vh-120px)]">
      {/* Chat */}
      <div className="lg:col-span-2 flex flex-col bg-forge-surface border border-forge-border rounded-2xl overflow-hidden">
        {/* Chat header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-forge-border">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-forge-accent to-purple-500 flex items-center justify-center">
              <Brain size={20} className="text-white" />
            </div>
            <div>
              <h2 className="font-semibold flex items-center gap-2">
                Focus Coach
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-forge-accent/15 text-forge-accent-light font-medium">
                  {activeLlmLabel}
                </span>
              </h2>
              <p className="text-xs text-forge-text-muted">
                Sees only aggregated Focus Scores & session summaries (zero raw URLs)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowKeyInput((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-forge-surface-2 border border-forge-border text-xs text-forge-text-muted hover:text-forge-text transition cursor-pointer"
          >
            <KeyRound size={13} />
            {llmKey ? 'API Key Set' : 'Add LLM Key'}
          </button>
        </div>

        {showKeyInput && (
          <form
            onSubmit={handleSaveKey}
            className="px-6 py-3 bg-forge-surface-2/60 border-b border-forge-border flex flex-wrap gap-2 items-center"
          >
            <input
              type="password"
              value={llmKey}
              onChange={(e) => setLlmKey(e.target.value)}
              placeholder="Paste Gemini (AIza...) or OpenAI (sk-...) key for live LLM calls"
              className="flex-1 min-w-[220px] bg-forge-bg border border-forge-border rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-forge-accent"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-forge-accent text-white text-xs font-medium cursor-pointer"
            >
              Save
            </button>
          </form>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {state.chatMessages.map((msg, i) => (
            <ChatBubble key={i} message={msg} index={i} />
          ))}
          {state.coachLoading && (
            <div className="flex justify-start mb-4">
              <div className="bg-forge-surface-2 border border-forge-border rounded-2xl rounded-bl-md px-4 py-3">
                <div className="flex gap-1">
                  <span className="w-2 h-2 rounded-full bg-forge-text-muted animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-2 h-2 rounded-full bg-forge-text-muted animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-2 h-2 rounded-full bg-forge-text-muted animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Suggested prompts */}
        <div className="px-6 pb-2 flex gap-2 overflow-x-auto">
          {SUGGESTED_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              onClick={() => handleSend(prompt)}
              className="whitespace-nowrap px-3 py-1.5 rounded-lg bg-forge-accent/10 text-forge-accent-light text-xs font-medium hover:bg-forge-accent/20 transition cursor-pointer shrink-0"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Input */}
        <div className="px-6 py-4 border-t border-forge-border">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex gap-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask your focus coach…"
              className="flex-1 bg-forge-bg border border-forge-border rounded-xl px-4 py-3 text-sm text-forge-text placeholder:text-forge-text-muted/50 focus:outline-none focus:border-forge-accent transition"
            />
            <button
              type="submit"
              disabled={state.coachLoading || !input.trim()}
              className="px-4 py-3 rounded-xl bg-forge-accent text-white hover:bg-forge-accent-light transition disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <Send size={18} />
            </button>
          </form>
        </div>
      </div>

      {/* Right Column: Structured AI Review + Track C Coach Insights */}
      <div className="space-y-4 overflow-y-auto pr-1">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-forge-surface border border-forge-border rounded-2xl p-6"
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider flex items-center gap-2">
              <Sparkles size={14} /> AI Coach Review
            </h2>
            <button
              onClick={handleGenerateReview}
              disabled={reviewLoading}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-forge-accent/15 text-forge-accent-light text-xs font-medium hover:bg-forge-accent/25 transition cursor-pointer disabled:opacity-40"
            >
              <RefreshCw size={12} className={reviewLoading ? 'animate-spin' : ''} />
              {reviewLoading ? 'Analyzing…' : 'Refresh'}
            </button>
          </div>

          <div className="space-y-4">
            {review.peakWindow && (
              <div className="flex items-center gap-2 text-xs bg-forge-bg/60 border border-forge-border rounded-xl px-3 py-2">
                <Clock size={13} className="text-forge-accent-light shrink-0" />
                <span className="text-forge-text-muted">Peak Focus Window:</span>
                <span className="font-semibold text-forge-text">{review.peakWindow}</span>
              </div>
            )}

            <div>
              <div className="flex items-center gap-2 text-forge-success text-xs font-semibold mb-1">
                <TrendingUp size={12} /> What went well
              </div>
              <p className="text-sm text-forge-text-muted leading-relaxed">{review.wentWell}</p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-forge-accent-light text-xs font-semibold mb-1">
                <AlertCircle size={12} /> Pattern found
              </div>
              <p className="text-sm text-forge-text-muted leading-relaxed">{review.patternFound}</p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-forge-warning text-xs font-semibold mb-1">
                <Lightbulb size={12} /> Tomorrow's Micro-Experiment
              </div>
              <p className="text-sm text-forge-text-muted leading-relaxed">{review.experiment}</p>
            </div>

            {review.bullets?.length > 0 && (
              <ul className="pt-2 border-t border-forge-border space-y-1.5 text-xs text-forge-text-muted list-disc pl-4">
                {review.bullets.map((b, idx) => (
                  <li key={idx}>{b}</li>
                ))}
              </ul>
            )}
          </div>
        </motion.div>

        {/* Backend Track C Fatigue / Coach Insights */}
        {state.coachInsights?.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-forge-surface border border-forge-border rounded-2xl p-6"
          >
            <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-3">
              Engine Telemetry Insights
            </h2>
            <div className="space-y-3">
              {state.coachInsights.slice(0, 3).map((ins) => (
                <div
                  key={ins.id}
                  className="bg-forge-bg/60 border border-forge-border rounded-xl p-3 text-xs space-y-1"
                >
                  <div className="flex justify-between text-forge-text-muted">
                    <span>{ins.date}</span>
                    <span className="font-semibold text-forge-accent-light">
                      Avg {ins.avg_focus_score}/100
                    </span>
                  </div>
                  <p className="text-forge-text">{ins.summary_text}</p>
                  <p className="text-forge-warning">{ins.experiment_suggestion}</p>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}
