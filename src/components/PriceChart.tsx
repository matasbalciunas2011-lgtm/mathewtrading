import { useEffect, useMemo, useRef, useState } from 'react';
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
import type { AssetQuote, ChartRange, PricePoint, Stock500Item } from '../types';
import { formatPercent, formatPrice, formatVolume } from '../utils/format';

interface PriceChartProps {
  quote: AssetQuote | null;
  stockInfo?: Stock500Item | null;
  range: ChartRange;
  onRangeChange: (next: ChartRange) => void;
  loading: boolean;
  onClose?: () => void;
}

type ChartMode = 'candles' | 'line';

interface CandleDatum extends PricePoint {
  o: number;
  h: number;
  l: number;
  c: number;
  signal?: 'BUY' | 'SELL' | null;
  signalReason?: string;
  exitPrice?: number;
}

function calcSmaAt(arr: number[], period: number, idx: number): number | null {
  if (idx < period - 1) return null;
  let sum = 0;
  for (let i = idx - period + 1; i <= idx; i++) sum += arr[i];
  return sum / period;
}

function calcRsi2At(closes: number[], idx: number): number | null {
  if (idx < 2) return null;
  let g = 0;
  let l = 0;
  for (let i = idx - 1; i <= idx; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) g += d;
    else l -= d;
  }
  if (l === 0) return g === 0 ? 50 : 100;
  return 100 - 100 / (1 + g / l);
}

const STOP_LOSS_PCT = 0.05;

function annotateBuySellSignals(raw: CandleDatum[]): CandleDatum[] {
  const closes = raw.map((d) => d.c);
  let lastSignalIdx = -99;
  let inLong = false;
  let entryPrice: number | null = null;

  return raw.map((d, i) => {
    const sma5 = calcSmaAt(closes, 5, i);
    const sma12 = calcSmaAt(closes, 12, i);
    const rsi2 = calcRsi2At(closes, i);
    const rng = d.h - d.l;
    const ibs = rng > 0 ? (d.c - d.l) / rng : 0.5;
    const gap = i - lastSignalIdx;

    let signal: 'BUY' | 'SELL' | null = null;
    let signalReason = '';
    let exitPrice: number | undefined;

    // 1. Check -5% stop-loss FIRST (honest gap-down fill at candle open if price gaps below stop)
    if (inLong && entryPrice !== null) {
      const stopLevel = entryPrice * (1 - STOP_LOSS_PCT);
      if (d.l <= stopLevel) {
        signal = 'SELL';
        if (d.o < stopLevel) {
          exitPrice = d.o;
          signalReason = 'Gap below -5% stop';
        } else {
          exitPrice = stopLevel;
          signalReason = '-5% stop-loss rule';
        }
        inLong = false;
        entryPrice = null;
        lastSignalIdx = i;
        return { ...d, signal, signalReason, exitPrice };
      }
    }

    // 2. Clear, spaced BUY / SELL signals on visible candles
    if (!inLong && gap >= 4 && rsi2 !== null && sma5 !== null) {
      const pullbackBuy = rsi2 < 18 && ibs < 0.42 && d.c <= sma5;
      const bounceBuy =
        sma12 !== null &&
        i >= 2 &&
        closes[i - 1] < sma12 &&
        d.c > d.o &&
        d.c > closes[i - 1] &&
        rsi2 < 55;
      if (pullbackBuy) {
        signal = 'BUY';
        signalReason = 'Oversold dip (RSI2 low)';
        inLong = true;
        entryPrice = d.c;
        lastSignalIdx = i;
      } else if (bounceBuy && i >= 6) {
        signal = 'BUY';
        signalReason = 'Green reversal bounce';
        inLong = true;
        entryPrice = d.c;
        lastSignalIdx = i;
      }
    } else if (inLong && gap >= 3 && rsi2 !== null && sma5 !== null) {
      const targetHit = d.c > sma5 && rsi2 > 68;
      const overboughtExit = rsi2 > 88 || ibs > 0.88;
      if (targetHit || overboughtExit) {
        signal = 'SELL';
        signalReason = targetHit ? 'Rebound hit above SMA5' : 'Overbought peak';
        inLong = false;
        entryPrice = null;
        lastSignalIdx = i;
      }
    } else if (!inLong && gap >= 6 && rsi2 !== null && rsi2 > 92 && ibs > 0.8) {
      signal = 'SELL';
      signalReason = 'Overbought spike';
      lastSignalIdx = i;
    }

    return { ...d, signal, signalReason, exitPrice };
  });
}

