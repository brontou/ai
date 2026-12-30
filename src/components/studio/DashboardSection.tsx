'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  BadgeCheck,
  BrainCircuit,
  Clapperboard,
  Crosshair,
  FileVideo,
  Globe,
  LayoutDashboard,
  Loader2,
  Play,
  Settings2,
  Scissors,
  Terminal as TerminalIcon,
  Trash2,
  Upload,
  Wand2,
  Youtube,
  Zap,
} from 'lucide-react';
import type { ClipT, JobT, SectionId, SettingsT, StatsT, TermLine, VideoT } from '@/types/studio';
import { fmt, formatMinutes, hasPayloadChanged, parseStages, safeJson, termColor } from '@/lib/studio-client';
import { NEON, NeonCard, SectionTitle, StatusBadge } from './ui';

export interface DashboardSectionProps {
  stats: StatsT | null;
  videos: VideoT[];
  clips: ClipT[];
  pendingClipsCount: number;
  latestJobs: Map<string, JobT | undefined>;
  settings: SettingsT | null;
  uploading: boolean;
  uploadPct: number;
  creatingTest: boolean;
  processingId: string | null;
  pubId: string | null;
  fileRef: React.RefObject<HTMLInputElement | null>;
  setSection: (s: SectionId) => void;
  setPreviewClip: (c: ClipT) => void;
  setTermOpen: (open: boolean) => void;
  handleUpload: (file: File) => Promise<void>;
  makeTestVideo: () => Promise<void>;
  processVideo: (id: string) => Promise<void>;
  deleteVideo: (id: string) => Promise<void>;
  setClipStatus: (id: string, status: 'approved' | 'rejected' | 'pending') => Promise<void>;
  publishClip: (c: ClipT) => Promise<void>;
  saveSettings: (patch: Partial<SettingsT>) => Promise<void>;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function DashboardSection({
  stats,
  videos,
  clips,
  pendingClipsCount,
  latestJobs,
  settings,
  uploading,
  uploadPct,
  creatingTest,
  processingId,
  pubId,
  fileRef,
  setSection,
  setPreviewClip,
  setTermOpen,
  handleUpload,
  makeTestVideo,
  processVideo,
  deleteVideo,
  setClipStatus,
  publishClip,
  saveSettings,
  notify,
}: DashboardSectionProps) {
  const [hunterInfo, setHunterInfo] = useState<{ enabled: boolean; intervalMin: number; active: boolean } | null>(null);
  const [termLines, setTermLines] = useState<TermLine[]>([]);
  const [dashHunting, setDashHunting] = useState(false);
  const hunterSig = useRef<string | null>(null);
  const termSig = useRef<string | null>(null);

  useEffect(() => {
    let dead = false;
    const loadQuick = async () => {
      if (dead || (typeof document !== 'undefined' && document.hidden)) return;
      try {
        const [hr, tr] = await Promise.all([fetch('/api/hunter'), fetch('/api/terminal')]);
        if (hr.status === 401 || tr.status === 401) return;
        if (hr.ok && !dead) {
          const d = (await hr.json().catch(() => ({}))) as {
            settings?: { hunterEnabled?: boolean; hunterIntervalMin?: number };
            runs?: { status: string }[];
          };
          const next = {
            enabled: !!d.settings?.hunterEnabled,
            intervalMin: Number(d.settings?.hunterIntervalMin ?? 0),
            active: Boolean(d.runs?.some((r) => r.status === 'running' || r.status === 'processing')),
          };
          const check = hasPayloadChanged(hunterSig.current, next);
          if (check.changed) {
            hunterSig.current = check.sig;
            setHunterInfo(next);
          }
        }
        if (tr.ok && !dead) {
          const d = (await tr.json().catch(() => ({}))) as { lines?: TermLine[] };
          const sliced = (d.lines ?? []).slice(-7);
          const check = hasPayloadChanged(termSig.current, sliced);
          if (check.changed) {
            termSig.current = check.sig;
            setTermLines(sliced);
          }
        }
      } catch {
        /* ignore transient poll error */
      }
    };
    void loadQuick();
    const timer = setInterval(() => void loadQuick(), 20_000);
    const onVis = () => { if (!document.hidden) void loadQuick(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      dead = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const dashHuntNow = async () => {
    setDashHunting(true);
    try {
      const r = await fetch('/api/hunter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'hunt-now' }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل دورة الصيد'));
      notify('🎯 دورة الصيد بدات — تبّعها فالقنّاص');
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setDashHunting(false);
    }
  };

  const cards = [
    { label: 'فيديوهات مضافة', value: String(stats?.videoCount ?? 0), icon: FileVideo, color: NEON.purple },
    { label: 'Shorts مولدين', value: String(stats?.clipCount ?? 0), icon: Scissors, color: NEON.pink },
    { label: 'فانتظار الموافقة', value: String(stats?.pending ?? 0), icon: Activity, color: NEON.orange },
    { label: 'مصادق عليهم', value: String(stats?.approved ?? 0), icon: BadgeCheck, color: '#34d399' },
    { label: 'معدل تقييم اللحظات', value: String(stats?.avgScore ?? 0), icon: Zap, color: NEON.orange },
    { label: 'المادة الأصلية', value: formatMinutes(stats?.totalMinutes ?? 0), icon: Play, color: NEON.purple },
  ];

  const procVideo = videos.find((v) => v.status === 'processing');
  const procJob = procVideo ? (latestJobs.get(procVideo.id) ?? procVideo.jobs?.[0]) : undefined;
  const procStages = parseStages(procJob?.stagesLog).slice(-4);
  const dashClips = clips.slice(0, 4);

  return (
    <div className="space-y-6">
      <SectionTitle icon={LayoutDashboard} title="لوحة القيادة" subtitle="نظرة عامة على مصنع Shorts ديالك" />

      {/* ── stat cards row ── */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-6">
        {cards.map((c) => (
          <NeonCard key={c.label} className="p-4 hover:border-[#ff2d78]/35">
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl" style={{ backgroundColor: `${c.color}1f` }}>
              <c.icon className="h-4.5 w-4.5" style={{ color: c.color }} />
            </div>
            <div
              dir="ltr"
              className="bg-gradient-to-r from-[#ff5fa2] to-[#ff8c42] bg-clip-text text-right text-2xl font-extrabold text-transparent tabular-nums"
            >
              {c.value}
            </div>
            <div className="mt-1 text-[11px] font-medium text-white/45">{c.label}</div>
          </NeonCard>
        ))}
      </div>

      {/* ── blocks grid ── */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* IMPORT BLOCK */}
        <NeonCard className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ff2d78]/15">
                <Upload className="h-4 w-4 text-[#ff5fa2]" />
              </div>
              <h3 className="text-sm font-bold text-white/90">جيب فيديوهات</h3>
            </div>
            <button
              type="button"
              onClick={() => setSection('import')}
              className="text-xs font-bold text-[#ff5fa2] transition hover:text-white"
            >
              الاستوديو الكامل ←
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label
              className="flex h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/15 bg-black/25 transition hover:border-[#ff2d78] hover:bg-[#ff2d78]/5"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) void handleUpload(f);
              }}
            >
              {uploading ? <Loader2 className="h-7 w-7 animate-spin text-[#ff5fa2]" /> : <Upload className="h-7 w-7 text-white/40" />}
              <span className="text-xs text-white/55">{uploading ? `كنرفع… ${uploadPct}%` : 'حطّ فيديو هنا ولا كليكي'}</span>
              <input
                ref={fileRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUpload(f);
                }}
              />
            </label>
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-black/25 p-4">
              <p className="text-xs leading-relaxed text-white/55">
                ماكاينش مادة؟ ولّد فيديو تجريبي، ولا جيب رابط من YouTube / Kick من قسم استيراد الروابط.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void makeTestVideo()}
                  disabled={creatingTest}
                  className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-3.5 py-2 text-xs font-bold text-white shadow-[0_0_20px_rgba(255,45,120,0.3)] transition hover:opacity-90 disabled:opacity-50"
                >
                  {creatingTest ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />} فيديو تجريبي
                </button>
                <button
                  type="button"
                  onClick={() => setSection('youtube')}
                  className="flex items-center gap-1.5 rounded-xl border border-white/15 px-3.5 py-2 text-xs font-bold text-white/70 transition hover:bg-white/10"
                >
                  <Youtube className="h-3.5 w-3.5" /> استيراد رابط
                </button>
              </div>
            </div>
          </div>
        </NeonCard>

