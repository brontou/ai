'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity, BadgeCheck, Ban, Check, Clapperboard, Clock, Cloud, CloudUpload, Download, FileVideo,
  Globe, Heart, Loader2, Menu, MessagesSquare, Play, RefreshCw, Rocket, Settings2, Skull, Sparkles,
  Terminal as TerminalIcon, Trash2, Upload, Wand2, X, Youtube, Zap, BrainCircuit, Crosshair,
  HardDrive, CloudOff, Package, Send, Target, Scissors, LayoutDashboard,
} from 'lucide-react';
import type {
  AudienceKeyT, AudiencePackT, CandidateT, ClipT, JobT, SectionId,
  SettingsT, StatsT, StorageDataT, StorageObjT, StorageTestT, StorageVideoT,
  TgClipT, TgDataT, TgTestT, VideoT, YtVideoMetaT,
} from '@/types/studio';
import { fmt, hasPayloadChanged, parseStages, safeJson } from '@/lib/studio-client';
import {
  AutoSaveInput, NEON, NeonCard, SECTION_GROUPS, SECTIONS,
  ScoreRing, SectionTitle, StatusBadge,
} from '@/components/studio/ui';
import { AiTerminal } from '@/components/studio/AiTerminal';
import { DashboardSection } from '@/components/studio/DashboardSection';
import { HunterSection } from '@/components/studio/HunterSection';
import { ScheduleSection } from '@/components/studio/ScheduleSection';
import { BrowsSection } from '@/components/studio/BrowsSection';
import { McpSection } from '@/components/studio/McpSection';
import { SaasAdminSection } from '@/components/studio/SaasAdminSection';

