import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Brain, Send, Sparkles, TrendingUp, Lightbulb, AlertCircle } from 'lucide-react';
import { useStore } from '../lib/store';
import { askCoach, WEEKLY_REVIEW, SUGGESTED_PROMPTS } from '../lib/coach';

function ChatBubble({ message, index }) {
  const isUser = message.role === 'user';
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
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
  const chatEndRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [state.chatMessages.length]);

  const handleSend = async (text) => {
    const msg = text || input.trim();
    if (!msg || state.coachLoading) return;

    dispatch({ type: 'ADD_CHAT_MESSAGE', payload: { role: 'user', content: msg } });
    dispatch({ type: 'SET_COACH_LOADING', payload: true });
    setInput('');

    const allMessages = [...state.chatMessages, { role: 'user', content: msg }];
    const response = await askCoach(allMessages, {});

    dispatch({ type: 'ADD_CHAT_MESSAGE', payload: { role: 'assistant', content: response } });
    dispatch({ type: 'SET_COACH_LOADING', payload: false });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 h-[calc(100vh-120px)]">
      {/* Chat */}
      <div className="lg:col-span-2 flex flex-col bg-forge-surface border border-forge-border rounded-2xl overflow-hidden">
        {/* Chat header */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-forge-border">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-forge-accent to-purple-500 flex items-center justify-center">
            <Brain size={20} className="text-white" />
          </div>
          <div>
            <h2 className="font-semibold">Focus Coach</h2>
            <p className="text-xs text-forge-text-muted">Powered by AI · Sees aggregated summaries only</p>
          </div>
        </div>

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
            onSubmit={(e) => { e.preventDefault(); handleSend(); }}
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

      {/* Weekly Review */}
      <div className="space-y-4">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-forge-surface border border-forge-border rounded-2xl p-6"
        >
          <h2 className="text-sm font-semibold text-forge-text-muted uppercase tracking-wider mb-4 flex items-center gap-2">
            <Sparkles size={14} /> Weekly Review
          </h2>

          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-2 text-forge-success text-xs font-semibold mb-1">
                <TrendingUp size={12} /> What went well
              </div>
              <p className="text-sm text-forge-text-muted leading-relaxed">{WEEKLY_REVIEW.wentWell}</p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-forge-accent-light text-xs font-semibold mb-1">
                <AlertCircle size={12} /> Pattern found
              </div>
              <p className="text-sm text-forge-text-muted leading-relaxed">{WEEKLY_REVIEW.patternFound}</p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-forge-warning text-xs font-semibold mb-1">
                <Lightbulb size={12} /> Experiment to try
              </div>
              <p className="text-sm text-forge-text-muted leading-relaxed">{WEEKLY_REVIEW.experiment}</p>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
