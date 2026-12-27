import type { Horizon, SignalCategory } from '../types';

export function formatPrice(value: number | null | undefined, symbol?: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (symbol === '^TNX') return `${value.toFixed(2)}%`;
  if (symbol === '^VIX') return value.toFixed(2);
  const decimals = value >= 1000 ? 2 : value < 10 ? 3 : 2;
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatPercent(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatVolume(vol: number | null | undefined): string {
  if (typeof vol !== 'number' || !Number.isFinite(vol) || vol <= 0) return '—';
  if (vol >= 1_000_000_000) return `${(vol / 1_000_000_000).toFixed(2)}B`;
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(1)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(0)}K`;
  return String(vol);
}

export function formatTimeShort(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function safeExternalUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function horizonLabel(h: Horizon): string {
  if (h === '2h') return '1–2 Hours';
  if (h === '24h') return '24 Hours';
  return '7 Days';
}

export function categoryLabel(c: SignalCategory): string {
  switch (c) {
    case 'politics':
      return 'Politics';
    case 'geopolitics':
      return 'Geopolitics';
    case 'traders':
      return 'Traders & Insiders';
    case 'spending':
      return 'Company Spending';
    case 'macro':
      return 'Economy & Rates';
    case 'earnings':
      return 'Company News';
  }
}
