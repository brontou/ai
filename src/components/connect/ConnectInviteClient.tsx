'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Loader2,
  ShieldCheck,
  Youtube,
} from 'lucide-react';

interface InviteInfo {
  valid: boolean;
  clientCode?: string;
  channelName?: string;
  tier?: string;
  dailyPublishLimit?: number;
  monthlyPublishLimit?: number;
  inviteExpiresAt?: string;
  alreadyConnected?: boolean;
  ytChannelTitle?: string | null;
  oauthReady?: boolean;
  error?: string;
}

const TIER_TEXT: Record<string, string> = {
  read: 'قراءة فقط',
  schedule: 'جدولة وإدارة',
  publish: 'نشر كامل',
};

export function ConnectInviteClient({
  token,
  clientCode,
}: {
  token: string;
  clientCode?: string;
}) {
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [refreshToken, setRefreshToken] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [connectedTitle, setConnectedTitle] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const q = clientCode ? `?c=${encodeURIComponent(clientCode)}` : '';
    (async () => {
      try {
        const r = await fetch(`/api/oauth/invite/${encodeURIComponent(token)}${q}`, { cache: 'no-store' });
        const d = (await r.json()) as InviteInfo;
        if (active) {
          setInfo(d);
          if (d.valid && !d.oauthReady) setShowManual(true);
        }
      } catch {
        if (active) setInfo({ valid: false, error: 'تعذّر التحقق من الرابط.' });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token, clientCode]);

  const startConnect = async () => {
    setErr(null);
    setConnecting(true);
    try {
      const r = await fetch(`/api/oauth/invite/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientCode: clientCode || info?.clientCode }),
      });
      const d = (await r.json()) as { authUrl?: string; error?: string };
      if (!r.ok || !d.authUrl) {
        setErr(d.error || 'تعذّر بدء الربط مع Google.');
        setConnecting(false);
        return;
      }
      window.location.href = d.authUrl;
    } catch {
      setErr('خطأ في الاتصال بالخادم.');
      setConnecting(false);
    }
  };

  const submitManualConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refreshToken.trim()) return;
    setErr(null);
    setManualBusy(true);
    try {
      const r = await fetch(`/api/oauth/invite/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'manual',
          clientCode: clientCode || info?.clientCode,
          refreshToken: refreshToken.trim(),
        }),
      });
      const d = (await r.json()) as { ok?: boolean; channelTitle?: string; error?: string };
      if (!r.ok || !d.ok) {
        setErr(d.error || 'تعذّر التحقق من Refresh Token.');
        return;
      }
      setRefreshToken('');
      setConnectedTitle(d.channelTitle || info?.channelName || 'قناتك');
    } catch {
      setErr('خطأ في الاتصال بالخادم.');
    } finally {
      setManualBusy(false);
    }
  };

  const displayedCode = info?.clientCode || clientCode;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0a0714] px-4 py-12 text-white">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-white/10 bg-[#120d1f] p-7 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-600/20 text-red-400">
            <Youtube className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-white">ربط قناة يوتوب</h1>
            <p className="text-xs text-white/50">رابط آمن ومخصص لحسابك فقط</p>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-white/40">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : connectedTitle ? (
          <div className="space-y-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-white">تم ربط قناتك بنجاح</h2>
              <p className="mt-1 text-xs leading-relaxed text-emerald-100/80">
                القناة <strong className="text-white">{connectedTitle}</strong> مربوطة الآن ومحمية بالتشفير الكامل. يمكنك إغلاق هذه الصفحة.
              </p>
            </div>
          </div>
        ) : !info?.valid ? (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            {info?.error || 'رابط الربط غير صالح أو منتهي الصلاحية.'}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-2 rounded-xl border border-white/10 bg-black/30 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-white/50">الحساب</span>
                <span className="font-bold text-white">{info.channelName}</span>
              </div>
              {displayedCode && (
                <div className="flex items-center justify-between">
                  <span className="text-white/50">رمز الحساب المخصص</span>
                  <span className="font-mono text-white/90" dir="ltr">
                    {displayedCode}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-white/50">الباقة</span>
                <span className="font-semibold text-white">{TIER_TEXT[info.tier ?? 'read'] ?? info.tier}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-white/50">الحصة</span>
                <span className="font-mono tabular-nums text-white/85">
                  {info.dailyPublishLimit}/يوم · {info.monthlyPublishLimit}/شهر
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-[11px] leading-relaxed text-amber-100/90">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>
                مهم: في شاشة Google اختار <strong>حسابك وقناتك الخاصة فقط</strong>. النظام يمنع ربط نفس القناة بحسابين مختلفين.
              </span>
            </div>

            {err && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {err}
              </p>
            )}

            {info.oauthReady ? (
              <button
                type="button"
                disabled={connecting || manualBusy}
                onClick={() => void startConnect()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-3 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-40"
              >
                {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Youtube className="h-4 w-4" />}
                ربط قناة يوتوب عبر Google (بنقرة واحدة)
              </button>
            ) : (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                تسجيل الدخول عبر Google قيد الإعداد — يمكنك ربط قناتك فوراً بالطريقة السريعة أسفله.
              </p>
            )}

            {/* Practical Alternative: Direct encrypted Refresh Token connect */}
            <div className="rounded-xl border border-white/10 bg-black/25">
              <button
                type="button"
                onClick={() => setShowManual((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-3 text-xs font-semibold text-white/80 hover:text-white"
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-[#b967ff]" />
                  أو الربط السريع عبر Refresh Token
                </span>
                {showManual ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {showManual && (
                <form
                  onSubmit={(e) => void submitManualConnect(e)}
                  className="space-y-3 border-t border-white/[0.06] px-4 py-3.5"
                >
                  <p className="text-[11px] leading-relaxed text-white/50">
                    إلى عندك Refresh Token خاص بقناتك في يوتوب، الصقو هنا. يُشفَّر مباشرة على السيرفر ولا يظهر أبداً لأي مستخدم آخر.
                  </p>
                  <input
                    type="password"
                    dir="ltr"
                    required
                    value={refreshToken}
                    onChange={(e) => setRefreshToken(e.target.value)}
                    placeholder="1//0g..."
                    className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={manualBusy || connecting || !refreshToken.trim()}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/15 disabled:opacity-40"
                  >
                    {manualBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    حفظ وربط القناة
                  </button>
                </form>
              )}
            </div>

            <div className="flex items-start gap-2 text-[11px] leading-relaxed text-white/45">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>
                يُشفَّر تصريح الوصول فور استلامه ولا يظهر أبداً لأي مستخدم آخر، كما يمكنك إلغاؤه في أي وقت من إعدادات حسابك في Google.
              </span>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
