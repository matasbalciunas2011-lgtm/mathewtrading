import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Minus,
  Search,
} from 'lucide-react';
import type { Horizon, Stock500Item, Stocks500Response } from '../types';
import { formatPercent, formatPrice, formatVolume, horizonLabel } from '../utils/format';

interface Stocks500ViewProps {
  data: Stocks500Response | null;
  loading: boolean;
  horizon: Horizon;
  onSelectSymbol: (symbol: string) => void;
  onRefresh: () => void;
}

type DirectionFilter = 'all' | 'up' | 'mixed' | 'down';
type SortMode =
  | 'rank'
  | 'odds_desc'
  | 'odds_asc'
  | 'change_desc'
  | 'change_asc'
  | 'volume_desc';

function formatMarketCap(cap: number): string {
  if (!cap || cap <= 0) return '—';
  if (cap >= 1_000_000_000_000) return `$${(cap / 1_000_000_000_000).toFixed(2)}T`;
  if (cap >= 1_000_000_000) return `$${(cap / 1_000_000_000).toFixed(1)}B`;
  return `$${(cap / 1_000_000).toFixed(0)}M`;
}

export function Stocks500View({
  data,
  loading,
  horizon,
  onSelectSymbol,
  onRefresh,
}: Stocks500ViewProps) {
  const [search, setSearch] = useState('');
  const [dirFilter, setDirFilter] = useState<DirectionFilter>('all');
  const [minOdds, setMinOdds] = useState<number>(0);
  const [sectorFilter, setSectorFilter] = useState('all');
  const [sortMode, setSortMode] = useState<SortMode>('rank');
  const [page, setPage] = useState(1);
  const [showAll, setShowAll] = useState(false);

  const pageSize = 50;

  const thresholdCounts = useMemo(() => {
    const stocks = data?.stocks ?? [];
    return {
      o60: stocks.filter((s) => s.upOdds >= 60).length,
      o70: stocks.filter((s) => s.upOdds >= 70).length,
      o80: stocks.filter((s) => s.upOdds >= 80).length,
    };
  }, [data]);

  const filtered = useMemo(() => {
    const stocks = data?.stocks ?? [];
    const q = search.trim().toLowerCase();

    const list = stocks.filter((s) => {
      if (dirFilter === 'up' && s.call !== 'Going Up') return false;
      if (dirFilter === 'mixed' && s.call !== 'Mixed / Flat') return false;
      if (dirFilter === 'down' && s.call !== 'Going Down') return false;
      if (minOdds > 0 && s.upOdds < minOdds) return false;
      if (sectorFilter !== 'all' && s.sector !== sectorFilter) return false;
      if (!q) return true;
      return (
        s.symbol.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.sector.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    switch (sortMode) {
      case 'odds_desc':
        sorted.sort((a, b) => b.upOdds - a.upOdds || b.score - a.score);
        break;
      case 'odds_asc':
        sorted.sort((a, b) => a.upOdds - b.upOdds || a.score - b.score);
        break;
      case 'change_desc':
        sorted.sort((a, b) => b.changePercent - a.changePercent);
        break;
      case 'change_asc':
        sorted.sort((a, b) => a.changePercent - b.changePercent);
        break;
      case 'volume_desc':
        sorted.sort((a, b) => b.volume - a.volume);
        break;
      default:
        sorted.sort((a, b) => a.rank - b.rank);
    }
    return sorted;
  }, [data, search, dirFilter, minOdds, sectorFilter, sortMode]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleRows = showAll
    ? filtered
    : filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const total = data?.total ?? 0;
  const upPct = total > 0 ? Math.round(((data?.upCount ?? 0) / total) * 100) : 0;
  const downPct = total > 0 ? Math.round(((data?.downCount ?? 0) / total) * 100) : 0;
  const mixedPct = total > 0 ? Math.max(0, 100 - upPct - downPct) : 0;

  const marketShift = data?.marketNewsShift ?? 0;
  const newsCountUsed = data?.newsCountUsed ?? 0;

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-900">
              Top {total || 500} US Stocks — Will Each Go Up or Down?
            </h1>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
              Live rankings of the 500 biggest US companies for the next{' '}
              <span className="font-medium text-slate-700">{horizonLabel(horizon).toLowerCase()}</span>.
              Percentages shift automatically with live news, politics, geopolitics, and master trader headlines.
              Click any company row to load its live chart starting from January Week 1.
            </p>
            {newsCountUsed > 0 && (
              <p className="text-xs font-mono tabular mt-2 text-slate-600">
                Live news adjustment:{' '}
                <span
                  className={`font-semibold ${
                    marketShift > 0
                      ? 'text-emerald-700'
                      : marketShift < 0
                      ? 'text-red-700'
                      : 'text-slate-700'
                  }`}
                >
                  {marketShift > 0 ? `+${marketShift}%` : `${marketShift}%`}
                </span>{' '}
                market mood across {newsCountUsed} live headlines
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? 'Updating 500…' : 'Refresh 500'}
          </button>
        </div>

        {total > 0 && (
          <div className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular mb-2">
              <span className="text-emerald-700 font-semibold whitespace-nowrap">
                Going Up: {data?.upCount} stocks ({upPct}%)
              </span>
              <span className="text-slate-600 whitespace-nowrap">
                Mixed: {data?.mixedCount} stocks ({mixedPct}%)
              </span>
              <span className="text-red-700 font-semibold whitespace-nowrap">
                Going Down: {data?.downCount} stocks ({downPct}%)
              </span>
            </div>
            <div className="h-2.5 w-full rounded-sm overflow-hidden flex bg-slate-100">
              <div
                className="bg-emerald-600 transition-all duration-300"
                style={{ width: `${upPct}%` }}
              />
              <div
                className="bg-slate-300 transition-all duration-300"
                style={{ width: `${mixedPct}%` }}
              />
              <div
                className="bg-red-600 transition-all duration-300"
                style={{ width: `${downPct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Top Row: Search + Up % Threshold Filter */}
        <div className="p-4 sm:px-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex items-center w-full sm:w-80">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search any of the 500 stocks…"
              aria-label="Filter top 500 stocks"
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-slate-500 font-medium whitespace-nowrap">Up % Filter:</span>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
              {(
                [
                  [0, 'Any %'],
                  [60, `60%+ (${thresholdCounts.o60})`],
                  [70, `70%+ (${thresholdCounts.o70})`],
                  [80, `80%+ (${thresholdCounts.o80})`],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setMinOdds(val);
                    if (val > 0) setSortMode('odds_desc');
                    setPage(1);
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    minOdds === val
                      ? val >= 60
                        ? 'bg-emerald-700 text-white'
                        : 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <label htmlFor="exact-min-odds" className="text-xs text-slate-500 whitespace-nowrap">
                Exact min:
              </label>
              <input
                type="range"
                min={0}
                max={85}
                step={1}
                value={minOdds}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setMinOdds(next);
                  if (next > 0) setSortMode('odds_desc');
                  setPage(1);
                }}
                aria-label="Minimum upside percentage slider"
                className="w-24 accent-emerald-700 cursor-pointer"
              />
              <div className="inline-flex items-center">
                <input
                  id="exact-min-odds"
                  type="number"
                  min={0}
                  max={85}
                  value={minOdds}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    const next = Number.isFinite(parsed) ? Math.max(0, Math.min(85, Math.round(parsed))) : 0;
                    setMinOdds(next);
                    if (next > 0) setSortMode('odds_desc');
                    setPage(1);
                  }}
                  className="w-12 px-1.5 py-1 text-xs font-mono tabular text-right bg-white border border-slate-300 rounded-md text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <span className="text-xs font-mono text-slate-500 ml-1">%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Second Row: Direction Tabs + Sector + Sort */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/40">
          <div className="flex items-center gap-1 p-1 bg-slate-200/60 rounded-md overflow-x-auto w-fit max-w-full">
            {(
              [
                ['all', `All (${total || 500})`],
                ['up', `Going Up (${data?.upCount ?? 0})`],
                ['mixed', `Mixed (${data?.mixedCount ?? 0})`],
                ['down', `Going Down (${data?.downCount ?? 0})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setDirFilter(id);
                  setPage(1);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dirFilter === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sectorFilter}
              onChange={(e) => {
                setSectorFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by sector"
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:border-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="all">All Sectors</option>
              {(data?.sectors ?? []).map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>

            <select
              value={sortMode}
              onChange={(e) => {
                setSortMode(e.target.value as SortMode);
                setPage(1);
              }}
              aria-label="Sort stocks"
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:border-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="rank">Biggest Companies (#1–#500)</option>
              <option value="odds_desc">Best Odds to Go Up</option>
              <option value="odds_asc">Highest Risk to Go Down</option>
              <option value="change_desc">Top Gainers Today</option>
              <option value="change_asc">Biggest Drops Today</option>
              <option value="volume_desc">Most Traded</option>
            </select>
          </div>
        </div>

        {loading && !data ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div key={i} className="h-9 bg-slate-100 rounded" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left border-collapse min-w-[1070px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 whitespace-nowrap">
                  <th className="py-3 px-4 w-12 text-right">#</th>
                  <th className="py-3 px-3 w-[240px]">Company</th>
                  <th className="py-3 px-3 w-[90px] text-right">Price</th>
                  <th className="py-3 px-3 w-[80px] text-right">Today</th>
                  <th className="py-3 px-3 w-[80px] text-right">1 Week</th>
                  <th className="py-3 px-3 w-[128px]">Up / Down Call</th>
                  <th className="py-3 px-3 w-[142px] text-right">Odds Up</th>
                  <th className="py-3 px-3 w-[74px]">Risk</th>
                  <th className="py-3 px-4">Simple Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 px-6 text-center text-slate-500">
                      No stocks match this exact filter right now. Try lowering the Up % filter or clearing search.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((s: Stock500Item) => {
                    const isUp = s.call === 'Going Up';
                    const isDown = s.call === 'Going Down';
                    const shift = s.newsShift ?? 0;
                    return (
                      <tr
                        key={s.symbol}
                        onClick={() => onSelectSymbol(s.symbol)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4 text-right font-mono tabular text-slate-400 whitespace-nowrap">
                          {s.rank}
                        </td>
                        <td className="py-2.5 px-3 overflow-hidden">
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="font-mono font-semibold text-slate-900 shrink-0">
                              {s.symbol}
                            </span>
                            <span className="text-slate-600 truncate">
                              {s.name}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                            {s.sector} · {formatMarketCap(s.marketCap)} · Vol {formatVolume(s.volume)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular font-medium text-slate-900 whitespace-nowrap">
                          {formatPrice(s.price, s.symbol)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular font-medium whitespace-nowrap ${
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
                          className={`py-2.5 px-3 text-right font-mono tabular whitespace-nowrap ${
                            (s.weekChangePercent ?? 0) > 0.01
                              ? 'text-emerald-700'
                              : (s.weekChangePercent ?? 0) < -0.01
                              ? 'text-red-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {formatPercent(s.weekChangePercent)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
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
                        <td className="py-2.5 px-3 text-right font-mono tabular whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              s.upOdds >= 70
                                ? 'text-emerald-700'
                                : s.upOdds <= 35
                                ? 'text-red-700'
                                : 'text-slate-900'
                            }`}
                          >
                            {s.upOdds}%
                          </span>
                          <span className="block text-[10px] text-slate-400">
                            {s.checksAgree ?? 0}/{s.checksTotal ?? 5} checks
                            {shift !== 0 ? ` · ${shift > 0 ? `+${shift}` : shift} news` : ''}
                          </span>
                        </td>
                        <td
                          className={`py-2.5 px-3 font-medium whitespace-nowrap ${
                            s.riskLevel === 'High'
                              ? 'text-red-700'
                              : s.riskLevel === 'Low'
                              ? 'text-emerald-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {s.riskLevel}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 truncate" title={s.reason}>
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

        {filtered.length > pageSize && (
          <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <span>
              Showing{' '}
              <span className="font-mono tabular font-medium text-slate-900">
                {showAll
                  ? `1–${filtered.length}`
                  : `${(safePage - 1) * pageSize + 1}–${Math.min(
                      safePage * pageSize,
                      filtered.length
                    )}`}
              </span>{' '}
              of{' '}
              <span className="font-mono tabular font-medium text-slate-900">
                {filtered.length}
              </span>{' '}
              stocks
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                {showAll ? 'Show 50 per page' : `Show all ${filtered.length}`}
              </button>

              {!showAll && (
                <>
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Prev
                  </button>
                  <span className="font-mono tabular text-slate-700 px-1">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
