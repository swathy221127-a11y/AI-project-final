import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { AlertCircle, ArrowUp, Database, RotateCcw, ShieldCheck } from 'lucide-react';
import type { ChatMessage, OrderRecord } from '../types/orderwise';

interface AiAssistantPanelProps {
  user: User;
  orders: OrderRecord[];
  isAdmin: boolean;
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
}

const ASSISTANT_AVATAR = '/src/assets/images/ai_assistant_emblem_1797556775136.jpg';

const SUGGESTED_PROMPTS = [
  'What is the status of my latest order?',
  'How much have I spent in total across my orders?',
  'List all of my active shipments and tracking numbers.',
  'Summarize my recent order notifications.',
];

const TOOL_DISPLAY_LABELS: Record<string, string> = {
  lookup_order_by_number: 'Order Lookup',
  list_customer_orders: 'Orders Query',
  list_customer_notifications: 'Notifications Check',
  get_order_analytics_summary: 'Spend & Analytics',
};

/** Renders simple inline bold (**text**) and bullet lines safely as React elements. */
function FormattedAssistantText({ text }: { text: string }) {
  const lines = text.split('\n');

  const renderInlineBold = (line: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={idx} className="font-semibold text-slate-900">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <Fragment key={idx}>{part}</Fragment>;
    });
  };

  return (
    <div className="space-y-1.5">
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-slate-400 select-none">•</span>
              <span>{renderInlineBold(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineBold(rawLine)}</p>;
      })}
    </div>
  );
}

export function AiAssistantPanel({
  user,
  orders,
  isAdmin,
  initialPrompt,
  onClearInitialPrompt,
}: AiAssistantPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Hello ${user.displayName || 'there'}. I am connected directly to your verified OrderWise records. Ask me about any order number, tracking status, INR spend analytics, estimated delivery date, or recent notifications.`,
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [lastUserPrompt, setLastUserPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    setLastUserPrompt(trimmed);
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    const historyForApi = messages
      .filter((m) => m.id !== 'welcome' && !m.isError)
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 45000);

    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          message: trimmed,
          history: historyForApi,
        }),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let data: {
        reply?: string;
        toolsUsed?: string[];
        error?: string;
        timestamp?: string;
      } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
      }

      if (!response.ok || !data.reply) {
        throw new Error(
          data.error ||
            (response.status >= 500
              ? 'The AI Order Assistant is temporarily busy. Please try again in a moment.'
              : 'Unable to get a response from the AI Order Assistant.')
        );
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          text: data.reply!,
          toolsUsed: Array.isArray(data.toolsUsed) ? data.toolsUsed : [],
          timestamp: data.timestamp || new Date().toISOString(),
        },
      ]);
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      const errText = isAbort
        ? 'The AI Order Assistant timed out waiting for a reply. Please try again.'
        : err instanceof Error
          ? err.message
          : 'Network error communicating with the AI Order Status Assistant.';
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: errText,
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      const p = initialPrompt;
      onClearInitialPrompt?.();
      void sendMessage(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleResetChat = () => {
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        text: `Started a fresh conversation. Ask me about any order in your ${isAdmin ? 'admin operations catalog' : 'OrderWise account'}.`,
        timestamp: new Date().toISOString(),
      },
    ]);
  };

  const quickOrderNumbers = orders.slice(0, 4).map((o) => o.orderNumber);

  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          {!avatarFailed ? (
            <img
              src={ASSISTANT_AVATAR}
              alt="OrderWise AI Assistant Emblem"
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center font-display font-semibold shrink-0">
              OW
            </div>
          )}
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900">
              AI Order Status Assistant
            </h1>
            <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                Authenticated as {user.email} · Grounded in live database records
              </span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetChat}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>New Thread</span>
        </button>
      </div>

      {/* Chat Viewport */}
      <div className="bg-white border border-slate-200 rounded-xl flex flex-col h-[560px]">
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white whitespace-pre-wrap'
                    : msg.isError
                      ? 'bg-rose-50 border border-rose-200 text-rose-800'
                      : 'bg-slate-50 border border-slate-200 text-slate-800'
                }`}
              >
                {msg.isError && (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 mb-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>Assistant Error</span>
                  </div>
                )}

                {msg.role === 'assistant' && !msg.isError ? (
                  <FormattedAssistantText text={msg.text} />
                ) : (
                  <p>{msg.text}</p>
                )}

                {msg.isError && lastUserPrompt && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void sendMessage(lastUserPrompt)}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-rose-700 underline hover:text-rose-900"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Retry last question</span>
                  </button>
                )}

                <div
                  className={`flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums mt-2 ${
                    msg.role === 'user' ? 'text-blue-100' : 'text-slate-400'
                  }`}
                >
                  <span>
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-slate-500 font-sans">
                        <Database className="w-3 h-3" />
                        Verified via{' '}
                        {msg.toolsUsed
                          .map((t) => TOOL_DISPLAY_LABELS[t] || t)
                          .join(', ')}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-500">
                Querying order records and preparing response...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Suggested Prompts & Quick Order Numbers */}
        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50/70 space-y-2">
          <div className="flex items-center gap-2 overflow-x-auto">
            {SUGGESTED_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={loading}
                onClick={() => void sendMessage(prompt)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:border-blue-400 hover:text-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {prompt}
              </button>
            ))}
          </div>
          {quickOrderNumbers.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto text-xs">
              <span className="text-slate-500 shrink-0">Your Orders:</span>
              {quickOrderNumbers.map((ord) => (
                <button
                  key={ord}
                  type="button"
                  disabled={loading}
                  onClick={() => void sendMessage(`Give me the current status and items for order ${ord}.`)}
                  className="font-mono px-2.5 py-1 text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {ord}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Composer */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 flex items-center gap-3">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about an order ID (e.g. ORD-2026-...) or spend summary..."
            className="flex-1 px-4 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            disabled={loading}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send message"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Send</span>
            <ArrowUp className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
