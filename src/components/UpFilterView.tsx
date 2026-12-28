import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Minus,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type { AccuracyReport, Horizon, Stock500Item, Stocks500Response } from '../types';
import { formatPercent, formatPrice, horizonLabel } from '../utils/format';

interface UpFilterViewProps {
  data: Stocks500Response | null;
  loading: boolean;
  horizon: Horizon;
  accuracy?: AccuracyReport | null;
  onHorizonChange: (h: Horizon) => void;
  onSelectSymbol: (symbol: string) => void;
  onRefresh: () => void;
}

type RiskFilter = 'all' | 'low' | 'low_mod';
type MatchFilter = 'all' | 'strong' | 'dip' | 'watch';
type SortKey = 'odds_desc' | 'checks_desc' | 'change_desc' | 'week_desc';

const PRESETS = [0, 55, 60, 65, 70, 75, 80] as const;

export function UpFilterView({
  data,
  loading,
  horizon,
  accuracy = null,
  onHorizonChange,
  onSelectSymbol,
  onRefresh,
}: UpFilterViewProps) {
  const [minOdds, setMinOdds] = useState<number>(60);
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('all');
  const [sectorFilter, setSectorFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('odds_desc');

  const stocks = data?.stocks ?? [];

  const summary = useMemo(() => {
    const o60 = stocks.filter((s) => s.upOdds >= 60).length;
    const o70 = stocks.filter((s) => s.upOdds >= 70).length;
    const dipCount = stocks.filter((s) => s.dipSetup).length;
    const watchCount = stocks.filter((s) => s.strategyLabel === 'Watch Dip').length;
    const safe60 = stocks.filter((s) => s.upOdds >= 60 && s.riskLevel === 'Low').length;
    const strongMatch60 = stocks.filter(
      (s) => s.upOdds >= 60 && (s.checksAgree ?? 0) >= 4
    ).length;
    return { o60, o70, dipCount, watchCount, safe60, strongMatch60 };
  }, [stocks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = stocks.filter((s) => {
      if (matchFilter === 'dip') {
        if (!s.dipSetup) return false;
      } else if (matchFilter === 'watch') {
        if (!s.dipSetup && s.strategyLabel !== 'Watch Dip') return false;
      } else {
        if (s.upOdds < minOdds) return false;
      }
      if (riskFilter === 'low' && s.riskLevel !== 'Low') return false;
      if (riskFilter === 'low_mod' && s.riskLevel === 'High') return false;
      if (matchFilter === 'strong' && (s.checksAgree ?? 0) < 4) return false;
      if (sectorFilter !== 'all' && s.sector !== sectorFilter) return false;
      if (!q) return true;
      return (
        s.symbol.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.sector.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    switch (sortKey) {
      case 'checks_desc':
        sorted.sort(
          (a, b) =>
            (b.checksAgree ?? 0) - (a.checksAgree ?? 0) ||
            b.upOdds - a.upOdds
        );
        break;
      case 'change_desc':
        sorted.sort((a, b) => b.changePercent - a.changePercent);
        break;
      case 'week_desc':
        sorted.sort(
          (a, b) => (b.weekChangePercent ?? -999) - (a.weekChangePercent ?? -999)
        );
        break;
      default:
        sorted.sort(
          (a, b) =>
            b.upOdds - a.upOdds ||
            (b.checksAgree ?? 0) - (a.checksAgree ?? 0) ||
            b.score - a.score
        );
    }
    return sorted;
  }, [stocks, minOdds, riskFilter, matchFilter, sectorFilter, search, sortKey]);

  const marketShift = data?.marketNewsShift ?? 0;
  const newsCountUsed = data?.newsCountUsed ?? 0;

  return (
    <div className="space-y-6">
      {/* Clear Beginner-Friendly Intro */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 mb-1">
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              Up % Finder
            </div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Filter Top 500 by Up %
            </h1>
            <div className="text-[11px] font-mono tabular text-slate-600 mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                Live news shift:{' '}
                <strong
                  className={
                    marketShift > 0
                      ? 'text-emerald-700'
                      : marketShift < 0
                      ? 'text-red-700'
                      : 'text-slate-700'
                  }
                >
                  {marketShift > 0 ? `+${marketShift}%` : `${marketShift}%`}
                </strong>{' '}
                ({newsCountUsed} wires)
              </span>
              {data?.liveVix != null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    VIX{' '}
                    <strong className={data.liveVix >= 26 ? 'text-red-700' : 'text-slate-900'}>
                      {data.liveVix.toFixed(2)}
                    </strong>
                  </span>
                </>
              )}
              {(data?.secFilingsUsed ?? 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{data?.secFilingsUsed} SEC Form 4</span>
                </>
              )}
              {(data?.masterHoldingsMatched ?? 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{data?.masterHoldingsMatched} top-trader held</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['2h', '24h', '7d'] as Horizon[]).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => onHorizonChange(h)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    horizon === h
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {horizonLabel(h)}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loading ? 'Updating…' : 'Recalculate'}
            </button>
          </div>
        </div>

        {/* 4 Clickable Quick Summary Counters */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 pt-4">
          <button
            type="button"
            onClick={() => {
              setMinOdds(70);
              setRiskFilter('all');
              setMatchFilter('all');
            }}
            className="text-left px-4 py-2 hover:bg-slate-50 rounded transition-colors cursor-pointer"
          >
            <span className="text-xs text-slate-500 block">70%+ Chance Up</span>
            <span className="text-2xl font-mono font-bold tabular text-emerald-700 block mt-0.5">
              {summary.o70}
            </span>
            <span className="text-[11px] text-slate-500 block">Click to show only 70%+</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMinOdds(60);
              setRiskFilter('all');
              setMatchFilter('all');
            }}
            className="text-left px-4 py-2 hover:bg-slate-50 rounded transition-colors cursor-pointer"
          >
            <span className="text-xs text-slate-500 block">60%+ Chance Up</span>
            <span className="text-2xl font-mono font-bold tabular text-slate-900 block mt-0.5">
              {summary.o60}
            </span>
            <span className="text-[11px] text-slate-500 block">Click to show only 60%+</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMinOdds(60);
              setRiskFilter('all');
              setMatchFilter('strong');
            }}
            className="text-left px-4 py-2 hover:bg-slate-50 rounded transition-colors cursor-pointer"
          >
            <span className="text-xs text-slate-500 block">60%+ &amp; 4–5/5 Checks Match</span>
            <span className="text-2xl font-mono font-bold tabular text-emerald-700 block mt-0.5">
              {summary.strongMatch60}
            </span>
            <span className="text-[11px] text-slate-500 block">Highest signal agreement</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMinOdds(0);
              setRiskFilter('all');
              setMatchFilter('dip');
            }}
            className="text-left px-4 py-2 hover:bg-emerald-50/60 rounded transition-colors cursor-pointer"
          >
            <span className="text-xs text-slate-500 block">70%+ Dip-in-Uptrend</span>
            <span className="text-2xl font-mono font-bold tabular text-emerald-700 block mt-0.5">
              {summary.dipCount}
            </span>
            <span className="text-[11px] text-slate-500 block">
              {summary.watchCount} near trigger (Watch)
            </span>
          </button>
        </div>
      </section>

      {/* Honest Real Historical Accuracy Check */}
      {accuracy && (accuracy.strategyTrades5y ?? 0) > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">
              Verified Strategy Accuracy — {accuracy.strategyName || 'Dip-in-Uptrend'}
            </h2>
            <span className="text-xs font-mono tabular text-slate-500">
              {accuracy.tickersTested} major US stocks &amp; ETFs · Non-overlapping, 0.05% fee deducted
            </span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-3 text-xs">
            <div>
              <span className="text-slate-500 block">5-Year Net Win Rate</span>
              <span className="font-mono tabular text-xl font-bold text-emerald-700">
                {accuracy.strategyWinRate5y ?? 0}%
              </span>
              <span className="block text-[11px] font-mono tabular text-slate-500">
                Avg: {(accuracy.strategyAvgMove5y ?? 0) >= 0 ? '+' : ''}
                {accuracy.strategyAvgMove5y ?? 0}% / trade ({accuracy.strategyTrades5y ?? 0} trades)
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">2026 Net Win Rate</span>
              <span className="font-mono tabular text-xl font-bold text-emerald-700">
                {accuracy.strategyWinRate2026 ?? 0}%
              </span>
              <span className="block text-[11px] font-mono tabular text-slate-500">
                Avg: {(accuracy.strategyAvgMove2026 ?? 0) >= 0 ? '+' : ''}
                {accuracy.strategyAvgMove2026 ?? 0}% / trade ({accuracy.strategyTrades2026 ?? 0} trades)
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Next-Day Open Check</span>
              <span className="font-mono tabular text-xl font-bold text-slate-900">
                {accuracy.strategyNextOpenWinRate5y ?? 0}%
              </span>
              <span className="block text-[11px] text-slate-500">
                If buying next morning open
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Previous Basic Model</span>
              <span className="font-mono tabular text-xl font-bold text-slate-400">
                {accuracy.baselineOverallWinRate ?? 52}%
              </span>
              <span className="block text-[11px] text-slate-500">
                Old daily EMA crossover
              </span>
            </div>
          </div>
          {accuracy.strategyRule && (
            <p className="text-[11px] font-mono text-slate-600 mt-3 bg-slate-50 border border-slate-100 rounded px-3 py-1.5">
              {accuracy.strategyRule}
            </p>
          )}
        </section>
      )}

      {/* Big Easy-to-Use Percentage Slider & Presets */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="up-finder-slider" className="text-sm font-semibold text-slate-900">
                Show stocks with at least{' '}
                <span className="font-mono text-emerald-700">{minOdds}%</span> chance to go up
              </label>
              <span className="text-xs font-mono tabular text-slate-600">
                {filtered.length} matching stock{filtered.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="flex items-center gap-4">
              <input
                id="up-finder-slider"
                type="range"
                min={0}
                max={85}
                step={1}
                value={minOdds}
                onChange={(e) => setMinOdds(Number(e.target.value))}
                className="flex-1 accent-emerald-700 cursor-pointer h-2"
              />
              <div className="inline-flex items-center shrink-0">
                <input
                  type="number"
                  min={0}
                  max={85}
                  value={minOdds}
                  aria-label="Exact minimum up percentage"
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    setMinOdds(
                      Number.isFinite(parsed)
                        ? Math.max(0, Math.min(85, Math.round(parsed)))
                        : 0
                    );
                  }}
                  className="w-16 px-2.5 py-1.5 text-sm font-mono font-semibold tabular text-right bg-white border border-slate-300 rounded-md text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <span className="text-sm font-mono font-semibold text-slate-600 ml-1">%</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setMinOdds(p)}
                className={`px-3.5 py-2 text-xs font-mono font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  minOdds === p
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {p === 0 ? 'All' : `${p}%+`}
              </button>
            ))}
          </div>
        </div>

        {/* Simple Filter Row */}
        <div className="pt-4 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex items-center w-full lg:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticker or company…"
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value as RiskFilter)}
              aria-label="Filter by risk level"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:border-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="all">All Risk Levels</option>
              <option value="low">Low Risk Only (Calmest)</option>
              <option value="low_mod">Low &amp; Moderate Risk</option>
            </select>

            <select
              value={matchFilter}
              onChange={(e) => setMatchFilter(e.target.value as MatchFilter)}
              aria-label="Filter by signal agreement"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:border-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="all">All Signal Matches</option>
              <option value="dip">70%+ Dip-in-Uptrend Setups Only</option>
              <option value="watch">Dip + Watch Dip (Near Trigger)</option>
              <option value="strong">Strong Match Only (4–5/5 agree)</option>
            </select>

            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              aria-label="Filter by sector"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:border-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="all">All Sectors</option>
              {(data?.sectors ?? []).map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>

            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              aria-label="Sort results"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:border-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="odds_desc">Highest Up % First</option>
              <option value="checks_desc">Most Checks Agree First</option>
              <option value="change_desc">Biggest Gain Today</option>
              <option value="week_desc">Best 1-Week Move</option>
            </select>
          </div>
        </div>
      </section>

      {/* Aligned Results Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading && !data ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left border-collapse min-w-[1040px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 whitespace-nowrap">
                  <th className="py-3 px-5 w-[235px]">Company</th>
                  <th className="py-3 px-3 w-[88px] text-right">Price</th>
                  <th className="py-3 px-3 w-[80px] text-right">Today</th>
                  <th className="py-3 px-3 w-[80px] text-right">1 Week</th>
                  <th className="py-3 px-3 w-[114px] text-right">Odds Up</th>
                  <th className="py-3 px-3 w-[128px]">Up / Down Call</th>
                  <th className="py-3 px-3 w-[118px]">5 Checks</th>
                  <th className="py-3 px-3 w-[74px]">Risk</th>
                  <th className="py-3 px-5">Simple Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 px-6 text-center">
                      <p className="text-sm font-medium text-slate-900">
                        No stocks are at {minOdds}%+ with these filters right now
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        Try sliding the percentage down slightly (for example 65% or 60%) or widening risk/agreement filters.
                      </p>
                    </td>
                  </tr>
                ) : (
                  filtered.slice(0, 150).map((s: Stock500Item) => {
                    const isUp = s.call === 'Going Up';
                    const isDown = s.call === 'Going Down';
                    const shift = s.newsShift ?? 0;
                    const agree = s.checksAgree ?? 0;
                    const totalChecks = s.checksTotal ?? 5;
                    return (
                      <tr
                        key={s.symbol}
                        onClick={() => onSelectSymbol(s.symbol)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-5 overflow-hidden">
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="font-mono font-semibold text-slate-900 shrink-0">
                              {s.symbol}
                            </span>
                            <span className="text-slate-600 truncate">{s.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                            {s.sector}
                            {s.dipSetup && s.exitTarget != null ? (
                              <span className="text-emerald-700 font-medium">
                                {' '}· 70%+ Dip · Target &gt; ${s.exitTarget.toFixed(2)}
                              </span>
                            ) : s.strategyLabel === 'Watch Dip' && s.exitTarget != null ? (
                              <span className="text-slate-600">
                                {' '}· Watch Dip · SMA5 ${s.exitTarget.toFixed(2)}
                              </span>
                            ) : (
                              ''
                            )}
                            {s.insiderTag ? (
                              <span className="text-slate-700 font-medium"> · {s.insiderTag}</span>
                            ) : null}
                            {s.masterOwned ? (
                              <span className="text-slate-600"> · Top Trader Held</span>
                            ) : null}
                            {!s.dipSetup && s.strategyLabel !== 'Watch Dip' && !s.insiderTag && !s.masterOwned
                              ? ' · Click row for Jan Wk 1 chart'
                              : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular font-medium text-slate-900 whitespace-nowrap">
                          {formatPrice(s.price, s.symbol)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular font-medium whitespace-nowrap ${
                            s.changePercent > 0.01
                              ? 'text-emerald-700'
                              : s.changePercent < -0.01
                              ? 'text-red-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {formatPercent(s.changePercent)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular whitespace-nowrap ${
                            (s.weekChangePercent ?? 0) > 0.01
                              ? 'text-emerald-700'
                              : (s.weekChangePercent ?? 0) < -0.01
                              ? 'text-red-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {formatPercent(s.weekChangePercent)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular whitespace-nowrap">
                          <span
                            className={`text-sm font-bold ${
                              s.upOdds >= 70
                                ? 'text-emerald-700'
                                : s.upOdds <= 35
                                ? 'text-red-700'
                                : 'text-slate-900'
                            }`}
                          >
                            {s.upOdds}%
                          </span>
                          {shift !== 0 && (
                            <span
                              className={`block text-[10px] ${
                                shift > 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {shift > 0 ? `+${shift}` : shift} news
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              isUp
                                ? 'text-emerald-700'
                                : isDown
                                ? 'text-red-700'
                                : 'text-slate-600'
                            }`}
                          >
                            {isUp ? (
                              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : isDown ? (
                              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <Minus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {s.strengthLabel}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              agree >= 4
                                ? 'text-emerald-700'
                                : agree === 3
                                ? 'text-slate-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {agree >= 4 && (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span className="font-mono tabular">
                              {agree}/{totalChecks}
                            </span>
                            <span className="text-[11px] font-sans">
                              {agree >= 4 ? 'match' : 'agree'}
                            </span>
                          </span>
                        </td>
                        <td
                          className={`py-3 px-3 font-medium whitespace-nowrap ${
                            s.riskLevel === 'High'
                              ? 'text-red-700'
                              : s.riskLevel === 'Low'
                              ? 'text-emerald-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {s.riskLevel}
                        </td>
                        <td className="py-3 px-5 text-slate-600 truncate" title={s.reason}>
                          {s.reason}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
        {filtered.length > 150 && (
          <div className="px-5 py-3 border-t border-slate-100 text-xs text-slate-500 bg-slate-50/50">
            Showing the top 150 matches out of {filtered.length}. Raise the Up % slider to narrow down further.
          </div>
        )}
      </section>
    </div>
  );
}
