import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, DollarSign } from 'lucide-react';
import type { AssetQuote, FundPrediction, GroundedSource, Horizon } from '../types';
import { formatPercent, formatPrice, horizonLabel, safeExternalUrl } from '../utils/format';
import { ShareSearchBar } from './ShareSearchBar';

interface FundsViewProps {
  funds: FundPrediction[];
  quotes: AssetQuote[];
  sources: GroundedSource[];
  horizon: Horizon;
  scanLoading: boolean;
  onSelectSymbol: (symbol: string) => void;
  onRescan: () => void;
  authToken?: string | null;
}

const STANCE_FILTERS: Array<'all' | FundPrediction['stance']> = [
  'all',
  'Strong Upside',
  'Moderate Upside',
  'Defensive Hedge',
  'Avoid / Risk',
];

type FundSort = 'profit_desc' | 'odds_desc' | 'risk_asc';

const AMOUNT_PRESETS = [50, 100, 500, 1000] as const;

function parseRangeFallback(text: string): { low: number; high: number; expected: number } {
  const matches = text.match(/[+-]?\d+(\.\d+)?/g);
  if (!matches || matches.length < 2) return { low: -0.5, high: 0.5, expected: 0 };
  const low = Number(matches[0]);
  const high = Number(matches[1]);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return { low: -0.5, high: 0.5, expected: 0 };
  return { low, high, expected: (low + high) / 2 };
}

function getFundNumbers(fund: FundPrediction): { low: number; high: number; expected: number } {
  if (
    typeof fund.estLowPct === 'number' &&
    typeof fund.estHighPct === 'number' &&
    typeof fund.estExpectedPct === 'number'
  ) {
    return { low: fund.estLowPct, high: fund.estHighPct, expected: fund.estExpectedPct };
  }
  return parseRangeFallback(fund.estimatedRangePct);
}

function formatMoney(val: number): string {
  return `$${val.toFixed(2)}`;
}

function formatProfit(val: number): string {
  const abs = Math.abs(val).toFixed(2);
  if (val > 0.004) return `+$${abs}`;
  if (val < -0.004) return `-$${abs}`;
  return '$0.00';
}

