export type Horizon = '2h' | '24h' | '7d';

export type SignalCategory =
  | 'politics'
  | 'geopolitics'
  | 'traders'
  | 'spending'
  | 'macro'
  | 'earnings';

export type ImpactDirection = 'bullish' | 'bearish' | 'neutral';

export type RiskLevel = 'Low' | 'Moderate' | 'High';

export interface PricePoint {
  time: string;
  timestamp: number;
  price: number;
  open?: number;
  high?: number;
  low?: number;
  volume: number;
}

export interface AssetQuote {
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
  avgVolumeRatio: number | null;
  rsi14: number | null;
  ema9: number | null;
  ema21: number | null;
  vwap: number | null;
  priceVsVwapPct: number | null;
  volatilityPct: number | null;
  support: number | null;
  resistance: number | null;
  trend: 'Bullish' | 'Bearish' | 'Neutral';
  marketState: string;
  updatedAt: string;
  periodStartDate?: string;
  periodReturnPct?: number;
  series: PricePoint[];
}

export interface SearchResultItem {
  symbol: string;
  name: string;
  type: string;
  exchange: string;
}

export interface MarketResponse {
  quotes: AssetQuote[];
  trending: string[];
  fetchedAt: string;
  range: string;
  interval: string;
}

export interface GroundedSource {
  title: string;
  url: string;
}

export interface IntelligenceSignal {
  id: string;
  category: SignalCategory;
  title: string;
  summary: string;
  direction: ImpactDirection;
  strength: number; // 1 to 10
  affectedSymbols: string[];
  timeframe: string;
  publishedAt: string;
  sourceLabel: string;
  sourceUrl: string;
}

export interface FundPrediction {
  ticker: string;
  name: string;
  category: string;
  stance: 'Strong Upside' | 'Moderate Upside' | 'Defensive Hedge' | 'Avoid / Risk';
  estimatedRangePct: string;
  estLowPct?: number;
  estHighPct?: number;
  estExpectedPct?: number;
  upsideProbability: number;
  riskLevel: RiskLevel;
  rationale: string;
  riskTrigger: string;
  catalysts: string[];
}

export interface ScanVerdict {
  label: 'Leaning Up' | 'Mixed — Be Careful' | 'Crash Risk High';
  plainAction: string;
  direction: ImpactDirection;
  upProbability: number;
  flatProbability: number;
  downProbability: number;
  confidence: 'Low' | 'Moderate' | 'High';
  signalAgreement: 'Aligned' | 'Mixed' | 'Conflicted';
  summary: string;
  invalidationTrigger: string;
  protectiveGuidance: string;
  quantContribution: number; // -100 to +100
  webContribution: number; // -100 to +100
}

export interface ScanReport {
  horizon: Horizon;
  focusSymbol: string;
  generatedAt: string;
  marketDateNote: string;
  sourcesChecked: number;
  articlesAnalyzed: number;
  secFilingsCount: number;
  trendingSymbols: string[];
  verdict: ScanVerdict;
  pillars: {
    traders: { score: number; headline: string; count: number };
    spending: { score: number; headline: string; count: number };
    politics: { score: number; headline: string; count: number };
    geopolitics: { score: number; headline: string; count: number };
    macro: { score: number; headline: string; count: number };
    technicals: { score: number; headline: string; count: number };
  };
  signals: IntelligenceSignal[];
  funds: FundPrediction[];
  sources: GroundedSource[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  sources?: GroundedSource[];
  isStreaming?: boolean;
  error?: string;
}

export interface Stock500Item {
  rank: number;
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  price: number;
  changePercent: number;
  changeAbs: number;
  weekChangePercent: number | null;
  marketCap: number;
  volume: number;
  rsi: number | null;
  volatility: number | null;
  score: number; // -100 to +100
  call: 'Going Up' | 'Mixed / Flat' | 'Going Down';
  strengthLabel: 'Strong Up' | 'Likely Up' | 'Mixed' | 'Likely Down' | 'Strong Down';
  upOdds: number; // 12 to 88
  newsShift: number;
  relVolume?: number | null;
  rsi2?: number | null;
  ibs?: number | null;
  sma5?: number | null;
  sma50?: number | null;
  sma200?: number | null;
  dipSetup?: boolean;
  exitTarget?: number | null;
  strategyLabel?: '70%+ Dip Setup' | 'Watch Dip' | 'Extended' | 'Neutral';
  insiderTag?: string | null;
  masterOwned?: boolean;
  tvRec60?: number | null;
  tvRec1d?: number | null;
  tvRec1w?: number | null;
  tvLabel?: 'Strong Buy' | 'Buy' | 'Neutral' | 'Sell' | 'Strong Sell';
  checksAgree?: number;
  checksTotal?: number;
  agreementLabel?: 'Strong Match' | 'Most Agree' | 'Mixed';
  riskLevel: RiskLevel;
  reason: string;
}

export interface Stocks500Response {
  horizon: Horizon;
  total: number;
  upCount: number;
  mixedCount: number;
  downCount: number;
  dipSetupCount?: number;
  watchDipCount?: number;
  spyAboveSma200?: boolean;
  liveVix?: number | null;
  secFilingsUsed?: number;
  masterHoldingsMatched?: number;
  marketNewsShift: number;
  newsCountUsed: number;
  sectors: string[];
  updatedAt: string;
  stocks: Stock500Item[];
}

export type ChartRange = '1d' | '5d' | 'jan1';

export interface LeaderStockItem {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  price: number;
  changePercent: number;
  dividendYield: number | null;
  perfYTD: number | null;
  perf1Y: number | null;
  perf6M: number | null;
  perf3M: number | null;
  perf1M: number | null;
  volatility: number | null;
  relVolume: number | null;
  marketCap: number;
  upOdds: number;
  riskLevel: RiskLevel;
  note: string;
}

export interface MasterTraderItem {
  id: string;
  trader: 'Warren Buffett' | 'Bill Gates' | 'Donald Trump' | 'Congress & Pelosi' | 'Hedge Fund Legends';
  title: string;
  direction: ImpactDirection;
  timeframe: string;
  publishedAt: string;
  sourceLabel: string;
  sourceUrl: string;
  affectedSymbols: string[];
}

export interface MasterPortfolioHolding {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  upOdds: number;
}

export interface MasterPortfolio {
  trader: string;
  fundName: string;
  disclosureNote: string;
  holdings: MasterPortfolioHolding[];
}

export interface LeadersResponse {
  updatedAt: string;
  janFirstMonday: string;
  dividends: LeaderStockItem[];
  skyrockets: LeaderStockItem[];
  steadyClimbers: LeaderStockItem[];
  masterTraders: MasterTraderItem[];
  portfolios: MasterPortfolio[];
}

export interface AccuracyReport {
  periodStart: string;
  tickersTested: number;
  samples24h: number;
  upCalls24h: number;
  upHitRate24h: number;
  avgUpMove24h: number;
  downCalls24h: number;
  downHitRate24h: number;
  avgDownMove24h: number;
  samples7d: number;
  upCalls7d: number;
  upHitRate7d: number;
  avgUpMove7d: number;
  downCalls7d: number;
  downHitRate7d: number;
  avgDownMove7d: number;
  strategyName?: string;
  strategyRule?: string;
  strategyWinRate5y?: number;
  strategyTrades5y?: number;
  strategyAvgMove5y?: number;
  strategyWinRate2026?: number;
  strategyTrades2026?: number;
  strategyAvgMove2026?: number;
  strategyNextOpenWinRate5y?: number;
  baselineOverallWinRate?: number;
  verdict: string;
  updatedAt: string;
}


