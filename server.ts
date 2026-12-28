import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import type {
  AccuracyReport,
  AssetQuote,
  FundPrediction,
  GroundedSource,
  Horizon,
  ImpactDirection,
  IntelligenceSignal,
  LeaderStockItem,
  LeadersResponse,
  MasterPortfolio,
  MasterTraderItem,
  PricePoint,
  ScanReport,
  SearchResultItem,
  SignalCategory,
  Stock500Item,
  Stocks500Response,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SYMBOL_REGEX = /^[A-Z0-9^.=/-]{1,12}$/;
const VALID_RANGES = new Set(['1d', '5d', '1mo', 'jan1']);
const VALID_INTERVALS = new Set(['2m', '5m', '15m', '30m', '60m', '1h', '1d']);
const VALID_HORIZONS = new Set<Horizon>(['2h', '24h', '7d']);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));

// ---------- SERVER-SIDE PASSWORD GATE ----------
const DEFAULT_PASSCODE_SCRYPT =
  '5ea9acc8ccda7de68e5694b50ae7c9f6:789daf2904e801c0d04b639737c4db88aa12f8e1d4a8d74f4d83ee653b67a188bb5519e6a14608485d9bc05aaacb328d548bd5aa9e2cf9357d150e7a0a0b7227';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update(`mathew-trading:${DEFAULT_PASSCODE_SCRYPT}`).digest();
const revokedTokens = new Set<string>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function verifyAccessPassword(candidate: string): boolean {
  if (!candidate || typeof candidate !== 'string' || candidate.length > 128) return false;
  const [salt, storedHex] = DEFAULT_PASSCODE_SCRYPT.split(':');
  if (!salt || !storedHex) return false;
  const derived = crypto.scryptSync(candidate, salt, 64);
  const expected = Buffer.from(storedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function createSessionToken(now: number): string {
  const payload = Buffer.from(
    JSON.stringify({ exp: now + SESSION_TTL_MS, jti: crypto.randomBytes(8).toString('hex') })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length >= 32 ? token : null;
}

function isTokenValid(token: string | null): boolean {
  if (!token || revokedTokens.has(token)) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      exp?: number;
    };
    return typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  if (!isTokenValid(token)) {
    res.status(401).json({ error: 'Password required to unlock Mathew Trading.' });
    return;
  }
  next();
}

app.get('/api/auth/status', (req: Request, res: Response) => {
  res.json({ authenticated: isTokenValid(getBearerToken(req)) });
});

app.post('/api/auth/unlock', (req: Request, res: Response) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (entry && entry.resetAt > now && entry.count >= 12) {
    res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (!verifyAccessPassword(password)) {
    const nextCount = entry && entry.resetAt > now ? entry.count + 1 : 1;
    loginAttempts.set(ip, { count: nextCount, resetAt: now + 5 * 60_000 });
    res.status(401).json({ error: 'Wrong password. Please try again.' });
    return;
  }
  loginAttempts.delete(ip);
  const token = createSessionToken(now);
  res.json({ token, expiresInMs: SESSION_TTL_MS });
});

app.post('/api/auth/lock', (req: Request, res: Response) => {
  const token = getBearerToken(req);
  if (token) {
    if (revokedTokens.size > 5000) revokedTokens.clear();
    revokedTokens.add(token);
  }
  res.json({ ok: true });
});

// Protect all data, search, scan, leaders, accuracy, and chatbot routes
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/auth/status' || req.path === '/auth/unlock' || req.path === '/auth/lock') {
    next();
    return;
  }
  requireAuth(req, res, next);
});

// ---------- TRUSTED SOURCE ALLOWLIST ----------
const TRUSTED_SOURCE_PATTERNS: RegExp[] = [
  /reuters/i,
  /bloomberg/i,
  /associated press|\bap news\b|\bap\b/i,
  /wall street journal|\bwsj\b/i,
  /financial times|\bft\.com\b/i,
  /\bcnbc\b/i,
  /marketwatch/i,
  /barron'?s/i,
  /investor'?s business daily|\bibd\b/i,
  /yahoo finance/i,
  /investopedia/i,
  /motley fool/i,
  /seeking alpha/i,
  /\bforbes\b/i,
  /\bfortune\b/i,
  /business insider/i,
  /economist/i,
  /fox business/i,
  /\bnbc news\b|\bcbs news\b|\babc news\b/i,
  /\bbbc\b|\bnpr\b|\bpbs\b/i,
  /politico|the hill|axios/i,
  /new york times|\bnyt\b|washington post|usa today/i,
  /kiplinger|morningstar|benzinga|thestreet|zacks|tipranks/i,
  /nasdaq|nyse|etf\.com|s&p global|moody'?s/i,
  /vanguard|blackrock|fidelity|schwab|goldman sachs|jpmorgan/i,
  /\bsec\.gov\b|securities and exchange|federal reserve|\btreasury\b|\bbls\.gov\b|congress\.gov|capitol trades/i,
  /the fly|stock analysis|gurufocus|hedge follow|barchart|investing\.com|tradingview/i,
];

function isTrustedSource(label: string): boolean {
  const clean = (label || '').trim();
  if (!clean) return false;
  return TRUSTED_SOURCE_PATTERNS.some((re) => re.test(clean));
}

// Fast in-memory caches
const quoteCache = new Map<string, { expiresAt: number; quote: AssetQuote }>();
const searchCache = new Map<string, { expiresAt: number; items: SearchResultItem[] }>();
const feedCache = new Map<string, { expiresAt: number; data: IntelligenceSignal[] }>();
let trendingCache: { expiresAt: number; symbols: string[] } | null = null;
const scanCache = new Map<string, { expiresAt: number; report: ScanReport }>();
const stocks500Cache = new Map<string, { expiresAt: number; payload: Stocks500Response }>();
let leadersCache: { expiresAt: number; payload: LeadersResponse } | null = null;
let accuracyCache: { expiresAt: number; payload: AccuracyReport } | null = null;

function getFirstMondayOfJanuary(year = new Date().getUTCFullYear()): Date {
  const d = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
  const day = d.getUTCDay(); // 0=Sun, 1=Mon, ...
  const offset = day === 1 ? 0 : day === 0 ? 1 : 8 - day;
  d.setUTCDate(1 + offset);
  return d;
}

const DEFAULT_SYMBOLS = [
  'SPY',
  'QQQ',
  'NVDA',
  'AAPL',
  'MSFT',
  'TSLA',
  'SMH',
  'VGT',
  'XLF',
  'XLE',
  'XLV',
  'ITA',
  'GLD',
  'TLT',
  'IWM',
  'SGOV',
  'BTC-USD',
  '^VIX',
  '^TNX',
];

const FUND_UNIVERSE: Array<{ ticker: string; name: string; category: string }> = [
  { ticker: 'QQQ', name: 'Invesco QQQ Trust (Nasdaq-100)', category: 'Large-Cap Tech' },
  { ticker: 'SPY', name: 'SPDR S&P 500 ETF Trust', category: 'US Broad Market' },
  { ticker: 'SMH', name: 'VanEck Semiconductor ETF', category: 'AI & Chips' },
  { ticker: 'VGT', name: 'Vanguard Information Technology ETF', category: 'Technology' },
  { ticker: 'XLF', name: 'Financial Select Sector SPDR Fund', category: 'Banks & Finance' },
  { ticker: 'XLE', name: 'Energy Select Sector SPDR Fund', category: 'Oil & Energy' },
  { ticker: 'XLV', name: 'Health Care Select Sector SPDR Fund', category: 'Healthcare' },
  { ticker: 'ITA', name: 'iShares U.S. Aerospace & Defense ETF', category: 'Defense' },
  { ticker: 'IWM', name: 'iShares Russell 2000 ETF', category: 'Small-Cap US' },
  { ticker: 'GLD', name: 'SPDR Gold Shares', category: 'Gold / Safe Haven' },
  { ticker: 'TLT', name: 'iShares 20+ Year Treasury Bond ETF', category: 'Long Bonds' },
  { ticker: 'SGOV', name: 'iShares 0-3 Month Treasury Bond ETF', category: 'Cash / T-Bills' },
];

const TRACKED_TICKER_SET = new Set([
  'SPY', 'QQQ', 'IWM', 'DIA', 'NVDA', 'AAPL', 'MSFT', 'AMZN', 'META', 'GOOGL', 'GOOG',
  'TSLA', 'AMD', 'INTC', 'AVGO', 'TSM', 'NFLX', 'PLTR', 'COIN', 'SOFI', 'ORCL', 'BAC',
  'JPM', 'GS', 'XOM', 'CVX', 'LMT', 'RTX', 'NOC', 'BA', 'SMH', 'XLF', 'XLE', 'GLD', 'TLT',
  'VGT', 'XLV', 'ITA', 'BTC', 'ETH', 'ACHR', 'NOW',
]);

const COMPANY_TO_TICKER: Array<[RegExp, string]> = [
  [/\bnvidia\b/i, 'NVDA'],
  [/\bapple\b/i, 'AAPL'],
  [/\bmicrosoft\b/i, 'MSFT'],
  [/\btesla\b/i, 'TSLA'],
  [/\bamazon\b/i, 'AMZN'],
  [/\balphabet\b|\bgoogle\b/i, 'GOOGL'],
  [/\bmeta\b|\bfacebook\b/i, 'META'],
  [/\bpalantir\b/i, 'PLTR'],
  [/\bcoinbase\b/i, 'COIN'],
  [/\bamd\b/i, 'AMD'],
  [/\bintel\b/i, 'INTC'],
  [/\bbroadcom\b/i, 'AVGO'],
  [/\bnetflix\b/i, 'NFLX'],
  [/\bboeing\b/i, 'BA'],
  [/\bbitcoin\b/i, 'BTC-USD'],
  [/\bethereum\b/i, 'ETH-USD'],
  [/\bgold\b/i, 'GLD'],
  [/\boil\b|\bcrude\b|\bopec\b/i, 'XLE'],
  [/\btreasury\b|\bbonds?\b/i, 'TLT'],
  [/\bs&p 500\b|\bs&p\b/i, 'SPY'],
  [/\bnasdaq\b/i, 'QQQ'],
  [/\blockheed\b|\bdefense\b|\bnato\b|\bmissile\b/i, 'ITA'],
  [/\bbanks?\b|\bjpmorgan\b|\bgoldman\b/i, 'XLF'],
  [/\bsemiconductor\b|\bchipmakers?\b|\bchips?\b/i, 'SMH'],
];

function sanitizeUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function calcEMA(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((acc, v) => acc + v, 0) / period;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return round(ema, 2);
}

function calcRSI(values: number[], period = 14): number | null {
  if (values.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const delta = values[i] - values[i - 1];
    if (delta >= 0) gains += delta;
    else losses += Math.abs(delta);
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < values.length; i++) {
    const delta = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + (delta > 0 ? delta : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (delta < 0 ? Math.abs(delta) : 0)) / period;
  }
  if (avgLoss === 0) return 100;
  return round(100 - 100 / (1 + avgGain / avgLoss), 1);
}

function calcVolatilityPct(values: number[]): number | null {
  if (values.length < 5) return null;
  const returns: number[] = [];
  for (let i = 1; i < values.length; i++) {
    if (values[i - 1] > 0) returns.push((values[i] - values[i - 1]) / values[i - 1]);
  }
  if (returns.length < 3) return null;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, r) => a + (r - mean) ** 2, 0) / returns.length;
  return round(Math.sqrt(variance) * Math.sqrt(returns.length) * 100, 2);
}

function formatChartTime(tsSeconds: number, range: string): string {
  const date = new Date(tsSeconds * 1000);
  if (range === '1d') {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'America/New_York',
    });
  }
  if (range === 'jan1' || range === '1mo') {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'America/New_York',
    });
  }
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/New_York',
  });
}