const CHART_HEIGHT = 264;

function tvRatingLabel(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  if (val >= 0.5) return 'Strong Buy';
  if (val >= 0.1) return 'Buy';
  if (val <= -0.5) return 'Strong Sell';
  if (val <= -0.1) return 'Sell';
  return 'Neutral';
}

function tvRatingTone(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'text-slate-500';
  if (val >= 0.1) return 'text-emerald-700';
  if (val <= -0.1) return 'text-red-700';
  return 'text-slate-700';
}

function CandlestickCanvas({
  data,
  symbol,
  refPrice,
  stopPrice,
  range,
  showSignals,
}: {
  data: CandleDatum[];
  symbol: string;
  refPrice: number | null;
  stopPrice: number | null;
  range: ChartRange;
  showSignals: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Measure WIDTH ONLY with a fixed SVG height so height can never grow in a loop
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measureWidth = () => {
      const w = Math.floor(el.clientWidth);
      if (w > 120) setWidth(w);
    };
    measureWidth();
    const obs = new ResizeObserver(measureWidth);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const padLeft = 6;
  const padRight = 64;
  const padTop = 22;
  const padBottom = 30;
  const plotW = Math.max(80, width - padLeft - padRight);
  const plotH = CHART_HEIGHT - padTop - padBottom;

  const { minVal, maxVal, yTicks } = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    for (const d of data) {
      if (d.l < min) min = d.l;
      if (d.h > max) max = d.h;
    }
    if (refPrice && Number.isFinite(refPrice)) {
      min = Math.min(min, refPrice);
      max = Math.max(max, refPrice);
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      min = 0;
      max = 100;
    }
    const span = Math.max(max - min, max * 0.004, 0.01);
    const lo = min - span * 0.12;
    const hi = max + span * 0.12;
    const ticks: number[] = [];
    for (let t = 0; t <= 4; t++) {
      ticks.push(lo + ((hi - lo) * t) / 4);
    }
    return { minVal: lo, maxVal: hi, yTicks: ticks };
  }, [data, refPrice]);

  const toY = (val: number) => {
    const ratio = (val - minVal) / Math.max(maxVal - minVal, 1e-6);
    return padTop + (1 - ratio) * plotH;
  };

  const count = data.length;
  const slotW = plotW / Math.max(count, 1);
  const bodyW = Math.max(2.5, Math.min(11, slotW * 0.62));

  const xLabelIndices = useMemo(() => {
    if (count <= 2) return data.map((_, i) => i);
    const maxLabels = Math.min(6, Math.max(3, Math.floor(plotW / 105)));
    const step = (count - 1) / (maxLabels - 1);
    const set = new Set<number>();
    for (let i = 0; i < maxLabels; i++) set.add(Math.round(i * step));
    return Array.from(set).sort((a, b) => a - b);
  }, [count, data, plotW]);

  const active = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;
  const activeUp = active ? active.c >= active.o : true;

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - padLeft;
    if (x < 0 || x > plotW || count === 0) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.max(0, Math.min(count - 1, Math.floor(x / slotW)));
    setHoverIdx(idx);
  };

  const fmtTick = (val: number) =>
    symbol === '^TNX' ? `${val.toFixed(2)}%` : `$${val.toFixed(val >= 100 ? 0 : 2)}`;

  return (
    <div className="w-full select-none">
      {/* Fixed-height single-line OHLC readout OUTSIDE ResizeObserver box */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular text-slate-600 h-5 overflow-hidden mb-1">
        {active ? (
          <>
            <span className="text-slate-900 font-semibold">
              {range === '1d' ? `${active.time} ET` : active.time}
            </span>
            <span>O {formatPrice(active.o, symbol)}</span>
            <span>H {formatPrice(active.h, symbol)}</span>
            <span>L {formatPrice(active.l, symbol)}</span>
            <span className={activeUp ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
              C {formatPrice(active.c, symbol)}
            </span>
            {active.signal && (
              <span
                className={
                  active.signal === 'BUY'
                    ? 'text-emerald-700 font-bold'
                    : 'text-red-700 font-bold'
                }
              >
                · {active.signal} ({active.signalReason})
              </span>
            )}
          </>
        ) : (
          <span className="text-slate-400">
            Hover candles for O · H · L · C · Green ▲ = BUY · Red ▼ = SELL
          </span>
        )}
      </div>

      <div ref={wrapRef} className="w-full overflow-hidden" style={{ height: CHART_HEIGHT }}>
        <svg
          width={width}
          height={CHART_HEIGHT}
          onMouseMove={handleMove}
          onMouseLeave={() => setHoverIdx(null)}
          className="block cursor-crosshair"
          role="img"
          aria-label={`${symbol} candlestick chart with buy and sell markers`}
        >
          {/* Gridlines + price axis */}
          {yTicks.map((val, i) => {
            const y = toY(val);
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={y}
                  y2={y}
                  stroke="#F1F5F9"
                  strokeDasharray="3 3"
                />
                <text
                  x={padLeft + plotW + 8}
                  y={y + 4}
                  fontSize={10.5}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#64748B"
                >
                  {fmtTick(val)}
                </text>
              </g>
            );
          })}

          {/* Baseline reference line */}
          {refPrice && refPrice >= minVal && refPrice <= maxVal && (
            <line
              x1={padLeft}
              x2={padLeft + plotW}
              y1={toY(refPrice)}
              y2={toY(refPrice)}
              stroke="#94A3B8"
              strokeDasharray="4 4"
              strokeWidth={1}
            />
          )}

          {/* Optional -5% stop-loss guide line for active BUY signal */}
          {showSignals && stopPrice && stopPrice >= minVal && stopPrice <= maxVal && (
            <g>
              <line
                x1={padLeft}
                x2={padLeft + plotW}
                y1={toY(stopPrice)}
                y2={toY(stopPrice)}
                stroke="#DC2626"
                strokeDasharray="3 3"
                strokeWidth={1.1}
              />
              <text
                x={padLeft + 4}
                y={Math.max(padTop + 10, toY(stopPrice) - 4)}
                fontSize={9}
                fontWeight={700}
                fontFamily="IBM Plex Mono, monospace"
                fill="#DC2626"
              >
                -5% STOP {fmtTick(stopPrice)}
              </text>
            </g>
          )}

          {/* Crosshair */}
          {hoverIdx !== null && (
            <line
              x1={padLeft + hoverIdx * slotW + slotW / 2}
              x2={padLeft + hoverIdx * slotW + slotW / 2}
              y1={padTop}
              y2={padTop + plotH}
              stroke="#CBD5E1"
              strokeWidth={1}
              strokeDasharray="2 2"
            />
          )}

          {/* Candlesticks + BUY / SELL arrows */}
          {data.map((d, i) => {
            const cx = padLeft + i * slotW + slotW / 2;
            const isUp = d.c >= d.o;
            const color = isUp ? '#15803D' : '#DC2626';
            const yHigh = toY(d.h);
            const yLow = toY(d.l);
            const yOpen = toY(d.o);
            const yClose = toY(d.c);
            const bodyTop = Math.min(yOpen, yClose);
            const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
            const isHover = hoverIdx === i;

            return (
              <g key={d.timestamp || i}>
                <line
                  x1={cx}
                  x2={cx}
                  y1={yHigh}
                  y2={yLow}
                  stroke={color}
                  strokeWidth={isHover ? 1.8 : 1.15}
                />
                <rect
                  x={cx - bodyW / 2}
                  y={bodyTop}
                  width={bodyW}
                  height={bodyHeight}
                  rx={0.5}
                  fill={color}
                  stroke={isHover ? '#0F172A' : color}
                  strokeWidth={isHover ? 1 : 0.4}
                />

                {showSignals && d.signal === 'BUY' && (
                  <g>
                    <polygon
                      points={`${cx},${yLow + 5} ${cx - 4.5},${yLow + 12} ${cx + 4.5},${yLow + 12}`}
                      fill="#15803D"
                    />
                    <text
                      x={cx}
                      y={yLow + 22}
                      textAnchor="middle"
                      fontSize={9}
                      fontWeight={700}
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#15803D"
                    >
                      B
                    </text>
                  </g>
                )}

                {showSignals && d.signal === 'SELL' && (
                  <g>
                    <polygon
                      points={`${cx},${yHigh - 5} ${cx - 4.5},${yHigh - 12} ${cx + 4.5},${yHigh - 12}`}
                      fill="#DC2626"
                    />
                    <text
                      x={cx}
                      y={yHigh - 15}
                      textAnchor="middle"
                      fontSize={9}
                      fontWeight={700}
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#DC2626"
                    >
                      S
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Bottom X-axis labels */}
          {xLabelIndices.map((idx) => {
            const d = data[idx];
            if (!d) return null;
            const x = padLeft + idx * slotW + slotW / 2;
            return (
              <text
                key={idx}
                x={x}
                y={CHART_HEIGHT - 6}
                textAnchor={idx === 0 ? 'start' : idx === count - 1 ? 'end' : 'middle'}
                fontSize={10.5}
                fontFamily="IBM Plex Mono, monospace"
                fill="#64748B"
              >
                {d.time}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function PriceChart({ quote, stockInfo, range, onRangeChange, loading, onClose }: PriceChartProps) {
  const [mode, setMode] = useState<ChartMode>('candles');
  const [showSignals, setShowSignals] = useState(true);

  const candles: CandleDatum[] = useMemo(() => {
    const raw = quote?.series ?? [];
    const base: CandleDatum[] = raw.map((p, idx) => {
      const prevClose = idx > 0 ? raw[idx - 1].price : p.price;
      const o = typeof p.open === 'number' && Number.isFinite(p.open) ? p.open : prevClose;
      const c = p.price;
      const h =
        typeof p.high === 'number' && Number.isFinite(p.high)
          ? Math.max(p.high, o, c)
          : Math.max(o, c);
      const l =
        typeof p.low === 'number' && Number.isFinite(p.low)
          ? Math.min(p.low, o, c)
          : Math.min(o, c);
      return { ...p, o, h, l, c };
    });
    return annotateBuySellSignals(base);
  }, [quote]);

  const { buyCount, sellCount, lastSignal, wins, losses, netPairPct, activeStopPrice } = useMemo(() => {
    let b = 0;
    let s = 0;
    let w = 0;
    let l = 0;
    let openBuy: number | null = null;
    let compounded = 1;
    let last: { type: 'BUY' | 'SELL'; time: string } | null = null;

    for (const c of candles) {
      if (c.signal === 'BUY') {
        b++;
        if (openBuy === null && c.c > 0) openBuy = c.c;
        last = { type: 'BUY', time: c.time };
      } else if (c.signal === 'SELL') {
        s++;
        if (openBuy !== null && openBuy > 0) {
          const exitPx = typeof c.exitPrice === 'number' && c.exitPrice > 0 ? c.exitPrice : c.c;
          const ret = (exitPx - openBuy) / openBuy;
          if (ret >= 0) w++;
          else l++;
          compounded *= 1 + ret;
          openBuy = null;
        }
        last = { type: 'SELL', time: c.time };
      }
    }
    return {
      buyCount: b,
      sellCount: s,
      lastSignal: last,
      wins: w,
      losses: l,
      netPairPct: w + l > 0 ? (compounded - 1) * 100 : null,
      activeStopPrice: openBuy !== null ? openBuy * (1 - STOP_LOSS_PCT) : null,
    };
  }, [candles]);

  if (loading && !quote) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 min-h-[380px] flex flex-col justify-between">
        <div className="space-y-2 animate-pulse">
          <div className="h-4 w-32 bg-slate-200 rounded" />
          <div className="h-8 w-44 bg-slate-200 rounded" />
        </div>
        <div className="h-[264px] w-full bg-slate-100 rounded animate-pulse" />
      </div>
    );
  }

  if (!quote) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 min-h-[380px] flex flex-col items-center justify-center text-center">
        <p className="text-sm font-medium text-slate-900">Loading live chart…</p>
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
  const firstJanPrice = range === 'jan1' && quote.series.length > 0 ? quote.series[0].price : null;
  const refPrice = range === '1d' && quote.previousClose > 0 ? quote.previousClose : firstJanPrice;
  const minVal = prices.length ? Math.min(...prices, ...(refPrice ? [refPrice] : [])) : quote.price * 0.99;
  const maxVal = prices.length ? Math.max(...prices, ...(refPrice ? [refPrice] : [])) : quote.price * 1.01;
  const pad = Math.max((maxVal - minVal) * 0.12, quote.price * 0.0015);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span className="font-mono font-semibold text-slate-900">{quote.symbol}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-[190px]">{quote.name}</span>
            {lastSignal && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono font-semibold ${
                    lastSignal.type === 'BUY' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  Last: {lastSignal.type} ({lastSignal.time})
                </span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 mt-1">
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
            </span>
            <span className="text-[11px] font-mono tabular text-slate-500">
              {buyCount} Buy · {sellCount} Sell
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSignals((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showSignals
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {showSignals ? 'Buy/Sell: On' : 'Buy/Sell: Off'}
          </button>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md shrink-0">
            {(
              [
                ['candles', 'Candles'],
                ['line', 'Line'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md shrink-0">
            {(
              [
                ['jan1', 'Jan Wk 1'],
                ['5d', '5D'],
                ['1d', '1D'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onRangeChange(id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
              className="inline-flex items-center p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Live Multi-Source Consensus Strip (TradingView + 5-Source Fusion + Honest Win/Loss Pair Count) */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2 border-b border-slate-100 text-[11px] font-mono tabular">
        {stockInfo ? (
          <>
            <span className="text-slate-500">
              TV 1H{' '}
              <strong className={tvRatingTone(stockInfo.tvRec60)}>
                {tvRatingLabel(stockInfo.tvRec60)}
              </strong>
            </span>
            <span className="text-slate-500">
              TV 1D{' '}
              <strong className={tvRatingTone(stockInfo.tvRec1d)}>
                {tvRatingLabel(stockInfo.tvRec1d)}
              </strong>
            </span>
            <span className="text-slate-500">
              TV 1W{' '}
              <strong className={tvRatingTone(stockInfo.tvRec1w)}>
                {tvRatingLabel(stockInfo.tvRec1w)}
              </strong>
            </span>
            <span className="text-slate-500">
              Consensus{' '}
              <strong className="text-slate-900">
                {stockInfo.checksAgree ?? 0}/{stockInfo.checksTotal ?? 5} · {stockInfo.upOdds}% Up
              </strong>
            </span>
            {stockInfo.strategyLabel && (
              <span className="text-slate-500">
                Setup{' '}
                <strong
                  className={
                    stockInfo.dipSetup ? 'text-emerald-700' : 'text-slate-800'
                  }
                >
                  {stockInfo.strategyLabel}
                </strong>
              </span>
            )}
            {stockInfo.insiderTag && (
              <span className="text-emerald-700 font-semibold">{stockInfo.insiderTag}</span>
            )}
            {stockInfo.masterOwned && (
              <span className="text-sky-700 font-semibold">Top Trader Held</span>
            )}
            {stockInfo.newsShift !== 0 && (
              <span
                className={
                  stockInfo.newsShift > 0 ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'
                }
              >
                News {stockInfo.newsShift > 0 ? `+${stockInfo.newsShift}` : stockInfo.newsShift}
              </span>
            )}
          </>
        ) : (
          <span className="text-slate-500">
            Chart live · Multi-source ratings load with Top 500 matches
          </span>
        )}
        {activeStopPrice !== null && (
          <span className="text-red-700 font-semibold">
            -5% Stop {formatPrice(activeStopPrice, quote.symbol)}
          </span>
        )}
        {wins + losses > 0 && (
          <span className="ml-auto text-slate-500">
            Pairs{' '}
            <strong className="text-slate-900">
              {wins}W / {losses}L
            </strong>
            {netPairPct !== null && (
              <span className={netPairPct >= 0 ? ' text-emerald-700' : ' text-red-700'}>
                {' '}
                ({netPairPct >= 0 ? `+${netPairPct.toFixed(2)}` : netPairPct.toFixed(2)}%)
              </span>
            )}
          </span>
        )}
      </div>

      <div className="mt-3" style={{ height: mode === 'candles' ? CHART_HEIGHT + 24 : CHART_HEIGHT }}>
        {candles.length > 1 ? (
          mode === 'candles' ? (
            <CandlestickCanvas
              data={candles}
              symbol={quote.symbol}
              refPrice={refPrice}
              stopPrice={activeStopPrice}
              range={range}
              showSignals={showSignals}
            />
          ) : (
            <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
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
                  }}
                  formatter={(value: unknown) => [formatPrice(Number(value), quote.symbol), quote.symbol]}
                />
                {refPrice && (
                  <ReferenceLine y={refPrice} stroke="#94A3B8" strokeDasharray="4 4" strokeWidth={1} />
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
          )
        ) : (
          <div className="h-full flex items-center justify-center text-xs text-slate-500">
            Loading live candles…
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 mt-2 border-t border-slate-100 text-xs">
        <div>
          <span className="text-slate-400 block text-[11px]">Low – High</span>
          <span className="font-mono text-slate-900 tabular block">
            {formatPrice(quote.dayLow, quote.symbol)} – {formatPrice(quote.dayHigh, quote.symbol)}
          </span>
        </div>
        <div>
          <span className="text-slate-400 block text-[11px]">Floor / Ceiling</span>
          <span className="font-mono text-slate-900 tabular block">
            {formatPrice(quote.support, quote.symbol)} / {formatPrice(quote.resistance, quote.symbol)}
          </span>
        </div>
        <div>
          <span className="text-slate-400 block text-[11px]">Vol · vs Avg</span>
          <span className="font-mono text-slate-900 tabular block">
            {formatVolume(quote.volume)} · {formatPercent(quote.priceVsVwapPct)}
          </span>
        </div>
        <div>
          <span className="text-slate-400 block text-[11px]">Trend · RSI</span>
          <span className="font-mono text-slate-900 tabular block">
            {quote.trend} · {quote.rsi14 ?? '—'}
          </span>
        </div>
      </div>

      <p className="mt-2.5 text-[10.5px] text-slate-400 leading-snug">
        Prices &amp; candles use live Yahoo Finance quotes (1s refresh). TV 1H/1D/1W indicator gauges run on TradingView&apos;s free 15m-delayed scanner. -5% stop rule is simulated — real prices can gap past any stop.
      </p>
    </div>
  );
}
