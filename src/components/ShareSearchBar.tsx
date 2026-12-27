import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { SearchResultItem } from '../types';

interface ShareSearchBarProps {
  onSelect: (symbol: string) => void;
  placeholder?: string;
  filterFundsOnly?: boolean;
  className?: string;
  authToken?: string | null;
}

export function ShareSearchBar({
  onSelect,
  placeholder = 'Search any share or fund (e.g. Apple, Vanguard, NVDA, VOO)…',
  filterFundsOnly = false,
  className = '',
  authToken = null,
}: ShareSearchBarProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const headers: Record<string, string> = {};
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          headers,
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as { items?: SearchResultItem[] };
        let items = Array.isArray(data.items) ? data.items : [];
        if (filterFundsOnly) {
          const funds = items.filter((i) => i.type === 'Fund / ETF' || i.type === 'MUTUALFUND' || i.type === 'Index');
          if (funds.length > 0) items = funds;
        }
        setResults(items);
        setActiveIndex(items.length > 0 ? 0 : -1);
      } catch {
        // Ignore aborts
      } finally {
        setLoading(false);
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, filterFundsOnly, authToken]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const choose = (symbol: string) => {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    onSelect(clean);
    setQuery('');
    setResults([]);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((prev) => (results.length ? (prev + 1) % results.length : -1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length ? (prev <= 0 ? results.length - 1 : prev - 1) : -1
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && results[activeIndex]) {
        choose(results[activeIndex].symbol);
      } else if (query.trim()) {
        choose(query.trim());
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <Search
          className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Search shares or funds"
          className="w-full pl-9 pr-9 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults([]);
            }}
            aria-label="Clear search"
            className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && query.trim().length > 0 && (
        <div className="absolute z-40 left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
          {loading && results.length === 0 ? (
            <div className="px-4 py-3 text-xs text-slate-500">Searching live market…</div>
          ) : results.length === 0 ? (
            <button
              type="button"
              onClick={() => choose(query)}
              className="w-full text-left px-4 py-3 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Look up ticker <span className="font-mono font-semibold text-slate-900">{query.trim().toUpperCase()}</span>
            </button>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-72 overflow-y-auto" role="listbox">
              {results.map((item, idx) => (
                <li key={`${item.symbol}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => choose(item.symbol)}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      idx === activeIndex ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-sm font-semibold text-slate-900">
                        {item.symbol}
                      </span>
                      <span className="text-xs text-slate-600 ml-2.5 truncate inline-block max-w-[260px] align-middle">
                        {item.name}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                      {item.type}{item.exchange ? ` · ${item.exchange}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
