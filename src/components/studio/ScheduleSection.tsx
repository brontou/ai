'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Clock, Globe, Loader2, Send, ShieldCheck, Zap } from 'lucide-react';
import type { ClipT } from '@/types/studio';
import { fmt } from '@/lib/studio-client';
import { NeonCard, SectionTitle } from './ui';

interface SlotMeta {
  hourUtc: number;
  labelUtc: string;
  labelMorocco: string;
  region: string;
  shortTag: string;
  audience: string;
}

interface QueueItem {
  id: string;
  title: string;
  video: string;
  sourceUrl?: string | null;
  isYassplaystv?: boolean;
  startSec: number;
  endSec?: number;
  durationSec?: number;
  score?: number;
  status: string;
  scheduledAt: string;
  slotTag?: string | null;
  slotRegion?: string | null;
  due: boolean;
  thumbPath: string;
}

const DEFAULT_SLOTS: SlotMeta[] = [
  { hourUtc: 13, labelUtc: '13:00 UTC', labelMorocco: '14:00 MA', region: 'MENA / EU', shortTag: 'MENA/EU', audience: 'المغرب، الخليج، وأوروبا (العصر)' },
  { hourUtc: 17, labelUtc: '17:00 UTC', labelMorocco: '18:00 MA', region: 'Prime MENA / EU', shortTag: 'Prime', audience: 'ذروة المساء — المغرب، MENA وأوروبا' },
  { hourUtc: 21, labelUtc: '21:00 UTC', labelMorocco: '22:00 MA', region: 'US / Late MENA', shortTag: 'US/MENA', audience: 'أمريكا + السهرة المتأخرة MENA' },
];

function formatUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ScheduleSection({
  approvedClips,
  loadVideos,
  loadClips,
  notify,
}: {
  approvedClips: ClipT[];
  loadVideos: () => Promise<void>;
  loadClips: () => Promise<void>;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}) {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [slots, setSlots] = useState<SlotMeta[]>(DEFAULT_SLOTS);
  const [sourcePolicy, setSourcePolicy] = useState<string>('yassplaystv');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [ticking, setTicking] = useState(false);
  const [autoScheduling, setAutoScheduling] = useState(false);
  const [autoOn, setAutoOn] = useState(false);
  const [logs, setLogs] = useState<{ msg: string; ok: boolean }[]>([]);
  const [loaded, setLoaded] = useState(false);

  const log = useCallback((msg: string, ok = true) => setLogs((l) => [...l.slice(-40), { msg, ok }]), []);

  const loadQueue = useCallback(async () => {
    try {
      const r = await fetch('/api/scheduler');
      if (!r.ok) return;
      const d = (await r.json()) as { queue: QueueItem[]; slots?: SlotMeta[]; sourcePolicy?: string };
      setQueue(d.queue ?? []);
      if (d.slots && d.slots.length > 0) setSlots(d.slots);
      if (d.sourcePolicy) setSourcePolicy(d.sourcePolicy);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    let dead = false;
    const init = setTimeout(() => {
      void loadQueue().then(() => {
        if (!dead) setLoaded(true);
      });
    }, 0);
    return () => {
      dead = true;
      clearTimeout(init);
    };
  }, [loadQueue]);

  useEffect(() => {
    if (!autoOn) return;
    const tick = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const r = await fetch('/api/scheduler', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'tick' }),
        });
        const d = (await r.json()) as {
          processed?: number;
          results?: { title: string; ok: boolean; url?: string; error?: string }[];
          error?: string;
        };
        if (!r.ok) {
          log(d.error || 'فشل tick', false);
          return;
        }
        if (d.results && d.results.length > 0) {
          for (const res of d.results) {
            log(res.ok ? `تنشر أوتوماتيك ✅ ${res.url ?? ''}` : `فشل «${res.title}»: ${res.error ?? ''}`, res.ok);
          }
          void loadVideos();
          void loadClips();
        }
        await loadQueue();
      } catch {
        /* ignore */
      }
    };
    void tick();
    const t = setInterval(() => void tick(), 30_000);
    return () => clearInterval(t);
  }, [autoOn, loadQueue, loadVideos, loadClips, log]);

  const runAutoSchedule = async () => {
    setAutoScheduling(true);
    try {
      const r = await fetch('/api/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'auto-main', count: 12 }),
      });
      const d = (await r.json()) as {
        ok?: boolean;
        plan?: {
          scheduled?: { id: string; title: string; scheduledAt: string; region?: string }[];
          skipped?: string;
        };
        error?: string;
      };
      if (!r.ok) throw new Error(d.error || 'فشل الملء التلقائي');
      const items = d.plan?.scheduled ?? [];
      if (items.length > 0) {
        notify(`تجدولو ${items.length} شورتات من ${sourcePolicy} ✅ (3 فاليوم)`);
        for (const it of items) {
          log(`تجدول «${it.title}» → ${formatUtc(it.scheduledAt)} (${it.region ?? 'Global'})`, true);
        }
      } else {
        const msg = d.plan?.skipped || `ماكاينش كليبات ${sourcePolicy} واجدين بلا جدولة`;
        notify(msg, 'err');
        log(msg, false);
      }
      await loadQueue();
      void loadClips();
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setAutoScheduling(false);
    }
  };

  const schedule = async (clipId: string, title: string, isoValue: string) => {
    if (!isoValue) {
      notify('اختار الوقت الأول', 'err');
      return;
    }
    setBusyId(clipId);
    try {
      const r = await fetch('/api/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'schedule', clipId, at: new Date(isoValue).toISOString() }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(d.error || 'فشل الجدولة');
      notify(`تجدول «${title}» ✅`);
      setEditingId(null);
      await loadQueue();
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setBusyId(null);
    }
  };

  const publishEarly = async (q: QueueItem) => {
    setBusyId(q.id);
    try {
      const r = await fetch('/api/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish-now', clipId: q.id }),
      });
      const d = (await r.json()) as { result?: { url?: string; error?: string }; error?: string };
      if (!r.ok) throw new Error(d.error || d.result?.error || 'فشل النشر');
      notify(`تنشر دابا ✅ ${d.result?.url ?? ''}`);
      log(`تنشر مبكراً «${q.title}» ✅ ${d.result?.url ?? ''}`, true);
      await loadQueue();
      void loadClips();
      void loadVideos();
    } catch (e) {
      notify((e as Error).message, 'err');
      log(`فشل نشر «${q.title}»: ${(e as Error).message}`, false);
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (id: string) => {
    setBusyId(id);
    try {
      await fetch('/api/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', clipId: id }),
      });
      await loadQueue();
      notify('تلغات الجدولة');
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setBusyId(null);
    }
  };

  const runNow = async () => {
    setTicking(true);
    try {
      const r = await fetch('/api/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'tick' }),
      });
      const d = (await r.json()) as {
        processed?: number;
        results?: { title: string; ok: boolean; url?: string; error?: string }[];
        error?: string;
      };
      if (!r.ok) throw new Error(d.error || 'فشل tick');
      if ((d.processed ?? 0) === 0) log('ماكاين والو مستحق دابا');
      for (const res of d.results ?? []) {
        log(res.ok ? `تنشر ✅ ${res.url ?? ''}` : `فشل «${res.title}»: ${res.error ?? ''}`, res.ok);
      }
      if ((d.processed ?? 0) > 0) {
        void loadVideos();
        void loadClips();
      }
      await loadQueue();
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setTicking(false);
    }
  };

  const schedulable = approvedClips.filter((c) => !c.youtubeId && !queue.some((q) => q.id === c.id));

  return (
    <div className="space-y-6">
      <SectionTitle
        icon={Clock}
        title="جدولة النشر (3 شورتات يوميا)"
        subtitle={`أوقات الذروة العالمية (MENA / EU / US) — حصريا من ${sourcePolicy}`}
      />

      {/* 3 Daily Global Slot Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3" data-testid="global-slot-cards">
        {slots.map((s) => (
          <NeonCard key={s.hourUtc} className="p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#ff5fa2]">
                <Globe className="h-3.5 w-3.5" />
                <span>{s.region}</span>
              </div>
              <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[11px] font-bold text-white" dir="ltr">
                {s.labelMorocco}
              </span>
            </div>
            <div className="mt-2 font-mono text-lg font-extrabold text-white" dir="ltr">
              {s.labelUtc}
            </div>
            <div className="mt-1 text-xs text-white/50">{s.audience}</div>
          </NeonCard>
        ))}
      </div>

      {/* Engine Controls */}
      <NeonCard className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-white">
            <span>محرك الجدولة</span>
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300" dir="ltr">
              <ShieldCheck className="h-3 w-3" /> {sourcePolicy} فقط
            </span>
          </div>
          <div className="text-xs text-white/45">
            3 شورتات فاليوم بفاصل 4 ساعات · نشر تسلسلي آمن مع توقف تلقائي عند حد يوتوب اليومي
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runAutoSchedule()}
            disabled={autoScheduling}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-40"
          >
            {autoScheduling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarPlus className="h-3.5 w-3.5" />}
            ملء الجدولة التلقائية (3/اليوم)
          </button>
          <button
            type="button"
            onClick={() => void runNow()}
            disabled={ticking}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 px-4 py-2 text-xs font-bold text-white/70 hover:bg-white/10 disabled:opacity-40"
          >
            {ticking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />} شغل دابا
          </button>
          <button
            type="button"
            onClick={() => setAutoOn((v) => !v)}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
              autoOn ? 'bg-emerald-500/25 text-emerald-400' : 'bg-white/5 text-white/55 hover:bg-white/10'
            }`}
          >
            <Clock className="h-3.5 w-3.5" /> {autoOn ? 'شاعل · كل 30s' : 'واقف'}
          </button>
        </div>
      </NeonCard>

      {/* Queue List */}
      <NeonCard className="p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Clock className="h-4 w-4 text-[#ff2d78]" /> قائمة الانتظار ({queue.length})
          </div>
          <div className="text-[11px] text-white/40">مرتبة حسب وقت النشر (UTC)</div>
        </div>
        {!loaded ? (
          <div className="py-4 text-center text-sm text-white/40">
            <Loader2 className="mx-auto h-5 w-5 animate-spin" />
          </div>
        ) : queue.length === 0 ? (
          <div className="py-6 text-center text-sm text-white/45">
            مازال ماكاينش مقاطع مجدولة — استعمل «ملء الجدولة التلقائية (3/اليوم)» أو جدول مقطع من التحت.
          </div>
        ) : (
          <div className="divide-y divide-white/5" data-testid="schedule-queue">
            {queue.map((q) => {
              const duration = q.durationSec ?? (q.endSec ? Math.max(0, Math.round(q.endSec - q.startSec)) : 0);
              const isEditing = editingId === q.id;
              return (
                <div key={q.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-white">{q.title || 'بلا عنوان'}</span>
                        {q.slotTag && (
                          <span className="rounded bg-[#b967ff]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#d8b4fe]">
                            {q.slotTag}
                          </span>
                        )}
                        {q.isYassplaystv && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300" dir="ltr">
                            yassplaystv
                          </span>
                        )}
                      </div>
                      <div dir="ltr" className="text-right text-xs text-white/40">
                        {q.video} {duration > 0 ? `· ${fmt(duration)}` : `· ${fmt(q.startSec)}`}
                        {q.score ? ` · ★ ${q.score}` : ''}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-lg px-3 py-1.5 font-mono text-[11px] font-bold ${
                          q.due ? 'bg-yellow-500/20 text-yellow-300' : 'bg-white/5 text-white/70'
                        }`}
                        dir="ltr"
                      >
                        {formatUtc(q.scheduledAt)} {q.due && '· مستحق!'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void publishEarly(q)}
                        disabled={busyId === q.id}
                        className="flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                        aria-label={`Publish ${q.title} early`}
                      >
                        {busyId === q.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                        نشر دابا
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(isEditing ? null : q.id);
                          setEditValue(toDatetimeLocalValue(q.scheduledAt));
                        }}
                        className="rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-bold text-white/70 hover:bg-white/10"
                      >
                        تغيير
                      </button>
                      <button
                        type="button"
                        onClick={() => void cancel(q.id)}
                        disabled={busyId === q.id}
                        className="rounded-lg bg-red-500/15 px-2.5 py-1.5 text-xs font-bold text-red-400 hover:bg-red-500/25 disabled:opacity-40"
                      >
                        ألغِ
                      </button>
                    </div>
                  </div>
                  {isEditing && (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <input
                        type="datetime-local"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        aria-label="New schedule time"
                        className="rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white focus:border-[#b967ff] focus:outline-none"
                        style={{ colorScheme: 'dark' }}
                        dir="ltr"
                      />
                      <button
                        type="button"
                        onClick={() => void schedule(q.id, q.title, editValue)}
                        disabled={busyId === q.id || !editValue}
                        className="rounded-xl bg-[#b967ff] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
                      >
                        حفظ الوقت
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </NeonCard>

      {/* Manual Schedule List */}
      <NeonCard className="p-5">
        <div className="mb-3 text-sm font-bold text-white">جدول مقطع مصادق عليه يدوياً ({schedulable.length})</div>
        {schedulable.length === 0 ? (
          <div className="py-3 text-center text-sm text-white/40">ماكاينش مقاطع جددين — وافق Shorts فـ ستوديو أولا.</div>
        ) : (
          <div className="space-y-3">
            {schedulable.slice(0, 40).map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/5 bg-black/25 p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">{c.title || 'بلا عنوان'}</div>
                  <div dir="ltr" className="text-right text-xs text-white/40">
                    {c.video?.filename} · {fmt(c.startSec)} → {fmt(c.endSec)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="datetime-local"
                    value={drafts[c.id] ?? ''}
                    onChange={(e) => setDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                    aria-label={`Schedule time for ${c.title || c.id}`}
                    className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[#b967ff] focus:outline-none"
                    style={{ colorScheme: 'dark' }}
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => void schedule(c.id, c.title, drafts[c.id] ?? '')}
                    disabled={busyId === c.id || !drafts[c.id]}
                    className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
                  >
                    {busyId === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Clock className="h-3.5 w-3.5" />} جدول
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </NeonCard>

      {logs.length > 0 && (
        <NeonCard className="p-5">
          <div className="mb-2 text-sm font-bold text-white">سجل النشاط</div>
          <div className="space-y-1 font-mono text-[11px]" dir="rtl">
            {logs.map((l, i) => (
              <div key={i} className={l.ok ? 'text-emerald-400' : 'text-red-400'}>
                › {l.msg}
              </div>
            ))}
          </div>
        </NeonCard>
      )}
    </div>
  );
}