function formatRelativeAge(isoDate: string): string {
  const ms = Date.now() - new Date(isoDate).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'Just now';
  const mins = Math.floor(ms / 60_000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(isoDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const BULLISH_TERMS: Array<[RegExp, number]> = [
  [/\b(surge|soar|skyrocket|breakout|all-time high|record high)\b/i, 3],
  [/\b(rally|jump|climb|gain|rebound|bounce|beat|beats|outperform|upgrade)\b/i, 2],
  [/\b(buyback|repurchase|dividend hike|rate cut|stimulus|deal|ceasefire|truce|approval)\b/i, 2.5],
  [/\b(bullish|strong demand|raises guidance|raised forecast|record revenue|expansion|contract win|insider buy)\b/i, 2.5],
  [/\b(invests?|investing|billion.*data center|ai spending|capex boost)\b/i, 2],
  [/\b(cooling inflation|jobs beat|soft landing|optimism|boost)\b/i, 1.8],
];

const BEARISH_TERMS: Array<[RegExp, number]> = [
  [/\b(crash|plunge|collapse|sell-?off|tank|tumble|bloodbath|panic|default)\b/i, 3.2],
  [/\b(war|invasion|missile|airstrike|escalation|retaliation|blockade|embargo)\b/i, 2.8],
  [/\b(tariff|tariffs|sanction|sanctions|export ban|trade war|shutdown|impeachment)\b/i, 2.3],
  [/\b(drop|fall|slump|decline|slip|miss|misses|downgrade|warning|cuts? guidance)\b/i, 2],
  [/\b(recession|inflation spike|rate hike|hawkish|layoffs?|lawsuit|probe|investigation|fraud|debt crisis)\b/i, 2.4],
  [/\b(bearish|overvalued|bubble|fear|risk|uncertainty|insider sell|sold shares)\b/i, 1.6],
];

function scoreHeadline(text: string): {
  direction: ImpactDirection;
  rawScore: number; // -10 to +10
  strength: number; // 1 to 10
} {
  let score = 0;
  for (const [re, weight] of BULLISH_TERMS) {
    if (re.test(text)) score += weight;
  }
  for (const [re, weight] of BEARISH_TERMS) {
    if (re.test(text)) score -= weight;
  }
  const clamped = clamp(score, -10, 10);
  const strength = clamp(Math.round(Math.abs(clamped) * 1.45 + 3), 2, 10);
  const direction: ImpactDirection =
    clamped >= 1.2 ? 'bullish' : clamped <= -1.2 ? 'bearish' : 'neutral';
  return { direction, rawScore: round(clamped, 1), strength };
}

function detectSymbols(text: string, focusSymbol?: string): string[] {
  const found = new Set<string>();
  const upperMatches = text.match(/\$([A-Z]{1,5})\b|\b([A-Z]{2,5})\b/g) || [];
  for (const token of upperMatches) {
    const clean = token.replace('$', '');
    if (TRACKED_TICKER_SET.has(clean)) found.add(clean);
  }
  for (const [re, ticker] of COMPANY_TO_TICKER) {
    if (re.test(text)) found.add(ticker);
  }
  if (found.size === 0 && focusSymbol && SYMBOL_REGEX.test(focusSymbol)) {
    // Only attach focusSymbol if text mentions broad market
    if (/\b(market|stocks?|equities|wall street|investors?|etf|index)\b/i.test(text)) {
      found.add(focusSymbol);
    }
  }
  return Array.from(found).slice(0, 4);
}

async function fetchYahooQuote(
  symbol: string,
  range: string,
  interval: string
): Promise<AssetQuote | null> {
  const cacheKey = `${symbol}:${range}:${interval}`;
  const cached = quoteCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.quote;
  }

  const firstMonday = getFirstMondayOfJanuary();
  const period1 = Math.floor(firstMonday.getTime() / 1000);
  const period2 = Math.floor(Date.now() / 1000) + 3600;
  const url =
    range === 'jan1'
      ? `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          symbol
        )}?period1=${period1}&period2=${period2}&interval=1d&includePrePost=false`
      : `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          symbol
        )}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(
          interval
        )}&includePrePost=false`;

  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MathewTrading/1.0)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) return null;

    const payload = (await resp.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            symbol?: string;
            shortName?: string;
            longName?: string;
            currency?: string;
            exchangeName?: string;
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            regularMarketDayHigh?: number;
            regularMarketDayLow?: number;
            regularMarketVolume?: number;
            marketState?: string;
            regularMarketTime?: number;
          };
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              close?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };

    const result = payload.chart?.result?.[0];
    const meta = result?.meta;
    if (!result || !meta || typeof meta.regularMarketPrice !== 'number') return null;

    const timestamps = result.timestamp ?? [];
    const quoteArr = result.indicators?.quote?.[0];
    const opensRaw = quoteArr?.open ?? [];
    const closesRaw = quoteArr?.close ?? [];
    const volumesRaw = quoteArr?.volume ?? [];
    const highsRaw = quoteArr?.high ?? [];
    const lowsRaw = quoteArr?.low ?? [];

    const series: PricePoint[] = [];
    const closes: number[] = [];
    let pvSum = 0;
    let volSum = 0;

    for (let i = 0; i < timestamps.length; i++) {
      const c = closesRaw[i];
      if (typeof c === 'number' && Number.isFinite(c)) {
        const dec = c < 5 ? 3 : 2;
        const v = typeof volumesRaw[i] === 'number' && Number.isFinite(volumesRaw[i]!)
          ? Number(volumesRaw[i])
          : 0;
        const o = typeof opensRaw[i] === 'number' && Number.isFinite(opensRaw[i]!)
          ? Number(opensRaw[i])
          : c;
        const hRaw = typeof highsRaw[i] === 'number' && Number.isFinite(highsRaw[i]!)
          ? Number(highsRaw[i])
          : Math.max(o, c);
        const lRaw = typeof lowsRaw[i] === 'number' && Number.isFinite(lowsRaw[i]!)
          ? Number(lowsRaw[i])
          : Math.min(o, c);
        const h = Math.max(hRaw, o, c);
        const l = Math.min(lRaw, o, c);
        pvSum += ((h + l + c) / 3) * v;
        volSum += v;
        closes.push(c);
        series.push({
          time: formatChartTime(timestamps[i], range),
          timestamp: timestamps[i] * 1000,
          open: round(o, dec),
          high: round(h, dec),
          low: round(l, dec),
          price: round(c, dec),
          volume: v,
        });
      }
    }

    // Properly aggregate OHLC buckets so candlestick wicks and bodies stay accurate
    let trimmedSeries = series;
    const maxCandles = 72;
    if (series.length > maxCandles) {
      const bucketSize = Math.ceil(series.length / maxCandles);
      const aggregated: PricePoint[] = [];
      for (let start = 0; start < series.length; start += bucketSize) {
        const slice = series.slice(start, start + bucketSize);
        if (slice.length === 0) continue;
        const first = slice[0];
        const last = slice[slice.length - 1];
        let hi = -Infinity;
        let lo = Infinity;
        let vol = 0;
        for (const p of slice) {
          hi = Math.max(hi, p.high ?? p.price, p.open ?? p.price, p.price);
          lo = Math.min(lo, p.low ?? p.price, p.open ?? p.price, p.price);
          vol += p.volume;
        }
        aggregated.push({
          time: last.time,
          timestamp: last.timestamp,
          open: first.open ?? first.price,
          high: hi,
          low: lo,
          price: last.price,
          volume: vol,
        });
      }
      trimmedSeries = aggregated;
    }

    const price = meta.regularMarketPrice;
    const decPrice = price < 5 ? 3 : 2;
    const roundedPrice = round(price, decPrice);

    // Keep the final candle synced to Yahoo's exact live regularMarketPrice
    if (trimmedSeries.length > 0) {
      const lastBar = trimmedSeries[trimmedSeries.length - 1];
      trimmedSeries[trimmedSeries.length - 1] = {
        ...lastBar,
        price: roundedPrice,
        high: round(Math.max(lastBar.high ?? lastBar.price, lastBar.open ?? lastBar.price, roundedPrice), decPrice),
        low: round(Math.min(lastBar.low ?? lastBar.price, lastBar.open ?? lastBar.price, roundedPrice), decPrice),
      };
    }

    // For multi-day ranges (5d, jan1), Yahoo omits meta.previousClose and sets chartPreviousClose to the START of the chart.
    // Derive TRUE yesterday's close from the daily series so changePercent always matches today's live move on phones!
    let prevClose: number;
    if (typeof meta.previousClose === 'number' && Number.isFinite(meta.previousClose) && meta.previousClose > 0) {
      prevClose = meta.previousClose;
    } else if (range !== '1d' && series.length >= 2) {
      const regMs = typeof meta.regularMarketTime === 'number' ? meta.regularMarketTime * 1000 : Date.now();
      const etDay = (ms: number) =>
        new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      const lastBarDay = etDay(series[series.length - 1].timestamp);
      const regDay = etDay(regMs);
      prevClose = lastBarDay === regDay ? series[series.length - 2].price : series[series.length - 1].price;
    } else {
      prevClose = meta.chartPreviousClose ?? price;
    }
    const change = price - prevClose;
    const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

    const ema9 = calcEMA(closes, 9);
    const ema21 = calcEMA(closes, 21);
    const rsi14 = calcRSI(closes, 14);
    const vwap = volSum > 0 ? round(pvSum / volSum, 2) : null;
    const priceVsVwapPct = vwap && vwap > 0 ? round(((price - vwap) / vwap) * 100, 2) : null;
    const volatilityPct = calcVolatilityPct(closes);

    let trend: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';
    if (ema9 !== null && ema21 !== null) {
      if (ema9 > ema21 * 1.0005 && changePercent >= -0.15) trend = 'Bullish';
      else if (ema9 < ema21 * 0.9995 && changePercent <= 0.15) trend = 'Bearish';
    } else if (changePercent > 0.35) {
      trend = 'Bullish';
    } else if (changePercent < -0.35) {
      trend = 'Bearish';
    }

    const recentWindow = closes.slice(-24);
    const support = recentWindow.length ? round(Math.min(...recentWindow), 2) : null;
    const resistance = recentWindow.length ? round(Math.max(...recentWindow), 2) : null;

    const volumeValues = series.map((p) => p.volume).filter((v) => v > 0);
    let avgVolumeRatio: number | null = null;
    if (volumeValues.length >= 6) {
      const avgVol = volumeValues.slice(0, -1).reduce((a, b) => a + b, 0) / (volumeValues.length - 1);
      const lastVol = volumeValues[volumeValues.length - 1];
      if (avgVol > 0) avgVolumeRatio = round(lastVol / avgVol, 2);
    }

    const quote: AssetQuote = {
      symbol: meta.symbol || symbol,
      name: meta.shortName || meta.longName || symbol,
      currency: meta.currency || 'USD',
      exchange: meta.exchangeName || '',
      price: round(price, price < 5 ? 3 : 2),
      previousClose: round(prevClose, prevClose < 5 ? 3 : 2),
      change: round(change, 2),
      changePercent: round(changePercent, 2),
      dayHigh: round(meta.regularMarketDayHigh ?? (resistance ?? price), 2),
      dayLow: round(meta.regularMarketDayLow ?? (support ?? price), 2),
      volume: Number(meta.regularMarketVolume ?? volSum),
      avgVolumeRatio,
      rsi14,
      ema9,
      ema21,
      vwap,
      priceVsVwapPct,
      volatilityPct,
      support,
      resistance,
      trend,
      marketState: meta.marketState || 'REGULAR',
      updatedAt: meta.regularMarketTime
        ? new Date(meta.regularMarketTime * 1000).toISOString()
        : new Date().toISOString(),
      periodStartDate:
        range === 'jan1'
          ? firstMonday.toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              timeZone: 'UTC',
            })
          : undefined,
      periodReturnPct:
        range === 'jan1' && series.length >= 2 && series[0].price > 0
          ? round(((price - series[0].price) / series[0].price) * 100, 2)
          : undefined,
      series: trimmedSeries,
    };

    quoteCache.set(cacheKey, { expiresAt: Date.now() + 850, quote });
    return quote;
  } catch {
    return null;
  }
}

async function fetchTrendingSymbols(): Promise<string[]> {
  if (trendingCache && trendingCache.expiresAt > Date.now()) {
    return trendingCache.symbols;
  }
  try {
    const resp = await fetch(
      'https://query1.finance.yahoo.com/v1/finance/trending/US?count=12',
      {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MathewTrading/1.0)' },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      finance?: { result?: Array<{ quotes?: Array<{ symbol?: string }> }> };
    };
    const symbols = (data.finance?.result?.[0]?.quotes ?? [])
      .map((q) => (typeof q.symbol === 'string' ? q.symbol.toUpperCase() : ''))
      .filter((s) => SYMBOL_REGEX.test(s) && !s.startsWith('^'))
      .slice(0, 8);
    trendingCache = { expiresAt: Date.now() + 180_000, symbols };
    return symbols;
  } catch {
    return [];
  }
}