export function FundsView({
  funds,
  quotes,
  sources,
  horizon,
  scanLoading,
  onSelectSymbol,
  onRescan,
  authToken = null,
}: FundsViewProps) {
  const [stanceFilter, setStanceFilter] = useState<'all' | FundPrediction['stance']>('all');
  const [amount, setAmount] = useState<number>(100);
  const [sortBy, setSortBy] = useState<FundSort>('profit_desc');

  const safeAmount = Number.isFinite(amount) && amount > 0 ? Math.min(amount, 1_000_000) : 100;

  const quoteMap = useMemo(() => {
    const map = new Map<string, AssetQuote>();
    quotes.forEach((q) => map.set(q.symbol.toUpperCase(), q));
    return map;
  }, [quotes]);

  const enriched = useMemo(() => {
    return funds.map((fund) => {
      const nums = getFundNumbers(fund);
      const estProfitMid = (safeAmount * nums.expected) / 100;
      const estProfitLow = (safeAmount * nums.low) / 100;
      const estProfitHigh = (safeAmount * nums.high) / 100;
      const estValueMid = safeAmount + estProfitMid;
      return {
        fund,
        estLowPct: nums.low,
        estHighPct: nums.high,
        estExpectedPct: nums.expected,
        estProfitMid,
        estProfitLow,
        estProfitHigh,
        estValueMid,
      };
    });
  }, [funds, safeAmount]);

  const bestGrowth = useMemo(() => {
    if (enriched.length === 0) return null;
    return [...enriched].sort(
      (a, b) =>
        b.estProfitMid - a.estProfitMid ||
        b.fund.upsideProbability - a.fund.upsideProbability
    )[0];
  }, [enriched]);

  const filtered = useMemo(() => {
    const base = enriched.filter(
      (e) => stanceFilter === 'all' || e.fund.stance === stanceFilter
    );
    const riskRank = { Low: 0, Moderate: 1, High: 2 };
    if (sortBy === 'odds_desc') {
      return [...base].sort(
        (a, b) =>
          b.fund.upsideProbability - a.fund.upsideProbability ||
          b.estProfitMid - a.estProfitMid
      );
    }
    if (sortBy === 'risk_asc') {
      return [...base].sort(
        (a, b) =>
          riskRank[a.fund.riskLevel] - riskRank[b.fund.riskLevel] ||
          b.estProfitMid - a.estProfitMid
      );
    }
    return [...base].sort(
      (a, b) =>
        b.estProfitMid - a.estProfitMid ||
        b.fund.upsideProbability - a.fund.upsideProbability
    );
  }, [enriched, stanceFilter, sortBy]);

  const chartData = useMemo(
    () =>
      [...enriched]
        .sort((a, b) => b.estProfitMid - a.estProfitMid)
        .map((e) => ({
          ticker: e.fund.ticker,
          profit: Number(e.estProfitMid.toFixed(2)),
          stance: e.fund.stance,
        })),
    [enriched]
  );

  return (
    <div className="space-y-6">
      {/* $100 Fund Profit Estimator Header */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="max-w-xl">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Funds &amp; ${safeAmount.toFixed(0)} Growth Calculator
            </h1>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Type any amount (like <strong>$100</strong>) to see which fund is estimated to grow your money the most over the next{' '}
              <span className="font-semibold text-slate-800">{horizonLabel(horizon).toLowerCase()}</span>. Estimates come from live prices, news, politics, geopolitics, and trader activity — always remember returns are estimates, not guarantees.
            </p>
          </div>
          <ShareSearchBar
            onSelect={onSelectSymbol}
            filterFundsOnly
            authToken={authToken}
            placeholder="Search any fund or ETF (e.g. Vanguard, VOO, SCHD, Gold)…"
            className="w-full sm:w-80"
          />
        </div>

        {/* Amount Input + #1 Ranked Fund Callout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-5 space-y-2.5">
            <label htmlFor="fund-invest-amount" className="text-xs font-semibold text-slate-700 block">
              How much money are you comparing?
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex items-center">
                <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" aria-hidden="true" />
                <input
                  id="fund-invest-amount"
                  type="number"
                  min={1}
                  max={1000000}
                  step={10}
                  value={amount}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setAmount(Number.isFinite(next) && next >= 0 ? next : 100);
                  }}
                  className="w-32 pl-8 pr-3 py-2 text-base font-mono font-bold tabular bg-white border border-slate-300 rounded-md text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
              {AMOUNT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(preset)}
                  className={`px-3 py-2 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                    safeAmount === preset
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  ${preset}
                </button>
              ))}
            </div>
          </div>

          {bestGrowth && (
            <button
              type="button"
              onClick={() => onSelectSymbol(bestGrowth.fund.ticker)}
              className="lg:col-span-7 text-left bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-lg p-4 transition-colors cursor-pointer"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold text-emerald-700">
                  #1 Highest Estimated Return · {horizonLabel(horizon)}
                </span>
                <span>Click to view live chart</span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-1.5">
                <span className="text-lg font-mono font-bold text-slate-900">
                  {bestGrowth.fund.ticker}
                </span>
                <span className="text-xs text-slate-600 truncate max-w-[200px]">
                  {bestGrowth.fund.name}
                </span>
                <span className="text-sm font-mono font-bold tabular text-slate-900 ml-auto">
                  {formatMoney(bestGrowth.estValueMid)}{' '}
                  <span
                    className={
                      bestGrowth.estProfitMid >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }
                  >
                    ({formatProfit(bestGrowth.estProfitMid)})
                  </span>
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 font-mono tabular">
                Possible range on ${safeAmount.toFixed(0)}: {formatMoney(safeAmount + bestGrowth.estProfitLow)} to{' '}
                {formatMoney(safeAmount + bestGrowth.estProfitHigh)} · {bestGrowth.fund.upsideProbability}% chance up · Risk: {bestGrowth.fund.riskLevel}
              </p>
            </button>
          )}
        </div>

        {/* Stance Filter + Sort */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
          <div className="flex items-center gap-1 overflow-x-auto">
            {STANCE_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStanceFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  stanceFilter === st
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {st === 'all' ? 'All Funds' : st}
              </button>
            ))}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as FundSort)}
            aria-label="Sort funds"
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:border-slate-900 focus:outline-none cursor-pointer"
          >
            <option value="profit_desc">Sort: Highest Est. $ Return</option>
            <option value="odds_desc">Sort: Highest Odds Up %</option>
            <option value="risk_asc">Sort: Safest (Low Risk First)</option>
          </select>
        </div>

        {/* Dollar Profit Bar Chart */}
        {scanLoading && funds.length === 0 ? (
          <div className="py-12 space-y-3 animate-pulse">
            <div className="h-44 w-full bg-slate-100 rounded" />
          </div>
        ) : funds.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-slate-900">
              No fund projections generated yet
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Click Refresh Live to calculate current ${safeAmount.toFixed(0)} projections.
            </p>
            <button
              type="button"
              onClick={onRescan}
              className="mt-4 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Refresh Live
            </button>
          </div>
        ) : (
          <div>
            <p className="text-xs text-slate-500 mb-2">
              Estimated profit / loss ($) if you put <span className="font-mono font-semibold text-slate-800">${safeAmount.toFixed(0)}</span> into each fund for <span className="font-medium text-slate-800">{horizonLabel(horizon).toLowerCase()}</span>:
            </p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ top: 4, right: 32, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                    tickFormatter={(v: number) => (v >= 0 ? `+$${v}` : `-$${Math.abs(v)}`)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="ticker"
                    width={54}
                    tick={{ fontSize: 12, fill: '#0F172A', fontFamily: 'IBM Plex Mono', fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <ReferenceLine x={0} stroke="#64748B" />
                  <Tooltip
                    cursor={{ fill: '#F8FAFC' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontFamily: 'IBM Plex Mono',
                    }}
                    formatter={(value: unknown) => [
                      formatProfit(Number(value)),
                      `Est. Return on $${safeAmount.toFixed(0)}`,
                    ]}
                  />
                  <Bar dataKey="profit" radius={[0, 4, 4, 0]} barSize={20} isAnimationActive={false}>
                    {chartData.map((entry) => (
                      <Cell
                        key={entry.ticker}
                        fill={
                          entry.profit < 0
                            ? '#B91C1C'
                            : entry.stance === 'Defensive Hedge'
                            ? '#475569'
                            : '#15803D'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>

      {/* Full Aligned Funds Table with $100 Column */}
      {filtered.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left border-collapse min-w-[1040px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 whitespace-nowrap">
                  <th className="py-3 px-6 w-[205px]">Fund</th>
                  <th className="py-3 px-3 w-[90px] text-right">Live Price</th>
                  <th className="py-3 px-3 w-[160px] text-right">If You Put ${safeAmount.toFixed(0)}</th>
                  <th className="py-3 px-3 w-[124px]">Rating</th>
                  <th className="py-3 px-3 w-[84px] text-right">Odds Up</th>
                  <th className="py-3 px-3 w-[72px]">Risk</th>
                  <th className="py-3 px-6">Why &amp; What Could Break It</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((item) => {
                  const { fund, estValueMid, estProfitMid, estProfitLow, estProfitHigh } = item;
                  const q = quoteMap.get(fund.ticker.toUpperCase());
                  const stanceClass =
                    fund.stance === 'Strong Upside' || fund.stance === 'Moderate Upside'
                      ? 'text-emerald-700'
                      : fund.stance === 'Avoid / Risk'
                      ? 'text-red-700'
                      : 'text-slate-700';

                  return (
                    <tr
                      key={fund.ticker}
                      onClick={() => onSelectSymbol(fund.ticker)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer align-top"
                    >
                      <td className="py-4 px-6 overflow-hidden">
                        <div className="font-mono font-semibold text-slate-900">{fund.ticker}</div>
                        <div className="text-slate-600 mt-0.5 truncate" title={fund.name}>{fund.name}</div>
                        <div className="text-slate-400 mt-0.5 truncate">{fund.category}</div>
                      </td>
                      <td className="py-4 px-3 text-right font-mono tabular whitespace-nowrap">
                        {q ? (
                          <>
                            <div className="text-slate-900 font-medium">{formatPrice(q.price, q.symbol)}</div>
                            <div
                              className={`mt-0.5 ${
                                q.changePercent > 0
                                  ? 'text-emerald-700'
                                  : q.changePercent < 0
                                  ? 'text-red-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {formatPercent(q.changePercent)}
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-4 px-3 text-right font-mono tabular whitespace-nowrap">
                        <div className="text-slate-900 font-bold">
                          {formatMoney(estValueMid)}{' '}
                          <span
                            className={`text-[11px] font-semibold ${
                              estProfitMid > 0.004
                                ? 'text-emerald-700'
                                : estProfitMid < -0.004
                                ? 'text-red-700'
                                : 'text-slate-600'
                            }`}
                          >
                            ({formatProfit(estProfitMid)})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Range: {formatMoney(safeAmount + estProfitLow)}–{formatMoney(safeAmount + estProfitHigh)}
                        </div>
                      </td>
                      <td className={`py-4 px-3 font-medium whitespace-nowrap ${stanceClass}`}>
                        {fund.stance}
                      </td>
                      <td className="py-4 px-3 text-right font-mono tabular font-semibold text-slate-900 whitespace-nowrap">
                        {fund.upsideProbability}%
                      </td>
                      <td
                        className={`py-4 px-3 font-medium whitespace-nowrap ${
                          fund.riskLevel === 'High'
                            ? 'text-red-700'
                            : fund.riskLevel === 'Low'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {fund.riskLevel}
                      </td>
                      <td className="py-4 px-6 min-w-0 break-words">
                        <p className="text-slate-700 leading-relaxed">{fund.rationale}</p>
                        {fund.riskTrigger && (
                          <p className="text-slate-500 mt-1.5 leading-relaxed">
                            <span className="font-medium text-slate-700">Risk trigger:</span> {fund.riskTrigger}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {sources.length > 0 && (
        <section className="pt-2">
          <h2 className="text-xs font-medium text-slate-500 mb-2">
            Verified web sources referenced in this scan
          </h2>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {sources.map((src) => {
              const safe = safeExternalUrl(src.url);
              if (!safe) return null;
              return (
                <a
                  key={safe}
                  href={safe}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 hover:underline"
                >
                  <span className="truncate max-w-[260px]">{src.title}</span>
                  <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
