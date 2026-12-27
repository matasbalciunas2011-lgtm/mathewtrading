import { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';

interface PasswordGateProps {
  onUnlocked: (token: string) => void;
}

export function PasswordGate({ onUnlocked }: PasswordGateProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = password.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/auth/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        if (res.status === 401 || res.status === 429) {
          setError(data.error || 'Wrong password. Please try again.');
        } else {
          setError(
            data.error ||
              `Server error (${res.status}). The backend API is not reachable on this host.`
          );
        }
        return;
      }
      onUnlocked(data.token);
    } catch {
      setError('Unable to reach server right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-lg p-7">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-md bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 leading-tight">
              Mathew Trading
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Private live market dashboard
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="app-access-password"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Enter password to unlock
            </label>
            <div className="relative">
              <input
                id="app-access-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                autoFocus
                autoComplete="current-password"
                placeholder="Password"
                className="w-full pr-10 pl-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !password.trim()}
            className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Checking…' : 'Unlock Mathew Trading'}
          </button>
        </form>

        <p className="text-[11px] text-slate-400 mt-5 leading-relaxed">
          All live prices, trusted news, Top 500 rankings, and the trading coach stay locked until the right password is entered.
        </p>
      </div>
    </div>
  );
}