async function fetchGoogleNewsRss(
  query: string,
  category: SignalCategory,
  limit = 6,
  focusSymbol?: string
): Promise<IntelligenceSignal[]> {
  const cacheKey = `gn:${category}:${query}`;
  const cached = feedCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(
    query
  )}&hl=en-US&gl=US&ceid=US:en`;

  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MathewTrading/1.0)',
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!resp.ok) return [];
    const xml = await resp.text();
    const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];

    const items: IntelligenceSignal[] = [];
    for (let i = 0; i < itemMatches.length && items.length < limit; i++) {
      const block = itemMatches[i];
      const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '';
      const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? '';
      const pubRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? '';
      const sourceRaw = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? '';

      const fullTitle = decodeXmlEntities(titleRaw);
      const sourceLabel =
        decodeXmlEntities(sourceRaw) ||
        fullTitle.split(' - ').slice(-1)[0]?.trim() ||
        'News Wire';
      const cleanTitle = fullTitle.includes(` - ${sourceLabel}`)
        ? fullTitle.slice(0, fullTitle.lastIndexOf(` - ${sourceLabel}`)).trim()
        : fullTitle;
      const safeLink = sanitizeUrl(decodeXmlEntities(linkRaw));
      if (!cleanTitle || !safeLink) continue;
      // Only accept headlines from verified, trusted financial news wires and official sites
      if (!isTrustedSource(sourceLabel)) continue;

      const parsedDate = pubRaw ? new Date(pubRaw) : new Date();
      const publishedAt = Number.isNaN(parsedDate.getTime())
        ? new Date().toISOString()
        : parsedDate.toISOString();

      const { direction, strength } = scoreHeadline(cleanTitle);
      const affectedSymbols = detectSymbols(cleanTitle, focusSymbol);

      const categoryExplanation: Record<SignalCategory, string> = {
        politics: 'Policy, tax, tariff, or regulatory headline that can shift US stocks and sectors.',
        geopolitics: 'Global conflict, trade, or sanctions development tracked for market risk impact.',
        traders: 'Public disclosure, hedge fund, options, or retail trader activity signal.',
        spending: 'Corporate capital spending, buyback, contract, or M&A deal affecting growth outlook.',
        macro: 'Interest rates, inflation, jobs, or central bank news steering market direction.',
        earnings: 'Company earnings, sales, or analyst update moving near-term share prices.',
      };

      const impactNote =
        direction === 'bullish'
          ? 'Leans supportive for prices.'
          : direction === 'bearish'
          ? 'Adds downside / sell-off pressure.'
          : 'Mixed impact — watch follow-through.';

      items.push({
        id: `gn-${category}-${i}-${Math.abs(hashString(cleanTitle))}`,
        category,
        title: cleanTitle,
        summary: `${categoryExplanation[category]} ${impactNote}`,
        direction,
        strength,
        affectedSymbols,
        timeframe: formatRelativeAge(publishedAt),
        publishedAt,
        sourceLabel,
        sourceUrl: safeLink,
      });
    }

    feedCache.set(cacheKey, { expiresAt: Date.now() + 180_000, data: items });
    return items;
  } catch {
    return [];
  }
}

async function fetchYahooNews(query: string, limit = 6): Promise<IntelligenceSignal[]> {
  const cacheKey = `yn:${query}`;
  const cached = feedCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
    query
  )}&newsCount=${limit}&quotesCount=0`;

  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MathewTrading/1.0)' },
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      news?: Array<{
        uuid?: string;
        title?: string;
        publisher?: string;
        link?: string;
        providerPublishTime?: number;
        relatedTickers?: string[];
      }>;
    };

    const items: IntelligenceSignal[] = [];
    for (const n of data.news ?? []) {
      const title = typeof n.title === 'string' ? n.title.trim() : '';
      const publisher = typeof n.publisher === 'string' ? n.publisher.trim() : '';
      const safeLink = sanitizeUrl(n.link);
      if (!title || !safeLink) continue;
      if (publisher && !isTrustedSource(publisher)) continue;

      const publishedAt =
        typeof n.providerPublishTime === 'number'
          ? new Date(n.providerPublishTime * 1000).toISOString()
          : new Date().toISOString();

      let category: SignalCategory = 'earnings';
      if (/\b(tariff|war|sanction|china|iran|ukraine|nato|israel|russia|geopolit)/i.test(title)) {
        category = 'geopolitics';
      } else if (/\b(trump|congress|senate|white house|sec\b|doj\b|regulat|law|bill|policy)/i.test(title)) {
        category = 'politics';
      } else if (/\b(fed\b|inflation|cpi|yield|treasury|recession|jobs|payroll|rate cut|rate hike)/i.test(title)) {
        category = 'macro';
      } else if (/\b(buyback|acquisition|merger|capex|contract|invests?|billion|spend)/i.test(title)) {
        category = 'spending';
      } else if (/\b(insider|pelosi|hedge fund|short|options|retail|trader|reddit|wsb)/i.test(title)) {
        category = 'traders';
      }

      const { direction, strength } = scoreHeadline(title);
      const related = Array.isArray(n.relatedTickers)
        ? n.relatedTickers.filter((t) => SYMBOL_REGEX.test(t.toUpperCase())).slice(0, 4)
        : [];
      const affectedSymbols = related.length > 0 ? related : detectSymbols(title, query);

      items.push({
        id: `yn-${n.uuid || hashString(title)}`,
        category,
        title,
        summary:
          direction === 'bullish'
            ? 'Direct market coverage leans positive for related shares.'
            : direction === 'bearish'
            ? 'Direct market coverage flags near-term downside risk.'
            : 'Active market coverage — balance with live price trend.',
        direction,
        strength,
        affectedSymbols,
        timeframe: formatRelativeAge(publishedAt),
        publishedAt,
        sourceLabel: n.publisher || 'Yahoo Finance',
        sourceUrl: safeLink,
      });
    }

    feedCache.set(cacheKey, { expiresAt: Date.now() + 180_000, data: items });
    return items;
  } catch {
    return [];
  }
}

async function fetchSecForm4Filings(limit = 5): Promise<IntelligenceSignal[]> {
  const cacheKey = 'sec:form4';
  const cached = feedCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const resp = await fetch(
      'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=4&count=20&output=atom',
      {
        headers: {
          'User-Agent': 'MathewTrading research@mathewtrading.example',
          Accept: 'application/atom+xml, application/xml, text/xml',
        },
        signal: AbortSignal.timeout(6500),
      }
    );
    if (!resp.ok) return [];
    const xml = await resp.text();
    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) ?? [];

    const items: IntelligenceSignal[] = [];
    for (let i = 0; i < entries.length && items.length < limit; i++) {
      const entry = entries[i];
      const titleRaw = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
      const linkHref = entry.match(/<link[^>]+href="([^"]+)"/i)?.[1] ?? '';
      const updatedRaw = entry.match(/<updated>([\s\S]*?)<\/updated>/i)?.[1] ?? '';

      const title = decodeXmlEntities(titleRaw).replace(/^4\s*-\s*/, 'SEC Insider Form 4: ');
      const safeLink = sanitizeUrl(linkHref);
      if (!title || !safeLink) continue;

      const parsedDate = updatedRaw ? new Date(updatedRaw) : new Date();
      const publishedAt = Number.isNaN(parsedDate.getTime())
        ? new Date().toISOString()
        : parsedDate.toISOString();

      items.push({
        id: `sec4-${i}-${Math.abs(hashString(title))}`,
        category: 'traders',
        title,
        summary:
          'Official U.S. SEC Form 4 filing disclosing a recent executive, director, or major shareholder stock change. Open the filing to confirm buy vs. sell.',
        direction: 'neutral',
        strength: 5,
        affectedSymbols: [],
        timeframe: formatRelativeAge(publishedAt),
        publishedAt,
        sourceLabel: 'SEC EDGAR (Official)',
        sourceUrl: safeLink,
      });
    }

    feedCache.set(cacheKey, { expiresAt: Date.now() + 300_000, data: items });
    return items;
  } catch {
    return [];
  }
}

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return h;
}

function computeQuantitativeScore(quotes: AssetQuote[], focusSymbol: string): {
  score: number;
  headline: string;
} {
  const focus =
    quotes.find((q) => q.symbol.toUpperCase() === focusSymbol.toUpperCase()) ||
    quotes.find((q) => q.symbol === 'SPY') ||
    quotes[0];
  const vix = quotes.find((q) => q.symbol === '^VIX');
  const spy = quotes.find((q) => q.symbol === 'SPY');
  const qqq = quotes.find((q) => q.symbol === 'QQQ');
  const tnx = quotes.find((q) => q.symbol === '^TNX');

  if (!focus) {
    return {
      score: 0,
      headline: 'Price history currently refreshing',
    };
  }

  let score = 0;
  const notes: string[] = [];

  score += clamp(focus.changePercent * 16, -32, 32);
  if (focus.trend === 'Bullish') {
    score += 18;
    notes.push(`${focus.symbol} trend is pointing up`);
  } else if (focus.trend === 'Bearish') {
    score -= 18;
    notes.push(`${focus.symbol} trend is pointing down`);
  } else {
    notes.push(`${focus.symbol} trading sideways`);
  }

  if (focus.rsi14 !== null) {
    if (focus.rsi14 > 74) {
      score -= 14;
      notes.push('price looks stretched high');
    } else if (focus.rsi14 < 28) {
      score += 10;
      notes.push('price looks beaten down');
    } else if (focus.rsi14 >= 52 && focus.rsi14 <= 66) {
      score += 10;
    } else if (focus.rsi14 <= 45) {
      score -= 8;
    }
  }

  if (focus.priceVsVwapPct !== null) {
    score += clamp(focus.priceVsVwapPct * 12, -12, 12);
  }

  if (vix) {
    if (vix.price >= 26) {
      score -= 22;
      notes.push(`fear gauge high (${vix.price})`);
    } else if (vix.price >= 20) {
      score -= 10;
      notes.push(`fear gauge cautious (${vix.price})`);
    } else if (vix.price < 16) {
      score += 10;
    }
    if (vix.changePercent > 8) score -= 12;
  }

  if (spy && qqq && focus.symbol !== 'SPY' && focus.symbol !== 'QQQ') {
    if (spy.changePercent > 0.3 && qqq.changePercent > 0.3) score += 8;
    if (spy.changePercent < -0.4 && qqq.changePercent < -0.4) score -= 8;
  }

  if (tnx && tnx.changePercent > 1.8) {
    score -= 10;
    notes.push(`borrowing rates rising (${tnx.price}%)`);
  }

  return {
    score: Math.round(clamp(score, -100, 100)),
    headline: notes.slice(0, 2).join(' · ') || 'Steady price action',
  };
}

function summarizePillar(
  items: IntelligenceSignal[],
  fallbackText: string
): { score: number; headline: string; count: number } {
  if (items.length === 0) {
    return { score: 0, headline: fallbackText, count: 0 };
  }
  let weightedSum = 0;
  let totalWeight = 0;
  for (const item of items) {
    const { rawScore } = scoreHeadline(item.title);
    const ageHours = Math.max(
      1,
      (Date.now() - new Date(item.publishedAt).getTime()) / 3_600_000
    );
    const recencyWeight = ageHours <= 6 ? 1.5 : ageHours <= 24 ? 1.2 : ageHours <= 72 ? 0.9 : 0.6;
    weightedSum += rawScore * recencyWeight * 10;
    totalWeight += recencyWeight;
  }
  const avgScore = totalWeight > 0 ? Math.round(clamp(weightedSum / totalWeight, -100, 100)) : 0;
  const topItem = items[0];
  const shortHeadline =
    topItem.title.length > 58 ? `${topItem.title.slice(0, 56).trim()}…` : topItem.title;
  return { score: avgScore, headline: shortHeadline, count: items.length };
}

function buildFundRankings(
  quotes: AssetQuote[],
  signals: IntelligenceSignal[],
  horizon: Horizon
): FundPrediction[] {
  const quoteMap = new Map(quotes.map((q) => [q.symbol.toUpperCase(), q]));
  const vix = quoteMap.get('^VIX')?.price ?? 17;
  const tnxChange = quoteMap.get('^TNX')?.changePercent ?? 0;

  const ranked = FUND_UNIVERSE.map((fund) => {
    const q = quoteMap.get(fund.ticker);
    const relatedNews = signals.filter(
      (s) =>
        s.affectedSymbols.includes(fund.ticker) ||
        (fund.ticker === 'ITA' && s.category === 'geopolitics') ||
        (fund.ticker === 'GLD' && s.category === 'geopolitics') ||
        (fund.ticker === 'TLT' && s.category === 'macro') ||
        (fund.ticker === 'SMH' && /\b(ai|chip|nvidia|semiconductor)/i.test(s.title)) ||
        (fund.ticker === 'XLE' && /\b(oil|energy|crude|opec|gas)/i.test(s.title)) ||
        (fund.ticker === 'XLF' && /\b(bank|fed|rate|yield|financial)/i.test(s.title))
    );

    const newsScore =
      relatedNews.length > 0
        ? relatedNews.reduce((acc, s) => acc + scoreHeadline(s.title).rawScore, 0) /
          relatedNews.length
        : 0;

    let baseProb = 50;
    if (q) {
      baseProb += clamp(q.changePercent * 8.5, -18, 18);
      if (q.trend === 'Bullish') baseProb += 7;
      if (q.trend === 'Bearish') baseProb -= 7;
      if (q.rsi14 !== null && q.rsi14 > 75) baseProb -= 6;
      if (q.rsi14 !== null && q.rsi14 < 30) baseProb += 4;
    }
    baseProb += clamp(newsScore * 2.4, -12, 12);

    // Defensive boosts when fear rises
    if (fund.ticker === 'GLD' && vix >= 20) baseProb += 7;
    if (fund.ticker === 'SGOV') baseProb = 62;
    if (fund.ticker === 'TLT' && tnxChange > 1.5) baseProb -= 8;

    const upsideProbability = Math.round(clamp(baseProb, 18, 82));
    const vol = q?.volatilityPct ?? 0.6;
    const riskLevel: FundPrediction['riskLevel'] =
      fund.ticker === 'SGOV' || fund.ticker === 'GLD'
        ? 'Low'
        : vol >= 1.2 || fund.ticker === 'SMH' || fund.ticker === 'IWM'
        ? 'High'
        : 'Moderate';

    let stance: FundPrediction['stance'] = 'Moderate Upside';
    if (fund.ticker === 'SGOV' || (fund.ticker === 'GLD' && vix >= 20)) {
      stance = 'Defensive Hedge';
    } else if (upsideProbability >= 60) {
      stance = 'Strong Upside';
    } else if (upsideProbability <= 41) {
      stance = 'Avoid / Risk';
    }

    const mult = horizon === '2h' ? 0.45 : horizon === '24h' ? 1.0 : 2.3;
    const band = Math.max(0.2, round(vol * mult * 1.4, 1));
    const center = round(((upsideProbability - 50) / 100) * band * 2.2, 1);
    const low = round(center - band, 1);
    const high = round(center + band, 1);
    const fmt = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;

    const trendWord =
      q?.trend === 'Bullish'
        ? 'price trend is rising'
        : q?.trend === 'Bearish'
        ? 'price trend is weakening'
        : 'price is moving steadily';

    const catalysts: string[] = [];
    if (q) catalysts.push(`${q.changePercent >= 0 ? '+' : ''}${q.changePercent.toFixed(2)}% live move`);
    if (relatedNews[0]) catalysts.push(relatedNews[0].sourceLabel);
    if (riskLevel === 'Low') catalysts.push('lower swings');

    return {
      ticker: fund.ticker,
      name: fund.name,
      category: fund.category,
      stance,
      estimatedRangePct: `${fmt(low)} to ${fmt(high)}`,
      estLowPct: low,
      estHighPct: high,
      estExpectedPct: center,
      upsideProbability,
      riskLevel,
      rationale: q
        ? `${fund.ticker} shows ${trendWord} at $${q.price} (${formatRelativeAge(q.updatedAt)})${
            relatedNews[0] ? `, tied to recent coverage: "${relatedNews[0].title.slice(0, 72)}"` : '.'
          }`
        : `Tracked via live market news and sector macro backdrop for ${fund.category.toLowerCase()}.`,
      riskTrigger:
        fund.ticker === 'TLT'
          ? 'Drops if bond yields climb higher on sticky inflation news.'
          : fund.ticker === 'GLD'
          ? 'Cool-down if geopolitical tension eases or the US dollar jumps.'
          : fund.ticker === 'XLE'
          ? 'Pulls back sharply if crude oil drops on supply increases.'
          : fund.ticker === 'SGOV'
          ? 'Low crash risk, though upside is capped to short-term Treasury yield.'
          : `Weakens if the fear gauge (VIX) jumps sharply or ${fund.ticker} breaks below recent support${
              q?.support ? ` ($${q.support})` : ''
            }.`,
      catalysts: catalysts.slice(0, 2),
    };
  });

  // Sort highest expected return first, then upside odds
  return ranked
    .sort((a, b) => (b.estExpectedPct ?? 0) - (a.estExpectedPct ?? 0) || b.upsideProbability - a.upsideProbability)
    .slice(0, 10);
}

