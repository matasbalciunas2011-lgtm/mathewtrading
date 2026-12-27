import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, Minus, X } from 'lucide-react';
import type { AssetQuote, ChartRange } from '../types';
import { formatPercent, formatPrice, formatVolume } from '../utils/format';

interface PriceChartProps {
  quote: AssetQuote | null;
  range: ChartRange;
  onRangeChange: (next: ChartRange) => void;
  loading: boolean;
  onClose?: () => void;
}

export function PriceChart({ quote, range, onRangeChange, loading, onClose }: PriceChartProps) {
  if (loading && !quote) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 h-full min-h-[340px] flex flex-col justify-between">
        <div className="space-y-2 animate-pulse">
          <div className="h-4 w-32 bg-slate-200 rounded" />
          <div className="h-8 w-44 bg-slate-200 rounded" />
        </div>
        <div className="h-48 w-full bg-slate-100 rounded animate-pulse" />
      </div>
    );
  }

  if (!quote) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 h-full min-h-[340px] flex flex-col items-center justify-center text-center">
        <p className="text-sm font-medium text-slate-900">Loading live price chart…</p>
        <p className="text-xs text-slate-500 mt-1 max-w-xs">
          Pulling fresh candles for your selected company.
        </p>
      </div>
    );
  }

  const displayChangePct =
    range === 'jan1' && typeof quote.periodReturnPct === 'number'
      ? quote.periodReturnPct
      : quote.changePercent;
  const isUp = displayChangePct > 0.01;
  const isDown = displayChangePct < -0.01;
  const strokeColor = isUp ? '#15803D' : isDown ? '#B91C1C' : '#475569';
  const fillId = isUp ? 'priceGradUp' : isDown ? 'priceGradDown' : 'priceGradFlat';
  const gradientColor = isUp ? '#16A34A' : isDown ? '#DC2626' : '#64748B';

  const prices = quote.series.map((p) => p.price);
  const allVals = [...prices];
  if (quote.previousClose > 0 && range === '1d') allVals.push(quote.previousClose);
  const firstJanPrice = range === 'jan1' && quote.series.length > 0 ? quote.series[0].price : null;
  if (firstJanPrice) allVals.push(firstJanPrice);

  const minVal = allVals.length ? Math.min(...allVals) : quote.price * 0.99;
  const maxVal = allVals.length ? Math.max(...allVals) : quote.price * 1.01;
  const pad = Math.max((maxVal - minVal) * 0.12, quote.price * 0.0015);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-6 h-full flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span className="font-mono font-semibold text-slate-900 whitespace-nowrap">{quote.symbol}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-[220px]">{quote.name}</span>
            {range === 'jan1' && quote.periodStartDate && (
              <>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">Since Mon, {quote.periodStartDate}</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-1.5">
            <span className="text-2xl font-mono font-semibold text-slate-900 tabular tracking-tight whitespace-nowrap">
              {formatPrice(quote.price, quote.symbol)}
            </span>
            <span
              className={`inline-flex items-center gap-1 text-sm font-mono font-medium tabular whitespace-nowrap ${
                isUp ? 'text-emerald-700' : isDown ? 'text-red-700' : 'text-slate-600'
              }`}
            >
              {isUp ? (
                <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : isDown ? (
                <ArrowDownRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Minus className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              {formatPercent(displayChangePct)}
              <span className="font-sans text-xs text-slate-500 font-normal ml-0.5">
                {range === 'jan1' ? 'from Jan Wk 1' : 'today'}
              </span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md shrink-0">
            {(
              [
                ['jan1', 'Jan Wk 1'],
                ['5d', '5D (1h)'],
                ['1d', '1D (5m)'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onRangeChange(id)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  range === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close chart"
              aria-label="Close chart"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              Close
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-[210px] mt-4">
        {quote.series.length > 1 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={quote.series} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={gradientColor} stopOpacity={0.14} />
                  <stop offset="100%" stopColor={gradientColor} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                axisLine={false}
                tickLine={false}
                minTickGap={42}
              />
              <YAxis
                domain={[minVal - pad, maxVal + pad]}
                tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                axisLine={false}
                tickLine={false}
                width={62}
                tickFormatter={(val: number) =>
                  quote.symbol === '^TNX' ? `${val.toFixed(2)}%` : `$${val.toFixed(val >= 100 ? 0 : 2)}`
                }
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontFamily: 'IBM Plex Mono',
                  color: '#0F172A',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.06)',
                }}
                formatter={(value: unknown) => [
                  formatPrice(Number(value), quote.symbol),
                  quote.symbol,
                ]}
                labelFormatter={(label: unknown) =>
                  range === '1d' ? `${String(label)} ET` : String(label)
                }
              />
              {range === '1d' && quote.previousClose > 0 && (
                <ReferenceLine
                  y={quote.previousClose}
                  stroke="#94A3B8"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
              )}
              {range === 'jan1' && firstJanPrice && (
                <ReferenceLine
                  y={firstJanPrice}
                  stroke="#94A3B8"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
              )}
              <Area
                type="monotone"
                dataKey="price"
                stroke={strokeColor}
                strokeWidth={2}
                fill={`url(#${fillId})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full flex items-center justify-center text-xs text-slate-500">
            Loading live chart data…
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 mt-3 border-t border-slate-100 text-xs">
        <div>
          <span className="text-slate-500 block">Today&apos;s Low – High</span>
          <span className="font-mono text-slate-900 tabular mt-0.5 block">
            {formatPrice(quote.dayLow, quote.symbol)} – {formatPrice(quote.dayHigh, quote.symbol)}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">Price Floor / Ceiling</span>
          <span className="font-mono text-slate-900 tabular mt-0.5 block">
            {formatPrice(quote.support, quote.symbol)} / {formatPrice(quote.resistance, quote.symbol)}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">vs Avg Price · Trades</span>
          <span className="font-mono text-slate-900 tabular mt-0.5 block">
            {formatPercent(quote.priceVsVwapPct)} · {formatVolume(quote.volume)}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">Direction · Momentum</span>
          <span className="font-mono text-slate-900 tabular mt-0.5 block">
            {quote.trend} · {quote.rsi14 ?? '—'}
          </span>
        </div>
      </div>
    </div>
  );
}
