import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Lock,
  Minus,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  AccuracyReport,
  AssetQuote,
  ChartRange,
  ChatMessage,
  Horizon,
  LeadersResponse,
  MarketResponse,
  ScanReport,
  Stocks500Response,
} from './types';
import {
  categoryLabel,
  formatPercent,
  formatPrice,
  formatTimeShort,
  horizonLabel,
  safeExternalUrl,
} from './utils/format';
import { PriceChart } from './components/PriceChart';
import { ChatPanel } from './components/ChatPanel';
import { SignalsView } from './components/SignalsView';
import { FundsView } from './components/FundsView';
import { ShareSearchBar } from './components/ShareSearchBar';
import { Stocks500View } from './components/Stocks500View';
import { LeadersView } from './components/LeadersView';
import { UpFilterView } from './components/UpFilterView';
import { GuideView } from './components/GuideView';
import { PasswordGate } from './components/PasswordGate';

type Tab = 'overview' | 'upfilter' | 'top500' | 'funds' | 'leaders' | 'signals' | 'guide' | 'chat';

const CORE_SYMBOLS = [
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

const QUICK_FOCUS_DEFAULT = ['SPY', 'QQQ', 'NVDA', 'AAPL', 'MSFT', 'TSLA', 'VOO', 'GLD', 'BTC-USD'];
const WATCHLIST_KEY = 'mathew_trading.watchlist.v1';
const CHAT_KEY = 'mathew_trading.chat.v1';

function loadStoredArray<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  // Session token held strictly in JS/React memory (never localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [horizon, setHorizon] = useState<Horizon>('24h');
  const [focusSymbol, setFocusSymbol] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState<ChartRange>('jan1');
  const [liveEnabled, setLiveEnabled] = useState<boolean>(true);

  const [customSymbols, setCustomSymbols] = useState<string[]>(() =>
    loadStoredArray<string>(WATCHLIST_KEY, []).filter(
      (s) => typeof s === 'string' && /^[A-Z0-9^.=/-]{1,12}$/.test(s)
    )
  );

  const [quotes, setQuotes] = useState<AssetQuote[]>([]);
  const [trending, setTrending] = useState<string[]>([]);
  const [marketFetchedAt, setMarketFetchedAt] = useState<string>('');
  const [marketLoading, setMarketLoading] = useState<boolean>(true);

  const [scanReport, setScanReport] = useState<ScanReport | null>(null);
  const [scanLoading, setScanLoading] = useState<boolean>(false);

  const [stocks500, setStocks500] = useState<Stocks500Response | null>(null);
  const [stocks500Loading, setStocks500Loading] = useState<boolean>(false);

  const [leaders, setLeaders] = useState<LeadersResponse | null>(null);
  const [leadersLoading, setLeadersLoading] = useState<boolean>(false);

  const [accuracy, setAccuracy] = useState<AccuracyReport | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    loadStoredArray<ChatMessage>(CHAT_KEY, []).slice(-20).map((m) => ({
      ...m,
      isStreaming: false,
    }))
  );
  const [chatSending, setChatSending] = useState(false);

  const scanAbortRef = useRef<AbortController | null>(null);
  const marketInFlightRef = useRef(false);
  const stocks500InFlightRef = useRef(false);
  const leadersInFlightRef = useRef(false);

  const benchmarkSymbol = focusSymbol ?? 'SPY';

  const allSymbols = useMemo(
    () =>
      Array.from(
        new Set([...CORE_SYMBOLS, ...(focusSymbol ? [focusSymbol] : []), ...customSymbols])
      ),
    [focusSymbol, customSymbols]
  );

  const quickFocusSymbols = useMemo(
    () =>
      Array.from(
        new Set([...QUICK_FOCUS_DEFAULT, ...(focusSymbol ? [focusSymbol] : []), ...customSymbols])
      ).slice(0, 10),
    [focusSymbol, customSymbols]
  );

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(customSymbols.slice(0, 8)));
    } catch {
      // Ignore storage quota issues
    }
  }, [customSymbols]);

  useEffect(() => {
    if (chatSending) return;
    try {
      localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-20)));
    } catch {
      // Ignore storage quota issues
    }
  }, [messages, chatSending]);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
      const res = await fetch(url, { ...init, headers });
      if (res.status === 401) {
        setAuthToken(null);
      }
      return res;
    },
    [authToken]
  );

  const handleLock = useCallback(async () => {
    const token = authToken;
    setAuthToken(null);
    setQuotes([]);
    setScanReport(null);
    setStocks500(null);
    setLeaders(null);
    setAccuracy(null);
    setFocusSymbol(null);
    if (token) {
      fetch('/api/auth/lock', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  }, [authToken]);

  const fetchMarket = useCallback(
    async (rangeOverride?: ChartRange, silent = false) => {
      if (!authToken || marketInFlightRef.current) return;
      marketInFlightRef.current = true;
      const targetRange = rangeOverride ?? chartRange;
      const interval = targetRange === 'jan1' ? '1d' : targetRange === '5d' ? '60m' : '5m';
      if (!silent) setMarketLoading(true);
      try {
        const res = await authFetch(
          `/api/market?symbols=${encodeURIComponent(allSymbols.join(','))}&range=${targetRange}&interval=${interval}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as MarketResponse;
        if (Array.isArray(data.quotes) && data.quotes.length > 0) {
          setQuotes(data.quotes);
          setMarketFetchedAt(data.fetchedAt);
        }
        if (Array.isArray(data.trending)) {
          setTrending(data.trending);
        }
      } catch {
        // Keep previous valid live quotes visible during brief network blips
      } finally {
        marketInFlightRef.current = false;
        if (!silent) setMarketLoading(false);
      }
    },
    [authToken, authFetch, allSymbols, chartRange]
  );

  const runScan = useCallback(
    async (targetHorizon: Horizon, targetSymbol: string, force = false, silent = false) => {
      if (!authToken) return;
      scanAbortRef.current?.abort();
      const controller = new AbortController();
      scanAbortRef.current = controller;

      if (!silent) setScanLoading(true);
      try {
        const res = await authFetch('/api/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ horizon: targetHorizon, focusSymbol: targetSymbol, force }),
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as ScanReport;
        setScanReport(data);
        if (Array.isArray(data.trendingSymbols) && data.trendingSymbols.length > 0) {
          setTrending(data.trendingSymbols);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      } finally {
        if (scanAbortRef.current === controller && !silent) {
          setScanLoading(false);
        }
      }
    },
    [authToken, authFetch]
  );

  const fetchStocks500 = useCallback(
    async (targetHorizon: Horizon, force = false, silent = false) => {
      if (!authToken || (stocks500InFlightRef.current && silent)) return;
      stocks500InFlightRef.current = true;
      if (!silent) setStocks500Loading(true);
      try {
        const res = await authFetch(
          `/api/stocks500?horizon=${encodeURIComponent(targetHorizon)}${force ? '&force=1' : ''}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as Stocks500Response;
        setStocks500(data);
      } catch {
        // Retain existing live snapshot during brief network hiccups
      } finally {
        stocks500InFlightRef.current = false;
        if (!silent) setStocks500Loading(false);
      }
    },
    [authToken, authFetch]
  );

  const fetchLeaders = useCallback(
    async (force = false, silent = false) => {
      if (!authToken || (leadersInFlightRef.current && silent)) return;
      leadersInFlightRef.current = true;
      if (!silent) setLeadersLoading(true);
      try {
        const res = await authFetch(`/api/leaders${force ? '?force=1' : ''}`);
        if (!res.ok) return;
        const data = (await res.json()) as LeadersResponse;
        setLeaders(data);
      } catch {
        // Retain existing live snapshot
      } finally {
        leadersInFlightRef.current = false;
        if (!silent) setLeadersLoading(false);
      }
    },
    [authToken, authFetch]
  );

  const fetchAccuracy = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await authFetch('/api/accuracy');
      if (!res.ok) return;
      const data = (await res.json()) as AccuracyReport;
      setAccuracy(data);
    } catch {
      // Optional backtest panel fails gracefully
    }
  }, [authToken, authFetch]);

  // Initial load & symbol/range/horizon updates (only after unlock)
  useEffect(() => {
    if (!authToken) return;
    fetchMarket(chartRange, quotes.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken, fetchMarket, chartRange]);

  useEffect(() => {
    if (!authToken) return;
    runScan(horizon, benchmarkSymbol, false, false);
  }, [authToken, horizon, benchmarkSymbol, runScan]);

  useEffect(() => {
    if (!authToken) return;
    fetchStocks500(horizon, false, false);
  }, [authToken, horizon, fetchStocks500]);

  useEffect(() => {
    if (!authToken) return;
    fetchLeaders(false, false);
    fetchAccuracy();
  }, [authToken, fetchLeaders, fetchAccuracy]);

  // Fastest reliable live auto-refresh (1s prices/charts, 6s Top 500, 15s news & traders)
  useEffect(() => {
    if (!authToken || !liveEnabled) return;
    const marketTimer = window.setInterval(() => {
      fetchMarket(undefined, true);
    }, 1_000);
    const top500Timer = window.setInterval(() => {
      fetchStocks500(horizon, false, true);
    }, 6_000);
    const newsTimer = window.setInterval(() => {
      runScan(horizon, benchmarkSymbol, false, true);
      fetchLeaders(false, true);
    }, 15_000);

    return () => {
      window.clearInterval(marketTimer);
      window.clearInterval(top500Timer);
      window.clearInterval(newsTimer);
    };
  }, [authToken, liveEnabled, fetchMarket, fetchStocks500, runScan, fetchLeaders, horizon, benchmarkSymbol]);

  const quoteBySymbol = useMemo(() => {
    const map = new Map<string, AssetQuote>();
    quotes.forEach((q) => map.set(q.symbol.toUpperCase(), q));
    return map;
  }, [quotes]);

  const focusQuote = focusSymbol ? quoteBySymbol.get(focusSymbol.toUpperCase()) || null : null;
  const spyQuote = quoteBySymbol.get('SPY') || null;
  const qqqQuote = quoteBySymbol.get('QQQ') || null;
  const vixQuote = quoteBySymbol.get('^VIX') || null;
  const tnxQuote = quoteBySymbol.get('^TNX') || null;

  const handleSelectSymbol = (sym: string) => {
    const clean = sym.trim().toUpperCase();
    if (!/^[A-Z0-9^.=/-]{1,12}$/.test(clean)) return;
    if (!CORE_SYMBOLS.includes(clean) && !customSymbols.includes(clean)) {
      setCustomSymbols((prev) => [clean, ...prev].slice(0, 6));
    }
    setFocusSymbol(clean);
    if (
      activeTab === 'signals' ||
      activeTab === 'funds' ||
      activeTab === 'top500' ||
      activeTab === 'upfilter'
    ) {
      setActiveTab('overview');
    }
  };

  const handleInspectOnLeaders = (sym: string) => {
    const clean = sym.trim().toUpperCase();
    if (!/^[A-Z0-9^.=/-]{1,12}$/.test(clean)) return;
    if (!CORE_SYMBOLS.includes(clean) && !customSymbols.includes(clean)) {
      setCustomSymbols((prev) => [clean, ...prev].slice(0, 6));
    }
    setFocusSymbol(clean);
  };

  const handleFullRefresh = () => {
    fetchMarket(undefined, false);
    runScan(horizon, benchmarkSymbol, true, false);
    fetchStocks500(horizon, true, false);
    fetchLeaders(true, false);
  };

  const handleSendChat = async (text: string) => {
    if (chatSending) return;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };
    const assistantId = `a-${Date.now() + 1}`;
    const placeholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
      isStreaming: true,
    };

    const historyForApi = [...messages, userMsg]
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, placeholder]);
    setChatSending(true);

    try {
      const res = await authFetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyForApi,
          horizon,
          focusSymbol: benchmarkSymbol,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error('Live chat is refreshing right now. Please ask again.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';

        for (const chunk of chunks) {
          const lines = chunk.split('\n');
          let eventName = '';
          let dataRaw = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
          }
          if (!dataRaw) continue;
          const payload = JSON.parse(dataRaw);

          if (eventName === 'delta' && typeof payload.text === 'string') {
            accumulated += payload.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: accumulated, isStreaming: true } : m
              )
            );
          } else if (eventName === 'done') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: accumulated,
                      sources: Array.isArray(payload.sources) ? payload.sources : [],
                      isStreaming: false,
                    }
                  : m
              )
            );
          } else if (eventName === 'error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content:
                        payload.message ||
                        'Live chat is temporarily busy. Please try sending your question again.',
                      isStreaming: false,
                    }
                  : m
              )
            );
          }
        }
      }

      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, isStreaming: false } : m))
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: err instanceof Error ? err.message : 'Unable to connect right now.',
                isStreaming: false,
              }
            : m
        )
      );
    } finally {
      setChatSending(false);
    }
  };

  const verdict = scanReport?.verdict;
  const vixRegime = !vixQuote
    ? 'Updating'
    : vixQuote.price >= 26
    ? 'High Fear'
    : vixQuote.price >= 20
    ? 'Cautious'
    : 'Calm';

  const navItems: Array<{ id: Tab; label: string }> = [
    { id: 'overview', label: 'Home' },
    { id: 'upfilter', label: 'Up % Finder' },
    { id: 'top500', label: 'Top 500' },
    { id: 'funds', label: 'Funds' },
    { id: 'leaders', label: 'Leaders' },
    { id: 'signals', label: 'News' },
    { id: 'guide', label: 'Guide' },
    { id: 'chat', label: 'Coach' },
  ];

  if (!authToken) {
    return <PasswordGate onUnlocked={(token) => setAuthToken(token)} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-6">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Mathew Trading
          </a>

          <nav className="flex items-center gap-4 sm:gap-6 overflow-x-auto min-w-0" aria-label="Primary">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 cursor-pointer ${
                    isActive
                      ? 'text-slate-900 border-slate-900'
                      : 'text-slate-500 border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLiveEnabled((prev) => !prev)}
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                liveEnabled
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
              }`}
              title="Toggle automatic live updates (every 1s for prices & charts, 6s for Top 500, 15s for news & traders)"
            >
              {liveEnabled ? (
                <Pause className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              {liveEnabled ? 'Live · 1s' : 'Paused'}
            </button>
            <button
              type="button"
              onClick={handleFullRefresh}
              disabled={scanLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${scanLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{scanLoading ? 'Updating' : 'Refresh Live'}</span>
              <span className="sm:hidden">{scanLoading ? '…' : 'Sync'}</span>
            </button>
            <button
              type="button"
              onClick={handleLock}
              title="Lock Mathew Trading"
              aria-label="Lock Mathew Trading"
              className="inline-flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Prominent Beginner-Friendly Search Bar + Timeframe Selector */}
        <section className="space-y-3 pb-4 border-b border-slate-200">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <ShareSearchBar
              onSelect={handleSelectSymbol}
              authToken={authToken}
              placeholder="Search any share or fund by name or ticker (e.g. Apple, Tesla, Vanguard, VOO, Gold)…"
              className="w-full md:max-w-xl"
            />

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-slate-500">Time ahead:</span>
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
                {(['2h', '24h', '7d'] as Horizon[]).map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHorizon(h)}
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
              <span className="text-xs text-slate-500 font-mono tabular whitespace-nowrap">
                {marketFetchedAt ? `Updated ${formatTimeShort(marketFetchedAt)}` : 'Loading'}
              </span>
              <button
                type="button"
                onClick={() => setLiveEnabled((prev) => !prev)}
                className={`sm:hidden inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  liveEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {liveEnabled ? 'Live · 1s' : 'Paused'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 overflow-x-auto max-w-full">
              <span className="text-xs text-slate-500 mr-1 whitespace-nowrap">Quick pick:</span>
              {quickFocusSymbols.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => handleSelectSymbol(sym)}
                  className={`px-2.5 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    focusSymbol === sym
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                >
                  {sym}
                </button>
              ))}
            </div>

            {trending.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto max-w-full text-xs text-slate-500">
                <span className="whitespace-nowrap">Trending now:</span>
                {trending.slice(0, 5).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => handleSelectSymbol(sym)}
                    className="font-mono font-medium text-slate-700 hover:text-slate-900 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {sym}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {activeTab === 'overview' && (
          <>
            {/* Verdict + Live Chart Split */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      {focusSymbol ? `${focusSymbol} Outlook` : 'US Market Outlook (SPY)'} · {horizonLabel(horizon)}
                    </span>
                    {scanReport && (
                      <span className="font-mono tabular text-slate-500 whitespace-nowrap">
                        {scanReport.articlesAnalyzed} sources · {scanReport.secFilingsCount} SEC filings
                      </span>
                    )}
                  </div>

                  {scanLoading && !verdict ? (
                    <div className="mt-5 space-y-3 animate-pulse">
                      <div className="h-9 w-56 bg-slate-200 rounded" />
                      <div className="h-4 w-full bg-slate-100 rounded" />
                      <div className="h-4 w-5/6 bg-slate-100 rounded" />
                      <div className="h-3 w-full bg-slate-200 rounded mt-4" />
                    </div>
                  ) : verdict ? (
                    <>
                      <div className="flex items-center gap-3 mt-3">
                        {verdict.direction === 'bullish' ? (
                          <TrendingUp className="w-7 h-7 text-emerald-700 shrink-0" aria-hidden="true" />
                        ) : verdict.direction === 'bearish' ? (
                          <TrendingDown className="w-7 h-7 text-red-700 shrink-0" aria-hidden="true" />
                        ) : (
                          <Minus className="w-7 h-7 text-slate-600 shrink-0" aria-hidden="true" />
                        )}
                        <h1
                          className={`text-2xl sm:text-3xl font-bold tracking-tight text-balance ${
                            verdict.direction === 'bullish'
                              ? 'text-emerald-700'
                              : verdict.direction === 'bearish'
                              ? 'text-red-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {verdict.label}
                        </h1>
                      </div>

                      <p className="text-sm font-medium text-slate-900 mt-3 leading-relaxed">
                        Simple take: <span className="font-normal text-slate-700">{verdict.plainAction}</span>
                      </p>

                      <p className="text-xs text-slate-600 leading-relaxed mt-2">
                        {verdict.summary}
                      </p>

                      {/* Visual Probability Bar */}
                      <div className="mt-5">
                        <div className="flex items-center justify-between text-xs font-mono tabular mb-2">
                          <span className="text-emerald-700 font-semibold">
                            Up {verdict.upProbability}%
                          </span>
                          <span className="text-slate-500">
                            Sideways {verdict.flatProbability}%
                          </span>
                          <span className="text-red-700 font-semibold">
                            Down {verdict.downProbability}%
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-sm overflow-hidden flex bg-slate-100">
                          <div
                            className="bg-emerald-600 transition-all duration-300"
                            style={{ width: `${verdict.upProbability}%` }}
                          />
                          <div
                            className="bg-slate-300 transition-all duration-300"
                            style={{ width: `${verdict.flatProbability}%` }}
                          />
                          <div
                            className="bg-red-600 transition-all duration-300"
                            style={{ width: `${verdict.downProbability}%` }}
                          />
                        </div>
                      </div>

                      {/* Safety Check */}
                      <div className="mt-4 pt-4 border-t border-slate-100 space-y-1.5 text-xs">
                        <div className="flex items-start gap-2 text-slate-700">
                          <ShieldCheck
                            className="w-4 h-4 text-slate-500 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <div>
                            <span className="font-semibold text-slate-900">What could flip this: </span>
                            <span>{verdict.invalidationTrigger}</span>
                          </div>
                        </div>
                        <p className="text-slate-500 pl-6 leading-relaxed">
                          {verdict.protectiveGuidance}
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className="mt-6 text-sm text-slate-600">
                      Gathering live prices, news, politics, and SEC filings…
                    </div>
                  )}
                </div>

                {/* 6-Pillar Live Breakdown */}
                {scanReport && (
                  <div className="mt-5 pt-4 border-t border-slate-200 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                      <span className="font-medium">Live checks behind this score</span>
                      <span>{verdict?.signalAgreement} · {verdict?.confidence} confidence</span>
                    </div>
                    {(
                      [
                        ['Geopolitics', scanReport.pillars.geopolitics],
                        ['Politics', scanReport.pillars.politics],
                        ['Traders', scanReport.pillars.traders],
                        ['Spending', scanReport.pillars.spending],
                        ['Economy', scanReport.pillars.macro],
                        ['Price Chart', scanReport.pillars.technicals],
                      ] as const
                    ).map(([label, pillar]) => {
                      const pos = pillar.score > 8;
                      const neg = pillar.score < -8;
                      return (
                        <div key={label} className="flex items-baseline justify-between gap-3 text-xs">
                          <div className="min-w-0 truncate">
                            <span className="font-medium text-slate-900 mr-2">{label}</span>
                            <span className="text-slate-500">{pillar.headline}</span>
                          </div>
                          <span
                            className={`font-mono tabular font-medium shrink-0 ${
                              pos
                                ? 'text-emerald-700'
                                : neg
                                ? 'text-red-700'
                                : 'text-slate-600'
                            }`}
                          >
                            {pillar.score > 0 ? `+${pillar.score}` : pillar.score}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="lg:col-span-7">
                {focusSymbol ? (
                  <PriceChart
                    quote={focusQuote}
                    range={chartRange}
                    onRangeChange={setChartRange}
                    loading={marketLoading}
                    onClose={() => setFocusSymbol(null)}
                  />
                ) : (
                  <div className="bg-white border border-slate-200 border-dashed rounded-lg p-6 h-full min-h-[340px] flex flex-col items-center justify-center text-center">
                    <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 mb-3">
                      <BarChart3 className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <h2 className="text-base font-semibold text-slate-900">
                      No chart loaded yet
                    </h2>
                    <p className="text-xs text-slate-500 mt-1.5 max-w-sm leading-relaxed">
                      Choose any share or fund using the search bar above, a quick pick below, or any row in Top 500 and Leaders. Charts load live starting from the first Monday of January.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 mt-5 max-w-md">
                      {QUICK_FOCUS_DEFAULT.map((sym) => (
                        <button
                          key={sym}
                          type="button"
                          onClick={() => handleSelectSymbol(sym)}
                          className="px-3 py-1.5 text-xs font-mono font-semibold text-slate-800 bg-slate-100 hover:bg-slate-900 hover:text-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {sym}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 4-Column Plain-English Market Pulse Strip */}
            <section className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
              {[
                {
                  label: 'Big US Companies (SPY)',
                  quote: spyQuote,
                  sub: spyQuote ? `Chart direction: ${spyQuote.trend}` : 'Loading',
                  sym: 'SPY',
                },
                {
                  label: 'Tech Giants (QQQ)',
                  quote: qqqQuote,
                  sub: qqqQuote ? `Momentum score: ${qqqQuote.rsi14 ?? '—'}` : 'Loading',
                  sym: 'QQQ',
                },
                {
                  label: 'Market Fear Gauge (VIX)',
                  quote: vixQuote,
                  sub: `Mood: ${vixRegime}`,
                  sym: '^VIX',
                },
                {
                  label: '10Y Interest Rate',
                  quote: tnxQuote,
                  sub: tnxQuote ? `Range: ${tnxQuote.dayLow}–${tnxQuote.dayHigh}%` : 'Loading',
                  sym: '^TNX',
                },
              ].map((item) => {
                const pct = item.quote?.changePercent ?? 0;
                const isUp = pct > 0.01;
                const isDown = pct < -0.01;
                return (
                  <button
                    key={item.sym}
                    type="button"
                    onClick={() => handleSelectSymbol(item.sym)}
                    className="text-left p-5 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <span className="text-xs text-slate-500 block">{item.label}</span>
                    <div className="flex items-baseline gap-2.5 mt-1.5">
                      <span className="text-xl font-mono font-semibold text-slate-900 tabular">
                        {item.quote ? formatPrice(item.quote.price, item.sym) : '—'}
                      </span>
                      {item.quote && (
                        <span
                          className={`text-xs font-mono tabular font-medium ${
                            isUp ? 'text-emerald-700' : isDown ? 'text-red-700' : 'text-slate-500'
                          }`}
                        >
                          {formatPercent(pct)}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-slate-500 block mt-1">{item.sub}</span>
                  </button>
                );
              })}
            </section>

            {/* Live Top 500 Breadth Strip */}
            {stocks500 && stocks500.total > 0 && (
              <section className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900">
                    Top {stocks500.total} US Stocks · {horizonLabel(horizon)}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular">
                    <span className="text-emerald-700 font-semibold">
                      Going Up: {stocks500.upCount}
                    </span>
                    <span className="text-slate-600">
                      Mixed: {stocks500.mixedCount}
                    </span>
                    <span className="text-red-700 font-semibold">
                      Going Down: {stocks500.downCount}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('upfilter')}
                    className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open Up % Finder
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('top500')}
                    className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Browse all {stocks500.total} stocks
                  </button>
                </div>
              </section>
            )}

            {/* Funds + Live Drivers (Left) and Helper Chat (Right) */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-6">
                {/* Top Funds Preview */}
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Best Funds for $100 ({horizonLabel(horizon)})
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Estimated value if you put $100 in each fund — click a row for its live chart.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('funds')}
                      className="text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Open $100 calculator
                    </button>
                  </div>

                  {scanLoading && !scanReport ? (
                    <div className="p-5 space-y-3 animate-pulse">
                      {[0, 1, 2, 3].map((i) => (
                        <div key={i} className="h-8 bg-slate-100 rounded" />
                      ))}
                    </div>
                  ) : scanReport && scanReport.funds.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full table-fixed text-left border-collapse min-w-[590px]">
                        <thead>
                          <tr className="border-b border-slate-100 text-xs font-medium text-slate-500 bg-slate-50/50 whitespace-nowrap">
                            <th className="py-2.5 px-5 w-[170px]">Fund</th>
                            <th className="py-2.5 px-3 w-[80px] text-right">Price</th>
                            <th className="py-2.5 px-3 w-[136px] text-right">If You Put $100</th>
                            <th className="py-2.5 px-3 w-[120px]">Rating</th>
                            <th className="py-2.5 px-5 w-[80px] text-right">Odds Up</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {scanReport.funds.slice(0, 5).map((fund) => {
                            const fq = quoteBySymbol.get(fund.ticker.toUpperCase());
                            const expPct = typeof fund.estExpectedPct === 'number' ? fund.estExpectedPct : 0;
                            const estVal = 100 + expPct;
                            const stanceColor =
                              fund.stance === 'Avoid / Risk'
                                ? 'text-red-700'
                                : fund.stance === 'Defensive Hedge'
                                ? 'text-slate-700'
                                : 'text-emerald-700';
                            return (
                              <tr
                                key={fund.ticker}
                                onClick={() => handleSelectSymbol(fund.ticker)}
                                className="hover:bg-slate-50 transition-colors cursor-pointer"
                              >
                                <td className="py-3 px-5 overflow-hidden">
                                  <div className="flex items-baseline gap-2 min-w-0">
                                    <span className="font-mono font-semibold text-slate-900 shrink-0">
                                      {fund.ticker}
                                    </span>
                                    <span className="text-slate-500 truncate hidden sm:inline">
                                      {fund.name}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-right font-mono tabular text-slate-900 whitespace-nowrap">
                                  {fq ? formatPrice(fq.price, fq.symbol) : '—'}
                                </td>
                                <td className="py-3 px-3 text-right font-mono tabular whitespace-nowrap">
                                  <span className="font-semibold text-slate-900">
                                    ${estVal.toFixed(2)}
                                  </span>{' '}
                                  <span
                                    className={`text-[11px] font-medium ${
                                      expPct > 0.004
                                        ? 'text-emerald-700'
                                        : expPct < -0.004
                                        ? 'text-red-700'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    ({expPct >= 0 ? `+$${expPct.toFixed(2)}` : `-$${Math.abs(expPct).toFixed(2)}`})
                                  </span>
                                </td>
                                <td className={`py-3 px-3 font-medium whitespace-nowrap ${stanceColor}`}>
                                  {fund.stance}
                                </td>
                                <td className="py-3 px-5 text-right font-mono tabular font-semibold text-slate-900 whitespace-nowrap">
                                  {fund.upsideProbability}%
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-6 text-xs text-slate-500 text-center">
                      Loading live fund rankings…
                    </div>
                  )}
                </div>

                {/* Live News, Politics, Geopolitics & SEC Feed */}
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Live News, Politics, Geopolitics & Insider Filings
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Verified real links pulled directly from news wires and the U.S. SEC.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('signals')}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      See all ({scanReport?.signals.length ?? 0})
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {scanLoading && !scanReport ? (
                      <div className="p-5 space-y-3 animate-pulse">
                        {[0, 1, 2].map((i) => (
                          <div key={i} className="space-y-1.5">
                            <div className="h-3 w-28 bg-slate-200 rounded" />
                            <div className="h-4 w-4/5 bg-slate-100 rounded" />
                          </div>
                        ))}
                      </div>
                    ) : scanReport && scanReport.signals.length > 0 ? (
                      scanReport.signals.slice(0, 6).map((sig) => {
                        const safe = safeExternalUrl(sig.sourceUrl);
                        const isBull = sig.direction === 'bullish';
                        const isBear = sig.direction === 'bearish';
                        return (
                          <article key={sig.id} className="px-5 py-3.5 hover:bg-slate-50/70 transition-colors">
                            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                              <div className="flex items-center gap-2 truncate">
                                <span className="font-medium text-slate-700">
                                  {categoryLabel(sig.category)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{sig.timeframe}</span>
                              </div>
                              <span
                                className={`inline-flex items-center gap-0.5 font-medium shrink-0 ${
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
                              {sig.title}
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                              {sig.summary}
                            </p>
                            {safe && (
                              <a
                                href={safe}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-xs text-slate-500 hover:text-slate-900 hover:underline mt-1.5"
                              >
                                {sig.sourceLabel}
                                <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                          </article>
                        );
                      })
                    ) : (
                      <div className="p-6 text-xs text-slate-500 text-center">
                        Pulling live news wires and SEC filings…
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5">
                <ChatPanel
                  messages={messages}
                  onSend={handleSendChat}
                  onClear={() => setMessages([])}
                  isSending={chatSending}
                  horizon={horizon}
                  focusSymbol={benchmarkSymbol}
                  compact
                  onExpand={() => setActiveTab('chat')}
                />
              </div>
            </section>
          </>
        )}

        {activeTab === 'upfilter' && (
          <UpFilterView
            data={stocks500}
            loading={stocks500Loading}
            horizon={horizon}
            accuracy={accuracy}
            onHorizonChange={setHorizon}
            onSelectSymbol={handleSelectSymbol}
            onRefresh={() => fetchStocks500(horizon, true)}
          />
        )}

        {activeTab === 'top500' && (
          <Stocks500View
            data={stocks500}
            loading={stocks500Loading}
            horizon={horizon}
            onSelectSymbol={handleSelectSymbol}
            onRefresh={() => fetchStocks500(horizon, true)}
          />
        )}

        {activeTab === 'leaders' && (
          <LeadersView
            data={leaders}
            loading={leadersLoading}
            selectedQuote={focusQuote}
            selectedSymbol={focusSymbol}
            chartRange={chartRange}
            chartLoading={marketLoading}
            onRangeChange={setChartRange}
            onInspectSymbol={handleInspectOnLeaders}
            onCloseChart={() => setFocusSymbol(null)}
            onRefresh={() => fetchLeaders(true, false)}
          />
        )}

        {activeTab === 'signals' && (
          <SignalsView
            signals={scanReport?.signals ?? []}
            quotes={quotes}
            scanLoading={scanLoading}
            onSelectSymbol={handleSelectSymbol}
            onRescan={handleFullRefresh}
          />
        )}

        {activeTab === 'funds' && (
          <FundsView
            funds={scanReport?.funds ?? []}
            quotes={quotes}
            sources={scanReport?.sources ?? []}
            horizon={horizon}
            scanLoading={scanLoading}
            onSelectSymbol={handleSelectSymbol}
            onRescan={handleFullRefresh}
            authToken={authToken}
          />
        )}

        {activeTab === 'guide' && (
          <GuideView
            horizon={horizon}
            vixQuote={vixQuote}
            scanReport={scanReport}
            stocks500={stocks500}
            leaders={leaders}
            accuracy={accuracy}
            onNavigate={(tab) => {
              setActiveTab(tab);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {activeTab === 'chat' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8">
              <ChatPanel
                messages={messages}
                onSend={handleSendChat}
                onClear={() => setMessages([])}
                isSending={chatSending}
                horizon={horizon}
                focusSymbol={benchmarkSymbol}
              />
            </div>

            <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Live Prices Shared With Helper
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Every reply uses live market prices, breaking politics and geopolitics news, trader filings, and company spending headlines.
                </p>
              </div>

              {verdict && (
                <div className="pt-4 border-t border-slate-100 text-xs space-y-1.5">
                  <div className="text-slate-500">Current {horizonLabel(horizon)} Call</div>
                  <div
                    className={`text-base font-semibold ${
                      verdict.direction === 'bullish'
                        ? 'text-emerald-700'
                        : verdict.direction === 'bearish'
                        ? 'text-red-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {verdict.label}
                  </div>
                  <div className="font-mono tabular text-slate-700">
                    Up {verdict.upProbability}% · Sideways {verdict.flatProbability}% · Down {verdict.downProbability}%
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-slate-100">
                <div className="text-xs text-slate-500 mb-2">Live Snapshot</div>
                <div className="divide-y divide-slate-100 text-xs">
                  {quotes.slice(0, 8).map((q) => (
                    <button
                      key={q.symbol}
                      type="button"
                      onClick={() => handleSelectSymbol(q.symbol)}
                      className="w-full py-2 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <span className="font-mono font-semibold text-slate-900">{q.symbol}</span>
                      <span className="font-mono tabular text-slate-700">
                        {formatPrice(q.price, q.symbol)}
                      </span>
                      <span
                        className={`font-mono tabular font-medium w-16 text-right ${
                          q.changePercent > 0
                            ? 'text-emerald-700'
                            : q.changePercent < 0
                            ? 'text-red-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {formatPercent(q.changePercent)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </aside>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <p>
            Mathew Trading pulls live prices, news wires, politics, geopolitics, trader portfolios, and official SEC filings to give clear probability estimates. Stock markets always carry risk — this is research information, not guaranteed financial advice.
          </p>
          {scanReport?.marketDateNote && (
            <span className="truncate max-w-md">{scanReport.marketDateNote}</span>
          )}
        </div>
      </footer>
    </div>
  );
}