// ---------- API ROUTES ----------

app.get('/api/stocks500', async (req: Request, res: Response) => {
  const rawHorizon = typeof req.query.horizon === 'string' ? req.query.horizon : '24h';
  const horizon: Horizon = VALID_HORIZONS.has(rawHorizon as Horizon)
    ? (rawHorizon as Horizon)
    : '24h';
  const force = req.query.force === '1' || req.query.force === 'true';

  const cached = stocks500Cache.get(horizon);
  if (!force && cached && cached.expiresAt > Date.now()) {
    res.json(cached.payload);
    return;
  }

  try {
    const spyRegimePromise = (async (): Promise<boolean> => {
      try {
        const r = await fetch(
          'https://query1.finance.yahoo.com/v8/finance/chart/SPY?range=2y&interval=1d',
          { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(5000) }
        );
        if (!r.ok) return true;
        const j = (await r.json()) as {
          chart?: { result?: Array<{ indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> };
        };
        const closes = (j.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? []).filter(
          (v): v is number => typeof v === 'number' && Number.isFinite(v)
        );
        if (closes.length < 200) return true;
        const sma200 = closes.slice(-200).reduce((a, b) => a + b, 0) / 200;
        return closes[closes.length - 1] > sma200;
      } catch {
        return true;
      }
    })();

    const vixPromise = (async (): Promise<number | null> => {
      try {
        const q = await fetchYahooQuote('^VIX', '5d', '1d');
        return q && Number.isFinite(q.price) ? round(q.price, 2) : null;
      } catch {
        return null;
      }
    })();

    const [resp, spyAboveSma200, liveVix] = await Promise.all([
      fetch('https://scanner.tradingview.com/america/scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (compatible; MathewTrading/1.0)',
        },
        body: JSON.stringify({
          filter: [
            { left: 'type', operation: 'in_range', right: ['stock'] },
            { left: 'is_primary', operation: 'equal', right: true },
            { left: 'market_cap_basic', operation: 'greater', right: 1000000000 },
          ],
          options: { lang: 'en' },
          symbols: { query: { types: [] }, tickers: [] },
          columns: [
            'name',
            'description',
            'close',
            'change',
            'change_abs',
            'volume',
            'market_cap_basic',
            'sector',
            'RSI',
            'Recommend.All|60',
            'Recommend.All',
            'Recommend.All|1W',
            'EMA20',
            'EMA50',
            'Perf.W',
            'Volatility.D',
            'relative_volume_10d_calc',
            'open',
            'high',
            'low',
            'SMA5',
            'SMA50',
            'SMA200',
            'RSI2',
          ],
          sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
          range: [0, 500],
        }),
        signal: AbortSignal.timeout(9000),
      }),
      spyRegimePromise,
      vixPromise,
    ]);

    if (!resp.ok) {
      res.status(502).json({ error: 'Top 500 live feed temporarily busy.' });
      return;
    }

    const raw = (await resp.json()) as {
      data?: Array<{ s?: string; d?: Array<string | number | null> }>;
    };

    const rows = Array.isArray(raw.data) ? raw.data : [];
    const sectorSet = new Set<string>();
    let upCount = 0;
    let mixedCount = 0;
    let downCount = 0;
    let dipSetupCount = 0;
    let watchDipCount = 0;
    let masterHoldingsMatched = 0;

    // Core holdings from top tracked investor portfolios (Buffett, Gates, Congress/Pelosi, Cathie Wood)
    const masterHeldSet = new Set([
      'AAPL', 'AXP', 'BAC', 'KO', 'CVX', 'OXY', 'MCO', 'CB', 'KHC',
      'MSFT', 'BRK-B', 'BRK.B', 'WM', 'CNI', 'CAT', 'DE', 'ECL', 'FDX',
      'NVDA', 'AVGO', 'PANW', 'CRWD', 'GOOGL', 'AMZN', 'VST', 'TEM',
      'TSLA', 'COIN', 'ROKU', 'PLTR', 'SHOP', 'PATH', 'ZM', 'HOOD',
    ]);

    // Pull live news, politics, geopolitics, master trader headlines & official SEC EDGAR Form 4 filings
    const [geoN, polN, trdN, spnN, macN, secFilings] = await Promise.all([
      fetchGoogleNewsRss('geopolitics sanctions tariffs oil trade war stocks', 'geopolitics', 8),
      fetchGoogleNewsRss('White House Congress tariffs policy stock market', 'politics', 8),
      fetchGoogleNewsRss('Warren Buffett OR Bill Gates OR Nancy Pelosi OR Donald Trump stock buy sell', 'traders', 10),
      fetchGoogleNewsRss('AI capex buyback acquisition earnings beat miss', 'spending', 8),
      fetchGoogleNewsRss('Federal Reserve interest rates inflation Treasury yield', 'macro', 6),
      fetchSecForm4Filings(20).catch(() => []),
    ]);
    const liveNewsPool = [...geoN, ...polN, ...trdN, ...spnN, ...macN];
    const tickerNewsShift = new Map<string, number>();
    const tickerSecTag = new Map<string, string>();
    let macroNewsSum = 0;
    for (const sig of liveNewsPool) {
      const hScore = scoreHeadline(sig.title).rawScore;
      macroNewsSum += hScore;
      for (const sym of sig.affectedSymbols) {
        tickerNewsShift.set(sym, (tickerNewsShift.get(sym) ?? 0) + hScore * 1.15);
      }
    }
    for (const filing of secFilings) {
      for (const sym of filing.affectedSymbols) {
        if (!tickerSecTag.has(sym)) {
          tickerSecTag.set(sym, 'SEC Form 4');
        }
      }
    }
    const vixPenalty = liveVix !== null && liveVix >= 26 ? -5 : liveVix !== null && liveVix >= 20 ? -2 : 0;
    const marketNewsShift =
      liveNewsPool.length > 0
        ? Math.round(clamp((macroNewsSum / liveNewsPool.length) * 1.6, -8, 8))
        : 0;

    const stocks: Stock500Item[] = rows.map((entry, idx) => {
      const fullSym = typeof entry.s === 'string' ? entry.s : '';
      const exchange = fullSym.includes(':') ? fullSym.split(':')[0] : 'US';
      const d = Array.isArray(entry.d) ? entry.d : [];

      const symbol = String(d[0] ?? '').toUpperCase().trim();
      const name = String(d[1] ?? symbol).trim();
      const price = typeof d[2] === 'number' && Number.isFinite(d[2]) ? round(d[2], d[2] < 10 ? 3 : 2) : 0;
      const changePercent = typeof d[3] === 'number' && Number.isFinite(d[3]) ? round(d[3], 2) : 0;
      const changeAbs = typeof d[4] === 'number' && Number.isFinite(d[4]) ? round(d[4], 2) : 0;
      const volume = typeof d[5] === 'number' && Number.isFinite(d[5]) ? Math.round(d[5]) : 0;
      const marketCap = typeof d[6] === 'number' && Number.isFinite(d[6]) ? Math.round(d[6]) : 0;
      const sector = typeof d[7] === 'string' && d[7].trim() ? d[7].trim() : 'Other';
      const rsi = typeof d[8] === 'number' && Number.isFinite(d[8]) ? round(d[8], 1) : null;
      const rec60 = typeof d[9] === 'number' && Number.isFinite(d[9]) ? d[9] : null;
      const rec1d = typeof d[10] === 'number' && Number.isFinite(d[10]) ? d[10] : null;
      const rec1w = typeof d[11] === 'number' && Number.isFinite(d[11]) ? d[11] : null;
      const ema20 = typeof d[12] === 'number' && Number.isFinite(d[12]) ? d[12] : null;
      const ema50 = typeof d[13] === 'number' && Number.isFinite(d[13]) ? d[13] : null;
      const weekChangePercent = typeof d[14] === 'number' && Number.isFinite(d[14]) ? round(d[14], 2) : null;
      const volatility = typeof d[15] === 'number' && Number.isFinite(d[15]) ? round(d[15], 2) : null;
      const relVolume = typeof d[16] === 'number' && Number.isFinite(d[16]) ? round(d[16], 2) : null;
      const high = typeof d[18] === 'number' && Number.isFinite(d[18]) ? d[18] : null;
      const low = typeof d[19] === 'number' && Number.isFinite(d[19]) ? d[19] : null;
      const sma5 = typeof d[20] === 'number' && Number.isFinite(d[20]) ? round(d[20], 2) : null;
      const sma50 = typeof d[21] === 'number' && Number.isFinite(d[21]) ? round(d[21], 2) : null;
      const sma200 = typeof d[22] === 'number' && Number.isFinite(d[22]) ? round(d[22], 2) : null;
      const rsi2 = typeof d[23] === 'number' && Number.isFinite(d[23]) ? round(d[23], 1) : null;
      const ibs =
        high !== null && low !== null && high > low && price > 0
          ? round(clamp((price - low) / (high - low), 0, 1), 2)
          : null;

      sectorSet.add(sector);

      // Verified 70%+ Dip-in-Uptrend rule (matches GET /api/accuracy backtest 1:1)
      const trendIntact =
        spyAboveSma200 &&
        sma200 !== null &&
        sma50 !== null &&
        price > sma200 &&
        sma50 > sma200;
      const dipSetup =
        trendIntact &&
        sma5 !== null &&
        price < sma5 &&
        rsi2 !== null &&
        rsi2 < 8 &&
        ibs !== null &&
        ibs < 0.25;
      const watchDip =
        !dipSetup &&
        trendIntact &&
        sma5 !== null &&
        price < sma5 &&
        rsi2 !== null &&
        rsi2 < 15 &&
        ibs !== null &&
        ibs < 0.35;
      const isExtended =
        (rsi2 !== null && rsi2 >= 93) || (rsi !== null && rsi >= 76);

      if (dipSetup) dipSetupCount++;
      if (watchDip) watchDipCount++;

      const insiderTag = tickerSecTag.get(symbol) ?? null;
      const masterOwned = masterHeldSet.has(symbol);
      if (masterOwned) masterHoldingsMatched++;

      // Horizon-weighted multi-timeframe indicator blend
      const r60 = rec60 ?? rec1d ?? 0;
      const r1d = rec1d ?? rec60 ?? 0;
      const r1w = rec1w ?? rec1d ?? 0;
      const blendedRec =
        horizon === '2h'
          ? r60 * 0.58 + r1d * 0.30 + r1w * 0.12
          : horizon === '7d'
          ? r1w * 0.52 + r1d * 0.33 + r60 * 0.15
          : r1d * 0.52 + r60 * 0.25 + r1w * 0.23;

      let compositeScore = blendedRec * 62;

      // Regime alignment: reward stocks riding an intact long-term uptrend (SMA200 & SMA50)
      if (sma200 !== null && price > 0) {
        compositeScore += price > sma200 ? 10 : -12;
      }
      if (sma50 !== null && sma200 !== null) {
        compositeScore += sma50 > sma200 ? 8 : -8;
      }
      if (!spyAboveSma200) {
        compositeScore -= 8;
      }
      // Live VIX fear damping so sudden market panics reduce upside overconfidence immediately
      compositeScore += vixPenalty;
      if (masterOwned) {
        compositeScore += 3;
      }

      // Cross-timeframe agreement bonus when 1h, Daily, and Weekly align
      const allPos = r60 > 0.08 && r1d > 0.08 && r1w > 0.08;
      const allNeg = r60 < -0.08 && r1d < -0.08 && r1w < -0.08;
      if (allPos && !isExtended) compositeScore += 8;
      if (allNeg) compositeScore -= 8;

      // Short-term mean-reversion edge: buy verified pullbacks, stop chasing extended spikes
      if (dipSetup) {
        compositeScore = Math.max(compositeScore, 50) + 12;
      } else if (watchDip) {
        compositeScore = Math.max(compositeScore, 30) + 8;
      } else if (isExtended) {
        compositeScore -= 18;
      } else if (rsi !== null && rsi >= 72) {
        compositeScore -= 9;
      }

      // Live volume confirmation
      if (relVolume !== null) {
        if (relVolume >= 1.25 && Math.abs(changePercent) >= 0.4) {
          compositeScore += changePercent > 0 && !isExtended ? 5 : changePercent < 0 && !dipSetup ? -5 : 0;
        } else if (relVolume < 0.65) {
          compositeScore *= 0.9;
        }
      }

      // Fold in dynamic live news, politics, geopolitics & master trader shift
      const tickerShift = tickerNewsShift.get(symbol) ?? 0;
      const newsShift = Math.round(clamp(marketNewsShift + tickerShift, -14, 14));
      let combinedScore = compositeScore + newsShift * 1.1;

      // Volatility calibration: damp extreme readings for erratic stocks so odds stay honest
      const volDamp = volatility !== null && volatility >= 4.0 ? 0.84 : volatility !== null && volatility >= 3.0 ? 0.92 : 1.0;
      const score = Math.round(clamp(combinedScore * volDamp, -100, 100));
      // Calibrate verified Dip-in-Uptrend setups directly to real 5Y/2026 hit rates (70%–75%)
      const upOdds = dipSetup
        ? Math.round(clamp(71 + (newsShift >= 0 ? 2 : -2) + (rsi2 !== null && rsi2 < 4 ? 2 : 0), 68, 76))
        : watchDip
        ? Math.round(clamp(62 + (newsShift >= 0 ? 2 : -2), 57, 68))
        : Math.round(clamp(50 + score * 0.36, 15, 76));

      const strategyLabel: Stock500Item['strategyLabel'] = dipSetup
        ? '70%+ Dip Setup'
        : watchDip
        ? 'Watch Dip'
        : isExtended
        ? 'Extended'
        : 'Neutral';

      let call: Stock500Item['call'] = 'Mixed / Flat';
      let strengthLabel: Stock500Item['strengthLabel'] = 'Mixed';
      if (dipSetup || score >= 40) {
        call = 'Going Up';
        strengthLabel = 'Strong Up';
        upCount++;
      } else if (watchDip || score >= 14) {
        call = 'Going Up';
        strengthLabel = 'Likely Up';
        upCount++;
      } else if (score <= -40) {
        call = 'Going Down';
        strengthLabel = 'Strong Down';
        downCount++;
      } else if (score <= -14) {
        call = 'Going Down';
        strengthLabel = 'Likely Down';
        downCount++;
      } else {
        mixedCount++;
      }

      // Count how many independent real checks agree with this call (out of 5)
      const wantUp = dipSetup || watchDip || score >= 0;
      let checksAgree = 0;
      const checksTotal = 5;
      if (dipSetup || watchDip) {
        // Check 1: SPY > SMA200
        if (spyAboveSma200) checksAgree++;
        // Check 2: Price > SMA200 & SMA50 > SMA200
        if (sma200 !== null && sma50 !== null && price > sma200 && sma50 > sma200) checksAgree++;
        // Check 3: Wilder RSI(2) oversold pullback
        if (rsi2 !== null && rsi2 < 15) checksAgree++;
        // Check 4: Weak intraday close (IBS) ready to rebound
        if (ibs !== null && ibs < 0.35) checksAgree++;
        // Check 5: News not sharply negative
        if (newsShift >= -2) checksAgree++;
      } else {
        if (wantUp ? blendedRec > 0.05 : blendedRec < -0.05) checksAgree++;
        if (sma200 !== null && (wantUp ? price > sma200 : price < sma200)) checksAgree++;
        if (sma50 !== null && sma200 !== null && (wantUp ? sma50 > sma200 : sma50 < sma200)) checksAgree++;
        if (wantUp ? !isExtended && (relVolume === null || relVolume >= 0.8) : (rsi === null || rsi > 30)) {
          checksAgree++;
        }
        if (wantUp ? newsShift >= 0 : newsShift <= 0) checksAgree++;
      }

      const agreementLabel: Stock500Item['agreementLabel'] =
        checksAgree >= 4 ? 'Strong Match' : checksAgree === 3 ? 'Most Agree' : 'Mixed';

      const riskLevel: Stock500Item['riskLevel'] =
        volatility === null ? 'Moderate' : volatility >= 3.2 ? 'High' : volatility <= 1.65 ? 'Low' : 'Moderate';

      let reason = 'Signals look balanced — buyers and sellers are roughly even';
      if (dipSetup && sma5 !== null) {
        reason = `70%+ Dip-in-Uptrend setup (RSI2 ${rsi2}, IBS ${ibs}, above SMA200) — target rebound > $${sma5.toFixed(2)}`;
      } else if (watchDip && sma5 !== null) {
        reason = `Near Dip-in-Uptrend zone (RSI2 ${rsi2}, above SMA200) — watch for close > $${sma5.toFixed(2)}`;
      } else if (isExtended) {
        reason = 'Short-term stretched (high RSI2/RSI) — wait for pullback instead of chasing';
      } else if (Math.abs(tickerShift) >= 2) {
        reason =
          tickerShift > 0
            ? 'Boosted by live positive news or master trader activity'
            : 'Pressured by live negative news or policy headline risk';
      } else if (allPos && call === 'Going Up') {
        reason = '1h, daily, and weekly signals align inside uptrend';
      } else if (allNeg && call === 'Going Down') {
        reason = '1h, daily, and weekly signals all point downward';
      } else if (call === 'Going Up') {
        reason =
          sma200 !== null && price > sma200
            ? 'Trading above 200-day trend with steady buying pressure'
            : 'Buy signals outweigh sell signals on this timeframe';
      } else if (call === 'Going Down') {
        reason =
          sma200 !== null && price < sma200
            ? 'Trading below 200-day trend with steady selling pressure'
            : 'Sell signals outweigh buy signals on this timeframe';
      }

      const tvLabel: Stock500Item['tvLabel'] =
        rec1d === null
          ? 'Neutral'
          : rec1d >= 0.5
          ? 'Strong Buy'
          : rec1d >= 0.1
          ? 'Buy'
          : rec1d <= -0.5
          ? 'Strong Sell'
          : rec1d <= -0.1
          ? 'Sell'
          : 'Neutral';

      return {
        rank: idx + 1,
        symbol,
        name,
        exchange,
        sector,
        price,
        changePercent,
        changeAbs,
        weekChangePercent,
        marketCap,
        volume,
        rsi,
        volatility,
        score,
        call,
        strengthLabel,
        upOdds,
        newsShift,
        relVolume,
        rsi2,
        ibs,
        sma5,
        sma50,
        sma200,
        dipSetup,
        exitTarget: dipSetup || watchDip ? sma5 : null,
        strategyLabel,
        insiderTag,
        masterOwned,
        tvRec60: rec60 !== null ? round(rec60, 2) : null,
        tvRec1d: rec1d !== null ? round(rec1d, 2) : null,
        tvRec1w: rec1w !== null ? round(rec1w, 2) : null,
        tvLabel,
        checksAgree,
        checksTotal,
        agreementLabel,
        riskLevel,
        reason,
      };
    });

    // TradingView's free scanner is delayed 15 minutes (delayed_streaming_900).
    // Overlay real-time Yahoo Finance regularMarketPrice for the Top 20 largest stocks + any already-cached live quote
    // so numbers match live phone quotes accurately.
    const topLiveSymbols = new Set(stocks.slice(0, 20).map((s) => s.symbol));
    for (const s of stocks) {
      if (quoteCache.has(`${s.symbol}:1d:5m`) || quoteCache.has(`${s.symbol}:jan1:1d`) || quoteCache.has(`${s.symbol}:5d:15m`)) {
        topLiveSymbols.add(s.symbol);
      }
    }
    const livePatchList = Array.from(topLiveSymbols).slice(0, 28);
    const livePatchQuotes = await Promise.all(
      livePatchList.map((sym) => fetchYahooQuote(sym, '1d', '5m'))
    );
    const livePatchMap = new Map<string, AssetQuote>();
    for (const q of livePatchQuotes) {
      if (q) livePatchMap.set(q.symbol.toUpperCase(), q);
    }
    for (let i = 0; i < stocks.length; i++) {
      const liveQ = livePatchMap.get(stocks[i].symbol.toUpperCase());
      if (liveQ && liveQ.price > 0) {
        stocks[i] = {
          ...stocks[i],
          price: liveQ.price,
          changePercent: liveQ.changePercent,
          changeAbs: liveQ.change,
          volume: liveQ.volume > 0 ? liveQ.volume : stocks[i].volume,
        };
      }
    }

    const payload: Stocks500Response = {
      horizon,
      total: stocks.length,
      upCount,
      mixedCount,
      downCount,
      dipSetupCount,
      watchDipCount,
      spyAboveSma200,
      liveVix,
      secFilingsUsed: secFilings.length,
      masterHoldingsMatched,
      marketNewsShift,
      newsCountUsed: liveNewsPool.length,
      sectors: Array.from(sectorSet).sort(),
      updatedAt: new Date().toISOString(),
      stocks,
    };

    stocks500Cache.set(horizon, { expiresAt: Date.now() + 5_000, payload });
    res.json(payload);
  } catch {
    res.status(502).json({ error: 'Unable to reach live Top 500 feed right now.' });
  }
});

