import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type {
  AccuracyReport,
  AssetQuote,
  Horizon,
  LeadersResponse,
  ScanReport,
  Stocks500Response,
} from '../types';
import { formatPercent, formatPrice, horizonLabel } from '../utils/format';

export type GuideTargetTab =
  | 'overview'
  | 'upfilter'
  | 'top500'
  | 'funds'
  | 'leaders'
  | 'signals'
  | 'chat';

interface GuideViewProps {
  horizon: Horizon;
  vixQuote: AssetQuote | null | undefined;
  scanReport: ScanReport | null;
  stocks500: Stocks500Response | null;
  leaders: LeadersResponse | null;
  accuracy: AccuracyReport | null;
  onNavigate: (tab: GuideTargetTab) => void;
}

const CHECKLIST_KEY = 'mathew_trading.guide_checklist.v1';

interface RoutineStep {
  id: string;
  num: string;
  shortTitle: string;
  title: string;
  targetTab: GuideTargetTab;
  targetLabel: string;
  summary: string;
  lookFor: string[];
  avoid: string[];
  whyItMatters: string;
  checklistId: string;
}

const ROUTINE_STEPS: RoutineStep[] = [
  {
    id: 'mood',
    num: '01',
    shortTitle: 'Market Mood',
    title: '01. Check the overall market weather first',
    targetTab: 'overview',
    targetLabel: 'Open Home',
    summary:
      'Before looking at any single stock, check whether the whole market is calm, nervous, or dropping sharply. Even great companies often fall on heavy fear days.',
    lookFor: [
      'Check the VIX fear reading: under 20 is Calm, 20 to 26 is Cautious, and above 26 means High Fear.',
      'Read the main Up / Sideways / Down call for your chosen timeframe (2h, 24h, or 7d).',
      'Notice whether live news is pushing the whole market up or down before you pick a stock.',
    ],
    avoid: [
      'Never buy aggressively during High Fear just because a stock looks cheaper than last week.',
      'Do not zoom in on a 1-day drop without checking the live chart since the first Monday of January.',
    ],
    whyItMatters:
      'Roughly half of a stock’s short-term move comes from the broader market direction, not the company alone.',
    checklistId: 'chk-mood',
  },
  {
    id: 'shortlist',
    num: '02',
    shortTitle: 'Shortlist',
    title: '02. Narrow 500 stocks down to a calm shortlist',
    targetTab: 'upfilter',
    targetLabel: 'Open Up % Finder',
    summary:
      'Do not scroll endlessly hoping to spot a winner. Use Up % Finder to filter the Top 500 US companies down to the clearest setups with matched risk.',
    lookFor: [
      'Start with a realistic Min Up % like 60% to 70% rather than chasing the highest single number.',
      'Filter by Low or Medium risk if you are still learning how fast stocks swing.',
      'Use Top 500 to compare your shortlist against other leaders in the same sector.',
    ],
    avoid: [
      'Never buy a stock just because it has the highest Up % on the screen.',
      'Avoid putting all your shortlist into one sector (for example, owning only chipmakers).',
    ],
    whyItMatters:
      'A short list of 3 to 5 clear candidates stops rushed, emotional decisions.',
    checklistId: 'chk-shortlist',
  },
  {
    id: 'verify',
    num: '03',
    shortTitle: 'Verify Signal',
    title: '03. Verify agreement and the live chart',
    targetTab: 'top500',
    targetLabel: 'Open Top 500',
    summary:
      'Click any ticker to load its live chart starting from the first Monday of January. Make sure the chart trend and multiple technical checks actually agree.',
    lookFor: [
      'Look for 4/5 or 5/5 checks agreeing (trend, momentum, RSI balance, volume, and news tilt).',
      'Prefer steady rising curves over sudden vertical spikes that often snap right back down.',
      'Check if volume is healthy—stronger moves backed by real volume are more trustworthy.',
    ],
    avoid: [
      'Do not treat 65% Up as a guarantee; 65% Up still means roughly a 35% chance of flat or down.',
      'Skip stocks whose chart dropped straight below support while news is still turning worse.',
    ],
    whyItMatters:
      'When several independent checks point the same way, you avoid chasing one-off noise.',
    checklistId: 'chk-chart',
  },
  {
    id: 'news',
    num: '04',
    shortTitle: 'News & Leaders',
    title: '04. Cross-check breaking news, politics, and top investors',
    targetTab: 'signals',
    targetLabel: 'Open News',
    summary:
      'Charts cannot see tomorrow’s headlines. Open News and Leaders to catch tariffs, Fed policy, earnings surprises, and official SEC insider filings.',
    lookFor: [
      'Verify every headline comes from a trusted wire (Reuters, WSJ, CNBC, Bloomberg, AP, or SEC EDGAR).',
      'Check the Top Trader Portfolios on Leaders (Buffett, Gates, Pelosi/Congress, Cathie Wood) for context.',
      'Compare fast movers against Highest Dividends and Steady Yearly companies for balance.',
    ],
    avoid: [
      'Never blindly copy a famous trader’s filing—disclosures are often reported weeks after the trade.',
      'Avoid buying minutes before a major company earnings report unless you can handle a sharp swing.',
    ],
    whyItMatters:
      'One policy headline or earnings miss can erase weeks of smooth chart gains overnight.',
    checklistId: 'chk-news',
  },
  {
    id: 'size',
    num: '05',
    shortTitle: 'Size & Compare',
    title: '05. Compare against a fund and size your trade safely',
    targetTab: 'funds',
    targetLabel: 'Open Funds',
    summary:
      'Before buying any individual stock, compare its expected return against broad funds like VOO, QQQ, or cash-like SGOV using the $100 growth calculator.',
    lookFor: [
      'Ask honestly: is this single stock worth the extra risk compared to a diversified fund?',
      'Decide the exact dollar amount you can afford to lose before clicking buy anywhere.',
      'Keep part of your money in steady index funds or cash reserve instead of going all-in.',
    ],
    avoid: [
      'Never invest money you need for rent, school, bills, or emergencies in the next 1 to 2 years.',
      'Never double down on a losing trade just to get back to even faster.',
    ],
    whyItMatters:
      'Good position sizing lets you survive wrong predictions and stay in the market long enough to compound.',
    checklistId: 'chk-funds',
  },
];

