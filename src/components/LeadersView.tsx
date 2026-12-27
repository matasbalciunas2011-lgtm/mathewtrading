import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type {
  AssetQuote,
  ChartRange,
  LeaderStockItem,
  LeadersResponse,
  MasterTraderItem,
} from '../types';
import { formatPercent, formatPrice, safeExternalUrl } from '../utils/format';
import { PriceChart } from './PriceChart';

interface LeadersViewProps {
  data: LeadersResponse | null;
  loading: boolean;
  selectedQuote: AssetQuote | null;
  selectedSymbol: string | null;
  chartRange: ChartRange;
  chartLoading: boolean;
  onRangeChange: (next: ChartRange) => void;
  onInspectSymbol: (symbol: string) => void;
  onCloseChart: () => void;
  onRefresh: () => void;
}

type LeaderTab = 'dividends' | 'skyrockets' | 'steady' | 'masters';

const MASTER_FILTERS: Array<'All' | MasterTraderItem['trader']> = [
  'All',
  'Warren Buffett',
  'Bill Gates',
  'Donald Trump',
  'Congress & Pelosi',
  'Hedge Fund Legends',
];

export function LeadersView({
  data,
  loading,
  selectedQuote,
  selectedSymbol,
  chartRange,
  chartLoading,
  onRangeChange,
  onInspectSymbol,
  onCloseChart,
  onRefresh,
}: LeadersViewProps) {
  const [subTab, setSubTab] = useState<LeaderTab>('dividends');
  const [safeDividendsOnly, setSafeDividendsOnly] = useState(false);
  const [masterFilter, setMasterFilter] = useState<'All' | MasterTraderItem['trader']>('All');

  const activeRows = useMemo((): LeaderStockItem[] => {
    if (!data) return [];
    if (subTab === 'dividends') {
      return safeDividendsOnly
        ? data.dividends.filter((d) => (d.perf1Y ?? -1) >= 0)
        : data.dividends;
    }
    if (subTab === 'skyrockets') return data.skyrockets;
    if (subTab === 'steady') return data.steadyClimbers;
    return [];
  }, [data, subTab, safeDividendsOnly]);

  const masterRows = useMemo(() => {
    const list = data?.masterTraders ?? [];
    if (masterFilter === 'All') return list;
    return list.filter((m) => m.trader === masterFilter);
  }, [data, masterFilter]);

  return (
    <div className="space-y-6">
      {/* Header + Sub-tabs */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Market Leaders & Master Traders
            </h1>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl">
              Find the highest dividend payers, fastest-moving momentum stocks, steady yearly climbers, and real-time news on Warren Buffett, Bill Gates, Donald Trump, Congress, and top hedge funds.
              {data?.janFirstMonday && (
                <> Live charts start from the first Monday of January ({data.janFirstMonday}).</>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? 'Updating…' : 'Refresh Leaders'}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
            {(
              [
                ['dividends', 'Highest Dividends'],
                ['skyrockets', 'Fast Movers'],
                ['steady', 'Steady Yearly'],
                ['masters', 'Master Traders'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {subTab === 'dividends' && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={safeDividendsOnly}
                onChange={(e) => setSafeDividendsOnly(e.target.checked)}
                className="rounded border-slate-300 accent-slate-900 cursor-pointer"
              />
              Only show dividend stocks also up over 1 year
            </label>
          )}
        </div>
      </section>

      {/* Live Chart Loads Only After Choosing a Company */}
      <section>
        {selectedSymbol ? (
          <>
            <div className="text-xs text-slate-500 mb-2">
              Live graph for <span className="font-mono font-semibold text-slate-900">{selectedSymbol}</span> — click any company row below to switch this chart
            </div>
            <div className="h-[340px]">
              <PriceChart
                quote={selectedQuote}
                range={chartRange}
                onRangeChange={onRangeChange}
                loading={chartLoading}
                onClose={onCloseChart}
              />
            </div>
          </>
        ) : (
          <div className="bg-white border border-slate-200 border-dashed rounded-lg px-6 py-8 text-center">
            <p className="text-sm font-medium text-slate-900">
              No chart selected yet
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Click any company row or top trader holding below to load its live chart starting from January Week 1.
            </p>
          </div>
        )}
      </section>

      {/* Dividends / Fast Movers / Steady Yearly Table */}
      {subTab !== 'masters' ? (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {loading && !data ? (
            <div className="p-6 space-y-3 animate-pulse">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-9 bg-slate-100 rounded" />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-left border-collapse min-w-[980px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 whitespace-nowrap">
                    <th className="py-3 px-5 w-[240px]">Company</th>
                    <th className="py-3 px-3 w-[96px] text-right">Price</th>
                    {subTab === 'dividends' && (
                      <th className="py-3 px-3 w-[108px] text-right">Dividend / Yr</th>
                    )}
                    <th className="py-3 px-3 w-[88px] text-right">Since Jan</th>
                    <th className="py-3 px-3 w-[84px] text-right">1 Year</th>
                    <th className="py-3 px-3 w-[86px] text-right">3 Months</th>
                    <th className="py-3 px-3 w-[82px] text-right">Odds Up</th>
                    <th className="py-3 px-3 w-[72px]">Risk</th>
                    <th className="py-3 px-5">Plain Take</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activeRows.length === 0 ? (
                    <tr>
                      <td colSpan={subTab === 'dividends' ? 9 : 8} className="py-10 px-6 text-center text-slate-500">
                        No companies match right now. Try turning off the filter or refreshing.
                      </td>
                    </tr>
                  ) : (
                    activeRows.map((item) => {
                      const isSelected = selectedSymbol === item.symbol;
                      return (
                        <tr
                          key={item.symbol}
                          onClick={() => onInspectSymbol(item.symbol)}
                          className={`transition-colors cursor-pointer ${
                            isSelected ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3 px-5 overflow-hidden">
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="font-mono font-semibold text-slate-900 shrink-0">
                                {item.symbol}
                              </span>
                              <span className="text-slate-600 truncate">
                                {item.name}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 truncate">{item.sector}</div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular text-slate-900 whitespace-nowrap">
                            <div>{formatPrice(item.price, item.symbol)}</div>
                            <div
                              className={`text-[11px] ${
                                item.changePercent > 0
                                  ? 'text-emerald-700'
                                  : item.changePercent < 0
                                  ? 'text-red-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {formatPercent(item.changePercent)}
                            </div>
                          </td>
                          {subTab === 'dividends' && (
                            <td className="py-3 px-3 text-right font-mono tabular font-semibold text-emerald-700 whitespace-nowrap">
                              {item.dividendYield !== null ? `${item.dividendYield.toFixed(2)}%` : '—'}
                            </td>
                          )}
                          <td
                            className={`py-3 px-3 text-right font-mono tabular font-medium whitespace-nowrap ${
                              (item.perfYTD ?? 0) > 0
                                ? 'text-emerald-700'
                                : (item.perfYTD ?? 0) < 0
                                ? 'text-red-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {formatPercent(item.perfYTD)}
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-mono tabular font-medium whitespace-nowrap ${
                              (item.perf1Y ?? 0) > 0
                                ? 'text-emerald-700'
                                : (item.perf1Y ?? 0) < 0
                                ? 'text-red-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {formatPercent(item.perf1Y)}
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-mono tabular whitespace-nowrap ${
                              (item.perf3M ?? 0) > 0
                                ? 'text-emerald-700'
                                : (item.perf3M ?? 0) < 0
                                ? 'text-red-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {formatPercent(item.perf3M)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular font-semibold text-slate-900 whitespace-nowrap">
                            {item.upOdds}%
                          </td>
                          <td
                            className={`py-3 px-3 font-medium whitespace-nowrap ${
                              item.riskLevel === 'High'
                                ? 'text-red-700'
                                : item.riskLevel === 'Low'
                                ? 'text-emerald-700'
                                : 'text-slate-600'
                            }`}
                          >
                            {item.riskLevel}
                          </td>
                          <td className="py-3 px-5 text-slate-600 truncate" title={item.note}>
                            {item.note}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        /* Master Traders Portfolios + News Feed */
        <div className="space-y-6">
          {data?.portfolios && data.portfolios.length > 0 && (
            <section className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Top Trader Portfolios (Live Prices)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Major public 13F & congressional watchlist holdings refreshed live — click any row to load its live chart.
                </p>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {data.portfolios.map((pf) => (
                  <div
                    key={pf.trader}
                    className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                  >
                    <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/50">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">{pf.trader}</h3>
                        <span className="text-[11px] text-slate-500">{pf.disclosureNote}</span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">{pf.fundName}</p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full table-fixed text-left border-collapse min-w-[460px]">
                        <thead>
                          <tr className="border-b border-slate-100 text-xs font-medium text-slate-500 whitespace-nowrap">
                            <th className="py-2.5 px-5">Company</th>
                            <th className="py-2.5 px-3 w-[90px] text-right">Price</th>
                            <th className="py-2.5 px-3 w-[80px] text-right">Today</th>
                            <th className="py-2.5 px-5 w-[86px] text-right">Odds Up</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {pf.holdings.map((h) => {
                            const isSelected = selectedSymbol === h.symbol;
                            return (
                              <tr
                                key={`${pf.trader}-${h.symbol}`}
                                onClick={() => onInspectSymbol(h.symbol)}
                                className={`transition-colors cursor-pointer ${
                                  isSelected ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                                }`}
                              >
                                <td className="py-2.5 px-5 overflow-hidden">
                                  <div className="flex items-baseline gap-2 min-w-0">
                                    <span className="font-mono font-semibold text-slate-900 shrink-0">
                                      {h.symbol}
                                    </span>
                                    <span className="text-slate-600 truncate">{h.name}</span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular text-slate-900 whitespace-nowrap">
                                  {formatPrice(h.price, h.symbol)}
                                </td>
                                <td
                                  className={`py-2.5 px-3 text-right font-mono tabular font-medium whitespace-nowrap ${
                                    h.changePercent > 0.01
                                      ? 'text-emerald-700'
                                      : h.changePercent < -0.01
                                      ? 'text-red-700'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {formatPercent(h.changePercent)}
                                </td>
                                <td
                                  className={`py-2.5 px-5 text-right font-mono tabular font-semibold whitespace-nowrap ${
                                    h.upOdds >= 60
                                      ? 'text-emerald-700'
                                      : h.upOdds <= 40
                                      ? 'text-red-700'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {h.upOdds}%
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center gap-1 overflow-x-auto bg-slate-50/50">
            {MASTER_FILTERS.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setMasterFilter(name)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  masterFilter === name
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                {name}
              </button>
            ))}
          </div>

          <div className="divide-y divide-slate-100">
            {masterRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Loading verified master trader moves…
              </div>
            ) : (
              masterRows.map((item) => {
                const safe = safeExternalUrl(item.sourceUrl);
                const isBull = item.direction === 'bullish';
                const isBear = item.direction === 'bearish';
                return (
                  <article key={item.id} className="px-6 py-4 hover:bg-slate-50/70 transition-colors">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{item.trader}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.timeframe}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.sourceLabel}</span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-0.5 font-medium ${
                          isBull
                            ? 'text-emerald-700'
                            : isBear
                            ? 'text-red-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {isBull ? (
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : isBear ? (
                          <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {isBull ? 'Positive' : isBear ? 'Negative' : 'Neutral'}
                      </span>
                    </div>

                    <h3 className="text-sm font-medium text-slate-900 mt-1">
                      {item.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-slate-500">
                      {item.affectedSymbols.length > 0 && (
                        <div className="flex items-center gap-2">
                          <span>Open chart:</span>
                          {item.affectedSymbols.map((sym) => (
                            <button
                              key={sym}
                              type="button"
                              onClick={() => onInspectSymbol(sym)}
                              className="font-mono font-semibold text-slate-900 hover:underline cursor-pointer"
                            >
                              {sym}
                            </button>
                          ))}
                        </div>
                      )}
                      {safe && (
                        <a
                          href={safe}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-slate-600 hover:text-slate-900 hover:underline"
                        >
                          Read verified source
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
        </div>
      )}
    </div>
  );
}