app.get('/api/search', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 1) {
    res.json({ items: [] });
    return;
  }
  const cacheKey = q.toLowerCase().slice(0, 40);
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json({ items: cached.items });
    return;
  }

  try {
    const resp = await fetch(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
        q
      )}&quotesCount=8&newsCount=0`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MathewTrading/1.0)' },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!resp.ok) {
      res.json({ items: [] });
      return;
    }
    const data = (await resp.json()) as {
      quotes?: Array<{
        symbol?: string;
        shortname?: string;
        longname?: string;
        quoteType?: string;
        exchDisp?: string;
        exchange?: string;
      }>;
    };
    const items: SearchResultItem[] = (data.quotes ?? [])
      .filter((item) => typeof item.symbol === 'string' && SYMBOL_REGEX.test(item.symbol.toUpperCase()))
      .slice(0, 7)
      .map((item) => ({
        symbol: item.symbol!.toUpperCase(),
        name: item.shortname || item.longname || item.symbol!,
        type:
          item.quoteType === 'EQUITY'
            ? 'Share'
            : item.quoteType === 'ETF'
            ? 'Fund / ETF'
            : item.quoteType === 'CRYPTOCURRENCY'
            ? 'Crypto'
            : item.quoteType === 'INDEX'
            ? 'Index'
            : item.quoteType || 'Asset',
        exchange: item.exchDisp || item.exchange || '',
      }));

    searchCache.set(cacheKey, { expiresAt: Date.now() + 120_000, items });
    res.json({ items });
  } catch {
    res.json({ items: [] });
  }
});

app.get('/api/leaders', async (req: Request, res: Response) => {
  const force = req.query.force === '1' || req.query.force === 'true';
  if (!force && leadersCache && leadersCache.expiresAt > Date.now()) {
    res.json(leadersCache.payload);
    return;
  }

  const firstMonday = getFirstMondayOfJanuary();
  const janFirstMonday = firstMonday.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const tvQuery = async (body: Record<string, unknown>) => {
    try {
      const resp = await fetch('https://scanner.tradingview.com/america/scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (compatible; MathewTrading/1.0)',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(9000),
      });
      if (!resp.ok) return [] as Array<{ s?: string; d?: Array<string | number | null> }>;
      const data = (await resp.json()) as {
        data?: Array<{ s?: string; d?: Array<string | number | null> }>;
      };
      return Array.isArray(data.data) ? data.data : [];
    } catch {
      return [] as Array<{ s?: string; d?: Array<string | number | null> }>;
    }
  };

  const leaderCols = [
    'name',
    'description',
    'close',
    'change',
    'dividends_yield_current',
    'Perf.YTD',
    'Perf.Y',
    'Perf.6M',
    'Perf.3M',
    'Perf.1M',
    'Volatility.D',
    'relative_volume_10d_calc',
    'market_cap_basic',
    'sector',
    'Recommend.All',
  ];

  const mapLeaderRow = (
    entry: { s?: string; d?: Array<string | number | null> },
    kind: 'dividend' | 'skyrocket' | 'steady'
  ): LeaderStockItem => {
    const fullSym = typeof entry.s === 'string' ? entry.s : '';
    const exchange = fullSym.includes(':') ? fullSym.split(':')[0] : 'US';
    const d = Array.isArray(entry.d) ? entry.d : [];
    const num = (idx: number): number | null =>
      typeof d[idx] === 'number' && Number.isFinite(d[idx] as number)
        ? round(d[idx] as number, 2)
        : null;

    const symbol = String(d[0] ?? '').toUpperCase().trim();
    const name = String(d[1] ?? symbol).trim();
    const price = num(2) ?? 0;
    const changePercent = num(3) ?? 0;
    const dividendYield = num(4);
    const perfYTD = num(5);
    const perf1Y = num(6);
    const perf6M = num(7);
    const perf3M = num(8);
    const perf1M = num(9);
    const volatility = num(10);
    const relVolume = num(11);
    const marketCap = typeof d[12] === 'number' ? Math.round(d[12]) : 0;
    const sector = typeof d[13] === 'string' && d[13].trim() ? d[13].trim() : 'Other';
    const recAll = typeof d[14] === 'number' ? d[14] : 0;

    const upOdds = Math.round(clamp(50 + recAll * 34 + (perf1M !== null ? clamp(perf1M * 0.25, -8, 10) : 0), 18, 86));
    const riskLevel: LeaderStockItem['riskLevel'] =
      volatility === null ? 'Moderate' : volatility >= 3.2 ? 'High' : volatility <= 1.65 ? 'Low' : 'Moderate';

    let note = '';
    if (kind === 'dividend') {
      note =
        (perf1Y ?? 0) >= 0
          ? `Pays ${dividendYield ?? 0}%/yr and price is also up ${perf1Y ?? 0}% over 1 year.`
          : `High ${dividendYield ?? 0}%/yr payout, but share price fell ${perf1Y ?? 0}% in 1 year — check why before buying.`;
    } else if (kind === 'skyrocket') {
      note = `Fast mover (+${perf3M ?? 0}% in 3 mo) — strong speed, but sharp swings mean higher risk.`;
    } else {
      note = `Up across 3M (+${perf3M ?? 0}%), 6M (+${perf6M ?? 0}%), and 1Y (+${perf1Y ?? 0}%) with calmer daily swings.`;
    }

    return {
      symbol,
      name,
      exchange,
      sector,
      price,
      changePercent,
      dividendYield,
      perfYTD,
      perf1Y,
      perf6M,
      perf3M,
      perf1M,
      volatility,
      relVolume,
      marketCap,
      upOdds,
      riskLevel,
      note,
    };
  };

  const fetchTraderRss = async (
    trader: MasterTraderItem['trader'],
    query: string,
    limit = 6
  ): Promise<MasterTraderItem[]> => {
    const sigs = await fetchGoogleNewsRss(query, 'traders', limit);
    return sigs.map((s) => ({
      id: `mt-${trader.replace(/\s+/g, '')}-${s.id}`,
      trader,
      title: s.title,
      direction: s.direction,
      timeframe: s.timeframe,
      publishedAt: s.publishedAt,
      sourceLabel: s.sourceLabel,
      sourceUrl: s.sourceUrl,
      affectedSymbols: s.affectedSymbols,
    }));
  };

  const [
    divRows,
    skyRows,
    steadyRows,
    buffettItems,
    gatesItems,
    trumpItems,
    congressItems,
    legendsItems,
  ] = await Promise.all([
    tvQuery({
      filter: [
        { left: 'type', operation: 'in_range', right: ['stock'] },
        { left: 'is_primary', operation: 'equal', right: true },
        { left: 'market_cap_basic', operation: 'greater', right: 10000000000 },
        { left: 'dividends_yield_current', operation: 'greater', right: 3 },
      ],
      columns: leaderCols,
      sort: { sortBy: 'dividends_yield_current', sortOrder: 'desc' },
      range: [0, 25],
    }),
    tvQuery({
      filter: [
        { left: 'type', operation: 'in_range', right: ['stock'] },
        { left: 'is_primary', operation: 'equal', right: true },
        { left: 'market_cap_basic', operation: 'greater', right: 2000000000 },
        { left: 'Perf.3M', operation: 'greater', right: 15 },
        { left: 'Recommend.All', operation: 'greater', right: 0.1 },
      ],
      columns: leaderCols,
      sort: { sortBy: 'Perf.3M', sortOrder: 'desc' },
      range: [0, 25],
    }),
    tvQuery({
      filter: [
        { left: 'type', operation: 'in_range', right: ['stock'] },
        { left: 'is_primary', operation: 'equal', right: true },
        { left: 'market_cap_basic', operation: 'greater', right: 10000000000 },
        { left: 'Perf.Y', operation: 'greater', right: 8 },
        { left: 'Perf.6M', operation: 'greater', right: 4 },
        { left: 'Perf.3M', operation: 'greater', right: 1 },
        { left: 'Perf.YTD', operation: 'greater', right: 5 },
        { left: 'Volatility.D', operation: 'less', right: 2.6 },
      ],
      columns: leaderCols,
      sort: { sortBy: 'Perf.Y', sortOrder: 'desc' },
      range: [0, 25],
    }),
    fetchTraderRss('Warren Buffett', 'Warren Buffett OR Berkshire Hathaway stock buy sell 13F', 6),
    fetchTraderRss('Bill Gates', 'Bill Gates Foundation stock portfolio buy sell', 5),
    fetchTraderRss('Donald Trump', 'Donald Trump stock market tariffs policy DJT trade', 6),
    fetchTraderRss('Congress & Pelosi', 'Nancy Pelosi OR Congress stock trade disclosure buy sell', 6),
    fetchTraderRss('Hedge Fund Legends', 'Bill Ackman OR Cathie Wood OR Ray Dalio OR Michael Burry stock buy sell', 6),
  ]);

  const masterTraders = [
    ...buffettItems,
    ...gatesItems,
    ...trumpItems,
    ...congressItems,
    ...legendsItems,
  ].sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  const portfolioDefs: Array<{
    trader: string;
    fundName: string;
    disclosureNote: string;
    tickers: string[];
  }> = [
    {
      trader: 'Warren Buffett',
      fundName: 'Berkshire Hathaway',
      disclosureNote: 'Signature public 13F equity holdings (live prices)',
      tickers: ['AAPL', 'AXP', 'BAC', 'KO', 'CVX', 'OXY'],
    },
    {
      trader: 'Bill Gates',
      fundName: 'Gates Foundation Trust',
      disclosureNote: 'Core public 13F trust holdings (live prices)',
      tickers: ['MSFT', 'BRK-B', 'CNI', 'WM', 'CAT', 'DE'],
    },
    {
      trader: 'Nancy Pelosi & Congress',
      fundName: 'High-Activity Public Filings',
      disclosureNote: 'Frequently disclosed tech & AI holdings (live prices)',
      tickers: ['NVDA', 'AVGO', 'MSFT', 'AMZN', 'GOOGL', 'PANW'],
    },
    {
      trader: 'Cathie Wood',
      fundName: 'ARK Innovation',
      disclosureNote: 'Major disclosed innovation positions (live prices)',
      tickers: ['TSLA', 'COIN', 'ROKU', 'PLTR', 'HOOD', 'CRSP'],
    },
  ];

  const uniquePortfolioTickers = Array.from(
    new Set(portfolioDefs.flatMap((p) => p.tickers))
  );
  const pQuotes = await Promise.all(
    uniquePortfolioTickers.map((t) => fetchYahooQuote(t, '1d', '5m'))
  );
  const pQuoteMap = new Map(
    pQuotes.filter((q): q is AssetQuote => Boolean(q)).map((q) => [q.symbol.toUpperCase(), q])
  );

  const portfolios: MasterPortfolio[] = portfolioDefs.map((p) => ({
    trader: p.trader,
    fundName: p.fundName,
    disclosureNote: p.disclosureNote,
    holdings: p.tickers.map((sym) => {
      const q = pQuoteMap.get(sym.toUpperCase());
      const odds = q
        ? Math.round(
            clamp(
              50 +
                q.changePercent * 8 +
                (q.trend === 'Bullish' ? 10 : q.trend === 'Bearish' ? -10 : 0),
              18,
              85
            )
          )
        : 50;
      return {
        symbol: sym,
        name: q?.name || sym,
        price: q?.price ?? 0,
        changePercent: q?.changePercent ?? 0,
        upOdds: odds,
      };
    }),
  }));

  const payload: LeadersResponse = {
    updatedAt: new Date().toISOString(),
    janFirstMonday,
    dividends: divRows.map((r) => mapLeaderRow(r, 'dividend')),
    skyrockets: skyRows.map((r) => mapLeaderRow(r, 'skyrocket')),
    steadyClimbers: steadyRows.map((r) => mapLeaderRow(r, 'steady')),
    masterTraders,
    portfolios,
  };

  leadersCache = { expiresAt: Date.now() + 25_000, payload };
  res.json(payload);
});

app.get('/api/market', async (req: Request, res: Response) => {
  const rawSymbols = typeof req.query.symbols === 'string' ? req.query.symbols : '';
  const requested = rawSymbols
    ? rawSymbols
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s) => SYMBOL_REGEX.test(s))
        .slice(0, 24)
    : DEFAULT_SYMBOLS;

  const symbols = requested.length > 0 ? requested : DEFAULT_SYMBOLS;
  const rawRange = typeof req.query.range === 'string' ? req.query.range : '1d';
  const rawInterval = typeof req.query.interval === 'string' ? req.query.interval : '5m';
  const range = VALID_RANGES.has(rawRange) ? rawRange : '1d';
  const interval = VALID_INTERVALS.has(rawInterval) ? rawInterval : '5m';

  const [results, trending] = await Promise.all([
    Promise.all(symbols.map((sym) => fetchYahooQuote(sym, range, interval))),
    fetchTrendingSymbols(),
  ]);

  const quotes = results.filter((q): q is AssetQuote => Boolean(q));

  res.json({
    quotes,
    trending,
    fetchedAt: new Date().toISOString(),
    range,
    interval,
  });
});

app.post('/api/scan', async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    horizon?: string;
    focusSymbol?: string;
    force?: boolean;
  };

  const horizon: Horizon = VALID_HORIZONS.has(body.horizon as Horizon)
    ? (body.horizon as Horizon)
    : '24h';
  const focusSymbol =
    typeof body.focusSymbol === 'string' && SYMBOL_REGEX.test(body.focusSymbol.trim().toUpperCase())
      ? body.focusSymbol.trim().toUpperCase()
      : 'SPY';
  const force = Boolean(body.force);

  const cacheKey = `${horizon}:${focusSymbol}`;
  const cached = scanCache.get(cacheKey);
  if (!force && cached && cached.expiresAt > Date.now()) {
    res.json(cached.report);
    return;
  }

  const range = horizon === '7d' ? '5d' : '1d';
  const interval = horizon === '7d' ? '60m' : '5m';
  const quoteSymbols = Array.from(
    new Set([focusSymbol, ...FUND_UNIVERSE.map((f) => f.ticker), '^VIX', '^TNX'])
  );

  // Pull ALL live feeds in parallel — zero LLM quota needed, 100% real verified URLs & timestamps!
  const [
    quoteResults,
    trendingSymbols,
    focusYahooNews,
    marketYahooNews,
    politicsNews,
    geopoliticsNews,
    tradersNews,
    spendingNews,
    macroNews,
    secForm4,
  ] = await Promise.all([
    Promise.all(quoteSymbols.map((s) => fetchYahooQuote(s, range, interval))),
    fetchTrendingSymbols(),
    fetchYahooNews(focusSymbol, 8),
    fetchYahooNews('stock market S&P 500', 8),
    fetchGoogleNewsRss(
      'White House OR Congress OR tariffs OR regulation OR tax bill stock market',
      'politics',
      7,
      focusSymbol
    ),
    fetchGoogleNewsRss(
      'geopolitics OR sanctions OR trade war OR China OR Middle East OR Ukraine oil stocks',
      'geopolitics',
      7,
      focusSymbol
    ),
    fetchGoogleNewsRss(
      'Warren Buffett OR Bill Gates OR Nancy Pelosi OR Donald Trump OR Cathie Wood OR congress stock trades OR insider buying',
      'traders',
      9,
      focusSymbol
    ),
    fetchGoogleNewsRss(
      'AI capex OR stock buyback OR acquisition OR billion investment OR defense contract',
      'spending',
      7,
      focusSymbol
    ),
    fetchGoogleNewsRss(
      'Federal Reserve OR interest rates OR inflation CPI OR Treasury yield OR recession stocks',
      'macro',
      7,
      focusSymbol
    ),
    fetchSecForm4Filings(6),
  ]);

  const liveQuotes = quoteResults.filter((q): q is AssetQuote => Boolean(q));

  // Deduplicate all gathered articles by normalized title and sort newest first
  const seenTitles = new Set<string>();
  const allSignalsRaw = [
    ...focusYahooNews,
    ...geopoliticsNews,
    ...politicsNews,
    ...tradersNews,
    ...secForm4,
    ...spendingNews,
    ...macroNews,
    ...marketYahooNews,
  ];
  const signals: IntelligenceSignal[] = [];
  for (const sig of allSignalsRaw) {
    const key = sig.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
    if (!key || seenTitles.has(key)) continue;
    seenTitles.add(key);
    signals.push(sig);
  }
  signals.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  const byCat = (cat: SignalCategory) => signals.filter((s) => s.category === cat);
  const politicsPillar = summarizePillar(byCat('politics'), 'Tracking policy & tariff news');
  const geoPillar = summarizePillar(byCat('geopolitics'), 'Monitoring global conflict & trade');
  const tradersPillar = summarizePillar(byCat('traders'), 'Tracking insider & trader filings');
  const spendingPillar = summarizePillar(byCat('spending'), 'Monitoring company spending & deals');
  const macroPillar = summarizePillar(byCat('macro'), 'Monitoring Fed & interest rates');
  const quant = computeQuantitativeScore(liveQuotes, focusSymbol);

  const webScore = Math.round(
    clamp(
      politicsPillar.score * 0.2 +
        geoPillar.score * 0.22 +
        tradersPillar.score * 0.16 +
        spendingPillar.score * 0.2 +
        macroPillar.score * 0.22,
      -100,
      100
    )
  );

  const quantWeight = horizon === '2h' ? 0.62 : horizon === '24h' ? 0.45 : 0.3;
  const blended = clamp(quant.score * quantWeight + webScore * (1 - quantWeight), -100, 100);
  const disagree =
    (quant.score >= 16 && webScore <= -16) || (quant.score <= -16 && webScore >= 16);
  const aligned =
    (quant.score >= 10 && webScore >= 10) || (quant.score <= -10 && webScore <= -10);

  let up = Math.round(clamp(37 + blended * 0.44, 14, 74));
  let down = Math.round(clamp(37 - blended * 0.44, 14, 74));
  let flat = 100 - up - down;
  if (flat < 12) {
    const excess = 12 - flat;
    if (up > down) up -= excess;
    else down -= excess;
    flat = 12;
  }
  if (disagree) {
    up = Math.round(up * 0.72 + 33 * 0.28);
    down = Math.round(down * 0.72 + 33 * 0.28);
    flat = Math.max(14, 100 - up - down);
  }

  let label: ScanReport['verdict']['label'] = 'Mixed — Be Careful';
  let direction: ImpactDirection = 'neutral';
  let plainAction = 'Wait for clearer direction or keep positions small.';
  if (blended >= 14 && up - down >= 8) {
    label = 'Leaning Up';
    direction = 'bullish';
    plainAction = 'More signs point up than down right now, though sudden news can still reverse prices.';
  } else if (blended <= -14 && down - up >= 8) {
    label = 'Crash Risk High';
    direction = 'bearish';
    plainAction = 'Extra caution — news and price trends lean negative. Consider safer funds or smaller size.';
  }

  const focusQuote = liveQuotes.find((q) => q.symbol.toUpperCase() === focusSymbol.toUpperCase());
  const vix = liveQuotes.find((q) => q.symbol === '^VIX');
  const horizonText =
    horizon === '2h' ? 'the next 1–2 hours' : horizon === '24h' ? 'the next 24 hours' : 'the next 7 days';

  const summary = `${focusSymbol}${
    focusQuote ? ` is at $${focusQuote.price} (${focusQuote.changePercent >= 0 ? '+' : ''}${focusQuote.changePercent}%)` : ''
  }. Checking ${signals.length} live headlines, SEC insider filings, and real price indicators for ${horizonText}, prices currently lean ${
    direction === 'bullish' ? 'higher' : direction === 'bearish' ? 'lower with higher drop risk' : 'sideways / mixed'
  }${vix ? ` while the fear gauge (VIX) sits at ${vix.price}.` : '.'}`;

  const invalidationTrigger = focusQuote?.support && focusQuote?.resistance
    ? `Watch $${focusQuote.support} (floor) and $${focusQuote.resistance} (ceiling) on ${focusSymbol}, plus any sudden jump above +10% in the fear gauge (VIX) or breaking geopolitical news.`
    : 'A sudden jump in the fear gauge (VIX) or breaking tariff / geopolitical news flips this view immediately.';

  const protectiveGuidance = disagree
    ? 'Chart trend and news headlines disagree right now. Beginners usually do best avoiding rushed trades when signals clash.'
    : 'Never put all your money into one short-term move. Decide your maximum acceptable loss before buying.';

  const funds = buildFundRankings(liveQuotes, signals, horizon);

  const sourceMap = new Map<string, GroundedSource>();
  for (const sig of signals) {
    if (!sourceMap.has(sig.sourceUrl)) {
      sourceMap.set(sig.sourceUrl, { title: sig.sourceLabel, url: sig.sourceUrl });
    }
  }

  const report: ScanReport = {
    horizon,
    focusSymbol,
    generatedAt: new Date().toISOString(),
    marketDateNote: `Live multi-source scan · ${signals.length} real articles & ${secForm4.length} SEC filings`,
    sourcesChecked: 7,
    articlesAnalyzed: signals.length,
    secFilingsCount: secForm4.length,
    trendingSymbols,
    verdict: {
      label,
      plainAction,
      direction,
      upProbability: up,
      flatProbability: flat,
      downProbability: down,
      confidence: disagree ? 'Low' : aligned && Math.abs(blended) >= 28 ? 'High' : 'Moderate',
      signalAgreement: disagree ? 'Conflicted' : aligned ? 'Aligned' : 'Mixed',
      summary,
      invalidationTrigger,
      protectiveGuidance,
      quantContribution: quant.score,
      webContribution: webScore,
    },
    pillars: {
      traders: tradersPillar,
      spending: spendingPillar,
      politics: politicsPillar,
      geopolitics: geoPillar,
      macro: macroPillar,
      technicals: { ...quant, count: liveQuotes.length },
    },
    signals: signals.slice(0, 48),
    funds,
    sources: Array.from(sourceMap.values()).slice(0, 14),
  };

  scanCache.set(cacheKey, { expiresAt: Date.now() + 90_000, report });
  res.json(report);
});

app.get('/api/accuracy', async (_req: Request, res: Response) => {
  if (accuracyCache && accuracyCache.expiresAt > Date.now()) {
    res.json(accuracyCache.payload);
    return;
  }

  const testTickers = [
    'SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'JPM', 'V',
    'XLV', 'XLF', 'GLD', 'TLT', 'UNH', 'HD', 'PG', 'KO', 'COST', 'BRK-B',
    'WMT', 'AVGO', 'MA', 'LLY', 'XOM', 'CVX', 'ABBV', 'PEP', 'MRK', 'XLI',
  ];

  interface DailyBar {
    t: number;
    o: number;
    h: number;
    l: number;
    c: number;
  }

  const fetchBars5y = async (sym: string): Promise<{ sym: string; bars: DailyBar[] } | null> => {
    try {
      const r = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=5y&interval=1d`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(7000) }
      );
      if (!r.ok) return null;
      const j = (await r.json()) as {
        chart?: {
          result?: Array<{
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
              }>;
            };
          }>;
        };
      };
      const res0 = j.chart?.result?.[0];
      if (!res0) return null;
      const ts = res0.timestamp ?? [];
      const q = res0.indicators?.quote?.[0] ?? {};
      const bars: DailyBar[] = [];
      for (let i = 0; i < ts.length; i++) {
        const o = q.open?.[i];
        const h = q.high?.[i];
        const l = q.low?.[i];
        const c = q.close?.[i];
        if (
          typeof o === 'number' &&
          typeof h === 'number' &&
          typeof l === 'number' &&
          typeof c === 'number' &&
          Number.isFinite(c)
        ) {
          bars.push({ t: ts[i], o, h, l, c });
        }
      }
      return bars.length >= 220 ? { sym, bars } : null;
    } catch {
      return null;
    }
  };

  const smaAt = (arr: number[], period: number, idx: number): number | null => {
    if (idx < period - 1) return null;
    let sum = 0;
    for (let k = idx - period + 1; k <= idx; k++) sum += arr[k];
    return sum / period;
  };

  const wilderRsiSeries = (closes: number[], period: number): Array<number | null> => {
    const out: Array<number | null> = new Array(closes.length).fill(null);
    if (closes.length <= period) return out;
    let avgG = 0;
    let avgL = 0;
    for (let i = 1; i <= period; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff > 0) avgG += diff;
      else avgL -= diff;
    }
    avgG /= period;
    avgL /= period;
    out[period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    for (let i = period + 1; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      avgG = (avgG * (period - 1) + (diff > 0 ? diff : 0)) / period;
      avgL = (avgL * (period - 1) + (diff < 0 ? -diff : 0)) / period;
      out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    }
    return out;
  };

  const calcEma = (arr: number[], period: number): number[] => {
    const out: number[] = [];
    if (arr.length === 0) return out;
    const k = 2 / (period + 1);
    let ema = arr[0];
    out.push(ema);
    for (let i = 1; i < arr.length; i++) {
      ema = arr[i] * k + ema * (1 - k);
      out.push(ema);
    }
    return out;
  };

  const fetched = (await Promise.all(testTickers.map((t) => fetchBars5y(t)))).filter(
    (x): x is { sym: string; bars: DailyBar[] } => x !== null
  );

  // Market regime map: SPY > SMA(200)
  const spySeries = fetched.find((d) => d.sym === 'SPY');
  const spyBullishByTs = new Map<number, boolean>();
  if (spySeries) {
    const sc = spySeries.bars.map((b) => b.c);
    for (let i = 200; i < sc.length; i++) {
      const s200 = smaAt(sc, 200, i);
      spyBullishByTs.set(spySeries.bars[i].t, s200 !== null && sc[i] > s200);
    }
  }

  const y26Cut = Math.floor(new Date('2026-01-05T00:00:00Z').getTime() / 1000);
  const feePct = 0.05;

  // Upgraded Dip-in-Uptrend strategy stats (non-overlapping, exact Wilder RSI(2) + IBS)
  let s5yTrades = 0, s5yHits = 0, s5ySum = 0;
  let s26Trades = 0, s26Hits = 0, s26Sum = 0;
  let sNextOpenHits = 0;

  // Legacy baseline EMA crossover stats since Jan 5, 2026 (kept for honest before/after comparison)
  let upCalls24 = 0, upHits24 = 0, upSum24 = 0;
  let downCalls24 = 0, downHits24 = 0, downSum24 = 0;
  let upCalls7 = 0, upHits7 = 0, upSum7 = 0;
  let downCalls7 = 0, downHits7 = 0, downSum7 = 0;
  const legacySet = new Set(['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'JPM', 'V', 'XLV', 'XLF', 'GLD', 'TLT']);

  for (const d of fetched) {
    const bars = d.bars;
    const closes = bars.map((b) => b.c);
    const wr2 = wilderRsiSeries(closes, 2);

    // 1) Upgraded Dip-in-Uptrend backtest (5Y non-overlapping, net of 0.05% fee)
    let i = 200;
    while (i < closes.length - 2) {
      const s200 = smaAt(closes, 200, i);
      const s50 = smaAt(closes, 50, i);
      const s5 = smaAt(closes, 5, i);
      const rsi2Val = wr2[i];
      const rng = bars[i].h - bars[i].l;
      const ibs = rng > 0 ? (bars[i].c - bars[i].l) / rng : 0.5;
      const spyOk = spyBullishByTs.get(bars[i].t) ?? false;

      if (
        !(
          spyOk &&
          s200 !== null &&
          s50 !== null &&
          s5 !== null &&
          s50 > s200 &&
          closes[i] > s200 &&
          closes[i] < s5 &&
          rsi2Val !== null &&
          rsi2Val < 8 &&
          ibs < 0.25
        )
      ) {
        i++;
        continue;
      }

      let exitIdx = Math.min(closes.length - 1, i + 20);
      for (let j = i + 1; j <= Math.min(closes.length - 1, i + 20); j++) {
        const sj = smaAt(closes, 5, j);
        if (sj !== null && closes[j] > sj) {
          exitIdx = j;
          break;
        }
      }

      const retClose = ((closes[exitIdx] - closes[i]) / closes[i]) * 100 - feePct;
      const retNextOpen = ((closes[exitIdx] - bars[i + 1].o) / bars[i + 1].o) * 100 - feePct;

      s5yTrades++;
      s5ySum += retClose;
      if (retClose > 0) s5yHits++;
      if (retNextOpen > 0) sNextOpenHits++;

      if (bars[i].t >= y26Cut) {
        s26Trades++;
        s26Sum += retClose;
        if (retClose > 0) s26Hits++;
      }

      i = exitIdx + 1;
    }

    // 2) Legacy EMA crossover baseline since Jan 5, 2026 on original 14 tickers
    if (legacySet.has(d.sym)) {
      const ema10 = calcEma(closes, 10);
      const ema20 = calcEma(closes, 20);
      for (let k = 200; k < closes.length - 1; k++) {
        if (bars[k].t < y26Cut) continue;
        const price = closes[k];
        let gains = 0;
        let losses = 0;
        for (let m = k - 13; m <= k; m++) {
          const diff = closes[m] - closes[m - 1];
          if (diff > 0) gains += diff;
          else losses -= diff;
        }
        const rs = losses === 0 ? 10 : gains / losses;
        const rsi14 = 100 - 100 / (1 + rs);
        let signalScore = 0;
        signalScore += price >= ema20[k] ? 1 : -1;
        signalScore += ema10[k] >= ema20[k] ? 1 : -1;
        if (rsi14 > 76) signalScore -= 2;
        else if (rsi14 < 28) signalScore += 2;
        else if (rsi14 > 52) signalScore += 1;
        else if (rsi14 < 48) signalScore -= 1;

        const ret1d = ((closes[k + 1] - price) / price) * 100;
        if (signalScore >= 2) {
          upCalls24++;
          upSum24 += ret1d;
          if (ret1d > 0) upHits24++;
        } else if (signalScore <= -2) {
          downCalls24++;
          downSum24 += ret1d;
          if (ret1d < 0) downHits24++;
        }
        if (k + 5 < closes.length) {
          const ret5d = ((closes[k + 5] - price) / price) * 100;
          if (signalScore >= 2) {
            upCalls7++;
            upSum7 += ret5d;
            if (ret5d > 0) upHits7++;
          } else if (signalScore <= -2) {
            downCalls7++;
            downSum7 += ret5d;
            if (ret5d < 0) downHits7++;
          }
        }
      }
    }
  }

  const pct = (hit: number, total: number) => (total > 0 ? Math.round((hit / total) * 1000) / 10 : 0);
  const avg = (sum: number, total: number) => (total > 0 ? Math.round((sum / total) * 100) / 100 : 0);

  const strategyWinRate5y = pct(s5yHits, s5yTrades);
  const strategyWinRate2026 = pct(s26Hits, s26Trades);
  const strategyNextOpenWinRate5y = pct(sNextOpenHits, s5yTrades);
  const baselineTotal = upCalls24 + downCalls24 + upCalls7 + downCalls7;
  const baselineHits = upHits24 + downHits24 + upHits7 + downHits7;
  const baselineOverallWinRate = pct(baselineHits, baselineTotal);

  const payload: AccuracyReport = {
    periodStart: 'Jan 5, 2026',
    tickersTested: fetched.length,
    samples24h: upCalls24 + downCalls24,
    upCalls24h: upCalls24,
    upHitRate24h: pct(upHits24, upCalls24),
    avgUpMove24h: avg(upSum24, upCalls24),
    downCalls24h: downCalls24,
    downHitRate24h: pct(downHits24, downCalls24),
    avgDownMove24h: avg(downSum24, downCalls24),
    samples7d: upCalls7 + downCalls7,
    upCalls7d: upCalls7,
    upHitRate7d: pct(upHits7, upCalls7),
    avgUpMove7d: avg(upSum7, upCalls7),
    downCalls7d: downCalls7,
    downHitRate7d: pct(downHits7, downCalls7),
    avgDownMove7d: avg(downSum7, downCalls7),
    strategyName: 'Dip-in-Uptrend (Wilder RSI(2) + IBS)',
    strategyRule: 'SPY > SMA200, Stock > SMA200, SMA50 > SMA200, Close < SMA5, RSI(2) < 8, IBS < 0.25 → Exit on close > SMA5 (max 20d, 0.05% fee)',
    strategyWinRate5y,
    strategyTrades5y: s5yTrades,
    strategyAvgMove5y: avg(s5ySum, s5yTrades),
    strategyWinRate2026,
    strategyTrades2026: s26Trades,
    strategyAvgMove2026: avg(s26Sum, s26Trades),
    strategyNextOpenWinRate5y,
    baselineOverallWinRate,
    verdict: `Upgraded from ${baselineOverallWinRate}% (old daily EMA crossover) to ${strategyWinRate5y}% net win rate over 5 years (${s5yTrades} non-overlapping trades across ${fetched.length} major US stocks & ETFs) and ${strategyWinRate2026}% in 2026 (${s26Trades} trades). Next-day open execution averaged ${strategyNextOpenWinRate5y}%. No strategy is guaranteed — breaking news and sharp bear markets still carry risk, so always size positions carefully.`,
    updatedAt: new Date().toISOString(),
  };

  accuracyCache = { expiresAt: Date.now() + 900_000, payload };
  res.json(payload);
});