interface ChecklistItem {
  id: string;
  label: string;
  hint: string;
}

const CHECKLIST_ITEMS: ChecklistItem[] = [
  {
    id: 'chk-mood',
    label: 'I checked the VIX fear reading and overall market verdict on Home.',
    hint: 'Know whether today is Calm, Cautious, or High Fear before acting.',
  },
  {
    id: 'chk-shortlist',
    label: 'I narrowed down to a small shortlist rather than chasing random tickers.',
    hint: 'Use Up % Finder with a balanced Min Up % and matching risk filter.',
  },
  {
    id: 'chk-chart',
    label: 'I opened the live chart since January and checked signal agreement.',
    hint: 'Prefer 4/5 or 5/5 checks agreeing with steady trend and volume.',
  },
  {
    id: 'chk-news',
    label: 'I scanned trusted News headlines and Leaders filings for hidden risks.',
    hint: 'Watch for Fed updates, tariffs, earnings dates, or heavy insider selling.',
  },
  {
    id: 'chk-size',
    label: 'I set my max dollar risk and exit plan before placing any trade.',
    hint: 'Use the Position Sizing Lab below to cap any single loss safely.',
  },
  {
    id: 'chk-funds',
    label: 'I compared this stock against a diversified ETF on the Funds page.',
    hint: 'Often a broad index fund beats picking single stocks with much less stress.',
  },
];

interface PageGuideRow {
  tab: GuideTargetTab;
  page: string;
  measures: string;
  goodSign: string;
  warning: string;
}

const PAGE_GUIDE_ROWS: PageGuideRow[] = [
  {
    tab: 'overview',
    page: 'Home',
    measures: 'Live VIX mood, SPY/QQQ benchmark price, main Up / Sideways / Down call, and quick chart.',
    goodSign: 'Calm VIX (under 20) with a rising benchmark curve since January.',
    warning: 'VIX jumping past 26 or sharp red candles across every index.',
  },
  {
    tab: 'upfilter',
    page: 'Up % Finder',
    measures: 'Filters Top 500 stocks by exact minimum Up %, risk level, sector, and agreement score.',
    goodSign: '60%–72% Up probability with 4/5 or 5/5 checks agreeing and Low/Medium risk.',
    warning: 'High Up % paired with weak agreement (1/5–2/5) or High volatility.',
  },
  {
    tab: 'top500',
    page: 'Top 500',
    measures: 'Full ranked US stock table with live price, news shift, volume ratio, and signal checks.',
    goodSign: 'Consistent trend across sectors plus positive news shift from trusted wires.',
    warning: 'Sudden spike on thin volume or negative news pull against the chart.',
  },
  {
    tab: 'funds',
    page: 'Funds',
    measures: 'Estimated return calculator showing what $50, $100, $500, or $1,000 could grow into.',
    goodSign: 'Balanced broad funds (VOO, QQQ, VGT) or protective yield (SGOV) matching your goal.',
    warning: 'Expecting short-term estimated ranges to repeat every week without swings.',
  },
  {
    tab: 'leaders',
    page: 'Leaders',
    measures: 'Highest Dividends, Fast Movers, Steady Yearly winners, and top trader portfolios.',
    goodSign: 'Steady Yearly companies and healthy dividends for long-term foundation holdings.',
    warning: 'Copying delayed politician/fund filings as if they were today’s trade idea.',
  },
  {
    tab: 'signals',
    page: 'News',
    measures: 'Trusted-source headlines, geopolitics, politics, earnings, and SEC Form 4 filings.',
    goodSign: 'Multiple trusted wires confirming the same company or policy catalyst.',
    warning: 'Unverified rumors, conflicting reports, or single loud headlines.',
  },
  {
    tab: 'chat',
    page: 'Coach',
    measures: 'Live trading helper grounded in real-time prices, trusted news, and your current horizon.',
    goodSign: 'Asking it to compare two tickers, explain a chart, or stress-test your risk.',
    warning: 'Asking for guaranteed winners—no tool or person can guarantee market moves.',
  },
];

