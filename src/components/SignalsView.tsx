import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { AssetQuote, IntelligenceSignal, SignalCategory } from '../types';
import {
  categoryLabel,
  formatPercent,
  formatPrice,
  formatVolume,
  safeExternalUrl,
} from '../utils/format';

interface SignalsViewProps {
  signals: IntelligenceSignal[];
  quotes: AssetQuote[];
  scanLoading: boolean;
  onSelectSymbol: (symbol: string) => void;
  onRescan: () => void;
}

const FILTER_TABS: Array<{ id: 'all' | SignalCategory; label: string }> = [
  { id: 'all', label: 'All News' },
  { id: 'geopolitics', label: 'Geopolitics' },
  { id: 'politics', label: 'Politics' },
  { id: 'traders', label: 'Traders & Insiders' },
  { id: 'spending', label: 'Company Spending' },
  { id: 'macro', label: 'Economy & Rates' },
  { id: 'earnings', label: 'Company News' },
];

export function SignalsView({
  signals,
  quotes,
  scanLoading,
  onSelectSymbol,
  onRescan,
}: SignalsViewProps) {
  const [filter, setFilter] = useState<'all' | SignalCategory>('all');
  const [search, setSearch] = useState('');

  const filteredSignals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return signals.filter((s) => {
      if (filter !== 'all' && s.category !== filter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.summary.toLowerCase().includes(q) ||
        s.affectedSymbols.some((sym) => sym.toLowerCase().includes(q))
      );
    });
  }, [signals, filter, search]);

  return (
    <div className="space-y-8">
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              All Live News, Politics, Geopolitics & Traders
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Every headline and official U.S. SEC insider filing is linked directly to its real source with exact publish times.
            </p>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by keyword or ticker…"
            className="w-full sm:w-64 px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div className="px-6 py-3 border-b border-slate-100 flex items-center gap-1 overflow-x-auto">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="divide-y divide-slate-100">
          {scanLoading && signals.length === 0 ? (
            <div className="p-6 space-y-4 animate-pulse">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="space-y-2">
                  <div className="h-3 w-40 bg-slate-200 rounded" />
                  <div className="h-4 w-3/4 bg-slate-200 rounded" />
                  <div className="h-3 w-full bg-slate-100 rounded" />
                </div>
              ))}
            </div>
          ) : filteredSignals.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-900">
                No matching signals yet
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {signals.length === 0
                  ? 'Run a live scan to gather the latest web catalysts across traders, spending, and policy.'
                  : 'Try clearing your search or switching category tabs.'}
              </p>
              {signals.length === 0 && (
                <button
                  type="button"
                  onClick={onRescan}
                  className="mt-4 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Scan Live
                </button>
              )}
            </div>
          ) : (
            filteredSignals.map((sig) => {
              const safeUrl = safeExternalUrl(sig.sourceUrl);
              const isBull = sig.direction === 'bullish';
              const isBear = sig.direction === 'bearish';
              return (
                <article key={sig.id} className="px-6 py-5 hover:bg-slate-50/70 transition-colors">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-700">{categoryLabel(sig.category)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{sig.timeframe}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular">Impact {sig.strength}/10</span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        isBull
                          ? 'text-emerald-700'
                          : isBear
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {isBull ? (
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : isBear ? (
                        <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {isBull ? 'Bullish' : isBear ? 'Bearish' : 'Neutral'}
                    </span>
                  </div>

                  <h3 className="text-sm font-semibold text-slate-900 mt-1.5">
                    {sig.title}
                  </h3>
                  <p className="text-sm text-slate-600 mt-1 leading-relaxed max-w-4xl">
                    {sig.summary}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-3 text-xs text-slate-500">
                    {sig.affectedSymbols.length > 0 && (
                      <div className="flex items-center gap-2">
                        <span>Tickers:</span>
                        {sig.affectedSymbols.map((sym) => (
                          <button
                            key={sym}
                            type="button"
                            onClick={() => onSelectSymbol(sym)}
                            className="font-mono font-medium text-slate-900 hover:underline cursor-pointer"
                          >
                            {sym}
                          </button>
                        ))}
                      </div>
                    )}
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 hover:underline"
                      >
                        {sig.sourceLabel || 'Read source'}
                        <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Live Quantitative Asset Matrix
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Direct market readings computed from live candle data — click any row to inspect its chart and horizon forecast.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 whitespace-nowrap">
                <th className="py-3 px-6 w-[250px]">Symbol</th>
                <th className="py-3 px-3 w-[94px] text-right">Price</th>
                <th className="py-3 px-3 w-[84px] text-right">Change</th>
                <th className="py-3 px-3 w-[90px]">Trend</th>
                <th className="py-3 px-3 w-[76px] text-right">RSI-14</th>
                <th className="py-3 px-3 w-[84px] text-right">vs VWAP</th>
                <th className="py-3 px-3 w-[88px] text-right">Volatility</th>
                <th className="py-3 px-6 w-[96px] text-right">Volume</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {quotes.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-6 text-center text-slate-500">
                    No live quotes loaded yet.
                  </td>
                </tr>
              ) : (
                quotes.map((q) => {
                  const isUp = q.changePercent > 0.01;
                  const isDown = q.changePercent < -0.01;
                  return (
                    <tr
                      key={q.symbol}
                      onClick={() => onSelectSymbol(q.symbol)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-6 overflow-hidden">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="font-mono font-semibold text-slate-900 shrink-0">{q.symbol}</span>
                          <span className="text-slate-500 truncate">{q.name}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular text-slate-900 whitespace-nowrap">
                        {formatPrice(q.price, q.symbol)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular font-medium whitespace-nowrap ${
                          isUp ? 'text-emerald-700' : isDown ? 'text-red-700' : 'text-slate-600'
                        }`}
                      >
                        {formatPercent(q.changePercent)}
                      </td>
                      <td
                        className={`py-3 px-3 font-medium whitespace-nowrap ${
                          q.trend === 'Bullish'
                            ? 'text-emerald-700'
                            : q.trend === 'Bearish'
                            ? 'text-red-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {q.trend}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular text-slate-700 whitespace-nowrap">
                        {q.rsi14 ?? '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular text-slate-700 whitespace-nowrap">
                        {formatPercent(q.priceVsVwapPct)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular text-slate-700 whitespace-nowrap">
                        {q.volatilityPct !== null ? `${q.volatilityPct.toFixed(2)}%` : '—'}
                      </td>
                      <td className="py-3 px-6 text-right font-mono tabular text-slate-700 whitespace-nowrap">
                        {formatVolume(q.volume)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