        {/* PIPELINE PROGRESS BLOCK */}
        <NeonCard className="p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ff8c42]/15">
              <BrainCircuit className="h-4 w-4 text-[#ff8c42]" />
            </div>
            <h3 className="text-sm font-bold text-white/90">تقدم المعالجة</h3>
          </div>
          {procVideo && procJob ? (
            <div className="space-y-3">
              <div dir="ltr" className="truncate text-right text-xs font-bold text-white">
                {procVideo.filename}
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-[#b967ff] via-[#ff2d78] to-[#ff8c42]"
                  initial={false}
                  animate={{ width: `${procJob.progress ?? 0}%` }}
                  transition={{ duration: 0.45 }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span dir="ltr" className="min-w-0 flex-1 truncate text-left text-white/55">
                  {procJob.message ?? '…'}
                </span>
                <span dir="ltr" className="shrink-0 font-bold text-white tabular-nums">
                  {procJob.progress ?? 0}%
                </span>
              </div>
              <div dir="ltr" className="space-y-1 rounded-xl bg-black/35 p-2.5 font-mono text-[10px] leading-relaxed">
                {procStages.map((s, i) => (
                  <div key={`${s.stage}-${i}`} className="flex gap-1.5 truncate text-white/60">
                    <span className="shrink-0 text-[#ff8c42]">[{s.stage}]</span>
                    <span className="truncate">{s.message}</span>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setSection('analysis')}
                className="text-xs font-bold text-[#ff5fa2] transition hover:text-white"
              >
                تحليل AI ←
              </button>
            </div>
          ) : (
            <div className="space-y-3 text-xs text-white/50">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> المعالجة واقفة — جيب فيديو باش تبدا
              </div>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-bold" dir="ltr">
                {['Import', 'Chunk', 'Scenes', 'Gemini', 'Cut 9:16'].map((s) => (
                  <span key={s} className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-white/65">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}
        </NeonCard>

        {/* SHORTS STUDIO BLOCK */}
        <NeonCard className="p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ff2d78]/15">
                <Clapperboard className="h-4 w-4 text-[#ff5fa2]" />
              </div>
              <h3 className="text-sm font-bold text-white/90">ستوديو Shorts</h3>
              {pendingClipsCount > 0 && (
                <span className="rounded-full bg-[#ff8c42] px-2 py-0.5 text-[10px] font-bold text-white">
                  {pendingClipsCount} فانتظار
                </span>
              )}
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setSection('schedule')}
                className="text-xs font-bold text-white/55 transition hover:text-white"
              >
                الجدولة ←
              </button>
              <button
                type="button"
                onClick={() => setSection('studio')}
                className="text-xs font-bold text-[#ff5fa2] transition hover:text-white"
              >
                الاستوديو الكامل ←
              </button>
            </div>
          </div>
          {dashClips.length === 0 ? (
            <p className="rounded-xl border border-white/5 bg-black/25 px-4 py-6 text-center text-sm text-white/40">
              مازال ماكاينش Shorts — عالج فيديو أولا.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {dashClips.map((c) => (
                <div key={c.id} className="group overflow-hidden rounded-xl border border-white/10 bg-black/30">
                  <button
                    type="button"
                    onClick={() => setPreviewClip(c)}
                    className="relative block aspect-[9/13] w-full bg-black"
                  >
                    <img
                      src={`/api/files/${c.thumbPath.replace(/^.*storage\//, '').replace(/^\/+/, '')}`}
                      alt={c.title || 'Short thumbnail'}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-gradient-to-r from-[#ff2d78] to-[#ff8c42] px-2 py-0.5 text-[10px] font-black text-white shadow-[0_0_10px_rgba(255,45,120,0.45)] tabular-nums">
                      {Math.round(c.score)}
                    </span>
                    <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
                      <Play className="h-6 w-6 text-white" />
                    </span>
                  </button>
                  <div className="space-y-1.5 p-2.5">
                    <div className="truncate text-[11px] font-bold text-white">{c.title || 'بلا عنوان'}</div>
                    <div className="flex gap-1.5">
                      {c.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void setClipStatus(c.id, 'approved')}
                          className="flex-1 rounded-md bg-emerald-500/20 px-1.5 py-1.5 text-[10px] font-bold text-emerald-400 hover:bg-emerald-500/30"
                        >
                          وافق
                        </button>
                      )}
                      {c.status === 'approved' && !c.youtubeId && (
                        <button
                          type="button"
                          onClick={() => void publishClip(c)}
                          disabled={pubId === c.id}
                          className="flex flex-1 items-center justify-center gap-1 rounded-md bg-gradient-to-r from-[#ff8c42] to-[#ff2d78] px-1.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-40"
                        >
                          {pubId === c.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Youtube className="h-3 w-3" />} انشر
                        </button>
                      )}
                      {c.youtubeId && (
                        <a
                          href={`https://youtube.com/shorts/${c.youtubeId}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex-1 rounded-md bg-emerald-500/15 px-1.5 py-1.5 text-center text-[10px] font-bold text-emerald-400"
                        >
                          منشور ✓
                        </a>
                      )}
                      {c.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void setClipStatus(c.id, 'rejected')}
                          className="rounded-md bg-white/5 px-2 py-1.5 text-[10px] font-bold text-white/50 hover:bg-white/10"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </NeonCard>

        {/* HUNTER BLOCK */}
        <NeonCard className="p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#b967ff]/15">
              <Crosshair className="h-4 w-4 text-[#b967ff]" />
            </div>
            <h3 className="text-sm font-bold text-white/90">القنّاص الذكي</h3>
          </div>
          <div className="mb-3 flex items-center gap-2 text-xs">
            {hunterInfo ? (
              <>
                <span
                  className={`h-2 w-2 rounded-full ${
                    hunterInfo.active ? 'animate-pulse bg-[#ff8c42]' : hunterInfo.enabled ? 'bg-emerald-400' : 'bg-white/30'
                  }`}
                />
                <span className="text-white/65">
                  {hunterInfo.active
                    ? 'دورة صيد خدامة دابا'
                    : hunterInfo.enabled
                      ? `شاعل · كل ${hunterInfo.intervalMin} دقيقة`
                      : 'الصيد واقف'}
                </span>
              </>
            ) : (
              <span className="text-white/35">جارٍ التحميل…</span>
            )}
          </div>
          <p className="mb-4 text-xs leading-relaxed text-white/50">
            يقلب على أحسن بثوث GTA 6، يحملهم، يقادهم Shorts وينشرهم بوحدو.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void dashHuntNow()}
              disabled={dashHunting || hunterInfo?.active}
              className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#ff8c42] to-[#ff2d78] px-3.5 py-2 text-xs font-bold text-white shadow-[0_0_20px_rgba(255,45,120,0.3)] disabled:opacity-40"
            >
              {dashHunting || hunterInfo?.active ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />} صيد دابا
            </button>
            <button
              type="button"
              onClick={() => setSection('hunter')}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 px-3.5 py-2 text-xs font-bold text-white/70 transition hover:bg-white/10"
            >
              <Crosshair className="h-3.5 w-3.5" /> لوحة القنّاص
            </button>
          </div>
        </NeonCard>

        {/* BROWS CARD */}
        {settings?.browsDashboard !== false && (
          <NeonCard className="p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#42c8ff]/15">
                  <Globe className="h-4 w-4 text-[#42c8ff]" />
                </div>
                <h3 className="text-sm font-bold text-white/90">Brows — البحث الذكي</h3>
              </div>
              <button
                type="button"
                onClick={() => setSection('brows')}
                className="text-xs font-bold text-[#42c8ff] transition hover:text-white"
              >
                المدير ←
              </button>
            </div>
            <p className="mb-4 text-xs leading-relaxed text-white/50">
              كيجلب قنوات وVODs من Kick ونتائج YouTube باستعمال Kick API و<span dir="ltr">yt-dlp</span> وChromium كبديل.
            </p>
            <button
              type="button"
              onClick={() => setSection('brows')}
              className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#42c8ff] to-[#b967ff] px-3.5 py-2 text-xs font-bold text-white shadow-[0_0_20px_rgba(66,200,255,0.25)] transition hover:opacity-90"
            >
              <Globe className="h-3.5 w-3.5" /> افتح متصفح البحث
            </button>
          </NeonCard>
        )}

        {/* VIDEOS BLOCK */}
        <NeonCard className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ff2d78]/15">
                <FileVideo className="h-4 w-4 text-[#ff5fa2]" />
              </div>
              <h3 className="text-sm font-bold text-white/90">آخر الفيديوهات</h3>
            </div>
            <button
              type="button"
              onClick={() => setSection('import')}
              className="text-xs font-bold text-[#ff5fa2] transition hover:text-white"
            >
              + زيد
            </button>
          </div>
          {videos.length === 0 ? (
            <p className="text-sm text-white/40">مازال ماكاينش فيديوهات فالمكتبة.</p>
          ) : (
            <div className="space-y-2">
              {videos.slice(0, 4).map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-black/30 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div dir="ltr" className="truncate text-right text-xs font-semibold text-white">
                      {v.filename}
                    </div>
                    <div dir="ltr" className="text-right text-[10px] text-white/40 tabular-nums">
                      {fmt(v.durationSec)} · {v.sizeMb} MB
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <StatusBadge status={v.status} />
                    <button
                      type="button"
                      onClick={() => void processVideo(v.id)}
                      disabled={processingId !== null || v.status === 'processing'}
                      className="rounded-md bg-gradient-to-r from-[#ff8c42] to-[#ff2d78] p-1.5 text-white disabled:opacity-40"
                      title="عالج"
                    >
                      {v.status === 'processing' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Zap className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteVideo(v.id)}
                      className="rounded-md border border-white/10 p-1.5 text-white/50 hover:text-red-400"
                      title="حيد"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </NeonCard>

        {/* SETTINGS BLOCK */}
        <NeonCard className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#b967ff]/15">
                <Settings2 className="h-4 w-4 text-[#b967ff]" />
              </div>
              <h3 className="text-sm font-bold text-white/90">إعدادات سريعة</h3>
            </div>
            <button
              type="button"
              onClick={() => setSection('settings')}
              className="text-xs font-bold text-[#ff5fa2] transition hover:text-white"
            >
              الكل ←
            </button>
          </div>
          {settings ? (
            <div className="space-y-2">
              {([
                { key: 'aiEnabled', label: 'طبقة AI (Gemini)', on: settings.aiEnabled },
                { key: 'ytAutoPublish', label: 'النشر التلقائي', on: settings.ytAutoPublish },
                { key: 'subtitlesEnabled', label: 'الترجمة النصية', on: settings.subtitlesEnabled },
              ] as const).map((t) => (
                <div
                  key={t.key}
                  className="flex items-center justify-between rounded-xl border border-white/5 bg-black/30 px-3 py-2"
                >
                  <span className="text-xs text-white/70">{t.label}</span>
                  <button
                    type="button"
                    onClick={() => void saveSettings({ [t.key]: !t.on } as Partial<SettingsT>)}
                    className={`rounded-full px-3 py-1 text-[10px] font-bold transition ${
                      t.on ? 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30' : 'bg-white/10 text-white/45 hover:bg-white/15'
                    }`}
                  >
                    {t.on ? 'خدّام' : 'واقف'}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <Loader2 className="h-5 w-5 animate-spin text-white/30" />
          )}
        </NeonCard>

        {/* TERMINAL FEED BLOCK */}
        <NeonCard className="overflow-hidden p-0 lg:col-span-2">
          <div className="flex items-center justify-between bg-gradient-to-l from-[#b967ff]/15 via-[#ff2d78]/10 to-transparent px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ff2d78]/15">
                <TerminalIcon className="h-4 w-4 text-[#ff5fa2]" />
              </div>
              <h3 className="text-sm font-bold text-white/90">الترمينال المباشر</h3>
            </div>
            <button
              type="button"
              onClick={() => setTermOpen(true)}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[10px] font-bold text-white/70 transition hover:bg-white/10"
            >
              افتح الكامل
            </button>
          </div>
          <div dir="ltr" className="max-h-44 space-y-1 overflow-y-auto bg-black/40 px-4 py-3 font-mono text-[10px] leading-relaxed">
            {termLines.length === 0 && <div className="text-white/35">$ ولا شي حاجة فالترمينال…</div>}
            {termLines.map((l, i) => (
              <div key={`${l.ts}-${i}`} className="flex gap-1.5 truncate">
                {l.ts && <span className="shrink-0 text-white/25">[{l.ts}]</span>}
                <span className="shrink-0 text-[#b967ff]">[{l.stage}]</span>
                <span className={`truncate ${termColor(l)}`}>{l.msg}</span>
              </div>
            ))}
          </div>
        </NeonCard>
      </div>
    </div>
  );
}