function loadChecklist(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECKLIST_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function GuideView({
  horizon,
  vixQuote,
  scanReport,
  stocks500,
  leaders,
  accuracy,
  onNavigate,
}: GuideViewProps) {
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => loadChecklist());

  // Position sizing calculator state
  const [accountSize, setAccountSize] = useState(1000);
  const [maxRiskPct, setMaxRiskPct] = useState(1.5);
  const [stopLossPct, setStopLossPct] = useState(8);

  // Probability & agreement decoder state
  const [simUpPct, setSimUpPct] = useState(66);
  const [simChecks, setSimChecks] = useState(4);
  const [simNewsShift, setSimNewsShift] = useState(1.5);

  // Profit expectancy simulator state (defaults grounded in real 5Y Dip-in-Uptrend stats)
  const [expWinRate, setExpWinRate] = useState(71);
  const [expAvgWin, setExpAvgWin] = useState(2.6);
  const [expAvgLoss, setExpAvgLoss] = useState(3.8);
  const [expTradesMonth, setExpTradesMonth] = useState(6);

  const liveWinRateRef = accuracy?.strategyWinRate5y ?? 70.9;
  const expectancyPerTradePct =
    (expWinRate / 100) * expAvgWin - (1 - expWinRate / 100) * expAvgLoss;
  const monthlyExpectancyPct = expectancyPerTradePct * expTradesMonth;
  const dollarOn100 = (100 * monthlyExpectancyPct) / 100;
  const dollarOn1000 = (1000 * monthlyExpectancyPct) / 100;

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_KEY, JSON.stringify(checkedMap));
    } catch {
      // ignore storage errors
    }
  }, [checkedMap]);

  const activeStep = ROUTINE_STEPS[activeStepIdx] ?? ROUTINE_STEPS[0];

  const completedCount = CHECKLIST_ITEMS.filter((item) => checkedMap[item.id]).length;
  const allComplete = completedCount === CHECKLIST_ITEMS.length;

  const vixRegime = !vixQuote
    ? 'Updating'
    : vixQuote.price >= 26
    ? 'High Fear'
    : vixQuote.price >= 20
    ? 'Cautious'
    : 'Calm';

  const strongCount = useMemo(() => {
    const list = stocks500?.stocks ?? [];
    return list.filter((s) => s.upOdds >= 65 && (s.checksAgree ?? 0) >= 4).length;
  }, [stocks500]);

  const topDividend = leaders?.dividends?.[0];
  const topSteady = leaders?.steadyClimbers?.[0];
  const verdict = scanReport?.verdict;
  const marketNewsShift = stocks500?.marketNewsShift ?? 0;

  const stepLiveContext = useMemo(() => {
    switch (activeStep.id) {
      case 'mood':
        return {
          label: 'Live right now on Home',
          rows: [
            {
              k: 'VIX Fear Index',
              v: vixQuote ? `${vixQuote.price.toFixed(2)} (${vixRegime})` : 'Loading…',
            },
            {
              k: `${horizonLabel(horizon)} Call`,
              v: verdict
                ? `${verdict.label} · ${verdict.upProbability}% Up`
                : 'Press Refresh Live',
            },
            {
              k: 'Live News Shift',
              v: `${marketNewsShift >= 0 ? '+' : ''}${marketNewsShift.toFixed(1)}% across market`,
            },
          ],
        };
      case 'shortlist':
        return {
          label: 'Live right now on Up % Finder',
          rows: [
            {
              k: 'Stocks Tracked',
              v: stocks500 ? `${stocks500.stocks.length} US stocks` : 'Loading…',
            },
            {
              k: '65%+ Up & 4+/5 Agree',
              v: stocks500 ? `${strongCount} matching setups` : 'Loading…',
            },
            {
              k: 'Selected Timeframe',
              v: horizonLabel(horizon),
            },
          ],
        };
      case 'verify':
        return {
          label: 'Real verified backtest',
          rows: [
            {
              k: '5-Year Dip-in-Uptrend',
              v:
                accuracy?.strategyWinRate5y != null
                  ? `${accuracy.strategyWinRate5y.toFixed(1)}% win rate (${accuracy.strategyTrades5y ?? 0} trades)`
                  : 'Checking history…',
            },
            {
              k: '2026 Dip-in-Uptrend',
              v:
                accuracy?.strategyWinRate2026 != null
                  ? `${accuracy.strategyWinRate2026.toFixed(1)}% win rate (${accuracy.strategyTrades2026 ?? 0} trades)`
                  : 'Checking history…',
            },
            {
              k: 'Old Basic Model',
              v:
                accuracy?.baselineOverallWinRate != null
                  ? `${accuracy.baselineOverallWinRate.toFixed(1)}% (EMA crossover)`
                  : 'Loading…',
            },
          ],
        };
      case 'news':
        return {
          label: 'Live right now on News & Leaders',
          rows: [
            {
              k: 'Trusted Wire Items',
              v: scanReport ? `${scanReport.signals.length} headlines & filings` : 'Press Refresh Live',
            },
            {
              k: 'Highest Dividend Leader',
              v:
                topDividend && topDividend.dividendYield !== null
                  ? `${topDividend.symbol} · ${topDividend.dividendYield.toFixed(2)}% yield`
                  : topDividend
                  ? `${topDividend.symbol}`
                  : 'Loading…',
            },
            {
              k: 'Steady Yearly Example',
              v:
                topSteady && topSteady.perf1Y !== null
                  ? `${topSteady.symbol} · ${formatPercent(topSteady.perf1Y)} (1Y)`
                  : topSteady
                  ? `${topSteady.symbol}`
                  : 'Loading…',
            },
          ],
        };
      default: {
        const topFund = scanReport?.funds?.[0];
        return {
          label: 'Live right now on Funds',
          rows: [
            {
              k: 'Funds Compared',
              v: scanReport?.funds ? `${scanReport.funds.length} ETFs & hedges` : 'Press Refresh Live',
            },
            {
              k: 'Top Estimated Return',
              v: topFund
                ? typeof topFund.estExpectedPct === 'number'
                  ? `${topFund.ticker} · ${topFund.estExpectedPct >= 0 ? '+' : ''}${topFund.estExpectedPct.toFixed(1)}% est.`
                  : `${topFund.ticker} · ${topFund.estimatedRangePct}`
                : 'Loading…',
            },
            {
              k: 'VIX Sizing Cue',
              v:
                vixRegime === 'High Fear'
                  ? 'Keep larger cash reserve'
                  : vixRegime === 'Cautious'
                  ? 'Use smaller starter sizes'
                  : 'Standard balanced split',
            },
          ],
        };
      }
    }
  }, [
    activeStep.id,
    vixQuote,
    vixRegime,
    horizon,
    verdict,
    marketNewsShift,
    stocks500,
    strongCount,
    accuracy,
    leaders,
    scanReport,
    topDividend,
    topSteady,
  ]);

  // Derived position sizing math
  const maxDollarRisk = useMemo(
    () => Math.max(0, (accountSize * maxRiskPct) / 100),
    [accountSize, maxRiskPct]
  );
  const rawPositionSize = useMemo(
    () => (stopLossPct > 0 ? maxDollarRisk / (stopLossPct / 100) : 0),
    [maxDollarRisk, stopLossPct]
  );
  // Cap any single position at 40% of account for beginner safety
  const cappedPositionSize = Math.min(rawPositionSize, accountSize * 0.4);
  const wasCapped = rawPositionSize > accountSize * 0.4;
  const allocationPct = accountSize > 0 ? (cappedPositionSize / accountSize) * 100 : 0;

  const splitPlan = useMemo(() => {
    if (vixRegime === 'High Fear') {
      return { funds: 45, stocks: 15, cash: 40, note: 'High Fear detected — keep more in cash reserve / SGOV.' };
    }
    if (vixRegime === 'Cautious') {
      return { funds: 55, stocks: 20, cash: 25, note: 'Cautious market — favor broad index funds and smaller stock picks.' };
    }
    return { funds: 60, stocks: 25, cash: 15, note: 'Calm market — balanced core funds with room for researched picks.' };
  }, [vixRegime]);

  // Derived probability decoder math
  const effectiveUpPct = Math.max(15, Math.min(90, Math.round(simUpPct + simNewsShift)));
  const setupGrade = useMemo(() => {
    if (effectiveUpPct >= 70 && simChecks >= 4) {
      return {
        label: 'High-Conviction Setup',
        action: 'Worth a planned starter position after reading trusted news and setting a stop-loss.',
        tone: 'text-emerald-800 bg-emerald-50 border-emerald-200',
        icon: 'up' as const,
      };
    }
    if (effectiveUpPct >= 62 && simChecks >= 3) {
      return {
        label: 'Solid Watchlist Setup',
        action: 'Consider comparing against VOO/QQQ first or entering smaller than your full cap.',
        tone: 'text-slate-900 bg-slate-100 border-slate-200',
        icon: 'mid' as const,
      };
    }
    if (simChecks <= 2 || effectiveUpPct < 55) {
      return {
        label: 'Skip / Wait for Clarity',
        action: 'Too many mixed signals. Keep your money in cash reserve or a broad fund and wait.',
        tone: 'text-red-800 bg-red-50 border-red-200',
        icon: 'warn' as const,
      };
    }
    return {
      label: 'Mixed Signals',
      action: 'Wait until news and chart checks line up (at least 4/5 agreeing) before committing.',
      tone: 'text-amber-800 bg-amber-50 border-amber-200',
      icon: 'warn' as const,
    };
  }, [effectiveUpPct, simChecks]);

  const toggleCheck = (id: string) => {
    setCheckedMap((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="max-w-2xl space-y-2">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <BookOpen className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
              <span>Mathew Trading Playbook</span>
              <span aria-hidden="true">·</span>
              <span>Live-linked investing guide</span>
            </div>
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 text-balance leading-tight">
              How to Invest Using Mathew Trading
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              A calm, step-by-step routine for reading every screen, filtering probabilities honestly, sizing trades safely, and avoiding beginner mistakes—connected directly to your live market readings.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
            <div className="text-xs text-slate-600 font-mono tabular">
              Checklist: <strong className="text-slate-900">{completedCount} / {CHECKLIST_ITEMS.length}</strong> ready
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('upfilter')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Up % Finder
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ask Coach
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 01: Interactive 5-Step Daily Routine */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              01. Your Five-Step Investing Routine
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Follow these five screens in order every time you think about buying or selling.
            </p>
          </div>
        </div>

        {/* Interactive step selector */}
        <div
          className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto"
          role="tablist"
          aria-label="Investing routine steps"
        >
          {ROUTINE_STEPS.map((step, idx) => {
            const active = idx === activeStepIdx;
            const done = !!checkedMap[step.checklistId];
            return (
              <button
                key={step.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveStepIdx(idx)}
                className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="font-mono tabular text-[11px] text-slate-400">{step.num}</span>
                <span>{step.shortTitle}</span>
                {done && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        {/* Two-zone interactive stage */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold text-slate-900">{activeStep.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{activeStep.summary}</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-slate-100">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-emerald-800">What to look for</div>
                  <ul className="space-y-2 text-xs text-slate-700 leading-relaxed">
                    {activeStep.lookFor.map((point) => (
                      <li key={point} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-red-800">Mistakes to avoid</div>
                  <ul className="space-y-2 text-xs text-slate-700 leading-relaxed">
                    {activeStep.avoid.map((point) => (
                      <li key={point} className="flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeStepIdx === 0}
                  onClick={() => setActiveStepIdx((i) => Math.max(0, i - 1))}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={activeStepIdx === ROUTINE_STEPS.length - 1}
                  onClick={() => setActiveStepIdx((i) => Math.min(ROUTINE_STEPS.length - 1, i + 1))}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                >
                  Next Step
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(activeStep.targetTab)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {activeStep.targetLabel}
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div>
                <div className="text-xs font-semibold text-slate-900">{stepLiveContext.label}</div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Actual live values from your dashboard to practice this step right now.
                </p>
              </div>

              <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                {stepLiveContext.rows.map((row) => (
                  <div key={row.k} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-500">{row.k}</span>
                    <span className="font-mono tabular font-medium text-slate-900 text-right">
                      {row.v}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-900">Why this step matters</div>
                <p className="text-xs text-slate-600 leading-relaxed">{activeStep.whyItMatters}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => toggleCheck(activeStep.checklistId)}
              className={`w-full py-2.5 px-4 text-xs font-medium rounded-md border transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                checkedMap[activeStep.checklistId]
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              {checkedMap[activeStep.checklistId]
                ? 'Step checked off in your Pre-Trade Checklist'
                : 'Mark this step done in your Pre-Trade Checklist'}
            </button>
          </aside>
        </div>
      </section>

      {/* Section 02: Interactive Sizing & Signal Labs */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            02. Practice Labs: Position Sizing & Signal Reading
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Adjust the sliders to practice deciding how much to invest and when to skip a weak setup.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {/* Lab A: Position Sizing */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">
                Position Sizing & Risk Cap Calculator
              </h3>
              <p className="text-xs text-slate-500">
                Single trades are capped at 40% of your account so one bad surprise never wipes you out.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="guide-account" className="font-medium text-slate-700">
                    Account Size ($)
                  </label>
                  <span className="font-mono tabular font-semibold text-slate-900">
                    {formatPrice(accountSize)}
                  </span>
                </div>
                <input
                  id="guide-account"
                  type="range"
                  min={100}
                  max={50000}
                  step={100}
                  value={accountSize}
                  onChange={(e) => setAccountSize(Number(e.target.value))}
                  className="w-full accent-slate-900 cursor-pointer"
                />
                <div className="flex items-center gap-1.5 mt-2">
                  {[100, 500, 1000, 5000, 10000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAccountSize(preset)}
                      className={`px-2.5 py-1 text-[11px] font-mono tabular rounded border transition-colors cursor-pointer ${
                        accountSize === preset
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      ${preset.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="guide-risk" className="font-medium text-slate-700">
                      Max Loss per Trade
                    </label>
                    <span className="font-mono tabular font-semibold text-slate-900">
                      {maxRiskPct.toFixed(1)}%
                    </span>
                  </div>
                  <input
                    id="guide-risk"
                    type="range"
                    min={0.5}
                    max={5}
                    step={0.5}
                    value={maxRiskPct}
                    onChange={(e) => setMaxRiskPct(Number(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="guide-stop" className="font-medium text-slate-700">
                      Exit / Stop-Loss Drop
                    </label>
                    <span className="font-mono tabular font-semibold text-slate-900">
                      {stopLossPct}%
                    </span>
                  </div>
                  <input
                    id="guide-stop"
                    type="range"
                    min={2}
                    max={25}
                    step={1}
                    value={stopLossPct}
                    onChange={(e) => setStopLossPct(Number(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-100 text-xs">
              <div>
                <div className="text-slate-500">Suggested Trade</div>
                <div className="font-mono tabular text-base font-bold text-slate-900 mt-0.5">
                  {formatPrice(cappedPositionSize)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular">
                  {allocationPct.toFixed(0)}% of account{wasCapped ? ' (capped)' : ''}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Max Dollar Loss</div>
                <div className="font-mono tabular text-base font-bold text-red-700 mt-0.5">
                  {formatPrice(cappedPositionSize * (stopLossPct / 100))}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  if stop hits at -{stopLossPct}%
                </div>
              </div>
              <div>
                <div className="text-slate-500">Left Uninvested</div>
                <div className="font-mono tabular text-base font-bold text-slate-900 mt-0.5">
                  {formatPrice(Math.max(0, accountSize - cappedPositionSize))}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  for funds or cash
                </div>
              </div>
            </div>

            {/* Live VIX-adjusted portfolio split bar */}
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700">
                  Suggested Split for Today ({vixRegime})
                </span>
                <span className="font-mono tabular text-slate-500">
                  Funds {splitPlan.funds}% · Stocks {splitPlan.stocks}% · Cash {splitPlan.cash}%
                </span>
              </div>
              <div className="w-full h-2.5 rounded overflow-hidden flex bg-slate-100">
                <div
                  className="bg-slate-900 h-full"
                  style={{ width: `${splitPlan.funds}%` }}
                  aria-label={`Broad funds ${splitPlan.funds}%`}
                />
                <div
                  className="bg-emerald-600 h-full"
                  style={{ width: `${splitPlan.stocks}%` }}
                  aria-label={`Single stocks ${splitPlan.stocks}%`}
                />
                <div
                  className="bg-slate-300 h-full"
                  style={{ width: `${splitPlan.cash}%` }}
                  aria-label={`Cash reserve ${splitPlan.cash}%`}
                />
              </div>
              <p className="text-[11px] text-slate-500">{splitPlan.note}</p>
            </div>
          </div>

          {/* Lab B: Signal Decoder */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  Probability & Agreement Decoder
                </h3>
                <p className="text-xs text-slate-500">
                  See how Up %, signal checks, and trusted news tilt combine into one clear action.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="guide-up" className="font-medium text-slate-700">
                      Base Chart Up Probability
                    </label>
                    <span className="font-mono tabular font-semibold text-slate-900">
                      {simUpPct}%
                    </span>
                  </div>
                  <input
                    id="guide-up"
                    type="range"
                    min={30}
                    max={85}
                    step={1}
                    value={simUpPct}
                    onChange={(e) => setSimUpPct(Number(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="guide-checks" className="font-medium text-slate-700">
                      Checks Agreeing (out of 5)
                    </label>
                    <span className="font-mono tabular font-semibold text-slate-900">
                      {simChecks} / 5
                    </span>
                  </div>
                  <input
                    id="guide-checks"
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={simChecks}
                    onChange={(e) => setSimChecks(Number(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="guide-news" className="font-medium text-slate-700">
                      Live Trusted News Shift
                    </label>
                    <span className="font-mono tabular font-semibold text-slate-900">
                      {simNewsShift >= 0 ? `+${simNewsShift.toFixed(1)}` : simNewsShift.toFixed(1)}%
                    </span>
                  </div>
                  <input
                    id="guide-news"
                    type="range"
                    min={-8}
                    max={8}
                    step={0.5}
                    value={simNewsShift}
                    onChange={(e) => setSimNewsShift(Number(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-100">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-500">Adjusted Up Probability</span>
                <span className="font-mono tabular text-lg font-bold text-slate-900">
                  {effectiveUpPct}% Up · {100 - effectiveUpPct}% Flat/Down
                </span>
              </div>

              <div className={`border rounded-md p-3.5 text-xs space-y-1 ${setupGrade.tone}`}>
                <div className="font-semibold flex items-center gap-1.5">
                  {setupGrade.icon === 'up' ? (
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : setupGrade.icon === 'mid' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{setupGrade.label}</span>
                </div>
                <p className="leading-relaxed opacity-90">{setupGrade.action}</p>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Odds reminder: even a <span className="font-mono tabular">70%</span> Up estimate means roughly 3 out of 10 similar setups finish flat or lower. Always size assuming a single pick can be wrong.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 03: Every Page at a Glance */}
      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            03. How to Read Every Screen in Mathew Trading
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            A quick reference table mapping each menu tab to what green flags and red flags look like.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full table-fixed min-w-[760px] text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4 w-[13%]">Page</th>
                  <th className="py-2.5 px-4 w-[28%]">What it shows</th>
                  <th className="py-2.5 px-4 w-[25%]">Strong sign</th>
                  <th className="py-2.5 px-4 w-[23%]">Warning sign</th>
                  <th className="py-2.5 px-4 w-[11%] text-right">Go</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {PAGE_GUIDE_ROWS.map((row) => (
                  <tr key={row.tab} className="hover:bg-slate-50/80 transition-colors align-top">
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {row.page}
                    </td>
                    <td className="py-3 px-4 text-slate-600 leading-relaxed">{row.measures}</td>
                    <td className="py-3 px-4 text-emerald-800 leading-relaxed">{row.goodSign}</td>
                    <td className="py-3 px-4 text-red-800 leading-relaxed">{row.warning}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onNavigate(row.tab)}
                        className="text-xs font-medium text-slate-900 hover:underline cursor-pointer"
                      >
                        Open →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Section 04: Pre-Trade Checklist */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              04. Pre-Trade Checklist (Run Before Every Buy)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Your progress saves automatically in this browser.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`text-xs font-medium font-mono tabular ${
                allComplete ? 'text-emerald-700' : 'text-slate-600'
              }`}
            >
              {allComplete
                ? 'All 6 checks complete'
                : `${CHECKLIST_ITEMS.length - completedCount} remaining`}
            </span>
            <button
              type="button"
              onClick={() => setCheckedMap({})}
              disabled={completedCount === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {CHECKLIST_ITEMS.map((item) => {
            const done = !!checkedMap[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleCheck(item.id)}
                className={`text-left p-3.5 rounded-md border transition-colors flex items-start gap-3 cursor-pointer ${
                  done
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                    done
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'bg-white border-slate-300'
                  }`}
                >
                  {done && <Check className="w-3 h-3" aria-hidden="true" />}
                </span>
                <span className="space-y-0.5">
                  <span
                    className={`block text-xs font-medium leading-snug ${
                      done ? 'text-emerald-950' : 'text-slate-900'
                    }`}
                  >
                    {item.label}
                  </span>
                  <span className="block text-[11px] text-slate-500 leading-relaxed">
                    {item.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 05: Live Data Engine & Trading for Profit */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            05. How Mathew Trading Builds 70%+ Live Accuracy &amp; Profit Math
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Every live prediction fuses five real-time trusted sources—not just last year’s chart—and shows honest expectancy math before you risk a dollar.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Profit Expectancy Calculator
              </h3>
              <button
                type="button"
                onClick={() => {
                  setExpWinRate(Math.round(liveWinRateRef));
                  setExpAvgWin(2.6);
                  setExpAvgLoss(3.8);
                  setExpTradesMonth(6);
                }}
                className="text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer"
              >
                Load live {liveWinRateRef.toFixed(1)}% default
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="exp-wr" className="text-slate-700 font-medium">
                    Win Rate (%)
                  </label>
                  <span className="font-mono tabular font-semibold text-slate-900">
                    {expWinRate}%
                  </span>
                </div>
                <input
                  id="exp-wr"
                  type="range"
                  min={40}
                  max={85}
                  step={1}
                  value={expWinRate}
                  onChange={(e) => setExpWinRate(Number(e.target.value))}
                  className="w-full accent-emerald-700 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex justify-between mb-1">
                    <label htmlFor="exp-win" className="text-slate-700 font-medium">
                      Avg Win
                    </label>
                    <span className="font-mono tabular font-semibold text-emerald-700">
                      +{expAvgWin.toFixed(1)}%
                    </span>
                  </div>
                  <input
                    id="exp-win"
                    type="range"
                    min={0.5}
                    max={10}
                    step={0.1}
                    value={expAvgWin}
                    onChange={(e) => setExpAvgWin(Number(e.target.value))}
                    className="w-full accent-emerald-700 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <label htmlFor="exp-loss" className="text-slate-700 font-medium">
                      Avg Loss
                    </label>
                    <span className="font-mono tabular font-semibold text-red-700">
                      -{expAvgLoss.toFixed(1)}%
                    </span>
                  </div>
                  <input
                    id="exp-loss"
                    type="range"
                    min={0.5}
                    max={10}
                    step={0.1}
                    value={expAvgLoss}
                    onChange={(e) => setExpAvgLoss(Number(e.target.value))}
                    className="w-full accent-red-700 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <label htmlFor="exp-cnt" className="text-slate-700 font-medium">
                      Trades / Mo
                    </label>
                    <span className="font-mono tabular font-semibold text-slate-900">
                      {expTradesMonth}
                    </span>
                  </div>
                  <input
                    id="exp-cnt"
                    type="range"
                    min={1}
                    max={20}
                    step={1}
                    value={expTradesMonth}
                    onChange={(e) => setExpTradesMonth(Number(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-100 text-xs">
              <div>
                <div className="text-slate-500">Per Trade Avg</div>
                <div
                  className={`font-mono tabular text-base font-bold mt-0.5 ${
                    expectancyPerTradePct >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {expectancyPerTradePct >= 0 ? '+' : ''}
                  {expectancyPerTradePct.toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="text-slate-500">Est. / Mo ($100)</div>
                <div
                  className={`font-mono tabular text-base font-bold mt-0.5 ${
                    dollarOn100 >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {dollarOn100 >= 0 ? '+' : ''}${dollarOn100.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Est. / Mo ($1,000)</div>
                <div
                  className={`font-mono tabular text-base font-bold mt-0.5 ${
                    dollarOn1000 >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {dollarOn1000 >= 0 ? '+' : ''}${dollarOn1000.toFixed(2)}
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Illustration only—even a profitable edge has losing streaks. Profit comes from combining high win rate with disciplined stop-losses and never betting too big on one ticker.
            </p>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Five Live Trusted Sources Powering Every Score
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex items-start justify-between gap-3">
                <span className="font-semibold text-slate-900 shrink-0">TradingView Top 500</span>
                <span className="text-slate-600 text-right">
                  Live price, volume ratio, volatility, 1h/1d/1w signals, SMA5/50/200, Wilder RSI(2) &amp; IBS
                </span>
              </div>
              <div className="py-2.5 flex items-start justify-between gap-3">
                <span className="font-semibold text-slate-900 shrink-0">Yahoo Finance Live</span>
                <span className="text-slate-600 text-right">
                  1-second live price curves since Jan Wk 1, SPY 200-day regime &amp; live ^VIX fear index
                </span>
              </div>
              <div className="py-2.5 flex items-start justify-between gap-3">
                <span className="font-semibold text-slate-900 shrink-0">Trusted News Wires</span>
                <span className="text-slate-600 text-right">
                  Reuters, Bloomberg, WSJ, CNBC, AP, FT &amp; MarketWatch for macro, tariffs &amp; earnings
                </span>
              </div>
              <div className="py-2.5 flex items-start justify-between gap-3">
                <span className="font-semibold text-slate-900 shrink-0">SEC EDGAR Form 4</span>
                <span className="text-slate-600 text-right">
                  Official corporate insider filings tagged directly on matching Top 500 stock rows
                </span>
              </div>
              <div className="py-2.5 flex items-start justify-between gap-3">
                <span className="font-semibold text-slate-900 shrink-0">Top Investor Portfolios</span>
                <span className="text-slate-600 text-right">
                  Buffett, Gates, Pelosi/Congress &amp; Cathie Wood core holdings cross-checked live
                </span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 pt-1 leading-relaxed">
              The 5-year backtest only verifies that the Dip-in-Uptrend rule works across cycles—every single signal you act on is scored using live prices, live VIX, live trusted news, and live SEC filings right now.
            </p>
          </div>
        </div>
      </section>

      {/* Section 06: Core Discipline Notes */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-900">Diversify First</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Pair individual stock ideas with broad index funds (like VOO or QQQ) and keep a calm cash buffer (like SGOV) so one surprise headline cannot hurt your whole plan.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-900">Honest Probabilities</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Percentages measure historical odds, never certainty. Check the live Real Prediction Check on Up % Finder to see actual hit rates before trusting any signal.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-900">Keep Emotions Quiet</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Decide your entry, risk cap, and exit before buying. Never chase sudden green spikes after big news already happened, and never panic-sell without checking facts first.
          </p>
        </div>
      </section>

      <p className="text-[11px] text-slate-500 leading-relaxed">
        Educational playbook only—Mathew Trading organizes live public prices, trusted news, and historical probability checks to support your own research, not personalized financial or tax advice. All investing involves risk of loss.
      </p>
    </div>
  );
}
