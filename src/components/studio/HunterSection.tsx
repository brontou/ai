'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, BrainCircuit, Check, Crosshair, Loader2, Settings2, Youtube, Zap } from 'lucide-react';
import { hasPayloadChanged, safeJson } from '@/lib/studio-client';
import { NeonCard, SectionTitle } from './ui';

interface HuntRunT {
  id: string;
  sourceUrl: string;
  title: string;
  channel: string;
  views: number;
  durationSec: number;
  status: string;
  stage: string;
  message: string;
  videoId: string | null;
  approved: number;
  published: number;
  log: string;
  createdAt: string;
  updatedAt: string;
}

interface HunterSettingsT {
  hunterEnabled: boolean;
  hunterKeywords: string;
  hunterMinViews: number;
  hunterIntervalMin: number;
  hunterDownloadMinutes: number;
  hunterMaxShorts: number;
  hunterAutoPublish: boolean;
  hunterAudience: string;
  hunterKickChannels: string;
}

interface HuntCandT {
  id: string;
  url: string;
  title: string;
  channel: string;
  views: number;
  durationSec: number;
  source: string;
}

interface ActiveVideoT {
  status: string;
  jobStage: string;
  jobProgress: number;
  jobMessage: string;
}

export function HunterSection({ notify }: { notify: (msg: string, kind?: 'ok' | 'err') => void }) {
  const [hset, setHset] = useState<HunterSettingsT | null>(null);
  const [runs, setRuns] = useState<HuntRunT[]>([]);
  const [activeVideo, setActiveVideo] = useState<ActiveVideoT | null>(null);
  const [lastActiveVideo, setLastActiveVideo] = useState<ActiveVideoT | null>(null);
  const [saving, setSaving] = useState(false);
  const [hunting, setHunting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [cands, setCands] = useState<HuntCandT[]>([]);
  const [openLog, setOpenLog] = useState<string | null>(null);
  const settingsLoadedRef = useRef(false);
  const pollSigRef = useRef<string | null>(null);

  const load = useCallback(async (forceSettings = false) => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const r = await fetch('/api/hunter');
      if (!r.ok) return;
      const d = (await r.json()) as {
        settings?: HunterSettingsT;
        runs?: HuntRunT[];
        activeVideo?: ActiveVideoT | null;
      };
      if ((forceSettings || !settingsLoadedRef.current) && d.settings) {
        settingsLoadedRef.current = true;
        setHset(d.settings);
      }
      const nextRuns = d.runs ?? [];
      const nextActive = d.activeVideo ?? null;
      const check = hasPayloadChanged(pollSigRef.current, { runs: nextRuns, activeVideo: nextActive });
      if (check.changed) {
        pollSigRef.current = check.sig;
        setRuns(nextRuns);
        setActiveVideo(nextActive);
        if (nextActive) setLastActiveVideo(nextActive);
      }
    } catch {
      /* ignore transient fetch failure */
    }
  }, []);

  useEffect(() => {
    const init = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load(), 8000);
    return () => {
      clearTimeout(init);
      clearInterval(t);
    };
  }, [load]);

  const saveH = async (patch: Partial<HunterSettingsT>, silent = false) => {
    setSaving(true);
    try {
      const r = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error('فشل الحفظ');
      if (!silent) notify('إعدادات القنّاص تسجلو ✅');
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setSaving(false);
    }
  };

  const huntNow = async () => {
    setHunting(true);
    try {
      const r = await fetch('/api/hunter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'hunt-now' }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل دورة الصيد'));
      notify('🎯 دورة الصيد بدات — كيقلب على أحسن فيديو دابا…');
      pollSigRef.current = null;
      await load();
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setHunting(false);
    }
  };

  const preview = async () => {
    setPreviewing(true);
    try {
      const r = await fetch('/api/hunter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'preview' }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل البحث'));
      const found = (d.candidates ?? []) as HuntCandT[];
      setCands(found);
      if (found.length === 0) notify('ماكاينش مرشحين جداد دابا — جرب بدل الكلمات المفتاحية ولا نقص الحد ديال المشاهدات', 'err');
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setPreviewing(false);
    }
  };

  const active = runs.find((x) => x.status === 'running' || x.status === 'processing') ?? null;
  const shown = active ?? runs[0] ?? null;
  const isLive = !!active;
  const shownAv = isLive ? activeVideo : lastActiveVideo;

  const statusBadge = (s: string) => {
    const map: Record<string, string> = {
      running: 'bg-sky-500/20 text-sky-300',
      processing: 'bg-amber-500/20 text-amber-300',
      completed: 'bg-emerald-500/20 text-emerald-300',
      failed: 'bg-red-500/20 text-red-300',
    };
    const label: Record<string, string> = { running: 'كيتحمل', processing: 'كيتعالج', completed: 'كمل ✅', failed: 'فشل' };
    return (
      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${map[s] ?? 'bg-white/10 text-white/50'}`}>
        {label[s] ?? s}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        icon={Crosshair}
        title="القنّاص الذكي"
        subtitle="يقلب على ستريمات وفيديوات GTA 6 · يحملهم · يقادهم Shorts · وينشرهم بوحدهم"
      />

      <NeonCard className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Crosshair className="h-4 w-4 text-[#ff2d78]" /> محرك الصيد التلقائي
            {hset && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  hset.hunterEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-white/50'
                }`}
              >
                {hset.hunterEnabled ? `شاعل · كل ${hset.hunterIntervalMin} دقيقة` : 'واقف'}
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-white/45">
            كيتشغل ف الخلفية حتى إلا هاد الصفحة مسدودة — بحث، تحميل، قصّ Shorts، ونشر/جدولة
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void preview()}
            disabled={previewing}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 px-4 py-2 text-xs font-bold text-white/70 transition hover:bg-white/10 disabled:opacity-40"
          >
            {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BrainCircuit className="h-3.5 w-3.5" />}
            <span>شنو كاين فالسوق؟</span>
          </button>
          <button
            type="button"
            onClick={() => void huntNow()}
            disabled={hunting || !!active}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#ff8c42] to-[#ff2d78] px-4 py-2 text-xs font-bold text-white shadow-[0_0_20px_rgba(255,45,120,0.3)] disabled:opacity-40"
          >
            {hunting || active ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
            <span>شغل دورة الصيد دابا</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!hset) return;
              const nv = { hunterEnabled: !hset.hunterEnabled };
              setHset({ ...hset, ...nv });
              void saveH(nv, true);
            }}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
              hset?.hunterEnabled ? 'bg-emerald-500/25 text-emerald-400' : 'bg-white/5 text-white/55 hover:bg-white/10'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" /> {hset?.hunterEnabled ? 'شاعل' : 'واقف'}
          </button>
        </div>
      </NeonCard>

      {shown && (
        <NeonCard className={`space-y-2 p-5 ${isLive ? 'border-[#ff2d78]/40' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              {isLive ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#ff2d78]" /> دورة خدامة —{' '}
                  {shown.stage === 'search' ? 'كنقلب…' : shown.stage === 'download' ? 'كنحمل…' : shown.stage === 'pipeline' ? 'كنعالج…' : shown.stage === 'done' ? 'كملت ✅' : 'كننشر…'}
                </>
              ) : (
                <>
                  <Crosshair className="h-4 w-4 text-white/40" /> آخر دورة صيد
                </>
              )}
            </div>
            {statusBadge(shown.status)}
          </div>
          <div className="text-xs text-white/60">{shown.message || `على: ${shown.title}`}</div>
          {shown.title && shown.status !== 'failed' && (
            <div className="text-[11px] text-white/45">
              🎬 {shown.title.slice(0, 80)} {shown.channel && `· ${shown.channel}`}
            </div>
          )}
          {shown.status === 'completed' && (
            <div className="text-[11px] text-emerald-400">
              ✅ {shown.approved} Shorts مصادقين · {shown.published} تنشرو ف يوتوب
            </div>
          )}
          {shownAv && shownAv.jobProgress > 0 && isLive && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#b967ff] to-[#ff2d78] transition-all"
                style={{ width: `${Math.min(100, shownAv.jobProgress)}%` }}
              />
            </div>
          )}
          {shownAv && isLive && (
            <div dir="ltr" className="text-right text-[11px] text-white/45">
              {shownAv.jobStage} · {shownAv.jobProgress}% · {shownAv.jobMessage}
            </div>
          )}
        </NeonCard>
      )}

      <NeonCard className="space-y-4 p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Settings2 className="h-4 w-4 text-[#b967ff]" /> إعدادات الصيد
        </div>
        {hset && (
          <>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="space-y-1.5">
                <span className="text-[11px] font-bold text-white/50">الكلمات المفتاحية (بالفاصلة)</span>
                <input
                  value={hset.hunterKeywords}
                  onChange={(e) => setHset({ ...hset, hunterKeywords: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#ff2d78]/60"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] font-bold text-white/50">قنوات Kick (fallback)</span>
                <input
                  dir="ltr"
                  value={hset.hunterKickChannels}
                  onChange={(e) => setHset({ ...hset, hunterKickChannels: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#ff2d78]/60"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] font-bold text-white/50">أقل عدد مشاهدات</span>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  value={hset.hunterMinViews}
                  onChange={(e) => setHset({ ...hset, hunterMinViews: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#ff2d78]/60"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] font-bold text-white/50">دورة كل (دقايق)</span>
                <input
                  type="number"
                  min={15}
                  step={5}
                  value={hset.hunterIntervalMin}
                  onChange={(e) => setHset({ ...hset, hunterIntervalMin: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#ff2d78]/60"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] font-bold text-white/50">أول شحال من دقيقة كيحمل</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={hset.hunterDownloadMinutes}
                  onChange={(e) => setHset({ ...hset, hunterDownloadMinutes: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#ff2d78]/60"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] font-bold text-white/50">شحال من Short فكل دورة</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={hset.hunterMaxShorts}
                  onChange={(e) => setHset({ ...hset, hunterMaxShorts: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#ff2d78]/60"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] font-bold text-white/50">استهداف الجمهور</span>
                <select
                  value={hset.hunterAudience}
                  onChange={(e) => setHset({ ...hset, hunterAudience: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#ff2d78]/60"
                >
                  <option value="arabic">🇲🇦 عربي / دارجة</option>
                  <option value="international">🌍 عالمي / English</option>
                  <option value="mixed">🔀 مخلوط (عربي + عالمي)</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  const nv = { hunterAutoPublish: !hset.hunterAutoPublish };
                  setHset({ ...hset, ...nv });
                  void saveH(nv, true);
                }}
                className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
                  hset.hunterAutoPublish ? 'bg-emerald-500/25 text-emerald-400' : 'bg-white/5 text-white/55 hover:bg-white/10'
                }`}
              >
                <Youtube className="h-3.5 w-3.5" /> النشر الفوري: {hset.hunterAutoPublish ? 'شاعل' : 'واقف (جدولة)'}
              </button>
              <button
                type="button"
                onClick={() => void saveH(hset)}
                disabled={saving}
                className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-5 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} حفظ الإعدادات
              </button>
            </div>
          </>
        )}
      </NeonCard>

      {cands.length > 0 && (
        <NeonCard className="p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
            <BrainCircuit className="h-4 w-4 text-[#ff2d78]" /> شنو كاين فالسوق دابا ({cands.length} مرشح جديد)
          </div>
          <div className="space-y-2">
            {cands.slice(0, 8).map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-black/30 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <a href={c.url} target="_blank" rel="noreferrer" className="truncate text-xs font-bold text-white hover:text-[#3ef2d0]">
                    {c.title || c.id}
                  </a>
                  <div className="text-[11px] text-white/40">{c.channel}</div>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-white/60">
                  {c.source === 'kick' ? (
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-400">⚡ Kick</span>
                  ) : (
                    <span className="rounded bg-[#ff2d78]/15 px-2 py-0.5 font-bold text-[#ff2d78]">
                      {(c.views / 1000).toFixed(0)}K مشاهدة
                    </span>
                  )}
                  <span className="text-white/40">{Math.round(c.durationSec / 60)} دقيقة</span>
                </div>
              </div>
            ))}
          </div>
        </NeonCard>
      )}

      <NeonCard className="p-5">
        <div className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
          <Activity className="h-4 w-4 text-[#b967ff]" /> سجل الصيد ({runs.length})
        </div>
        {runs.length === 0 ? (
          <div className="py-4 text-center text-sm text-white/40">مازال ماكاينش دورات — شغل أول دورة دابا 🎯</div>
        ) : (
          <div className="space-y-2">
            {runs.slice(0, 30).map((r) => {
              const logLines: { ts: string; msg: string }[] = (() => {
                try {
                  return JSON.parse(r.log || '[]');
                } catch {
                  return [];
                }
              })();
              return (
                <div key={r.id} className="rounded-xl border border-white/5 bg-black/30 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <a href={r.sourceUrl || '#'} target="_blank" rel="noreferrer" className="truncate text-xs font-bold text-white hover:text-[#3ef2d0]">
                        {r.title || 'دورة بلا نتيجة'}
                      </a>
                      <div className="text-[11px] text-white/40">
                        {r.channel} · {(r.views / 1000).toFixed(0)}K مشاهدة · {new Date(r.createdAt).toLocaleString('fr-MA')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {statusBadge(r.status)}
                      {r.approved > 0 && (
                        <span className="rounded bg-[#b967ff]/15 px-2 py-0.5 text-[10px] font-bold text-[#b967ff]">{r.approved} Shorts</span>
                      )}
                      {r.published > 0 && (
                        <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">{r.published} منشورين</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setOpenLog(openLog === r.id ? null : r.id)}
                        className="rounded-lg bg-white/5 px-2.5 py-1 text-[10px] font-bold text-white/60 hover:text-white"
                      >
                        التفاصيل
                      </button>
                    </div>
                  </div>
                  {openLog === r.id && (
                    <div className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg bg-black/50 p-2 font-mono text-[10px] leading-relaxed" dir="auto">
                      {logLines.map((l, i) => (
                        <div key={`${l.ts}-${i}`} className="text-white/60">
                          <span className="text-white/25">[{new Date(l.ts).toLocaleTimeString('fr-MA')}]</span> {l.msg}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </NeonCard>

      <p className="text-xs text-white/35">
        القنّاص كيستعمل <span dir="ltr">yt-dlp</span> المحلي للبحث + نفس نظام الاستيراد والمعالجة ديال الستوديو. راجع تراخيص المصادر قبل النشر الفوري.
      </p>
    </div>
  );
}
