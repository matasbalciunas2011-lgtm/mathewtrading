import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUpRight, RotateCcw, Send } from 'lucide-react';
import type { ChatMessage, Horizon } from '../types';
import { formatTimeShort, horizonLabel, safeExternalUrl } from '../utils/format';

interface ChatPanelProps {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  onClear: () => void;
  isSending: boolean;
  horizon: Horizon;
  focusSymbol: string;
  compact?: boolean;
  onExpand?: () => void;
}

const STARTER_PROMPTS = (symbol: string, horizon: Horizon) => [
  `Simple answer: will ${symbol} go up or drop in the next ${horizonLabel(horizon).toLowerCase()}?`,
  'I have $100 — teach me the safest beginner plan using today’s top funds.',
  'What are the best 70%+ stocks with strong signal match right now?',
  'Explain stop-loss, RSI, and how not to lose money in simple words.',
];

export function ChatPanel({
  messages,
  onSend,
  onClear,
  isSending,
  horizon,
  focusSymbol,
  compact = false,
  onExpand,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isSending) return;
    setDraft('');
    onSend(trimmed);
  };

  const starters = STARTER_PROMPTS(focusSymbol, horizon);

  return (
    <div
      className={`bg-white border border-slate-200 rounded-lg flex flex-col ${
        compact ? 'h-[540px]' : 'h-[calc(100vh-220px)] min-h-[520px]'
      }`}
    >
      <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 truncate">
            Mathew Trading Coach
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            Trading Q&amp;A · {focusSymbol} · Trusted sources only
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {compact && onExpand && (
            <button
              type="button"
              onClick={onExpand}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline-offset-4 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Full view
            </button>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              disabled={isSending}
              title="Clear chat"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Clear
            </button>
          )}
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col justify-center">
            <p className="text-sm font-medium text-slate-900">
              Ask about any stock, trader filing, political event, or fund.
            </p>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-md">
              Answers pull live web sources alongside current prices, volatility, and technical trend levels to flag both upside and downside risk triggers.
            </p>
            <div className="mt-5 space-y-2">
              {starters.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onSend(prompt)}
                  disabled={isSending}
                  className="w-full text-left px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
              <div
                className={
                  msg.role === 'user'
                    ? 'max-w-[85%] bg-slate-900 text-white px-4 py-2.5 rounded-lg text-sm leading-relaxed'
                    : 'w-full text-sm text-slate-800 leading-relaxed'
                }
              >
                {msg.role === 'assistant' && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
                    <span className="font-medium text-slate-900">Analyst</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular">{formatTimeShort(msg.timestamp)}</span>
                    {msg.isStreaming && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Checking live sources</span>
                      </>
                    )}
                  </div>
                )}

                {msg.error ? (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                    {msg.error}
                  </p>
                ) : msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                ) : (
                  <div className="prose prose-sm max-w-none text-slate-800 [&_p]:my-1.5 [&_ul]:my-2 [&_ul]:pl-4 [&_ul]:list-disc [&_ol]:my-2 [&_ol]:pl-4 [&_ol]:list-decimal [&_li]:my-1 [&_strong]:font-semibold [&_strong]:text-slate-900 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-slate-900 [&_h3]:mt-3 [&_h3]:mb-1 [&_table]:w-full [&_table]:text-xs [&_table]:border-collapse [&_th]:text-left [&_th]:py-1.5 [&_th]:border-b [&_th]:border-slate-200 [&_td]:py-1.5 [&_td]:border-b [&_td]:border-slate-100 [&_code]:font-mono [&_code]:text-xs [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:rounded">
                    {msg.content ? (
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          a: ({ href, children }) => {
                            const safe = safeExternalUrl(href);
                            if (!safe) return <span>{children}</span>;
                            return (
                              <a
                                href={safe}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-900 underline decoration-slate-400 hover:decoration-slate-900"
                              >
                                {children}
                              </a>
                            );
                          },
                        }}
                      >
                        {msg.content}
                      </ReactMarkdown>
                    ) : (
                      <span className="text-xs text-slate-500">Searching live market data…</span>
                    )}
                  </div>
                )}

                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100">
                    <span className="text-xs text-slate-500 block mb-1.5">Sources cited</span>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {msg.sources.slice(0, 6).map((src) => {
                        const safe = safeExternalUrl(src.url);
                        if (!safe) return null;
                        return (
                          <a
                            key={safe}
                            href={safe}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-xs text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline max-w-[220px]"
                          >
                            <span className="truncate">{src.title}</span>
                            <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSubmit} className="p-3.5 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            rows={1}
            placeholder={`Ask about ${focusSymbol}, crashes, spending, or funds…`}
            className="flex-1 resize-none bg-white border border-slate-300 rounded-md px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none min-h-[42px] max-h-28"
          />
          <button
            type="submit"
            disabled={isSending || !draft.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] bg-slate-900 text-white text-xs font-medium rounded-md hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