export default function StudioPage() {
  const [section, setSection] = useState<SectionId>('dashboard');
  const [videos, setVideos] = useState<VideoT[]>([]);
  const [stats, setStats] = useState<StatsT | null>(null);
  const [settings, setSettings] = useState<SettingsT | null>(null);
  const [storageData, setStorageData] = useState<StorageDataT | null>(null);
  const [storageTest, setStorageTest] = useState<StorageTestT | null>(null);
  const [storageTesting, setStorageTesting] = useState(false);
  const [storageBusy, setStorageBusy] = useState<string | null>(null);
  const [tgData, setTgData] = useState<TgDataT | null>(null);
  const [tgBusy, setTgBusy] = useState<string | null>(null);
  const [tgTest, setTgTest] = useState<TgTestT | null>(null);
  const [tgTesting, setTgTesting] = useState(false);
  const [fbUp, setFbUp] = useState(false);
  const [fbPct, setFbPct] = useState(0);
  const [fbPhase, setFbPhase] = useState<'local' | 'cloud'>('local');
  const [fbResult, setFbResult] = useState<{ id: string; name: string; cloudOk: boolean; cloudMsg: string } | null>(null);
  const fbRef = useRef<HTMLInputElement>(null);
  const [detail, setDetail] = useState<(VideoT & { candidates?: CandidateT[]; clips?: ClipT[]; jobs?: JobT[] }) | null>(null);
  const [clips, setClips] = useState<ClipT[]>([]);
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'err' } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [creatingTest, setCreatingTest] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [previewClip, setPreviewClip] = useState<ClipT | null>(null);
  const [clipFilter, setClipFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('all');
  const [ytUrl, setYtUrl] = useState('');
  const [ytMeta, setYtMeta] = useState<YtVideoMetaT | null>(null);
  const [liveMinutes, setLiveMinutes] = useState(1); // 1 دقيقة = وضع التجريب السريع
  const [liveParts, setLiveParts] = useState(1);
  const [liveModal, setLiveModal] = useState(false);
  const portalReady = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [ytAnalyzing, setYtAnalyzing] = useState(false);
  const [ytImporting, setYtImporting] = useState(false);
  const [ytJob, setYtJob] = useState<{ videoId: string; jobId: string } | null>(null);
  const [ytJobStatus, setYtJobStatus] = useState<JobT | null>(null);
  const [ytError, setYtError] = useState<string | null>(null);
  const [termOpen, setTermOpen] = useState(false);
  const [connState, setConnState] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [pubId, setPubId] = useState<string | null>(null);
  const [boostingId, setBoostingId] = useState<string | null>(null);
  const [bulkBoosting, setBulkBoosting] = useState(false);
  const [audPacks, setAudPacks] = useState<AudiencePackT[]>([]);
  const [audUntargeted, setAudUntargeted] = useState(0);
  const [audBulk, setAudBulk] = useState<AudienceKeyT | null>(null);
  const [audClipId, setAudClipId] = useState<string | null>(null);
  const [ytChannelInfo, setYtChannelInfo] = useState<{ title: string } | null>(null);
  const [ytChecking, setYtChecking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const detailIdRef = useRef<string | null>(null);
  const activeVideoIdRef = useRef<string | null>(null);
  const statsSigRef = useRef<string | null>(null);
  const clipsSigRef = useRef<string | null>(null);
  const bgSigRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);
  const notify = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ msg, kind });
  }, []);

  /* ☠️ Kill Switch */
  const [killing, setKilling] = useState(false);
  const [bgBusy, setBgBusy] = useState(false);
  const killAll = async () => {
    if (!window.confirm('☠️ متأكد؟ غادي تقتل كلشي: التحميلات، المعالجة، FFmpeg، yt-dlp، ودورة الصيد اللي خدامة؟')) return;
    setKilling(true);
    try {
      const r = await fetch('/api/kill', { method: 'POST' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'فشل القتل');
      const parts = [
        `⚙️ ${d.killedProcesses?.length ?? 0} بروصيسوس`,
        `🎬 ${d.killedJobs?.length ?? 0} جوبات`,
        `📹 ${d.killedVideos?.length ?? 0} فيديوات`,
        `🏹 ${d.killedHuntRuns?.length ?? 0} دورات صيد`,
      ];
      notify(`☠️ القتّال دار الخلاص — ${parts.join(' · ')}`);
      await Promise.all([loadVideos(), loadStats(), loadClips()]);
    } catch (e) {
      notify((e as Error).message || 'فشل القتل', 'err');
    } finally {
      setKilling(false);
    }
  };
  const checkBg = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const r = await fetch('/api/kill');
      if (!r.ok) return;
      const d = await r.json();
      const next = !!d.busy;
      if (bgSigRef.current !== next) {
        bgSigRef.current = next;
        setBgBusy(next);
      }
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    const isIdleTab = section === 'settings' || section === 'schedule' || section === 'saas';
    if (isIdleTab) return;
    const init = setTimeout(() => void checkBg(), 0);
    const t = setInterval(() => void checkBg(), 8000);
    const onVis = () => { if (!document.hidden) void checkBg(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearTimeout(init);
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [checkBg, section]);

  /* data loading with signature dedup — avoids redundant re-renders on identical polls */
  const loadVideos = useCallback(async () => {
    try {
      const r = await fetch('/api/videos');
      if (!r.ok) return;
      const d = await r.json();
      const next = (d.videos ?? []) as VideoT[];
      const sigOf = (list: VideoT[]) =>
        JSON.stringify(list.map((v) => ({ id: v.id, st: v.status, j: v.jobs?.[0]?.progress ?? 0, jm: v.jobs?.[0]?.message ?? '', cc: v.clips?.length ?? 0 })));
      const nextSig = sigOf(next);
      setVideos((prev) => (sigOf(prev) === nextSig ? prev : next));
    } catch { /* retry on next tick */ }
  }, []);
  const loadStats = useCallback(async () => {
    try {
      const r = await fetch('/api/stats');
      if (!r.ok) {
        setConnState((prev) => (prev === 'offline' ? prev : 'offline'));
        return;
      }
      const d = await r.json();
      setConnState((prev) => (prev === 'online' ? prev : 'online'));
      const check = hasPayloadChanged(statsSigRef.current, d.stats);
      if (check.changed) {
        statsSigRef.current = check.sig;
        setStats(d.stats as StatsT);
      }
    } catch {
      setConnState((prev) => (prev === 'offline' ? prev : 'offline'));
    }
  }, []);
  const loadSettings = useCallback(async () => {
    try {
      const r = await fetch('/api/settings');
      if (!r.ok) return;
      setSettings((await r.json()).settings);
    } catch { /* retry on next tick */ }
  }, []);
  const loadStorage = useCallback(async () => {
    const r = await fetch('/api/storage');
    if (r.ok) setStorageData((await r.json()) as StorageDataT);
  }, []);
  /* poll storage dashboard while it is visible (upload/download progress) */
  useEffect(() => {
    if (section !== 'storage') return;
    const init = setTimeout(() => void loadStorage(), 0);
    const t = setInterval(() => { if (!document.hidden) void loadStorage(); }, 4000);
    return () => { clearTimeout(init); clearInterval(t); };
  }, [section, loadStorage]);

  /* 📦 Telegram Cloud Storage — load + poll while visible */
  const loadTg = useCallback(async () => {
    const r = await fetch('/api/tcse');
    if (r.ok) setTgData((await r.json()) as TgDataT);
  }, []);
  useEffect(() => {
    if (section !== 'telegram') return;
    const init = setTimeout(() => void loadTg(), 0);
    const t = setInterval(() => { if (!document.hidden) void loadTg(); }, 5000);
    return () => { clearTimeout(init); clearInterval(t); };
  }, [section, loadTg]);
  async function tgAction(label: string, body: Record<string, unknown>, okMsg?: string) {
    setTgBusy(label);
    try {
      const r = await fetch('/api/tcse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await safeJson(r) as Record<string, unknown>;
      if (!r.ok) throw new Error(String(d.error ?? 'فشل الإجراء'));
      if (okMsg) notify(okMsg);
      await loadTg();
      return d;
    } catch (e) {
      notify((e as Error).message || 'فشل', 'err');
      return null;
    } finally {
      setTgBusy(null);
    }
  }
  async function tgPatch(patch: Record<string, unknown>) {
    setTgBusy('patch');
    try {
      const r = await fetch('/api/tcse', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      const d = await safeJson(r) as Record<string, unknown>;
      if (!r.ok) throw new Error(String(d.error ?? 'فشل الحفظ'));
      notify('تسجل ✅');
      await loadTg();
    } catch (e) {
      notify((e as Error).message || 'فشل الحفظ', 'err');
    } finally {
      setTgBusy(null);
    }
  }
  async function tgRunTest() {
    setTgTesting(true); setTgTest(null);
    try {
      const r = await fetch('/api/tcse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'test' }) });
      setTgTest((await r.json()) as TgTestT);
      await loadTg();
    } catch (e) {
      setTgTest({ ok: false, steps: [{ name: 'request', ok: false, detail: (e as Error).message }] });
    } finally {
      setTgTesting(false);
    }
  }

  async function storageRunTest() {
    setStorageTesting(true); setStorageTest(null);
    try {
      const r = await fetch('/api/storage/test', { method: 'POST' });
      setStorageTest((await r.json()) as StorageTestT);
    } catch (e) {
      setStorageTest({ ok: false, configured: true, provider: null, steps: [{ name: 'request', ok: false, detail: (e as Error).message }] });
    } finally {
      setStorageTesting(false);
    }
  }

  async function storageAction(label: string, fn: () => Promise<void>) {
    setStorageBusy(label);
    try { await fn(); await loadStorage(); }
    catch (e) { notify((e as Error).message, 'err'); }
    finally { setStorageBusy(null); }
  }
  const loadClips = useCallback(async () => {
    try {
      const r = await fetch('/api/clips');
      if (!r.ok) return;
      const next = ((await r.json()).clips ?? []) as ClipT[];
      const check = hasPayloadChanged(
        clipsSigRef.current,
        next.map((c) => ({ id: c.id, st: c.status, yt: c.youtubeId ?? '', t: c.title ?? '', sc: c.score }))
      );
      if (check.changed) {
        clipsSigRef.current = check.sig;
        setClips(next);
      }
    } catch { /* retry on next tick */ }
  }, []);
  const loadAudience = useCallback(async () => {
    const r = await fetch('/api/audience');
    if (!r.ok) return;
    const d = await r.json();
    setAudPacks((d.packs ?? []) as AudiencePackT[]);
    setAudUntargeted(Number(d.untargeted ?? 0));
  }, []);
  const loadDetail = useCallback(async (id: string) => {
    const r = await fetch(`/api/videos/${id}`);
    if (r.ok) setDetail((await r.json()).video);
  }, []);

  useEffect(() => {
    const init = setTimeout(() => {
      void loadVideos(); void loadStats(); void loadSettings(); void loadClips(); void loadAudience();
    }, 0);
    return () => clearTimeout(init);
  }, [loadVideos, loadStats, loadSettings, loadClips, loadAudience]);

  /* keep refs fresh so polling intervals never tear down & restart unnecessarily */
  const activeVideo = useMemo(() => videos.find((v) => v.status === 'processing') ?? null, [videos]);
  useEffect(() => { detailIdRef.current = detail?.id ?? null; }, [detail?.id]);
  useEffect(() => { activeVideoIdRef.current = activeVideo?.id ?? null; }, [activeVideo?.id]);

  /* smart visibility-aware polling — paused on Settings/Schedule or hidden tab */
  const hasActiveJob = Boolean(activeVideo);
  useEffect(() => {
    const runPoll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (section === 'settings' || section === 'schedule') return;
      await Promise.all([loadVideos(), loadStats(), loadClips()]);
      const dId = detailIdRef.current;
      const aId = activeVideoIdRef.current;
      if (dId && section === 'analysis') await loadDetail(dId);
      else if (aId && section === 'analysis') await loadDetail(aId);
    };
    const intervalMs = hasActiveJob ? 3500 : 12000;
    const t = setInterval(() => void runPoll(), intervalMs);
    const onVis = () => { if (!document.hidden) void runPoll(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [loadVideos, loadStats, loadClips, loadDetail, hasActiveJob, section]);

  /* ensure the detail object (with candidates) is loaded for analysis/highlights views */
  useEffect(() => {
    if ((section === 'analysis' || section === 'highlights') && !detail && videos.length > 0) {
      const id = videos[0].id;
      const init = setTimeout(() => void loadDetail(id), 0);
      return () => clearTimeout(init);
    }
  }, [section, detail, videos, loadDetail]);

  /* poll the YouTube import job while it runs */
  useEffect(() => {
    if (!ytJob) return;
    let stop = false;
    const tick = async () => {
      if (stop || (typeof document !== 'undefined' && document.hidden)) return;
      try {
        const r = await fetch(`/api/jobs/${ytJob.jobId}`);
        if (!r.ok) return;
        const d = (await r.json().catch(() => ({}))) as { job?: { status?: string } };
        if (!d.job) return;
        if (!stop) setYtJobStatus(d.job as JobT);
        if (d.job.status === 'completed' || d.job.status === 'failed') {
          stop = true;
          clearInterval(t);
          if (d.job.status === 'completed') void loadVideos();
        }
      } catch {
        /* ignore transient fetch error and retry on next tick */
      }
    };
    const t = setInterval(() => void tick(), 2500);
    void tick();
    return () => { stop = true; clearInterval(t); };
  }, [ytJob, loadVideos]);

  /* actions */
  /** Chunked upload — big files through the preview proxy die as a single
   *  POST (HTML error page, not JSON). We slice the file into ~3 MB chunks
   *  and stream them to /api/videos/chunk, then finalize. */
  async function handleUpload(file: File) {
    setUploading(true);
    setUploadPct(0);
    const id = (globalThis.crypto?.randomUUID?.() ?? `u${Date.now()}${Math.random().toString(36).slice(2)}`).replace(/[^a-zA-Z0-9_-]/g, '');
    const name = file.name || 'video.mp4';
    const CHUNK = 3 * 1024 * 1024;
    const total = Math.max(1, Math.ceil(file.size / CHUNK));
    try {
      for (let i = 0; i < total; i++) {
        const blob = file.slice(i * CHUNK, Math.min((i + 1) * CHUNK, file.size));
        const r = await fetch(`/api/videos/chunk?id=${id}&i=${i}&name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
        const d = await safeJson(r);
        if (!r.ok) throw new Error(String(d.error ?? `فشل الشونك ${i + 1}/${total}`));
        setUploadPct(Math.round(((i + 1) / total) * 100));
      }
      const r = await fetch(`/api/videos/chunk?id=${id}&finish=1&name=${encodeURIComponent(name)}`, { method: 'POST' });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل الرفع'));
      const v = d.video as { durationSec?: number } | undefined;
      notify(`تزاد "${file.name}" ✅ (${v?.durationSec != null ? `${Math.round(v.durationSec)} ثانية` : 'سير'})`);
      await loadVideos(); await loadStats();
    } catch (e) {
      void fetch(`/api/videos/chunk?id=${id}`, { method: 'DELETE' }); // cleanup partial upload
      notify((e as Error).message || 'فشل الرفع — عاود جرب', 'err');
    } finally {
      setUploading(false);
      setUploadPct(0);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  /** DIRECT cloud upload — browser → server → Filebase (verified), then the
   *  pipeline can fetch the source back from the cloud and analyze it. */
  async function handleDirectUpload(file: File) {
    setFbUp(true); setFbPct(0); setFbPhase('local'); setFbResult(null);
    try {
      const res = await new Promise<{ video: { id: string; filename: string }; cloud: { ok: boolean; key?: string; error?: string; reason?: string }; deleteLocal?: boolean }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `/api/storage/direct-upload?name=${encodeURIComponent(file.name || 'video.mp4')}`);
        xhr.setRequestHeader('Content-Type', 'application/octet-stream');
        xhr.upload.onprogress = (e) => { if (e.lengthComputable) setFbPct(Math.round((e.loaded / e.total) * 100)); };
        xhr.upload.onload = () => { setFbPct(100); setFbPhase('cloud'); };
        xhr.onload = () => {
          try {
            const d = JSON.parse(xhr.responseText) as { error?: string; video?: { id: string; filename: string }; cloud?: { ok: boolean; key?: string; error?: string; reason?: string }; deleteLocal?: boolean };
            if (xhr.status >= 200 && xhr.status < 300 && d.video) resolve(d as { video: { id: string; filename: string }; cloud: { ok: boolean }; deleteLocal?: boolean });
            else reject(new Error(String(d.error ?? `HTTP ${xhr.status}`)));
          } catch { reject(new Error('رد من السيرفر ماشي JSON')); }
        };
        xhr.onerror = () => reject(new Error('فشل الاتصال بالسيرفر'));
        xhr.send(file);
      });
      const c = res.cloud;
      let msg: string;
      if (c?.ok) {
        msg = res.deleteLocal
          ? 'تصاعد لـ Filebase ✅ (الملف المحلي تحيد — عند التحليل غادي يجي من السحاب تلقائياً)'
          : `تصاعد لـ Filebase ✅ (${c.key ?? 'uploaded'})`;
        notify('الفيديو تصاعد للسحاب مباشرة ✅ — واجد للتحليل', 'ok');
      } else if (c?.reason === 'not-configured') {
        msg = 'تزاد محلياً فقط — Filebase مامربوطش (حط المفاتيح فـ .env ولا التخزين)';
        notify(msg, 'err');
      } else {
        msg = `تزاد محلياً، لكن الرفع للسحاب فشل: ${c?.error ?? 'غير معروف'}`;
        notify(msg, 'err');
      }
      setFbResult({ id: res.video.id, name: res.video.filename, cloudOk: Boolean(c?.ok), cloudMsg: msg });
      await loadVideos(); await loadStats();
    } catch (e) {
      notify((e as Error).message || 'فشل الرفع المباشر', 'err');
    } finally {
      setFbUp(false); setFbPct(0); setFbPhase('local');
      if (fbRef.current) fbRef.current.value = '';
    }
  }

  /** Publish an approved clip to the connected YouTube channel. */
  const publishClip = useCallback(async (c: ClipT) => {
    setPubId(c.id);
    try {
      const r = await fetch(`/api/clips/${c.id}/publish`, { method: 'POST' });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل النشر'));
      const url = String(d.url ?? '');
      const updated = d.clip as ClipT | undefined;
      setClips((cs) => cs.map((x) => (x.id === c.id ? { ...x, youtubeId: updated?.youtubeId ?? url.split('/').pop() } : x)));
      notify(`تنشر ف يوتوب ✅ ${url}`);
    } catch (e) {
      notify((e as Error).message || 'فشل النشر', 'err');
    } finally {
      setPubId(null);
    }
  }, [notify]);

  /** Boost a clip: hook title + niche hashtags + virality score + best slot. */
  async function boostClip(id: string, force = false) {
    setBoostingId(id);
    try {
      const r = await fetch(`/api/clips/${id}/boost`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل الـ Boost'));
      const b = d.boost as { title: string; hashtags: string[]; virality: number; bestSlot: { label: string; reason: string }; changed: boolean };
      setClips((cs) => cs.map((x) => (x.id === id ? { ...x, title: b.title, hashtags: JSON.stringify(b.hashtags) } : x)));
      notify(b.changed
        ? `🚀 Boost مطبق · ${b.virality}/100 انتشار · أفضل وقت: ${b.bestSlot.label} (${b.bestSlot.reason})`
        : 'الـ metadata راه قوية من قبل ✅');
    } catch (e) {
      notify((e as Error).message || 'فشل الـ Boost', 'err');
    } finally {
      setBoostingId(null);
    }
  }

  /** Bulk boost all clips (fills missing metadata, optional force). */
  async function boostAll() {
    setBulkBoosting(true);
    try {
      const r = await fetch('/api/boost/bulk', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل الـ Boost الجماعي'));
      notify(`🚀 تم Boost لـ ${d.boosted}/${d.total} كليب`);
      // refresh clip list metadata
      const cr = await fetch('/api/clips');
      if (cr.ok) {
        const cd = await safeJson(cr);
        const list = (cd.clips ?? cd) as ClipT[];
        if (Array.isArray(list)) setClips(list);
      }
    } catch (e) {
      notify((e as Error).message || 'فشل الـ Boost الجماعي', 'err');
    } finally {
      setBulkBoosting(false);
    }
  }

  /** Target ONE clip with an audience pack (🌍 international English / 🇲🇦 arabic darija). */
  async function applyAudienceOne(id: string, audience: AudienceKeyT) {
    setAudClipId(id);
    try {
      const r = await fetch('/api/audience', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audience, clipId: id }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل الاستهداف'));
      const res = (d.results as { clipId: string; title: string; hashtags: string[]; virality: number; bestSlot: { label: string; reason: string } }[])[0];
      setClips((cs) => cs.map((x) => (x.id === id ? { ...x, title: res.title, hashtags: JSON.stringify(res.hashtags), audience } : x)));
      notify(`${audience === 'international' ? '🌍' : '🇲🇦'} الاستهداف مطبق · ${res.virality}/100 انتشار · أفضل وقت: ${res.bestSlot.label} — ${res.bestSlot.reason}`);
      void loadAudience();
    } catch (e) {
      notify((e as Error).message || 'فشل الاستهداف', 'err');
    } finally {
      setAudClipId(null);
    }
  }

  /** Target ALL not-yet-published clips with an audience pack. */
  async function applyAudienceAll(audience: AudienceKeyT) {
    setAudBulk(audience);
    try {
      const r = await fetch('/api/audience', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audience, all: true }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل الاستهداف الجماعي'));
      notify(`${audience === 'international' ? '🌍' : '🇲🇦'} تم استهداف ${d.applied}/${d.total} كليب للجمهور ${audience === 'international' ? 'العالمي' : 'العربي'} ✅`);
      const cr = await fetch('/api/clips');
      if (cr.ok) {
        const cd = await safeJson(cr);
        const list = (cd.clips ?? cd) as ClipT[];
        if (Array.isArray(list)) setClips(list);
      }
      void loadAudience();
    } catch (e) {
      notify((e as Error).message || 'فشل الاستهداف الجماعي', 'err');
    } finally {
      setAudBulk(null);
    }
  }

  async function checkChannel() {
    setYtChecking(true);
    try {
      const r = await fetch('/api/youtube/channel');
      const d = await safeJson(r);
      if (d.connected) {
        const ch = d.channel as { title: string };
        setYtChannelInfo(ch);
        notify(`القناة مربوطة: ${ch.title} ✅`);
      } else {
        setYtChannelInfo(null);
        throw new Error(String(d.error ?? 'الربط ماشي واجد'));
      }
    } catch (e) {
      notify((e as Error).message || 'فشل فحص القناة', 'err');
    } finally {
      setYtChecking(false);
    }
  }

  async function makeTestVideo() {
    setCreatingTest(true);
    try {
      const r = await fetch('/api/test-video', { method: 'POST' });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل توليد الفيديو'));
      notify('ولّد فيديو تجريبي و تزاد للمكتبة ✅');
      await loadVideos(); await loadStats();
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setCreatingTest(false);
    }
  }

  const processVideo = useCallback(async (id: string) => {
    setProcessingId(id);
    try {
      const r = await fetch(`/api/videos/${id}`, { method: 'POST' });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل بداية المعالجة'));
      notify('المعالجة بدات ⚡ — تبّع التقدم فـ تحليل AI ولا فـ الترمينال');
      setSection('analysis');
      await loadVideos(); await loadDetail(id);
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setProcessingId(null);
    }
  }, [notify, loadVideos, loadDetail]);

  async function deleteVideo(id: string) {
    const r = await fetch(`/api/videos/${id}`, { method: 'DELETE' });
    if (!r.ok) { notify('ماقدرتش تحيد — يمكن المعالجة خدامة؟', 'err'); return; }
    if (detail?.id === id) setDetail(null);
    notify('الفيديو و الملفات ديالو تحيدو 🗑️');
    await Promise.all([loadVideos(), loadStats(), loadClips()]);
  }

  async function setClipStatus(id: string, status: 'approved' | 'rejected' | 'pending') {
    setClips((cs) => cs.map((c) => (c.id === id ? { ...c, status } : c)));
    if (detail?.clips) setDetail({ ...detail, clips: (detail.clips as ClipT[]).map((c) => (c.id === id ? { ...c, status } : c)) });
    await fetch(`/api/clips/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    await loadStats();
  }

  async function saveSettings(patch: Partial<SettingsT>) {
    try {
      const r = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setSettings((await r.json()).settings);
      notify('الإعدادات تسجلو ✅');
    } catch {
      notify('فشل تسجيل الإعدادات — عاود جرب', 'err');
    }
  }

  async function analyzeYouTube() {
    setYtError(null); setYtMeta(null); setYtJob(null); setYtJobStatus(null);
    setYtAnalyzing(true);
    try {
      const r = await fetch('/api/youtube/analyze', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: ytUrl }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل التحليل'));
      setYtMeta(d.video as YtVideoMetaT);
      const analyzed = d.video as YtVideoMetaT | undefined;
      // Live Kick channel → open the GTA-style recording planner modal
      if (analyzed?.kind === 'live' && analyzed?.downloadable) setLiveModal(true);
    } catch (e) {
      setYtError((e as Error).message);
    } finally {
      setYtAnalyzing(false);
    }
  }

  async function importYouTube() {
    if (!ytMeta) return;
    setYtError(null);
    setYtImporting(true);
    try {
      const r = await fetch('/api/youtube/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: ytMeta.url, liveMinutes, liveParts }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل الاستيراد'));
      setYtJob({ videoId: String(d.videoId), jobId: String(d.jobId) });
      notify('التحميل بدا ⬇️ — التقدم كيبان لتحت و فـ الترمينال');
      await loadVideos();
    } catch (e) {
      setYtError((e as Error).message);
    } finally {
      setYtImporting(false);
    }
  }

  /* derived */
  const latestJobs = useMemo(
    () => new Map(videos.map((v) => [v.id, v.jobs?.[0]] as const)),
    [videos]
  );
  const pendingClips = clips.filter((c) => c.status === 'pending');
  const approvedClips = clips.filter((c) => c.status === 'approved');

  /* ─────────── section renderers ─────────── */

  function renderImportSection() {
    return (
      <div className="space-y-6">
        <SectionTitle icon={Upload} title="جيب فيديوهات" subtitle="زيد مادة ديالك — حتى بثوث ديال 7 سوايفي (الوكيل المحلي مزيان للطوال)" />
        <div className="grid gap-6 lg:grid-cols-2">
          <NeonCard className="p-6">
            <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/80">رفع من الجهاز</h3>
            <p className="mb-4 text-sm text-white/50">MP4 / MKV / MOV / WebM — الملفات المكررة كيتفحصو تلقائياً بالبصمة ديال المحتوى.</p>
            <label
              className="flex h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/15 transition hover:border-[#ff2d78] hover:bg-[#ff2d78]/5"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void handleUpload(f); }}
            >
              {uploading ? <Loader2 className="h-8 w-8 animate-spin text-[#ff2d78]" /> : <Upload className="h-8 w-8 text-white/40" />}
              <span className="text-sm text-white/50">{uploading ? `كنرفع… ${uploadPct}%` : 'كبّط فيديو هنا ولا كليكي باش تختار'}</span>
              <input
                ref={fileRef} type="file" accept="video/*" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); }}
              />
            </label>
          </NeonCard>
          <NeonCard className="p-6 lg:col-span-2 border-[#3ef2d0]/30">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white/80">
              <CloudUpload className="h-4 w-4 text-[#3ef2d0]" /> رفع مباشر لـ Filebase — سحابة أولاً
            </h3>
            <p className="mb-4 text-sm text-white/50">
              الفيديو كيتصاعد <b className="text-[#3ef2d0]">نش لـ Filebase</b> مع التحقق (multipart)، والملف المحلي كيتحيد
              غير من بعد ما يأكد الرفع. ملي تحلّل، المصدر كيجي من السحاب تلقائياً — ماكاينش تحميل مكرر.
            </p>
            <label
              className="flex h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#3ef2d0]/30 transition hover:border-[#3ef2d0] hover:bg-[#3ef2d0]/5"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void handleDirectUpload(f); }}
            >
              {fbUp
                ? <Loader2 className="h-7 w-7 animate-spin text-[#3ef2d0]" />
                : <CloudUpload className="h-7 w-7 text-[#3ef2d0]/60" />}
              <span className="text-sm text-white/60">
                {fbUp
                  ? fbPhase === 'local'
                    ? `كنرفعو للسيرفر… ${fbPct}%`
                    : 'كنتصاعدوه لـ Filebase وكنتحققو من السلامة…'
                  : 'كبّط فيديو هنا — يتصاعد مباشرة للسحاب'}
              </span>
              <div className="h-1.5 w-2/3 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-gradient-to-r from-[#3ef2d0] to-[#b967ff] transition-all" style={{ width: `${fbPct}%` }} />
              </div>
              <input
                ref={fbRef} type="file" accept="video/*" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleDirectUpload(f); }}
              />
            </label>
            {fbResult && (
              <div className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${fbResult.cloudOk ? 'border-[#3ef2d0]/40 bg-[#3ef2d0]/5' : 'border-amber-400/40 bg-amber-400/5'}`}>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-white">{fbResult.name}</p>
                  <p className={`text-xs ${fbResult.cloudOk ? 'text-[#3ef2d0]' : 'text-amber-300'}`}>{fbResult.cloudMsg}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    onClick={() => void processVideo(fbResult.id)}
                    className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:opacity-90"
                  >
                    <Zap className="h-3.5 w-3.5" /> حلّل دابا (جلب من السحاب + تحليل)
                  </button>
                  <button
                    onClick={() => setSection('storage')}
                    className="flex items-center gap-2 rounded-lg border border-white/20 px-4 py-2 text-xs font-bold text-white/70 transition hover:bg-white/10"
                  >
                    <Cloud className="h-3.5 w-3.5" /> التخزين
                  </button>
                </div>
              </div>
            )}
          </NeonCard>
          <NeonCard className="p-6">
            <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/80">فيديو تجريبي</h3>
            <p className="mb-4 text-sm text-white/50">
              ماكاينش مادة؟ ولّد فيديو تجريبي ديال 45 ثانية و شغّل عليه المعالجة الكاملة.
            </p>
            <button
              onClick={makeTestVideo} disabled={creatingTest}
              className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-5 py-3 text-sm font-bold uppercase tracking-wider text-white shadow-[0_0_20px_rgba(255,45,120,0.35)] transition hover:opacity-90 disabled:opacity-50"
            >
              {creatingTest ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              ولّد فيديو تجريبي
            </button>
            <p className="mt-4 text-xs leading-relaxed text-white/35">
              عالج غير الفيديوهات اللي كتملكها ولا المرخصة ليك. النظام ماينشر والو تلقائياً — كل Short كينتظر موافقتك فـ ستوديو Shorts.
            </p>
          </NeonCard>
        </div>

        <NeonCard className="p-6">
          <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-white/80">المكتبة ({videos.length})</h3>
          <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
            {videos.length === 0 && <p className="text-sm text-white/40">مازال والو مزدال.</p>}
            {videos.map((v) => (
              <div key={v.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-black/30 px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">{v.filename}</div>
                  <div className="text-xs text-white/40">{fmt(v.durationSec)} · {v.width}×{v.height} · {v.fps} fps · {v.sizeMb} MB</div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusBadge status={v.status} />
                  <button
                    onClick={() => processVideo(v.id)} disabled={processingId !== null || v.status === 'processing'}
                    className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#ff8c42] to-[#ff2d78] px-3 py-2 text-xs font-bold uppercase tracking-wider text-white disabled:opacity-40"
                  >
                    {v.status === 'processing' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                    عالج
                  </button>
                  <button onClick={() => { setDetail(null); loadDetail(v.id).then(() => setSection('analysis')); }}
                    className="rounded-lg border border-white/10 p-2 text-white/60 hover:text-white" title="فحص">
                    <Activity className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => deleteVideo(v.id)}
                    className="rounded-lg border border-white/10 p-2 text-white/60 hover:text-red-400" title="حيد">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </NeonCard>
      </div>
    );
  }

  function renderAnalysisSection() {
    const target = detail ?? videos.find((v) => v.status === 'processing') ?? videos[0];
    const job = target ? (latestJobs.get(target.id) ?? target.jobs?.[0]) : undefined;
    const stages = parseStages(job?.stagesLog);
    return (
      <div className="space-y-6">
        <SectionTitle icon={BrainCircuit} title="تحليل AI" subtitle="التقدم المباشر — تقسيم، كشف المشاهد، تقييم اللقطات بـ GLM" />
        {!target ? (
          <NeonCard className="p-8 text-center text-sm text-white/40">جيب فيديو أولا.</NeonCard>
        ) : (
          <>
            <NeonCard className="p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-lg font-bold text-white">{target.filename}</div>
                  <div className="text-xs text-white/40">
                    {fmt(target.durationSec)} · {target.width}×{target.height} · {target.sizeMb} MB · hash {target.id.slice(0, 8)}…
                  </div>
                </div>
                <StatusBadge status={target.status} />
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-white/5">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-[#b967ff] via-[#ff2d78] to-[#ff8c42] shadow-[0_0_12px_rgba(255,45,120,0.5)]"
                  animate={{ width: `${job?.progress ?? 0}%` }}
                  transition={{ duration: 0.6 }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="text-white/60">{job?.message ?? 'مازال ماكاينش معالجة — ضغط "عالج" فـ جيب فيديوهات.'}</span>
                <span className="font-bold text-white/80">{job?.progress ?? 0}%</span>
              </div>
              {job?.error && (
                <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  مشكل: {job.error}
                </div>
              )}
            </NeonCard>

            <div className="grid gap-6 lg:grid-cols-2">
              <NeonCard className="p-6">
                <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/80">سجل المراحل</h3>
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1 font-mono text-xs">
                  {stages.length === 0 && <p className="text-white/35">مازال ماكاينش مراحل مسجلة.</p>}
                  {stages.map((s, i) => (
                    <div key={i} className="flex gap-2 text-white/60">
                      <span className="shrink-0 text-[#ff8c42]">[{new Date(s.ts).toLocaleTimeString()}]</span>
                      <span className="text-[#b967ff]">{s.stage}</span>
                      <span className="text-white/70">{s.message}</span>
                    </div>
                  ))}
                </div>
              </NeonCard>
              <NeonCard className="p-6">
                <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/80">كيفاش خدام الذكاء الاصطناعي</h3>
                <ul className="space-y-2 text-sm leading-relaxed text-white/55">
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> FFmpeg كيفحص الفيديو الكامل على تغييرات المشاهد.</li>
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> كيتستخرج فريم واحد ممثل لكل نافذة مرشحة.</li>
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> حتى 6 فريمات كيتصيفطو لـ GLM vision للتقييم من 0 لـ 100 — GLM عمرو كيشوف الفيديو كامل، غير هاد الفريمات.</li>
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> التقييم الاستدلالي (تباين، كثافة المشاهد) كيدمج مع تقييم AI: 40% استدلالي + 60% GLM.</li>
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> إلا GLM ماكاينش، التقييم كيرجع بصمت للاستدلالي و العناوين كيستعملو قيم افتراضية.</li>
                </ul>
              </NeonCard>
            </div>
          </>
        )}
      </div>
    );
  }

  function renderHighlightsSection() {
    const target = detail ?? videos.find((v) => (v as VideoT & { candidates?: CandidateT[] }).candidates?.length) ?? videos[0];
    const candidates = (target as VideoT & { candidates?: CandidateT[] })?.candidates ?? [];
    return (
      <div className="space-y-6">
        <SectionTitle icon={Sparkles} title="اللحظات المميزة" subtitle="اللحظات المرشحة مرتبة بتقييم استدلالي + GLM مدمج" />
        {!target ? (
          <NeonCard className="p-8 text-center text-sm text-white/40">مازال ماكاينش فيديوهات محلولة.</NeonCard>
        ) : (
          <NeonCard className="p-6">
            <div className="mb-4 flex items-center justify-between">
              <div className="text-sm text-white/60">{target.filename}</div>
              <div className="text-xs text-white/40">{candidates.length} مقاطع · كاملين معروضين</div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {candidates.map((c) => (
                <motion.div key={c.id} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}
                  className="rounded-xl border border-white/10 bg-black/30 p-3">
                  <div className="flex gap-3">
                    <img src={`/api/files/${c.framePath.replace(/^.*storage\//, '').replace(/^\/+/, '')}`} alt={`Frame at ${fmt(c.startSec)}`}
                      className="h-20 w-32 shrink-0 rounded-lg object-cover" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-white">{fmt(c.startSec)} → {fmt(c.endSec)}</span>
                        <ScoreRing score={c.finalScore} />
                      </div>
                      <div className="mt-1 text-[11px] text-white/45">
                        استدلالي {c.heuristicScore}{c.glmScore !== null ? ` · GLM ${c.glmScore}` : ' · GLM ماكاينش'}
                      </div>
                      {c.glmReason && <div className="mt-1 line-clamp-2 text-[11px] italic text-white/50">“{c.glmReason}”</div>}
                    </div>
                  </div>
                </motion.div>
              ))}
              {candidates.length === 0 && <p className="text-sm text-white/40">شغل المعالجة باش تخرج اللحظات المرشحة.</p>}
            </div>
          </NeonCard>
        )}
      </div>
    );
  }

  function renderShortsStudioSection() {
    return (
      <div className="space-y-6">
        <SectionTitle icon={Clapperboard} title="ستوديو Shorts" subtitle="عاين، وافق ولا رفض الـ Shorts العمودية المولدة" />
        <div className="flex flex-wrap gap-2">
          {(['pending', 'approved', 'rejected', 'all'] as const).map((f) => (
            <button key={f}
              onClick={() => setClipFilter(f)}
              className={`rounded-full border px-4 py-1.5 text-xs font-bold uppercase tracking-wider transition ${
                clipFilter === f ? 'border-[#ff2d78] bg-[#ff2d78]/20 text-white' : 'border-white/10 bg-white/5 text-white/60 hover:text-white'
              }`}>
              {f === 'pending' ? 'فانتظار' : f === 'approved' ? 'مصادق عليهم' : f === 'rejected' ? 'مرفوضين' : 'الكل'} ({f === 'all' ? clips.length : clips.filter((c) => c.status === f).length})
            </button>
          ))}
          <button onClick={() => void boostAll()} disabled={bulkBoosting || clips.length === 0}
            className="ml-auto flex items-center gap-1.5 rounded-full border border-[#2fe6c8]/40 bg-[#2fe6c8]/10 px-4 py-1.5 text-xs font-bold text-[#3ef2d0] hover:bg-[#2fe6c8]/20 disabled:opacity-50">
            {bulkBoosting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
            🚀 Boost الكل (SEO)
          </button>
        </div>
        <div className="text-[11px] text-white/35">
          💡 Boost كيزيد عنوان تشويقي + هاشتاغات النيش (#GTA6 #GamingShorts...) + CTA — النشر كيعتمد عليهم أوتوماتيك إلا كان الـ metadata خاوي.
        </div>

        {/* ── Audience Targeting Studio: 🌍 international vs 🇲🇦 arabic ── */}
        <div className="space-y-3 rounded-2xl border border-white/10 bg-black/20 p-4">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-[#ff2d78]" />
            <span className="text-sm font-black uppercase tracking-wider text-white">استهداف الجمهور</span>
            <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-[10px] font-bold text-white/45">Audience Targeting Studio · {audUntargeted} كليب بلا استهداف</span>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {audPacks.map((p) => (
              <motion.div key={p.key} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                className={`rounded-2xl bg-gradient-to-br ${p.uiAccent} p-[1px]`}>
                <div className="flex h-full flex-col gap-3 rounded-2xl bg-[#140d1e]/95 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="text-3xl">{p.emoji}</span>
                      <div>
                        <div className="text-base font-black text-white">{p.name}</div>
                        <div className="text-[11px] uppercase tracking-wider text-white/40">{p.nameEn} · {p.language}</div>
                      </div>
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black ${p.chipColor}`}>{p.badge}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-white/55">{p.description}</p>
                  <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-white/35">نمط العنوان</div>
                    <div className="text-sm font-bold text-white" dir={p.key === 'arabic' ? 'rtl' : 'ltr'}>“{p.sampleTitle}”</div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {p.topHashtags.map((h) => (
                      <span key={h} className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${p.chipColor}`}>{h}</span>
                    ))}
                    <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-white/45">+{p.hashtagCount - p.topHashtags.length} كثر · {p.hashtagCount} مجموع (داخل حد 60 ديال يوتوب)</span>
                  </div>
                  <div className="flex flex-col gap-1.5 text-[11px] text-white/60">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-white/35">أفضل أوقات النشر (توقيت المغرب)</div>
                    <div className="flex flex-wrap gap-1.5">
                      {p.slots.map((s) => (
                        <span key={s.label} className="flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1">
                          <Clock className="h-3 w-3 text-[#ff2d78]" /> {s.label} — {s.reason}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-white/45">مطبق حالياً على <b className="text-white">{p.applied}</b> كليب</span>
                    <button onClick={() => void applyAudienceAll(p.key)} disabled={audBulk !== null || clips.length === 0}
                      className={`flex items-center gap-1.5 rounded-lg bg-gradient-to-r ${p.buttonGradient} px-4 py-2 text-xs font-black uppercase tracking-wider text-white shadow-lg disabled:opacity-40`}>
                      {audBulk === p.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Target className="h-3.5 w-3.5" />}
                      طبق على الكليبات الجدد
                    </button>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
          <div className="text-[11px] text-white/35">
            💡 «الكليبات الجدد» = كل كليب مازال ما تنشرش (المنشورين كيبقاو كما هم). الاستهداف كيبدل العنوان + الهاشتاغات + الوصف على حساب الجمهور، والنشر والجدولة كيستعملو نفس الستايل أوتوماتيكياً.
          </div>
        </div>

        {clips.length === 0 ? (
          <NeonCard className="p-8 text-center text-sm text-white/40">مازال ماكاينش Shorts مولدين. عالج فيديو أولا.</NeonCard>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {(clipFilter === 'all' ? clips : clips.filter((c) => c.status === clipFilter)).map((c) => (
              <motion.div key={c.id} layout initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
                <NeonCard className="overflow-hidden">
                  <div className="relative aspect-[9/16] max-h-72 w-full bg-black">
                    <img src={`/api/files/${c.thumbPath.replace(/^.*storage\//, '').replace(/^\/+/, '')}`}
                      alt={c.title || 'Short thumbnail'} className="h-full w-full object-cover" />
                    <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-8">
                      <span className="text-xs font-bold text-white">{fmt(c.startSec)} → {fmt(c.endSec)}</span>
                      <ScoreRing score={c.score} />
                    </div>
                    {c.audience && (
                      <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-black text-white backdrop-blur">
                        {c.audience === 'international' ? '🌍 عالمي' : '🇲🇦 عربي'}
                      </span>
                    )}
                    <button
                      onClick={() => setPreviewClip(c)}
                      className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition hover:opacity-100">
                      <span className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-bold text-white backdrop-blur">
                        <Play className="h-4 w-4" /> عاين
                      </span>
                    </button>
                  </div>
                  <div className="space-y-2 p-4">
                    <div className="text-sm font-bold leading-snug text-white">{c.title || 'بلا عنوان'}</div>
                    <div className="flex flex-wrap gap-1">
                      {JSON.parse(c.hashtags || '[]').slice(0, 6).map((h: string) => (
                        <span key={h} className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-[#ff2d78]">{h}</span>
                      ))}
                    </div>
                    <button onClick={() => void boostClip(c.id)} disabled={boostingId === c.id}
                      className="flex w-full items-center justify-center gap-1 rounded-lg bg-[#2fe6c8]/15 px-2 py-1.5 text-xs font-bold text-[#3ef2d0] hover:bg-[#2fe6c8]/25 disabled:opacity-50">
                      {boostingId === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
                      🚀 Boost SEO (عنوان + هاشتاغات + وقت النشر)
                    </button>
                    <div className="flex items-center gap-1.5">
                      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-white/35">الجمهور:</span>
                      {(['international', 'arabic'] as const).map((k) => {
                        const active = c.audience === k;
                        return (
                          <button key={k} onClick={() => void applyAudienceOne(c.id, k)} disabled={audClipId === c.id}
                            className={`flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-bold transition disabled:opacity-50 ${
                              active
                                ? k === 'international'
                                  ? 'border-sky-400/60 bg-sky-500/25 text-sky-200'
                                  : 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
                                : 'border-white/10 bg-white/5 text-white/55 hover:bg-white/10'
                            }`}>
                            {audClipId === c.id ? <Loader2 className="h-3 w-3 animate-spin" /> : k === 'international' ? '🌍 عالمي' : '🇲🇦 عربي'}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button onClick={() => setClipStatus(c.id, 'approved')}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-500/20 px-2 py-2 text-xs font-bold uppercase text-emerald-400 hover:bg-emerald-500/30">
                        <Check className="h-3.5 w-3.5" /> وافق
                      </button>
                      <button onClick={() => setClipStatus(c.id, 'rejected')}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-white/5 px-2 py-2 text-xs font-bold uppercase text-white/50 hover:bg-white/10">
                        <Ban className="h-3.5 w-3.5" /> رفض
                      </button>
                    </div>
                    <div className="flex justify-between text-[10px] uppercase tracking-wider text-white/40">
                      <span>{c.status}</span>
                      <span className="flex gap-2">
                        <a href={`/api/clips/${c.id}/crosspost`} target="_blank" className="flex items-center gap-1 text-[#3ef2d0] hover:text-white">
                          <Package className="h-3 w-3" /> Pack
                        </a>
                        <a href={`/api/clips/${c.id}/download`} className="flex items-center gap-1 text-[#b967ff] hover:text-white">
                          <Download className="h-3 w-3" /> MP4
                        </a>
                      </span>
                    </div>
                  </div>
                </NeonCard>
              </motion.div>
            ))}
          </div>
        )}

        {/* preview modal */}
        <AnimatePresence>
          {previewClip && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setPreviewClip(null)}>
              <motion.div initial={{ scale: 0.92 }} animate={{ scale: 1 }} onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm space-y-3 rounded-2xl border border-white/10 bg-[#171021] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">عاين · {fmt(previewClip.startSec)} → {fmt(previewClip.endSec)}</span>
                  <button onClick={() => setPreviewClip(null)} className="text-white/50 hover:text-white"><X className="h-5 w-5" /></button>
                </div>
                <video src={`/api/files/${previewClip.path.replace(/^.*storage\//, '').replace(/^\/+/, '')}`}
                  controls autoPlay className="max-h-[60vh] w-full rounded-xl bg-black" />
                <div className="text-xs text-white/50">{previewClip.title}</div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  function renderExportSection() {
    return (
      <div className="space-y-6">
        <SectionTitle icon={Download} title="مركز التصدير" subtitle="حمّل الـ Shorts المصادق — 1080×1920، H.264 + AAC" />
        {approvedClips.length === 0 ? (
          <NeonCard className="p-8 text-center text-sm text-white/40">
            مازال ماكاينش مصادق. وافق Shorts فـ ستوديو Shorts و غادي يبانو هنا.
          </NeonCard>
        ) : (
          <NeonCard className="divide-y divide-white/5">
            {approvedClips.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">{c.title}</div>
                  <div className="text-xs text-white/40">
                    {c.video?.filename} · {fmt(c.startSec)} → {fmt(c.endSec)} · score {Math.round(c.score)}
                  </div>
                  <div className="mt-1 text-xs text-[#ff2d78]">{JSON.parse(c.hashtags || '[]').join(' ')}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setPreviewClip(c)}
                    className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-bold uppercase text-white/60 hover:text-white">
                    <Play className="h-3.5 w-3.5" /> شغّل
                  </button>
                  {c.youtubeId ? (
                    <a href={`https://www.youtube.com/shorts/${c.youtubeId}`} target="_blank" rel="noreferrer"
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-4 py-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
                      <Youtube className="h-3.5 w-3.5" /> منشور ✓
                    </a>
                  ) : (
                    <button onClick={() => void publishClip(c)} disabled={pubId === c.id}
                      className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#ff8c42] to-[#ff2d78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white shadow-[0_0_20px_rgba(255,45,120,0.35)] disabled:opacity-40">
                      {pubId === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Youtube className="h-3.5 w-3.5" />} انشر ف يوتوب
                    </button>
                  )}
                  <a href={`/api/clips/${c.id}/download`}
                    className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white">
                    <Download className="h-3.5 w-3.5" /> حمّل MP4
                  </a>
                </div>
              </div>
            ))}
          </NeonCard>
        )}
        <p className="text-xs text-white/35">
          النشر كيتمن عبر YouTube Data API — ربط القناة ديالك من <span className="text-[#b967ff]">الإعدادات ← ربط قناة يوتوب</span>، ومن بعد انشر بالبوتون ولا فعّل النشر التلقائي.
        </p>
      </div>
    );
  }

  function renderYouTubeImportSection() {
    const downloadActive = ytJobStatus?.status === 'running';
    const pipelinePhase = ytJobStatus?.stage === 'handoff' && ytJobStatus?.status === 'completed';
    const importDone = ytJobStatus?.status === 'completed';
    const importFailed = ytJobStatus?.status === 'failed';
    const dlPct = ytJobStatus?.progress ?? 0;
    const importedVideo = videos.find((v) => v.id === ytJob?.videoId);
    return (
      <div className="space-y-6">
        <SectionTitle icon={Youtube} title="استيراد YouTube و Kick" subtitle="كولّي رابط ديال فيديو ولا VOD ولا كليب — كيتسحب و كيعالج بوحدو" />

        <NeonCard className="p-6">
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="url" value={ytUrl}
              onChange={(e) => setYtUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void analyzeYouTube(); }}
              placeholder="YouTube: watch?v=… · youtu.be/… · /live/…  |  Kick: kick.com/user/videos/… · /clips/…"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
            />
            <button
              onClick={analyzeYouTube} disabled={ytAnalyzing || !ytUrl.trim()}
              className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-6 py-3 text-sm font-bold uppercase tracking-wider text-white shadow-[0_0_20px_rgba(255,45,120,0.35)] transition hover:opacity-90 disabled:opacity-40"
            >
              {ytAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Youtube className="h-4 w-4" />}
              حلّل و جيب
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-white/35">
            <span>الملفات المدعومة: YouTube watch?v= · youtu.be · /shorts/ · /embed/  |  Kick VOD · Kick clips · Kick لايف حي ⏺</span>
            <span>اللايف كيتسجل من دابا للمدة لي تختار، من بعد كيعالج بوحدو</span>
            <span>جيب غير المحتوى اللي كتملكو ولا المرخص ليك</span>
          </div>
        </NeonCard>

        {ytError && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4">
            <div className="flex items-start gap-2 text-sm text-red-300">
              <X className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-bold">مشكل فالاستيراد</div>
                <div className="mt-1 leading-relaxed">{ytError}</div>
              </div>
            </div>
          </div>
        )}

        <NeonCard className="p-6">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white/80">
            <Download className="h-4 w-4 text-[#ff8c42]" /> كيفاش تجيب فيديو من يوتوب — الطريقة المضمونة
          </h3>
          <p className="mb-3 text-xs leading-relaxed text-white/50">
            YouTube كيحجب التحميل من السيرفرات السحابية (PO Token) — حتى بالـ cookies. الحل: تحمّل الفيديو
            فالجهاز ديالك بـ yt-dlp، ومن بعد رفعه هنا من «جيب فيديوهات» — الرفع خدّام بأي حجم.
          </p>
          <ol className="mb-4 space-y-2 text-xs leading-relaxed text-white/60">
            <li><span className="font-bold text-[#b967ff]">1.</span> ركّب yt-dlp: <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-white/70">pip install -U yt-dlp</code> (خاصك Python)</li>
            <li><span className="font-bold text-[#b967ff]">2.</span> حمّل الفيديو بهاد الأمر (كوبي ولا كتب الرابط ديالك بلاصة الرابط المثال):</li>
          </ol>
          <div className="flex flex-col gap-2 sm:flex-row">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-xl border border-[#ff8c42]/40 bg-black/50 px-4 py-3 font-mono text-xs text-[#ff8c42]" dir="ltr">
              yt-dlp -f &quot;bv*[height&lt;=1080]+ba/b&quot; --merge-output-format mp4 -o &quot;%(title)s.%(ext)s&quot; &quot;https://www.youtube.com/watch?v=VIDEO_ID&quot;
            </code>
            <button
              onClick={() => { void navigator.clipboard?.writeText(`yt-dlp -f "bv*[height<=1080]+ba/b" --merge-output-format mp4 -o "%(title)s.%(ext)s" "${ytUrl || 'https://www.youtube.com/watch?v=VIDEO_ID'}"`); notify('الأمر تنسخ ✅ بدل VIDEO_ID بالرابط ديالك'); }}
              className="shrink-0 rounded-xl border border-[#ff8c42]/50 px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#ff8c42]">
              نسخ الأمر
            </button>
          </div>
          <p className="mt-3 text-xs text-white/40">
            💡 إلا كان الفيديو ديالك مسجل مباشر (live replay)، نفس الأمر كيخدم. ومن بعد التحميل:
            «جيب فيديوهات» ← كبّط الملف ← حلّل ← Shorts جاهزين للنشر.
          </p>
        </NeonCard>

        {/* ── GTA 6 LIVE RECORDER PLANNER (portal to <body> so it escapes
            framer-motion stacking contexts) ── */}
        {portalReady && createPortal(
          <AnimatePresence>
          {liveModal && ytMeta?.kind === 'live' && (
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-md"
              onClick={() => setLiveModal(false)}
            >
              <motion.div
                initial={{ scale: 0.9, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.92, y: 16 }}
                transition={{ type: 'spring', stiffness: 260, damping: 22 }}
                className="relative my-auto w-full max-w-md overflow-hidden rounded-3xl border border-[#ff2d78]/50 bg-gradient-to-b from-[#1a0b2e] via-[#2a1245] to-[#12041f] shadow-[0_0_80px_-15px_rgba(255,45,120,0.55)]"
                onClick={(e) => e.stopPropagation()}
              >
                {/* sunset strip + stickers */}
                <div className="relative h-24 bg-gradient-to-r from-[#b967ff] via-[#ff2d78] to-[#ff8c42]">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_120%,rgba(255,200,100,0.45),transparent_55%)]" />
                  <span className="absolute left-3 top-2 text-2xl drop-shadow-lg">🌴</span>
                  <span className="absolute right-24 top-3 animate-pulse text-xl">✨</span>
                  <span className="absolute right-10 bottom-2 text-lg">⭐</span>
                  <span className="absolute right-40 bottom-1 text-sm opacity-80">🔥</span>
                  {/* VI badge */}
                  <div className="absolute -bottom-6 right-6 flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-white/60 bg-black/70 shadow-xl">
                    <span className="bg-gradient-to-b from-[#ff8c42] to-[#ff2d78] bg-clip-text text-2xl font-black italic text-transparent">VI</span>
                  </div>
                  <div className="absolute bottom-3 left-4">
                    <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-white/90">GTA 6 Vibes Studio</div>
                    <div className="text-lg font-black leading-tight text-white drop-shadow-md">🎙️ تخطيط تسجيل البث الحي</div>
                  </div>
                </div>

                <div className="space-y-4 p-6 pt-8">
                  {/* stream info */}
                  <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/40 p-3">
                    {ytMeta.thumbnail && (
                      <img src={ytMeta.thumbnail} alt="" className="h-12 w-20 rounded-lg border border-white/10 object-cover" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-white">{ytMeta.title}</div>
                      <div className="flex items-center gap-1.5 text-xs text-[#ff2d78]">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                        {ytMeta.channel} · بث مباشر حي
                      </div>
                    </div>
                  </div>

                  {/* per-part duration */}
                  <div>
                    <div className="mb-2 text-xs font-bold uppercase tracking-wider text-white/70">⏱ مدة كل جزء</div>
                    <div className="flex flex-wrap gap-2">
                      {[1, 5, 10, 15, 30, 60].map((m) => (
                        <button key={m} onClick={() => setLiveMinutes(m)}
                          className={`rounded-xl px-3 py-2 text-xs font-bold transition ${liveMinutes === m ? 'bg-gradient-to-r from-[#b967ff] to-[#ff2d78] text-white shadow-lg shadow-[#ff2d78]/30' : 'bg-white/5 text-white/55 hover:bg-white/10'}`}>
                          {m === 1 ? '⚡ 1 دق تجريبي' : `${m} دق`}
                        </button>
                      ))}
                      <span className="flex items-center gap-1 rounded-xl border border-[#ff8c42]/40 bg-black/40 px-2 py-1">
                        <input type="number" min={1} max={120} value={liveMinutes}
                          onChange={(e) => setLiveMinutes(Math.max(1, Math.min(120, Number(e.target.value) || 1)))}
                          className="w-12 bg-transparent text-center text-sm font-bold text-[#ff8c42] outline-none" dir="ltr" />
                        <span className="text-[10px] text-white/45">دق</span>
                      </span>
                    </div>
                  </div>

                  {/* parts count */}
                  <div>
                    <div className="mb-2 text-xs font-bold uppercase tracking-wider text-white/70">🎞 عدد الأجزاء (كل جزء بنفس المدة)</div>
                    <div className="flex flex-wrap gap-2">
                      {[1, 2, 3, 4, 6].map((p) => (
                        <button key={p} onClick={() => setLiveParts(p)}
                          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${liveParts === p ? 'bg-gradient-to-r from-[#ff8c42] to-[#ff2d78] text-white shadow-lg shadow-[#ff8c42]/30' : 'bg-white/5 text-white/55 hover:bg-white/10'}`}>
                          {p === 1 ? 'جزء واحد' : `${p} أجزاء`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* summary */}
                  <div className="rounded-2xl border border-[#b967ff]/40 bg-gradient-to-l from-[#b967ff]/15 to-transparent p-4">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-white/60">المجموع</span>
                      <span className="font-black text-white">{liveMinutes * liveParts} دقيقة تسجيل</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-sm">
                      <span className="text-white/60">الحجم التقريبي</span>
                      <span className="font-bold text-[#f9a8d4]">≈ {((liveMinutes * liveParts * 50) / 1024).toFixed(1)} GB على القرص</span>
                    </div>
                    <div className="mt-2 text-[11px] leading-relaxed text-white/45">
                      ✨ كل جزء كيتسجل بوحدو، وكيتحلل فـ AI ويتقص لـ Shorts جاهزين للنشر — واحد مور الآخر.
                    </div>
                  </div>

                  {/* actions */}
                  <div className="flex gap-3 pt-1">
                    <button onClick={() => setLiveModal(false)}
                      className="flex-1 rounded-xl border border-white/15 bg-white/5 py-3 text-sm font-bold text-white/60 transition hover:bg-white/10">
                      إلغاء
                    </button>
                    <button
                      onClick={() => { setLiveModal(false); void importYouTube(); }}
                      disabled={ytImporting || downloadActive}
                      className="flex-1 rounded-xl bg-gradient-to-r from-[#ff8c42] to-[#ff2d78] py-3 text-sm font-black uppercase tracking-wider text-white shadow-[0_0_28px_rgba(255,45,120,0.5)] transition hover:opacity-90 disabled:opacity-40">
                      {ytImporting ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : '🎬 بدا التسجيل'}
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
          </AnimatePresence>,
          document.body
        )}

        {ytMeta && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <NeonCard className="p-0">
              <div className="flex flex-col gap-4 p-6 sm:flex-row">
                <img src={ytMeta.thumbnail} alt={ytMeta.title} className="h-40 w-64 shrink-0 rounded-xl border border-white/10 object-cover" />
                <div className="min-w-0 flex-1">
                  <div className="text-lg font-bold leading-snug text-white">{ytMeta.title}</div>
                  <div className="mt-1 text-sm text-[#ff2d78]">{ytMeta.channel}</div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/45">
                    <span>{ytMeta.durationSec ? fmt(ytMeta.durationSec) : 'المدة: مجهولة (IP محجوب)'}</span>
                    <span>المصدر: {ytMeta.kind === 'live_replay' ? 'إعادة بثّ مباشر' : ytMeta.kind}</span>
                    {ytMeta.license && <span>الرخصة: {ytMeta.license}</span>}
                    <span>التوفر: {ytMeta.availability}</span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {ytMeta.downloadable ? (
                      ytMeta.kind === 'live' ? (
                        <span className="rounded-full bg-orange-500/20 px-3 py-1 text-[11px] font-bold uppercase text-orange-400">● بث مباشر حي — كنسجل من دابا</span>
                      ) : (
                        <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold uppercase text-emerald-400">عمومي — يمكن جيبو</span>
                      )
                    ) : ytMeta.needsCookies ? (
                      <span className="rounded-full bg-yellow-500/15 px-3 py-1 text-[11px] font-bold uppercase text-yellow-400">التوفر مايمكنش يتأكد من هاد السيرفر</span>
                    ) : (
                      <span className="rounded-full bg-red-500/15 px-3 py-1 text-[11px] font-bold uppercase text-red-400">مامسوحش بجيبه</span>
                    )}
                    {!ytMeta.downloadable && ytMeta.blockedReason && (
                      <span className="text-[11px] text-white/45">{ytMeta.blockedReason}</span>
                    )}
                  </div>
                  {ytMeta.kind === 'live' && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="rounded-lg border border-[#ff2d78]/40 bg-[#ff2d78]/10 px-3 py-1.5 text-xs font-bold text-[#f9a8d4]">
                        ⏱ {liveMinutes} دق × 🎞 {liveParts} جزء = {liveMinutes * liveParts} دق تسجيل
                      </span>
                      <button onClick={() => setLiveModal(true)}
                        className="rounded-lg bg-white/5 px-3 py-1.5 text-xs font-bold text-white/60 transition hover:bg-white/10">
                        ✨ بدّل الخطة
                      </button>
                    </div>
                  )}
                  <button
                    onClick={importYouTube}
                    disabled={ytImporting || downloadActive || (!ytMeta.downloadable && !ytMeta.needsCookies)}
                    className="mt-4 flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#ff8c42] to-[#ff2d78] px-5 py-2.5 text-sm font-bold uppercase tracking-wider text-white transition hover:opacity-90 disabled:opacity-40"
                  >
                    {ytImporting || downloadActive ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    {ytMeta.kind === 'live' ? 'سجل البث و جيبو' : 'جيبو للستوديو'}
                  </button>
                </div>
              </div>

              {(ytJob || downloadActive || importDone || importFailed) && (
                <div className="border-t border-white/5 bg-black/20 p-6">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-bold uppercase tracking-wider text-white/70">
                      {pipelinePhase || importDone ? 'الاستيراد كمل — معالجة AI خدامة' : importFailed ? 'فشل الاستيراد' : 'تقدم التحميل'}
                    </span>
                    <span className="text-white/50">{pipelinePhase || importDone ? 'handoff' : importFailed ? 'error' : `${dlPct}%`}</span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-white/5">
                    <motion.div
                      className={`h-full rounded-full ${importFailed ? 'bg-red-500' : 'bg-gradient-to-r from-[#b967ff] via-[#ff2d78] to-[#ff8c42] shadow-[0_0_12px_rgba(255,45,120,0.5)]'}`}
                      animate={{ width: `${pipelinePhase || importDone ? 100 : importFailed ? 100 : Math.max(dlPct, 2)}%` }}
                      transition={{ duration: 0.5 }}
                    />
                  </div>
                  <div className="mt-2 min-h-5 text-xs text-white/55">{ytJobStatus?.message ?? 'كنستنى الحالة…'}</div>
                  {importFailed && ytJobStatus?.error && (
                    <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-300">
                      {ytJobStatus.error}
                    </div>
                  )}
                  {(pipelinePhase || importDone) && (
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                      <span className="flex items-center gap-1.5 text-emerald-400">
                        <Check className="h-4 w-4" /> تسجل فالمساحة{importedVideo ? ` (${importedVideo.sizeMb} MB)` : ''}
                      </span>
                      <button onClick={() => { setDetail(null); loadDetail(ytJob!.videoId).then(() => setSection('analysis')); }}
                        className="font-bold uppercase tracking-wider text-[#b967ff] hover:text-white">
                        تبّع تحليل AI →
                      </button>
                      <button onClick={() => setSection('studio')}
                        className="font-bold uppercase tracking-wider text-[#ff2d78] hover:text-white">
                        حل ستوديو Shorts →
                      </button>
                    </div>
                  )}
                  {(() => { const dlLog = parseStages(ytJobStatus?.stagesLog); return dlLog.length > 0 ? (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-[11px] uppercase tracking-wider text-white/35">سجل التحميل</summary>
                      <div className="mt-2 max-h-40 overflow-y-auto rounded-lg bg-black/40 p-3 font-mono text-[10px] leading-relaxed text-white/50">
                        {dlLog.map((s, i) => (
                          <div key={i} className="truncate">{s.message}</div>
                        ))}
                      </div>
                    </details>
                  ) : null; })()}
                </div>
              )}
            </NeonCard>
          </motion.div>
        )}

        <NeonCard className="p-6">
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/80">كيفاش خدام هاد الخاصية و حدودها</h3>
          <ul className="space-y-2 text-sm leading-relaxed text-white/55">
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> المعلومات كتجي من oEmbed API الرسمي؛ التوفر كيتفحص بـ yt-dlp قبل أي تحميل.</li>
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> الخاص، الممول، ديال العضوات، DRM و البثوث المباشرة دابا كيرفضو — عمرو كنحيدو المصادقة ولا DRM ولا Paywall.</li>
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> الفيديوهات كيتحملو فالديسك بالقطع (.part)، فالذاكرة كتبقى ثابتة و التحميل المنقطع كيكمل من حيث وقف.</li>
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> من بعد الاستيراد الناجح، معالجة AI كتبدا تلقائياً؛ النتائج كينتظرو موافقتك فـ ستوديو Shorts.</li>
            <li className="flex gap-2"><Ban className="mt-0.5 h-4 w-4 shrink-0 text-red-400" /> IP ديال السيرفرات السحابية غالباً كيتحجب من يوتيوب. فالحالة هادي حط <span className="font-mono text-white/50">YOUTUBE_COOKIES_FILE</span> (الجلسة ديالك، غير للمحتوى ديالك) ولا استعمل الرفع المحلي — رسالة الخطأ كترشدك.</li>
          </ul>
        </NeonCard>
      </div>
    );
  }

  function renderStorageSection() {
    const d = storageData;
    const statusBadge = (v: StorageVideoT) => {
      const map: Record<string, [string, string]> = {
        none: ['مازال محلي', 'bg-white/10 text-white/60'],
        pending: ['فالطابور', 'bg-yellow-500/15 text-yellow-400'],
        uploading: ['كنيرفع…', 'bg-blue-500/15 text-blue-400'],
        uploaded: ['محفوظ خارجياً', 'bg-emerald-500/15 text-emerald-400'],
        failed: ['فشل', 'bg-red-500/15 text-red-400'],
      };
      const [label, cls] = map[v.storageStatus] ?? map.none;
      return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${cls}`}>{label}</span>;
    };
    return (
      <div className="space-y-6">
        <SectionTitle icon={Cloud} title="التخزين السحابي" subtitle="Filebase S3 — تخزين خارجي دائم، والديسك المحلي غير للمعالجة النشيطة" />

        {!d ? (
          <NeonCard className="p-8"><Loader2 className="h-6 w-6 animate-spin text-white/40" /></NeonCard>
        ) : (
          <>
            {/* connection / config */}
            <NeonCard className="p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {d.configured ? (
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15"><Check className="h-5 w-5 text-emerald-400" /></span>
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/15"><X className="h-5 w-5 text-red-400" /></span>
                  )}
                  <div>
                    <div className="text-sm font-bold text-white">
                      {d.configured ? `متصل — ${d.provider === 'filebase' ? 'Filebase' : 'Cloudflare R2'}` : 'ماشي مربوط'}
                    </div>
                    <div className="text-xs text-white/45">
                      {d.configured ? `${d.bucket} · ${d.endpoint}` : 'كلمات سر ناقصة — حط FILEBASE_ACCESS_KEY, FILEBASE_SECRET_KEY, FILEBASE_BUCKET فـ .env'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void storageRunTest()} disabled={storageTesting}
                    className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:opacity-90 disabled:opacity-40">
                    {storageTesting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} اختبار الاتصال + رفع/جلب
                  </button>
                  <button onClick={() => void loadStorage()}
                    className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold text-white/60 transition hover:bg-white/10">
                    <RefreshCw className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {d.configured && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ['ملفات مخزنة', String(d.usage.objects)],
                    ['فيديوهات', String(d.usage.videos)],
                    ['الحجم الكلي', `${d.usage.totalMb.toFixed(1)} MB`],
                    ['انقطاعات تعافات', String(d.staleReset)],
                  ].map(([label, val]) => (
                    <div key={label} className="rounded-xl border border-white/10 bg-black/30 p-3 text-center">
                      <div className="text-lg font-black text-[#ff2d78]">{val}</div>
                      <div className="text-[10px] uppercase tracking-wider text-white/45">{label}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* test result */}
              {storageTest && (
                <div className="mt-4 space-y-1.5 rounded-xl border border-white/10 bg-black/30 p-4">
                  {storageTest.steps.map((s, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs">
                      {s.ok ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />}
                      <span className="font-bold text-white/80">{s.name}</span>
                      <span className={s.ok ? 'text-white/50' : 'text-red-300'}>{s.detail}{s.ms ? ` (${s.ms}ms)` : ''}</span>
                    </div>
                  ))}
                </div>
              )}
            </NeonCard>

            {/* settings */}
            {d.configured && (
              <NeonCard className="p-6">
                <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/80">سياسة التخزين</h3>
                <div className="space-y-3">
                  <label className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-4 py-3">
                    <span className="text-sm text-white/70">رفع تلقائي للمصدر بعد المعالجة</span>
                    <input type="checkbox" checked={d.settings.storageUploadEnabled}
                      onChange={(e) => void storageAction('patch', async () => {
                        await fetch('/api/storage', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storageUploadEnabled: e.target.checked }) });
                      })}
                      className="h-5 w-5 accent-[#ff2d78]" />
                  </label>
                  <label className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-4 py-3">
                    <span className="text-sm text-white/70">حيد النسخة المحلية بعد التحقق من الرفع<br /><span className="text-[11px] text-white/40">تفرغ الديسك — pipeline كيجيب الملف من التخزين ملي يحتاجو</span></span>
                    <input type="checkbox" checked={d.settings.storageDeleteLocalAfterUpload}
                      onChange={(e) => void storageAction('patch', async () => {
                        await fetch('/api/storage', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storageDeleteLocalAfterUpload: e.target.checked }) });
                      })}
                      className="h-5 w-5 accent-[#ff2d78]" />
                  </label>
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-4 py-3">
                    <span className="text-sm text-white/70">مدة الاحتفاظ فالتخزين (0 = للأبد)</span>
                    <div className="flex items-center gap-2">
                      <input type="number" min={0} max={3650} defaultValue={d.settings.storageRetentionDays}
                        onBlur={(e) => void storageAction('patch', async () => {
                          await fetch('/api/storage', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storageRetentionDays: Number(e.target.value) || 0 }) });
                        })}
                        className="w-16 rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-center text-sm font-bold text-white outline-none" dir="ltr" />
                      <span className="text-xs text-white/40">يوم</span>
                      <button onClick={() => void storageAction('prune', async () => {
                        const r = await fetch('/api/storage', { method: 'POST' });
                        const res = await r.json();
                        notify(`الاحتفاظ: تحيدو ${res.deleted?.length ?? 0} كائن قديم`);
                      })} disabled={storageBusy === 'prune'}
                        className="rounded-lg bg-white/5 px-3 py-1.5 text-xs font-bold text-[#f9a8d4] transition hover:bg-white/10 disabled:opacity-40">
                        {storageBusy === 'prune' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'نظف دابا'}
                      </button>
                    </div>
                  </div>
                </div>
              </NeonCard>
            )}

            {/* per-video sync */}
            <NeonCard className="p-6">
              <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/80">مزامنة الفيديوهات (المصدر)</h3>
              {d.videos.length === 0 ? (
                <p className="text-sm text-white/40">مازال ماكاينش فيديوهات.</p>
              ) : (
                <div className="space-y-2">
                  {d.videos.map((v) => (
                    <div key={v.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-black/30 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold text-white">{v.filename}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-white/45">
                          {statusBadge(v)}
                          <span>{v.sizeMb} MB</span>
                          <span className={v.localExists ? 'text-emerald-400' : 'text-white/30'}>{v.localExists ? '● محلي كاين' : '○ محلي محيود'}</span>
                          {v.storageKey && <span className="font-mono text-white/35">{v.storageKey}</span>}
                          {v.storageError && <span className="text-red-300">{v.storageError}</span>}
                        </div>
                        {v.progress && v.uploading && (
                          <div className="mt-2">
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                              <div className="h-full rounded-full bg-gradient-to-r from-[#b967ff] to-[#ff2d78]" style={{ width: `${Math.max(3, v.progress.percent)}%` }} />
                            </div>
                            <div className="mt-1 text-[10px] text-white/50">
                              {v.progress.kind === 'upload' ? 'كنيرفع' : 'كنجيب'} {v.progress.percent}% · {v.progress.mb}/{v.progress.totalMb} MB
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => void storageAction(`up-${v.id}`, async () => {
                            const r = await fetch(`/api/storage/upload/${v.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
                            const res = await r.json();
                            if (!r.ok) throw new Error(res.error ?? 'فشل الرفع');
                            notify('الرفع بدا ⬆️ — تبّع التقدم هنا');
                          })}
                          disabled={storageBusy === `up-${v.id}` || v.uploading || !d.configured || !v.localExists}
                          className="flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-bold text-white/70 transition hover:bg-white/10 disabled:opacity-30">
                          {storageBusy === `up-${v.id}` || v.uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CloudUpload className="h-3.5 w-3.5" />} رفع
                        </button>
                        <button
                          onClick={() => void storageAction(`get-${v.id}`, async () => {
                            const r = await fetch('/api/storage/retrieve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ videoId: v.id }) });
                            const res = await r.json();
                            if (!r.ok) throw new Error(res.error ?? 'فشل الجلب');
                            notify(res.message);
                          })}
                          disabled={storageBusy === `get-${v.id}` || !d.configured || !v.storageKey}
                          className="flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-bold text-white/70 transition hover:bg-white/10 disabled:opacity-30">
                          {storageBusy === `get-${v.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} جلب
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </NeonCard>

            {/* stored objects */}
            <NeonCard className="p-6">
              <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/80">الملفات المخزنة فالـBucket</h3>
              {d.listingError && <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{d.listingError}</div>}
              {d.listing.length === 0 ? (
                <p className="text-sm text-white/40">{d.configured ? 'الـBucket خاوي — مازال ماكاينش ملفات.' : 'ماشي مربوط بعد.'}</p>
              ) : (
                <div className="space-y-1.5">
                  {d.listing.map((o) => (
                    <div key={o.key} className="flex items-center gap-3 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs">
                      <FileVideo className={`h-4 w-4 shrink-0 ${o.isVideo ? 'text-[#ff2d78]' : 'text-white/30'}`} />
                      <span className="min-w-0 flex-1 truncate font-mono text-white/70">{o.key}</span>
                      <span className="shrink-0 text-white/45">{o.sizeMb} MB</span>
                      <span className="shrink-0 text-white/35">{new Date(o.lastModified).toLocaleDateString()}</span>
                      <button
                        onClick={() => void storageAction(`del-${o.key}`, async () => {
                          const r = await fetch(`/api/storage/objects?key=${encodeURIComponent(o.key)}`, { method: 'DELETE' });
                          const res = await r.json();
                          if (!r.ok) throw new Error(res.error ?? 'فشل الحيد');
                          notify('الكائن تحيد من التخزين 🗑️');
                        })}
                        disabled={storageBusy === `del-${o.key}`}
                        className="shrink-0 rounded-md bg-red-500/10 p-1.5 text-red-400 transition hover:bg-red-500/20 disabled:opacity-30">
                        {storageBusy === `del-${o.key}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </NeonCard>

            {/* setup help when not configured */}
            {!d.configured && (
              <NeonCard className="p-6">
                <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/80">كيفاش تجيب الـCredentials ديال Filebase</h3>
                <ol className="list-inside list-decimal space-y-1.5 text-sm leading-relaxed text-white/55">
                  <li>سجل فـ <span className="font-mono text-[#f9a8d4]">filebase.com</span> (حساب مجاني).</li>
                  <li>من الأccount → <b>Access Keys</b> → Create Access Key — غادي يعطيك Access Key و Secret Key.</li>
                  <li>من <b>Buckets</b> → Create Bucket — سميه مثلاً <span className="font-mono">gta6-vibes</span> (اختيار File System: S3).</li>
                  <li>زيد هاد الأسطر فـ <span className="font-mono">.env</span> فالمشروع وعاود شغل السيرفر:</li>
                </ol>
                <pre className="mt-3 overflow-x-auto rounded-xl border border-white/10 bg-black/50 p-4 font-mono text-xs leading-relaxed text-white/70" dir="ltr">{`FILEBASE_ACCESS_KEY=...your-access-key...
FILEBASE_SECRET_KEY=...your-secret-key...
FILEBASE_BUCKET=gta6-vibes
# FILEBASE_ENDPOINT=https://s3.filebase.com   (اختياري — هادا الافتراضي)`}</pre>
              </NeonCard>
            )}
          </>
        )}
      </div>
    );
  }

  function renderTelegramSection() {
    const st = tgData?.status;
    const clips = tgData?.clips ?? [];
    const cfg = tgData?.settings;
    const tgStatusBadge = (v: TgClipT) => {
      const map: Record<string, [string, string]> = {
        pending: ['فالطابور', 'bg-yellow-500/15 text-yellow-400'],
        uploading: ['كنيرفع…', 'bg-blue-500/15 text-blue-400'],
        stored: ['مخزن ✅', 'bg-emerald-500/15 text-emerald-400'],
        failed: ['فشل', 'bg-red-500/15 text-red-400'],
      };
      const [label, cls] = map[v.status] ?? map.pending;
      return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${cls}`}>{label}</span>;
    };
    const kindBadge = (k: string) => {
      const map: Record<string, [string, string]> = {
        main: ['أساسية', 'bg-[#b967ff]/20 text-[#d0a4ff]'],
        wild: ['WILD', 'bg-[#ff2d78]/20 text-[#ff8fb0]'],
        romance: ['رومانس', 'bg-pink-500/15 text-pink-300'],
        tips: ['TIPS', 'bg-[#ff8c42]/20 text-[#ffb37d]'],
      };
      const [label, cls] = map[k] ?? ['?', 'bg-white/10 text-white/60'];
      return <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase ${cls}`}>{label}</span>;
    };
    return (
      <div className="space-y-6">
        <SectionTitle icon={Send} title="تيليجرام سحابي" subtitle="TCSE — تخزين الكليبات فتيليجرام بأجزاء 19MB، والديسك يبقى خاوي. اختياري 100%: مطفي افتراضياً، والسيرفر خدام عادي بلا بيه." />

        {!st || !cfg ? (
          <NeonCard className="p-8"><Loader2 className="h-6 w-6 animate-spin text-white/40" /></NeonCard>
        ) : (
          <>
            {/* ── master toggle (ON-DEMAND) ── */}
            <NeonCard className="p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${st.enabled ? 'bg-emerald-500/15' : 'bg-white/5'}`}>
                    {st.enabled ? <HardDrive className="h-6 w-6 text-emerald-400" /> : <CloudOff className="h-6 w-6 text-white/40" />}
                  </span>
                  <div>
                    <div className="text-base font-black text-white">
                      Telegram Cloud Storage: {st.enabled ? 'ON 🟢' : 'OFF ⚪'}
                    </div>
                    <div className="text-xs text-white/45">
                      {st.enabled
                        ? 'الكليبات الجديدة غادي تتقطع لأجزاء 19MB وترفع لتيليجرام، والأصل المحلي يتحيد بعد التحقق'
                        : 'مطفي — السيرفر خدام بالضبط كيما قبل (صفر تغيير فالسلوك)'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => {
                    const msg = st.enabled
                      ? 'غادي تطفي التخزين السحابي — السيرفر يبقى خدام عادي. مكمل؟'
                      : 'غادي تشعل تخزين تيليجرام: الكليبات الجديدة غادي ترفع لأجزاء فتيليجرام. مكمل؟';
                    if (!window.confirm(msg)) return;
                    void tgAction('toggle', { action: 'toggle', enabled: !st.enabled }, st.enabled ? 'التخزين تطفى ⚪' : 'التخزين شعل 🟢');
                  }}
                  disabled={tgBusy === 'toggle'}
                  className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-black uppercase tracking-wider text-white transition disabled:opacity-40 ${
                    st.enabled ? 'bg-gradient-to-r from-red-500 to-[#ff2d78] hover:opacity-90' : 'bg-gradient-to-r from-[#b967ff] to-[#ff2d78] hover:opacity-90'
                  }`}>
                  {tgBusy === 'toggle' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {st.enabled ? 'طفي' : 'شعل'}
                </button>
              </div>

              {/* connection */}
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['بوت التخزين', st.connection?.ok ? `@${st.connection.username ?? ''}` : (st.connection?.error ?? 'غير مربوط'), st.connection?.ok],
                  ['محادثة التخزين', cfg.tgChatId ? cfg.tgChatId : 'ماشي مربوطة', Boolean(cfg.tgChatId)],
                  ['بوت التحكم', st.controlBot.running ? 'خدام 🟢' : (st.controlBot.configured ? 'مربوط (ماشي شغال)' : 'غير مربوط'), st.controlBot.running],
                  ['محادثة المدير', cfg.tgAdminChatId ? cfg.tgAdminChatId : 'صيفط /start للبوت', Boolean(cfg.tgAdminChatId)],
                ].map(([label, val, ok]) => (
                  <div key={String(label)} className="rounded-xl border border-white/10 bg-black/30 p-3">
                    <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/45">
                      {ok ? <Check className="h-3 w-3 text-emerald-400" /> : <X className="h-3 w-3 text-red-400" />} {label}
                    </div>
                    <div className={`mt-0.5 truncate font-mono text-xs ${ok ? 'text-white/80' : 'text-yellow-300/80'}`} dir="ltr">{String(val)}</div>
                  </div>
                ))}
              </div>
            </NeonCard>

            {/* ── pairing instructions ── */}
            {(!cfg.tgChatId || !st.connection?.ok) && (
              <NeonCard className="p-6">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white/80"><MessagesSquare className="h-4 w-4 text-[#ff2d78]" /> ربط تيليجرام (خطوتين)</h3>
                <ol className="list-inside list-decimal space-y-1.5 text-sm leading-relaxed text-white/55">
                  <li>حل تيليجرام وصيفط <span className="font-mono text-[#f9a8d4]">/start</span> لبوت التخزين <span className="font-mono text-[#f9a8d4]">@gtaviclup_bot</span> (ولا لمجموعة وحدة والبوت عضو فيها).</li>
                  <li>رجع هنا ودوز «رصد المحادثة» — الاستوديو غادي يلقى chat_id ويسجلها بوحدو.</li>
                </ol>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={() => void tgAction('pair', { action: 'pair' }, 'تم الربط ✅')}
                    disabled={tgBusy === 'pair'}
                    className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:opacity-90 disabled:opacity-40">
                    {tgBusy === 'pair' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} رصد المحادثة
                  </button>
                  <button onClick={() => void loadTg()} className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold text-white/60 transition hover:bg-white/10">
                    <RefreshCw className="h-4 w-4" />
                  </button>
                </div>
              </NeonCard>
            )}

            {/* ── stats ── */}
            <NeonCard className="p-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  ['كليبات مخزنة', `${st.counts.storedClips}/${st.counts.clips}`],
                  ['أجزاء (chunks)', String(st.counts.chunks)],
                  ['الحجم المخزن', `${st.counts.storedBytesMb} MB`],
                  ['فاشلين', String(st.counts.failed)],
                  ['الديسك الحر', `${st.diskFreeGb} GB`],
                ].map(([label, val]) => (
                  <div key={label} className="rounded-xl border border-white/10 bg-black/30 p-3 text-center">
                    <div className="text-lg font-black text-[#ff2d78]">{val}</div>
                    <div className="text-[10px] uppercase tracking-wider text-white/45">{label}</div>
                  </div>
                ))}
              </div>

              {/* live transfers */}
              {st.transfers.length > 0 && (
                <div className="mt-4 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-white/60">نقل نشيط</h4>
                  {st.transfers.map((t) => (
                    <div key={t.ref} className="rounded-xl border border-white/10 bg-black/30 p-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono text-white/70" dir="ltr">{t.ref}</span>
                        <span className="text-white/50">{t.kindOp === 'upload' ? '⬆️ رفع' : '⬇️ استرجاع'} {t.percent}% · {t.chunksDone}/{t.chunksTotal}</span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-gradient-to-r from-[#b967ff] to-[#ff2d78] transition-all" style={{ width: `${Math.max(3, t.percent)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* actions */}
              <div className="mt-4 flex flex-wrap gap-2">
                <button onClick={() => void tgRunTest()} disabled={tgTesting}
                  className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:opacity-90 disabled:opacity-40">
                  {tgTesting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} اختبار رفع/جلب (SHA-256)
                </button>
                <button onClick={() => void tgAction('retry', { action: 'retry' }, 'عاود الفاشلين ✅')} disabled={tgBusy === 'retry'}
                  className="flex items-center gap-2 rounded-xl bg-white/5 px-4 py-2 text-xs font-bold text-white/70 transition hover:bg-white/10 disabled:opacity-40">
                  {tgBusy === 'retry' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} عاود الفاشلين ({st.counts.failed})
                </button>
                <button onClick={() => void tgAction('recover', { action: 'recover' }, 'تعافى الانقطاعات ✅')} disabled={tgBusy === 'recover'}
                  className="flex items-center gap-2 rounded-xl bg-white/5 px-4 py-2 text-xs font-bold text-white/70 transition hover:bg-white/10 disabled:opacity-40">
                  {tgBusy === 'recover' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />} تعافي الانقطاعات
                </button>
                <button onClick={() => void tgAction('prune', { action: 'prune' }, 'التنظيف كمّل ✅')} disabled={tgBusy === 'prune'}
                  className="flex items-center gap-2 rounded-xl bg-white/5 px-4 py-2 text-xs font-bold text-white/70 transition hover:bg-white/10 disabled:opacity-40">
                  {tgBusy === 'prune' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} نظف حسب المدة
                </button>
                <button onClick={() => void tgAction(st.controlBot.running ? 'bot-stop' : 'bot-start', { action: st.controlBot.running ? 'bot-stop' : 'bot-start' }, 'تسجل ✅')}
                  disabled={tgBusy === 'bot-start' || tgBusy === 'bot-stop'}
                  className="flex items-center gap-2 rounded-xl bg-white/5 px-4 py-2 text-xs font-bold text-white/70 transition hover:bg-white/10 disabled:opacity-40">
                  <MessagesSquare className="h-4 w-4" /> {st.controlBot.running ? 'وقف بوت التحكم' : 'شغل بوت التحكم'}
                </button>
              </div>

              {/* test result */}
              {tgTest && (
                <div className="mt-4 space-y-1.5 rounded-xl border border-white/10 bg-black/30 p-4">
                  {tgTest.steps.map((s, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs">
                      {s.ok ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />}
                      <span className="font-bold text-white/80">{s.name}</span>
                      <span className={s.ok ? 'text-white/50' : 'text-red-300'}>{s.detail}{s.ms ? ` (${s.ms}ms)` : ''}</span>
                    </div>
                  ))}
                </div>
              )}
            </NeonCard>

            {/* ── policy config ── */}
            <NeonCard className="p-6">
              <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/80">سياسة التخزين</h3>
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-4 py-3">
                  <span className="text-sm text-white/70">حجم الجزء (MB) — 19 هو الحد الآمن للتحميل من Bot API</span>
                  <input type="number" min={1} max={19} defaultValue={cfg.tgChunkSizeMb}
                    onBlur={(e) => void tgPatch({ tgChunkSizeMb: Number(e.target.value) || 19 })}
                    className="w-16 rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-center text-sm font-bold text-white outline-none" dir="ltr" />
                </div>
                <label className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-4 py-3">
                  <span className="text-sm text-white/70">حيد النسخة المحلية بعد التحقق الكامل<br /><span className="text-[11px] text-white/40">الأصل يتحيد فقط منين كل الأجزاء يتحققو عند تيليجرام</span></span>
                  <input type="checkbox" checked={cfg.tgDeleteLocalAfterUpload}
                    onChange={(e) => void tgPatch({ tgDeleteLocalAfterUpload: e.target.checked })}
                    className="h-5 w-5 accent-[#ff2d78]" />
                </label>
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-4 py-3">
                  <span className="text-sm text-white/70">مدة الاحتفاظ فتيليجرام (0 = للأبد)</span>
                  <div className="flex items-center gap-2">
                    <input type="number" min={0} max={3650} defaultValue={cfg.tgRetentionDays}
                      onBlur={(e) => void tgPatch({ tgRetentionDays: Number(e.target.value) || 0 })}
                      className="w-16 rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-center text-sm font-bold text-white outline-none" dir="ltr" />
                    <span className="text-xs text-white/40">يوم</span>
                  </div>
                </div>
              </div>
            </NeonCard>

            {/* ── history: stored clips ── */}
            <NeonCard className="p-6">
              <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/80">سجل التخزين ({clips.length})</h3>
              {clips.length === 0 ? (
                <p className="text-sm text-white/40">{st.enabled ? 'السجل خاوي — أول كليب جديد غادي يظهر هنا.' : 'الميزة مطفية — شعلها باش تبدا.'}</p>
              ) : (
                <div className="space-y-2">
                  {clips.map((c) => (
                    <div key={c.id} className="rounded-xl border border-white/10 bg-black/30 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            {kindBadge(c.kind)}
                            <span className="truncate text-sm font-bold text-white">{c.filename}</span>
                            {tgStatusBadge(c)}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-white/45">
                            <span>{c.sizeMb} MB</span>
                            <span>أجزاء {c.uploadedChunks}/{c.totalChunks}</span>
                            <span className="font-mono text-white/30" dir="ltr">sha256:{c.sha256.slice(0, 12)}…</span>
                            <span className={c.localDeleted ? 'text-emerald-400' : 'text-white/30'}>{c.localDeleted ? '● المحلي محيود' : '● المحلي كاين'}</span>
                            {c.restoredPath && <span className="text-blue-300">↩ مسترجع للنشر</span>}
                            {c.error && <span className="text-red-300">{c.error}</span>}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button onClick={() => void tgAction(`restore-${c.id}`, { action: 'restore', kind: c.kind, clipId: c.clipId }, 'الاسترجاع بدا ⬇️ — تبع التقدم هنا')}
                            disabled={tgBusy === `restore-${c.id}` || c.status !== 'stored'}
                            className="flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-bold text-white/70 transition hover:bg-white/10 disabled:opacity-30">
                            {tgBusy === `restore-${c.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} استرجاع
                          </button>
                          <button onClick={() => void tgAction(`del-local-${c.id}`, { action: 'delete-local', kind: c.kind, clipId: c.clipId }, 'النسخة المحلية تحيدات 🧹')}
                            disabled={tgBusy === `del-local-${c.id}` || c.status !== 'stored' || c.localDeleted}
                            className="flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-bold text-white/70 transition hover:bg-white/10 disabled:opacity-30">
                            {tgBusy === `del-local-${c.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CloudUpload className="h-3.5 w-3.5" />} حيد المحلي
                          </button>
                          <button onClick={() => { if (window.confirm('مسح نهائي: الأجزاء من تيليجرام + السجلات؟')) void tgAction(`purge-${c.id}`, { action: 'purge', kind: c.kind, clipId: c.clipId }, 'تسحب ✅'); }}
                            disabled={tgBusy === `purge-${c.id}`}
                            className="shrink-0 rounded-lg bg-red-500/10 p-1.5 text-red-400 transition hover:bg-red-500/20 disabled:opacity-30">
                            {tgBusy === `purge-${c.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>
                      {/* per-chunk strip */}
                      {c.chunks.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {c.chunks.map((ch) => (
                            <span key={ch.index} title={`part_${String(ch.index).padStart(3, '0')} · ${ch.status} · ${(ch.sizeBytes / 1024 / 1024).toFixed(1)}MB${ch.error ? ' · ' + ch.error : ''}`}
                              className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${
                                ch.status === 'uploaded' ? 'bg-emerald-500/15 text-emerald-400' :
                                ch.status === 'uploading' ? 'bg-blue-500/15 text-blue-400' :
                                ch.status === 'failed' ? 'bg-red-500/15 text-red-400' : 'bg-white/10 text-white/40'
                              }`} dir="ltr">
                              p{String(ch.index).padStart(3, '0')}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </NeonCard>

            {/* ── logs ── */}
            <NeonCard className="p-6">
              <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/80">السجل المفصل</h3>
              {st.logs.length === 0 ? (
                <p className="text-sm text-white/40">مازال ماكاينش أحداث.</p>
              ) : (
                <div className="space-y-1 font-mono text-[11px]" dir="rtl">
                  {st.logs.map((l, i) => (
                    <div key={i} className={`flex gap-2 rounded px-2 py-0.5 ${
                      l.level === 'err' ? 'bg-red-500/10 text-red-300' :
                      l.level === 'ok' ? 'bg-emerald-500/10 text-emerald-300' :
                      l.level === 'warn' ? 'bg-yellow-500/10 text-yellow-300' : 'text-white/50'
                    }`}>
                      <span className="shrink-0 text-white/30" dir="ltr">{new Date(l.ts).toLocaleTimeString()}</span>
                      <span className="shrink-0 text-white/35" dir="ltr">[{l.clipRef}]</span>
                      <span className="min-w-0 flex-1">{l.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </NeonCard>

            {/* ── setup help ── */}
            <NeonCard className="p-6">
              <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/80">كيفاش خدمة النظام خدامة</h3>
              <ol className="list-inside list-decimal space-y-1.5 text-sm leading-relaxed text-white/55">
                <li>شعل <b>Telegram Cloud Storage</b> من الزر فوق — بدون هاد الخطوة ما كيتغير والو.</li>
                <li>صيفط <span className="font-mono text-[#f9a8d4]">/start</span> لـ<b>@gtaviclup_bot</b> ودوز «رصد المحادثة» (محادثة التخزين).</li>
                <li>صيفط <span className="font-mono text-[#f9a8d4]">/start</span> لـ<b>@gtavis_bot</b> — هادا بوت التحكم: قائمة بأزرار + أوامر AI مباشرة من تيليجرام.</li>
                <li>الكليبات الجديدة تتقطع لأجزاء 19MB وترفع بترتيبها (part_001, part_002 …) مع SHA-256 لكل جزء.</li>
                <li>منين النشر يطلب الفيديو: يجيب الأجزاء بالترتيب، يتحقق من SHA-256 الكامل، وينشر — ومن بعد يحيد النسخة المسترجعة.</li>
              </ol>
              <pre className="mt-3 overflow-x-auto rounded-xl border border-white/10 bg-black/50 p-4 font-mono text-xs leading-relaxed text-white/70" dir="ltr">{`# .env (تقدر تبدلها من هنا ولا من الإعدادات)
TELEGRAM_STORAGE_ENABLED=false   # OFF افتراضياً
TELEGRAM_BOT_TOKEN=***  (بوت التخزين @gtaviclup_bot)
TELEGRAM_CONTROL_BOT_TOKEN=***  (بوت التحكم @gtavis_bot)
TELEGRAM_CHAT_ID=                # كيتعبى تلقائياً بعد الربط
TELEGRAM_CHUNK_SIZE_MB=19`}</pre>
            </NeonCard>
          </>
        )}
      </div>
    );
  }

  function renderSettingsSection() {
    if (!settings) return <NeonCard className="p-8"><Loader2 className="h-6 w-6 animate-spin text-white/40" /></NeonCard>;
    const num = (label: string, key: keyof SettingsT, min: number, max: number, hint: string) => (
      <div className="flex items-center justify-between gap-4 py-3">
        <div>
          <div className="text-sm font-semibold text-white">{label}</div>
          <div className="text-xs text-white/40">{hint}</div>
        </div>
        <input
          type="number" min={min} max={max} defaultValue={settings[key] as number}
          onBlur={(e) => {
            const v = Math.max(min, Math.min(max, Number(e.target.value)));
            void saveSettings({ [key]: v } as Partial<SettingsT>);
          }}
          className="w-24 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-[#b967ff] focus:outline-none"
        />
      </div>
    );
    return (
      <div className="space-y-6">
        <SectionTitle icon={Settings2} title="الإعدادات" subtitle="المعالجة، موديلات AI، العلامة و التخزين" />
        <div className="grid gap-6 lg:grid-cols-2">
          <NeonCard className="p-6">
            <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/80">المعالجة</h3>
            {num('أقصر مدة قصّة', 'clipMinDuration', 5, 60, 'ثواني — أقصر Short مسموح')}
            {num('أطول مدة قصّة', 'clipMaxDuration', 10, 90, 'ثواني — أطول Short مسموح')}
            {num('حجم القطعة', 'chunkSeconds', 60, 3600, 'قطع منطقية للتسجيلات الطويلة')}
            {num('حساسية المشاهد', 'sceneThreshold', 10, 80, 'حساسية تغيير المشاهد (×0.01)')}
            {num('أقصى قصّات لكل فيديو', 'maxClips', 1, 20, 'أحسن اللحظات بلا تداخل')}
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">الترجمة النصية</div>
                <div className="text-xs text-white/40">حرق ترجمات .srt إلا كانو (اختياري)</div>
              </div>
              <button
                onClick={() => void saveSettings({ subtitlesEnabled: !settings.subtitlesEnabled })}
                className={`rounded-full px-4 py-1.5 text-xs font-bold uppercase ${settings.subtitlesEnabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-white/10 text-white/40'}`}>
                {settings.subtitlesEnabled ? 'خدام' : 'واقف'}
              </button>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">ترجمة متزامنة كلمة بكلمة 🎬</div>
                <div className="text-xs text-white/40">faster-whisper كيحلل الصوت ويحرق كابشن عربي/إنجليزي متزامن — قاعدة كلمات من clips-studio</div>
              </div>
              <button
                onClick={() => void saveSettings({ captionsEnabled: !(settings.captionsEnabled ?? true) })}
                className={`rounded-full px-4 py-1.5 text-xs font-bold uppercase ${(settings.captionsEnabled ?? true) ? 'bg-emerald-500/20 text-emerald-400' : 'bg-white/10 text-white/40'}`}>
                {(settings.captionsEnabled ?? true) ? 'خدام' : 'واقف'}
              </button>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">الإطار الطولي</div>
                <div className="text-xs text-white/40">crop = تقص مركزي (كلوز أب) · blur = الإطار كامل فوق خلفية مبلورة (fit_blur من clips-studio)</div>
              </div>
              <select
                value={settings.verticalFraming === 'crop' ? 'crop' : 'blur'}
                onChange={(e) => void saveSettings({ verticalFraming: e.target.value as 'crop' | 'blur' })}
                className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:outline-none">
                <option value="blur">كل الإطار + بلور فالجوانب (افتراضي ديما)</option>
                <option value="crop">تقص مركزي زوم</option>
              </select>
            </div>
          </NeonCard>
          <NeonCard className="p-6">
            <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/80">المخرجات و العلامة</h3>
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">نص العلامة المائية</div>
                <div className="text-xs text-white/40">كيتحرق تحت على اليمين فكل Short</div>
              </div>
              <input
                type="text" defaultValue={settings.watermarkText}
                onBlur={(e) => void saveSettings({ watermarkText: e.target.value })}
                className="w-40 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-[#b967ff] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">مقاس الفيديو</div>
                <div className="text-xs text-white/40">طولي للـ Shorts، ولا عرضي/مربع حسب المنصة</div>
              </div>
              <select
                value={settings.outputWidth === 1080 && settings.outputHeight === 1920 ? '916'
                  : settings.outputWidth === 1080 && settings.outputHeight === 1080 ? '11'
                  : settings.outputWidth === 1920 && settings.outputHeight === 1080 ? '169' : 'custom'}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '916') void saveSettings({ outputWidth: 1080, outputHeight: 1920 });
                  else if (v === '11') void saveSettings({ outputWidth: 1080, outputHeight: 1080 });
                  else if (v === '169') void saveSettings({ outputWidth: 1920, outputHeight: 1080 });
                }}
                className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:outline-none">
                <option value="916">طولي · Shorts 9:16 (1080×1920)</option>
                <option value="11">مربع 1:1 (1080×1080)</option>
                <option value="169">عرضي 16:9 (1920×1080)</option>
                {(() => {
                  const w = settings.outputWidth as number, h = settings.outputHeight as number;
                  const preset = (w === 1080 && h === 1920) || (w === 1080 && h === 1080) || (w === 1920 && h === 1080);
                  return preset ? null : <option value="custom">مخصص ({w}×{h})</option>;
                })()}
              </select>
            </div>
            {num('عرض المخرجات', 'outputWidth', 540, 1920, 'متقدم — الهدف ديال التأطير')}
            {num('طول المخرجات', 'outputHeight', 960, 1920, 'متقدم — الهدف ديال التأطير')}
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">جودة الضغط</div>
                <div className="text-xs text-white/40">H.264 CRF / preset ديال x264</div>
              </div>
              <select
                defaultValue={settings.quality}
                onChange={(e) => void saveSettings({ quality: e.target.value })}
                className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:outline-none">
                <option value="fast">سريع (CRF 26)</option>
                <option value="balanced">متوازن (CRF 21) · مقترح</option>
                <option value="high">عالي HD (CRF 18)</option>
              </select>
            </div>
            {num('تنقيف الملفات المؤقتة من بعد', 'cleanupTmpHours', 1, 168, 'سوايع — تنظيف تلقائي')}
          </NeonCard>
          <NeonCard className="p-6 lg:col-span-2">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white/80">
              <BrainCircuit className="h-4 w-4 text-[#b967ff]" /> محرك الذكاء الاصطناعي (Gemini)
            </h3>
            <div className="mb-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">طبقة AI</div>
                <div className="text-xs text-white/40">وقفها لمعالجة استدلالية بـ FFmpeg فقط</div>
              </div>
              <button
                onClick={() => void saveSettings({ aiEnabled: !settings.aiEnabled })}
                className={`rounded-full px-4 py-1.5 text-xs font-bold uppercase ${settings.aiEnabled ? 'bg-[#b967ff]/20 text-[#b967ff]' : 'bg-white/10 text-white/40'}`}>
                {settings.aiEnabled ? 'خدّام' : 'واقف'}
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">موديل النص (العناوين)</div>
                <input type="text" defaultValue={settings.glmTextModel}
                  onBlur={(e) => void saveSettings({ glmTextModel: e.target.value })}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-[#b967ff] focus:outline-none" />
              </div>
              <div>
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">موديل الرؤية (تقييم اللقطات)</div>
                <input type="text" defaultValue={settings.glmVisionModel}
                  onBlur={(e) => void saveSettings({ glmVisionModel: e.target.value })}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-[#b967ff] focus:outline-none" />
              </div>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-white/35">
              تم ربط الاستوديو بمحرك الذكاء الاصطناعي المباشر على السيرفر (<span className="font-mono text-white/50">gemini-helium</span>) لتحليل اللقطات، توليد العناوين والهاشتاغات، البحث والتعلم، والتحكم الكامل عبر الترمينال (<span className="font-mono text-white/50">/ai</span>) وتيليجرام.
            </p>
          </NeonCard>
          <NeonCard className="p-6 lg:col-span-2">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white/80">
              <Globe className="h-4 w-4 text-[#42c8ff]" /> خيارات المتصفح (Brows)
            </h3>
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">كارت Brows فلوحة القيادة</div>
                <div className="text-xs text-white/40">إظهار ولا إخفاء الكارت فالصفحة الرئيسية</div>
              </div>
              <button
                onClick={() => void saveSettings({ browsDashboard: !(settings.browsDashboard ?? true) })}
                className={`rounded-full px-4 py-1.5 text-xs font-bold uppercase ${(settings.browsDashboard ?? true) ? 'bg-[#42c8ff]/20 text-[#42c8ff]' : 'bg-white/10 text-white/40'}`}>
                {(settings.browsDashboard ?? true) ? 'ظاهر' : 'مخفي'}
              </button>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">كلمة البحث الافتراضية</div>
                <div className="text-xs text-white/40">كتعمر أوتوماتيك فمدير المتصفح</div>
              </div>
              <input type="text" defaultValue={settings.browsQuery ?? 'gta 6'}
                onBlur={(e) => void saveSettings({ browsQuery: e.target.value })}
                className="w-40 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-[#42c8ff] focus:outline-none" />
            </div>
          </NeonCard>
          <NeonCard className="p-6 lg:col-span-2">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white/80">
              <Cloud className="h-4 w-4 text-[#b967ff]" /> التخزين الخارجي — Filebase S3
            </h3>
            <div className="mb-4 grid gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">Access Key</div>
                <AutoSaveInput mono placeholder="من filebase.com → Access Keys"
                  value={settings.storageAccessKey ?? ''}
                  onSave={(v) => void saveSettings({ storageAccessKey: v })} />
              </div>
              <div>
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">Secret Key</div>
                <AutoSaveInput mono type="password" placeholder="السر ديال الـAccess Key"
                  value={settings.storageSecretKey ?? ''}
                  onSave={(v) => void saveSettings({ storageSecretKey: v })} />
              </div>
              <div>
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">Bucket</div>
                <AutoSaveInput mono placeholder="مثلاً gta6-vibes"
                  value={settings.storageBucket ?? ''}
                  onSave={(v) => void saveSettings({ storageBucket: v })} />
              </div>
              <div>
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">Endpoint (اختياري)</div>
                <AutoSaveInput mono placeholder="https://s3.filebase.com"
                  value={settings.storageEndpoint ?? ''}
                  onSave={(v) => void saveSettings({ storageEndpoint: v })} />
              </div>
            </div>
            <p className="text-xs leading-relaxed text-white/35">
              الكي كيتخزن فالسيرفر فقط و عمرو كيتعرض كامل — كيبان مغطي (••••) فالواجهة. إلا خليتي الحقل خاوي، السيرفر كيقرا من <span className="font-mono text-white/50">.env</span>. بعد الحفظ جرب الاتصال من تاب <b>التخزين السحابي</b>.
            </p>
          </NeonCard>
          <NeonCard className="p-6 lg:col-span-2">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white/80">
              <Youtube className="h-4 w-4 text-[#ff8c42]" /> ربط قناة يوتوب و النشر التلقائي
            </h3>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 px-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">حالة الربط</div>
                <div className="text-xs text-white/40">
                  {ytChannelInfo ? <span className="text-emerald-400">القناة مربوطة: {ytChannelInfo.title}</span> : 'مازال ماكاينش ربط — دخل بيانات OAuth و جرب الفحص'}
                </div>
              </div>
              <button onClick={() => void checkChannel()} disabled={ytChecking}
                className="flex items-center gap-2 rounded-lg border border-[#ff8c42]/50 px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#ff8c42] disabled:opacity-40">
                {ytChecking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} جرب الاتصال
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">Client ID</div>
                <AutoSaveInput mono placeholder="xxxx.apps.googleusercontent.com"
                  value={settings.ytClientId}
                  onSave={(v) => void saveSettings({ ytClientId: v })} />
              </div>
              <div>
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">Client Secret</div>
                <AutoSaveInput mono type="password" placeholder="GOCSPX-…"
                  value={settings.ytClientSecret}
                  onSave={(v) => void saveSettings({ ytClientSecret: v })} />
              </div>
              <div className="sm:col-span-2">
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">Refresh Token (scope: youtube.upload)</div>
                <AutoSaveInput mono type="password" placeholder="1//0g…"
                  value={settings.ytRefreshToken}
                  onSave={(v) => void saveSettings({ ytRefreshToken: v })} />
              </div>
              <div>
                <div className="mb-1 text-xs uppercase tracking-wider text-white/40">حالة الفيديوهات المنشورة</div>
                <select defaultValue={settings.ytPrivacy}
                  onChange={(e) => void saveSettings({ ytPrivacy: e.target.value as SettingsT['ytPrivacy'] })}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:outline-none">
                  <option value="public">عام (public)</option>
                  <option value="unlisted">غير مسجل (unlisted)</option>
                  <option value="private">خاص (private)</option>
                </select>
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-white">النشر التلقائي</div>
                  <div className="text-xs text-white/40">نشر الـ Shorts بوحدو بعد التحليل — بلا انتظار الموافقة</div>
                </div>
                <button
                  onClick={() => void saveSettings({ ytAutoPublish: !settings.ytAutoPublish })}
                  className={`rounded-full px-4 py-1.5 text-xs font-bold uppercase ${settings.ytAutoPublish ? 'bg-[#ff8c42]/20 text-[#ff8c42]' : 'bg-white/10 text-white/40'}`}>
                  {settings.ytAutoPublish ? 'خدّام' : 'واقف'}
                </button>
              </div>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-white/35">
              كيفاش تجيب المفاتيح: Google Cloud Console ← مشروع جديد ← تفعيل <span className="font-mono text-white/50">YouTube Data API v3</span> ← OAuth consent screen ← Client ID ديال Desktop ← و من بعد ولّد Refresh Token بالـ scope <span className="font-mono text-white/50">youtube.upload</span>. النشر كيستعمل حصة الـ uploads ديال قناتك.
            </p>
          </NeonCard>
        </div>
        <p className="text-xs text-white/35">التعديلات كيتسجلو تلقائياً. الإعدادات الجداد كتطبق على المعالجة الجاية.</p>
      </div>
    );
  }

  /* ─────────── layout (RTL Sidebar + Compact Top Bar + Mobile Drawer) ─────────── */

  const selectSection = useCallback((id: SectionId) => {
    setSection(id);
    setMobileNavOpen(false);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const renderSidebarNav = () => (
    <div className="space-y-5">
      {SECTION_GROUPS.map((group) => {
        const items = SECTIONS.filter((s) => s.group === group.id);
        return (
          <div key={group.id}>
            <div className="mb-1.5 px-3 text-[10px] font-bold tracking-wider text-white/35">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {items.map((s) => {
                const active = section === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => selectSection(s.id)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-right text-[13px] font-semibold transition ${
                      active
                        ? 'bg-gradient-to-l from-[#ff2d78]/25 via-[#b967ff]/15 to-transparent text-white ring-1 ring-[#ff2d78]/40'
                        : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <s.icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#ff5fa2]' : 'text-white/45'}`} />
                    <span className="truncate">{s.label}</span>
                    {s.id === 'studio' && pendingClips.length > 0 && (
                      <span className="mr-auto rounded-full bg-[#ff8c42] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        {pendingClips.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  const activeSectionMeta = SECTIONS.find((s) => s.id === section);

  return (
    <div className="min-h-screen bg-[#0a0714] text-white" dir="rtl">
      {/* Subtle Vice-style sunset backdrop */}
      <div
        className="pointer-events-none fixed inset-0 bg-cover bg-center opacity-20"
        style={{ backgroundImage: 'url(/gta6-bg.jpg)' }}
      />
      <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#0a0714]/85 via-[#0a0714]/75 to-[#0a0714]/95" />
      <div
        className="pointer-events-none fixed inset-0 opacity-40"
        style={{
          background:
            'radial-gradient(640px 320px at 85% 0%, rgba(185,103,255,0.16), transparent), radial-gradient(620px 300px at 12% 8%, rgba(255,45,120,0.14), transparent)',
        }}
      />

      {/* ── compact sticky top bar ── */}
      <header className="sticky top-0 z-40 h-16 border-b border-white/[0.08] bg-[#0b0716]/88 backdrop-blur-xl">
        <div className="flex h-full items-center gap-3 px-4 sm:px-6">
          {/* mobile drawer toggle */}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="فتح القائمة"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/80 transition hover:bg-white/10 lg:hidden"
          >
            <Menu className="h-4.5 w-4.5" />
          </button>

          {/* brand */}
          <Link href="/go-studio" className="flex shrink-0 items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#b967ff] via-[#ff2d78] to-[#ff8c42] font-black shadow-[0_0_20px_rgba(255,45,120,0.35)]">
              <span className="text-base">6</span>
            </div>
            <div className="hidden sm:block">
              <div className="bg-gradient-to-r from-[#ff5fa2] via-[#ff2d78] to-[#ff8c42] bg-clip-text text-xs font-black tracking-[0.16em] text-transparent">
                GTA 6 VIBES AI
              </div>
              <div className="text-[10px] text-white/40">{activeSectionMeta?.label ?? 'الاستوديو'}</div>
            </div>
          </Link>

          {/* module switcher (desktop) */}
          <nav className="mr-2 hidden items-center gap-1.5 md:flex">
            <Link
              href="/go-studio"
              className="rounded-full bg-gradient-to-r from-[#ff2d78] to-[#ff8c42] px-3.5 py-1.5 text-[11px] font-bold text-white shadow-[0_0_16px_rgba(255,45,120,0.28)]"
            >
              الاستوديو
            </Link>
            <Link
              href="/romance"
              className="flex items-center gap-1.5 rounded-full border border-[#ff5fa2]/35 bg-[#ff2d78]/10 px-3.5 py-1.5 text-[11px] font-bold text-[#ff9cc0] transition hover:border-[#ff5fa2] hover:bg-[#ff2d78]/20 hover:text-white"
            >
              <Heart className="h-3 w-3 fill-current" /> Romance
            </Link>
            <Link
              href="/learning"
              className="flex items-center gap-1.5 rounded-full border border-[#b967ff]/35 bg-[#b967ff]/10 px-3.5 py-1.5 text-[11px] font-bold text-[#cfa0ff] transition hover:border-[#b967ff] hover:bg-[#b967ff]/20 hover:text-white"
            >
              مهارة وتعلم
            </Link>
          </nav>

          {/* right/end controls */}
          <div className="mr-auto flex items-center gap-2">
            <div className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[10px] font-bold text-white/60 sm:flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connState === 'online'
                    ? 'bg-emerald-400'
                    : connState === 'connecting'
                      ? 'animate-pulse bg-amber-400'
                      : 'bg-red-400'
                }`}
              />
              {connState === 'online' ? 'متصل' : connState === 'connecting' ? 'جارٍ الاتصال…' : 'انقطع'}
            </div>

            {(bgBusy || stats?.pipelineBusy) && (
              <div className="hidden items-center gap-1.5 rounded-full border border-[#ff8c42]/30 bg-[#ff8c42]/10 px-3 py-1.5 text-[10px] font-bold text-[#ff8c42] md:flex">
                <RefreshCw className="h-3 w-3 animate-spin" />
                خدام
              </div>
            )}

            <button
              type="button"
              onClick={() => setTermOpen((o) => !o)}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
                termOpen
                  ? 'border-[#ff2d78]/50 bg-[#ff2d78]/15 text-[#ff9cc0]'
                  : 'border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/10 hover:text-white'
              }`}
            >
              <TerminalIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">الترمينال</span>
            </button>

            <button
              type="button"
              onClick={() => void killAll()}
              disabled={killing}
              title="إيقاف جميع العمليات فالخلفية"
              className="flex shrink-0 items-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/15 px-3 py-1.5 text-[11px] font-bold text-red-300 transition hover:bg-red-500/25 disabled:opacity-50"
            >
              {killing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Skull className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{killing ? 'كتوقف…' : 'إيقاف الكل'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* ── mobile slide-over drawer ── */}
      <AnimatePresence>
        {mobileNavOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 lg:hidden"
          >
            <button
              type="button"
              aria-label="إغلاق القائمة"
              onClick={() => setMobileNavOpen(false)}
              className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="absolute inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col border-l border-white/10 bg-[#0d0818]/98 shadow-2xl"
            >
              <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
                <span className="text-sm font-black text-white">أقسام الاستوديو</span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-white/70 hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-3 py-4">
                {renderSidebarNav()}
                <div className="mt-6 space-y-1.5 border-t border-white/10 pt-4">
                  <Link
                    href="/romance"
                    onClick={() => setMobileNavOpen(false)}
                    className="flex items-center gap-2 rounded-xl border border-[#ff5fa2]/30 bg-[#ff2d78]/10 px-3 py-2 text-xs font-bold text-[#ff9cc0]"
                  >
                    <Heart className="h-3.5 w-3.5 fill-current" /> GTA VI Romance
                  </Link>
                  <Link
                    href="/learning"
                    onClick={() => setMobileNavOpen(false)}
                    className="flex items-center gap-2 rounded-xl border border-[#b967ff]/30 bg-[#b967ff]/10 px-3 py-2 text-xs font-bold text-[#cfa0ff]"
                  >
                    مهارة وتعلم 🎓
                  </Link>
                </div>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── shell: sticky RTL sidebar + main content ── */}
      <div className="relative flex min-h-[calc(100vh-4rem)]">
        <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-60 shrink-0 overflow-y-auto border-l border-white/[0.08] bg-[#0b0716]/75 px-3 py-5 backdrop-blur-md lg:block">
          {renderSidebarNav()}
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 pb-20 sm:px-6 lg:px-8 lg:py-8 lg:pb-20">
          <div className="mx-auto max-w-[1320px]">
            {section === 'dashboard' && (
              <DashboardSection
                stats={stats}
                videos={videos}
                clips={clips}
                pendingClipsCount={pendingClips.length}
                latestJobs={latestJobs}
                settings={settings}
                uploading={uploading}
                uploadPct={uploadPct}
                creatingTest={creatingTest}
                processingId={processingId}
                pubId={pubId}
                fileRef={fileRef}
                setSection={selectSection}
                setPreviewClip={setPreviewClip}
                setTermOpen={setTermOpen}
                handleUpload={handleUpload}
                makeTestVideo={makeTestVideo}
                processVideo={processVideo}
                deleteVideo={deleteVideo}
                setClipStatus={setClipStatus}
                publishClip={publishClip}
                saveSettings={saveSettings}
                notify={notify}
              />
            )}
            {section === 'import' && renderImportSection()}
            {section === 'youtube' && renderYouTubeImportSection()}
            {section === 'analysis' && renderAnalysisSection()}
            {section === 'highlights' && renderHighlightsSection()}
            {section === 'studio' && renderShortsStudioSection()}
            {section === 'export' && renderExportSection()}
            {section === 'hunter' && <HunterSection notify={notify} />}
            {section === 'schedule' && (
              <ScheduleSection
                approvedClips={approvedClips}
                loadVideos={loadVideos}
                loadClips={loadClips}
                notify={notify}
              />
            )}
            {section === 'storage' && renderStorageSection()}
            {section === 'telegram' && renderTelegramSection()}
            {section === 'brows' && <BrowsSection settings={settings} notify={notify} />}
            {section === 'mcp' && <McpSection notify={notify} />}
            {section === 'saas' && <SaasAdminSection notify={notify} />}
            {section === 'settings' && renderSettingsSection()}

            <footer className="mt-12 border-t border-white/[0.06] pt-4 text-center text-[11px] text-white/30">
              GTA 6 Vibes AI Studio · FFmpeg + Gemini AI · عالج غير المادة اللي كتملكها ولا المرخصة ليك
            </footer>
          </div>
        </main>
      </div>

      {/* AI Terminal */}
      <AiTerminal open={termOpen} onToggle={() => setTermOpen((o) => !o)} />

      {/* toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className={`fixed bottom-14 left-1/2 z-50 -translate-x-1/2 rounded-xl border px-5 py-3 text-sm font-semibold shadow-2xl backdrop-blur-md ${
              toast.kind === 'ok'
                ? 'border-emerald-500/40 bg-emerald-950/92 text-emerald-200'
                : 'border-red-500/40 bg-red-950/92 text-red-200'
            }`}
          >
            {toast.msg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