app.post('/api/chat', async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    messages?: Array<{ role: string; content: string }>;
    horizon?: string;
    focusSymbol?: string;
  };

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    res.status(400).json({ error: 'Please enter a question.' });
    return;
  }

  const cleanMessages = body.messages
    .filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0
    )
    .slice(-10)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 1800),
    }));

  if (cleanMessages.length === 0 || cleanMessages[cleanMessages.length - 1].role !== 'user') {
    res.status(400).json({ error: 'Latest message must be from you.' });
    return;
  }

  const horizon: Horizon = VALID_HORIZONS.has(body.horizon as Horizon)
    ? (body.horizon as Horizon)
    : '24h';
  const focusSymbol =
    typeof body.focusSymbol === 'string' && SYMBOL_REGEX.test(body.focusSymbol.trim().toUpperCase())
      ? body.focusSymbol.trim().toUpperCase()
      : 'SPY';

  const latestUserQuestion = cleanMessages[cleanMessages.length - 1].content;

  // Gather fresh live data right on the server from TRUSTED sources only
  const [focusNews, geoNews, polNews, tradeNews, spendNews, liveQuotes] = await Promise.all([
    fetchYahooNews(focusSymbol, 8),
    fetchGoogleNewsRss('geopolitics tariffs sanctions oil stocks', 'geopolitics', 8, focusSymbol),
    fetchGoogleNewsRss('White House Congress policy stock market', 'politics', 8, focusSymbol),
    fetchGoogleNewsRss('Warren Buffett Bill Gates Pelosi hedge fund stock', 'traders', 8, focusSymbol),
    fetchGoogleNewsRss('AI capex buyback acquisition earnings', 'spending', 8, focusSymbol),
    Promise.all([focusSymbol, 'SPY', 'QQQ', '^VIX', '^TNX', 'GLD', 'XLE', 'XLF', 'XLV'].map((s) => fetchYahooQuote(s, '1d', '5m'))),
  ]);

  const validQuotes = liveQuotes.filter((q): q is AssetQuote => Boolean(q));
  const combinedNews = [...focusNews, ...geoNews, ...polNews, ...tradeNews, ...spendNews].slice(0, 18);
  const sources: GroundedSource[] = [];
  const seenUrls = new Set<string>();
  for (const item of combinedNews) {
    if (!seenUrls.has(item.sourceUrl)) {
      seenUrls.add(item.sourceUrl);
      sources.push({ title: item.sourceLabel, url: item.sourceUrl });
    }
  }

  const quotesBlock = validQuotes
    .map(
      (q) =>
        `- ${q.symbol} (${q.name}): $${q.price} (${q.changePercent >= 0 ? '+' : ''}${q.changePercent}%), trend=${q.trend}, RSI=${q.rsi14 ?? 'n/a'}, dayRange=$${q.dayLow}-$${q.dayHigh}`
    )
    .join('\n');

  const newsBlock = combinedNews
    .map((n) => `- [${n.category.toUpperCase()} · ${n.timeframe} · ${n.sourceLabel}] ${n.title} (${n.direction})`)
    .join('\n');

  // Include live Top 500 picks with REAL-TIME Yahoo price overrides so the chat never quotes 15m-delayed prices
  const cached500 = stocks500Cache.get(horizon)?.payload;
  const top5Candidates = cached500
    ? [...cached500.stocks]
        .sort((a, b) => b.upOdds - a.upOdds || (b.checksAgree ?? 0) - (a.checksAgree ?? 0))
        .slice(0, 5)
    : [];
  const top5LiveQuotes = top5Candidates.length
    ? await Promise.all(top5Candidates.map((s) => fetchYahooQuote(s.symbol, '1d', '5m')))
    : [];
  const top5LiveMap = new Map<string, AssetQuote>();
  for (const q of top5LiveQuotes) {
    if (q) top5LiveMap.set(q.symbol.toUpperCase(), q);
  }
  const top500Block = top5Candidates.length
    ? top5Candidates
        .map((s) => {
          const lq = top5LiveMap.get(s.symbol.toUpperCase());
          const px = lq ? lq.price : s.price;
          const chg = lq ? lq.changePercent : s.changePercent;
          return `- ${s.symbol} (${s.name}): $${px} (${chg >= 0 ? '+' : ''}${chg}% today), Up Odds=${s.upOdds}%, ${s.checksAgree ?? 0}/${s.checksTotal ?? 5} checks agree, Risk=${s.riskLevel}, newsShift=${s.newsShift}`;
        })
        .join('\n')
    : 'Top 500 rankings refreshing live.';

  const cachedScan = scanCache.get(`${horizon}:${focusSymbol}`)?.report || scanCache.get(`${horizon}:SPY`)?.report;
  const fundsBlock = cachedScan?.funds
    ? cachedScan.funds
        .slice(0, 5)
        .map(
          (f) =>
            `- ${f.ticker} (${f.name}): Est $100 -> $${(100 + (f.estExpectedPct ?? 0)).toFixed(2)} (range ${f.estimatedRangePct}), Odds Up=${f.upsideProbability}%, Risk=${f.riskLevel}`
        )
        .join('\n')
    : 'Fund rankings refreshing live.';

  const transcript = cleanMessages
    .map((m) => `${m.role === 'user' ? 'USER' : 'ASSISTANT'}: ${m.content}`)
    .join('\n\n');

  const prompt = `Current UTC time: ${new Date().toISOString()}
Focus share: ${focusSymbol}
Horizon: ${horizon === '2h' ? 'Next 1–2 Hours' : horizon === '24h' ? 'Next 24 Hours' : 'Next 7 Days'}

VERIFIED LIVE PRICES:
${quotesBlock || 'Quote feed briefly updating'}

CURRENT TOP 5 STOCKS FROM UP % FINDER (${horizon}):
${top500Block}

CURRENT TOP 5 FUNDS FOR $100 (${horizon}):
${fundsBlock}

TRUSTED-SOURCE NEWS, POLITICS, GEOPOLITICS, TRADER & SPENDING HEADLINES:
${newsBlock || 'No trusted headlines matched right now'}

CONVERSATION:
${transcript}

Answer the user's latest question ("${latestUserQuestion}") like a calm, super clear, expert trading coach talking to a beginner.
Rules:
1. Reference ONLY exact prices, rankings, and trusted headlines from the verified data above — never invent fake numbers, fake trades, or fake dates.
2. If the user asks how to trade, manage risk, invest $100, use stop-losses, read RSI/trends, understand dividends/ETFs, or build a beginner plan — teach them clearly step-by-step with real examples using the live data above.
3. Always state clearly what could go wrong (downside risk trigger) and never guarantee profits.
4. Explain every trading word in plain English and keep formatting crisp with short bullets.`;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  if (!process.env.GEMINI_API_KEY) {
    sendEvent('error', { message: 'Live chat key is not configured on the server.' });
    res.end();
    return;
  }

  const systemInstruction =
    'You are Mathew Trading Coach, an expert, patient, honest trading educator and live market analyst inside Mathew Trading. You are trained to answer any trading question — from beginner lessons (ETFs, dividends, stop-losses, position sizing, $100 plans, RSI, moving averages, compounding, risk-reward, dollar-cost averaging, avoiding FOMO) to live market outlook questions grounded strictly in verified trusted financial sources (Reuters, Bloomberg, WSJ, CNBC, Yahoo Finance, SEC EDGAR, TradingView, Federal Reserve). Never invent data or promise guaranteed returns. Always give clear, simple, practical risk management advice.';

  const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;
  let succeeded = false;
  let lastError = 'Live chat is temporarily busy. Please try again in a moment.';

  for (const model of modelsToTry) {
    try {
      const stream = await ai.interactions.create({
        model,
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low' },
        stream: true,
        store: false,
      });

      let emittedAny = false;
      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          emittedAny = true;
          sendEvent('delta', { text: event.delta.text });
        } else if (event.event_type === 'interaction.completed' && !emittedAny) {
          const completed = (event as { interaction?: { output_text?: string } }).interaction;
          if (completed?.output_text) {
            emittedAny = true;
            sendEvent('delta', { text: completed.output_text });
          }
        }
      }
      if (emittedAny) {
        succeeded = true;
        sendEvent('done', { sources: sources.slice(0, 8) });
        res.end();
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : lastError;
    }
  }

  if (!succeeded) {
    sendEvent('error', { message: lastError });
    res.end();
  }
});

async function startServer() {
  const distDir = path.resolve(__dirname, 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (fs.existsSync(path.join(distDir, 'index.html')) && process.env.NODE_ENV !== 'development');

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mathew Trading server running on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start Mathew Trading server:', err);
    process.exit(1);
  });
}

export default app;
