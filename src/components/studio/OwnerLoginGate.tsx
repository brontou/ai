'use client';

import { useState } from 'react';
import { Loader2, Lock, ShieldCheck } from 'lucide-react';

interface OwnerLoginGateProps {
  initialNeedsSetup: boolean;
  onAuthenticated: () => void;
}

export function OwnerLoginGate({ initialNeedsSetup, onAuthenticated }: OwnerLoginGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (initialNeedsSetup && password !== confirmPassword) {
      setError('كلمتي السر غير متطابقتين.');
      return;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: initialNeedsSetup ? 'bootstrap' : 'login',
          password,
        }),
      });
      const d = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) {
        setError(d.error || 'فشل تسجيل الدخول');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      onAuthenticated();
    } catch {
      setError('تعذّر الاتصال بالخادم.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0a0714] px-4 py-12 text-white">
      <div className="w-full max-w-sm space-y-6 rounded-2xl border border-white/10 bg-[#120d1f] p-7 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-white">
              {initialNeedsSetup ? 'إعداد كلمة سر المالك' : 'دخول خاص'}
            </h1>
            <p className="text-xs text-white/50">
              {initialNeedsSetup
                ? 'إعداد لمرة واحدة لحماية الاستوديو بالكامل'
                : 'أدخل كلمة السر لفتح لوحة التحكم'}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="owner-pw" className="text-xs font-semibold text-white/75">
              كلمة السر
            </label>
            <input
              id="owner-pw"
              type="password"
              required
              minLength={initialNeedsSetup ? 8 : 1}
              autoComplete={initialNeedsSetup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={initialNeedsSetup ? '8 حروف على الأقل' : '••••••••'}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
            />
          </div>

          {initialNeedsSetup && (
            <div className="space-y-1.5">
              <label htmlFor="owner-pw2" className="text-xs font-semibold text-white/75">
                تأكيد كلمة السر
              </label>
              <input
                id="owner-pw2"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="أعد كتابة كلمة السر"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
              />
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2.5 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            {initialNeedsSetup ? 'حفظ والدخول للاستوديو' : 'دخول'}
          </button>
        </form>
      </div>
    </main>
  );
}
