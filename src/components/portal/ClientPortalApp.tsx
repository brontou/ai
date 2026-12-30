'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckCircle2,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UploadCloud,
  UserCircle2,
  X,
  XCircle,
} from 'lucide-react';

type PortalTab = 'clips' | 'import' | 'upload' | 'channel';
type ClipFilter = 'all' | 'approved' | 'scheduled' | 'published' | 'rejected';

interface PortalChannel {
  name: string;
  tier: 'read' | 'schedule' | 'publish';
  status: string;
  youtubeConnected: boolean;
  ytChannelId: string | null;
  ytChannelTitle: string | null;
  ytPrivacy: string;
  ytConnectedAt: string | null;
  expiresAt: string | null;
}

interface PortalUsage {
  publishedToday: number;
  dailyPublishLimit: number;
  dailyRemaining: number;
  publishedMonth: number;
  monthlyPublishLimit: number;
  monthlyRemaining: number;
  rateLimitPerMin: number;
}

interface PortalClip {
  id: string;
  title: string;
  description: string;
  sourceUrl: string | null;
  status: 'pending' | 'approved' | 'rejected' | string;
  hashtags: string[];
  scheduledAt: string | null;
  youtubeId: string | null;
  publishedAt: string | null;
  mediaReady: boolean;
}

interface PortalPayload {
  ok: true;
  clientCode: string;
  scope: 'read' | 'schedule' | 'publish';
  oauthReady: boolean;
  canImport: boolean;
  canSchedule: boolean;
  canPublish: boolean;
  channel: PortalChannel;
  usage: PortalUsage;
  clips: PortalClip[];
}

const DURATION_PRESETS = [30, 60, 90, 120, 180];

const TIER_LABEL: Record<string, string> = {
  read: 'قراءة فقط',
  schedule: 'جدولة وإدارة',
  publish: 'نشر كامل',
};

const CLIP_STATUS_LABEL: Record<string, string> = {
  pending: 'قيد المراجعة',
  approved: 'جاهز',
  rejected: 'مرفوض',
};

function splitTagsInput(raw: string): string[] {
  return raw
    .split(/[\s,،]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (t.startsWith('#') ? t : `#${t}`))
    .slice(0, 15);
}

function toDatetimeLocalValue(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 2 * 3_600_000);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ClientPortalApp({ code, token }: { code: string; token: string }) {
  const apiBase = useMemo(
    () => `/api/portal/${encodeURIComponent(code)}/${encodeURIComponent(token)}`,
    [code, token]
  );

  const [tab, setTab] = useState<PortalTab>('clips');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [data, setData] = useState<PortalPayload | null>(null);
  const [notice, setNotice] = useState<{ msg: string; kind: 'ok' | 'err' } | null>(null);

  // Clips filters & inline editors
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ClipFilter>('all');
  const [busyClipId, setBusyClipId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingClipId, setEditingClipId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ title: '', description: '', hashtags: '' });
  const [schedulingClipId, setSchedulingClipId] = useState<string | null>(null);
  const [scheduleInput, setScheduleInput] = useState('');

  // Import from URL state
  const [importUrl, setImportUrl] = useState('');
  const [importDuration, setImportDuration] = useState(60);
  const [importStart, setImportStart] = useState(0);
  const [importTitle, setImportTitle] = useState('');
  const [importDesc, setImportDesc] = useState('');
  const [importTags, setImportTags] = useState('#Shorts');
  const [importing, setImporting] = useState(false);

  // Direct Upload state
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadDuration, setUploadDuration] = useState(60);
  const [uploadStart, setUploadStart] = useState(0);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploadTags, setUploadTags] = useState('#Shorts');
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadStage, setUploadStage] = useState('');

  // Channel connect state
  const [connectingOAuth, setConnectingOAuth] = useState(false);
  const [showManualToken, setShowManualToken] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  const showToast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setNotice({ msg, kind });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  const loadPortal = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const r = await fetch(apiBase, { cache: 'no-store' });
        const d = (await r.json().catch(() => ({}))) as Partial<PortalPayload> & { error?: string };
        if (!r.ok || !d.ok) {
          if (!silent || r.status === 404 || r.status === 403) {
            setFatalError(d.error || 'رابط الواجهة غير صالح أو تم إلغاؤه.');
            setData(null);
          } else {
            showToast(d.error || 'تعذّر تحديث البيانات.', 'err');
          }
          return;
        }
        setFatalError(null);
        setData(d as PortalPayload);
      } catch {
        if (!silent) setFatalError('تعذّر الاتصال بالخادم. حاول تحديث الصفحة.');
        else showToast('تعذّر تحديث البيانات — تحقق من الاتصال.', 'err');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiBase, showToast]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      void loadPortal(false);
    }, 0);
    return () => clearTimeout(t);
  }, [loadPortal]);

  const postAction = useCallback(
    async (payload: Record<string, unknown>) => {
      const r = await fetch(apiBase, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        authUrl?: string;
        channelTitle?: string;
        result?: Record<string, unknown>;
      };
      if (!r.ok || !d.ok) {
        throw new Error(d.error || 'تعذّر تنفيذ الإجراء.');
      }
      return d;
    },
    [apiBase]
  );

  const filteredClips = useMemo(() => {
    const list = data?.clips ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((c) => {
      if (filter === 'published' && !c.youtubeId) return false;
      if (filter === 'scheduled' && (!c.scheduledAt || Boolean(c.youtubeId))) return false;
      if (filter === 'approved' && (c.status !== 'approved' || Boolean(c.youtubeId))) return false;
      if (filter === 'rejected' && c.status !== 'rejected') return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.hashtags.some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [data?.clips, search, filter]);

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importUrl.trim() || importing) return;
    setImporting(true);
    try {
      await postAction({
        action: 'import-url',
        url: importUrl.trim(),
        durationSec: importDuration,
        startSec: importStart || 0,
        title: importTitle.trim() || undefined,
        description: importDesc.trim() || undefined,
        hashtags: splitTagsInput(importTags),
      });
      setImportUrl('');
      setImportTitle('');
      setImportDesc('');
      setImportStart(0);
      showToast('تم تجهيز الفيديو وتحويله لـ Short 9:16 بنجاح.');
      await loadPortal(true);
      setTab('clips');
    } catch (err) {
      showToast((err as Error).message, 'err');
    } finally {
      setImporting(false);
    }
  };

  const handleUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || uploading) return;
    const maxBytes = 250 * 1024 * 1024;
    if (uploadFile.size > maxBytes) {
      showToast('حجم الفيديو أكبر من الحد المسموح (250MB).', 'err');
      return;
    }

    setUploading(true);
    setUploadPct(0);
    setUploadStage('جارٍ رفع الفيديو...');

    const fd = new FormData();
    fd.append('file', uploadFile);
    fd.append('durationSec', String(uploadDuration));
    fd.append('startSec', String(uploadStart || 0));
    fd.append('title', uploadTitle.trim());
    fd.append('description', uploadDesc.trim());
    fd.append('hashtags', uploadTags.trim());

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${apiBase}/upload`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        setUploadPct(pct);
        if (pct >= 99) setUploadStage('جارٍ تحويل الفيديو لـ Short عمودي 9:16...');
      }
    };
    xhr.onload = () => {
      setUploading(false);
      try {
        const d = JSON.parse(xhr.responseText || '{}') as { ok?: boolean; error?: string };
        if (xhr.status >= 200 && xhr.status < 300 && d.ok) {
          setUploadPct(100);
          setUploadFile(null);
          setUploadTitle('');
          setUploadDesc('');
          setUploadStart(0);
          showToast('تم رفع وتجهيز الفيديو بنجاح داخل مقاطعك.');
          void loadPortal(true);
          setTab('clips');
          return;
        }
        showToast(d.error || 'تعذّر رفع الفيديو أو معالجته.', 'err');
      } catch {
        showToast('حدث خطأ غير متوقع أثناء الرفع.', 'err');
      }
    };
    xhr.onerror = () => {
      setUploading(false);
      showToast('انقطع الاتصال أثناء رفع الفيديو. حاول مرة أخرى.', 'err');
    };
    xhr.send(fd);
  };

  const runClipAction = async (clipId: string, fn: () => Promise<void>) => {
    setBusyClipId(clipId);
    try {
      await fn();
      await loadPortal(true);
    } catch (err) {
      showToast((err as Error).message, 'err');
    } finally {
      setBusyClipId(null);
    }
  };

  const handleOAuthConnect = async () => {
    setConnectingOAuth(true);
    try {
      const res = await postAction({ action: 'connect-youtube-oauth' });
      if (res.authUrl && typeof window !== 'undefined') {
        window.location.assign(res.authUrl);
      } else {
        throw new Error('تعذّر بدء ربط Google OAuth.');
      }
    } catch (err) {
      showToast((err as Error).message, 'err');
      setConnectingOAuth(false);
    }
  };

  const handleManualConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualToken.trim() || savingManual) return;
    setSavingManual(true);
    try {
      const res = await postAction({
        action: 'connect-youtube-manual',
        refreshToken: manualToken.trim(),
      });
      setManualToken('');
      setShowManualToken(false);
      showToast(`تم ربط قناة "${res.channelTitle || 'YouTube'}" بنجاح.`);
      await loadPortal(true);
    } catch (err) {
      showToast((err as Error).message, 'err');
    } finally {
      setSavingManual(false);
    }
  };

  /* ── Loading skeleton ── */
  if (loading) {
    return (
      <main dir="rtl" className="min-h-screen bg-[#0b0c10] text-white">
        <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
          <div className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl bg-white/[0.04]" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-xl bg-white/[0.04]" />
        </div>
      </main>
    );
  }

  /* ── Invalid / Revoked Link State ── */
  if (fatalError || !data) {
    return (
      <main dir="rtl" className="flex min-h-screen items-center justify-center bg-[#0b0c10] px-4 py-10 text-white">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-white/[0.08] bg-[#13151c] p-6 text-center">
          <XCircle className="mx-auto h-10 w-10 text-red-400" />
          <h1 className="text-lg font-bold text-white">تعذّر فتح الواجهة</h1>
          <p className="text-sm leading-relaxed text-white/60">
            {fatalError || 'هذا الرابط غير صالح أو تم إلغاؤه. تواصل مع مسؤول المنصة لطلب رابط جديد.'}
          </p>
          <button
            type="button"
            onClick={() => void loadPortal(false)}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
          >
            <RefreshCw className="h-4 w-4" /> إعادة المحاولة
          </button>
        </div>
      </main>
    );
  }

  const navItems: { id: PortalTab; label: string; icon: typeof Film }[] = [
    { id: 'clips', label: 'مقاطعي', icon: Film },
    { id: 'import', label: 'من رابط', icon: Link2 },
    { id: 'upload', label: 'رفع فيديو', icon: UploadCloud },
    { id: 'channel', label: 'قناتي', icon: UserCircle2 },
  ];

  const dayPct = data.usage.dailyPublishLimit > 0
    ? Math.min(100, Math.round((data.usage.publishedToday / data.usage.dailyPublishLimit) * 100))
    : 0;
  const monthPct = data.usage.monthlyPublishLimit > 0
    ? Math.min(100, Math.round((data.usage.publishedMonth / data.usage.monthlyPublishLimit) * 100))
    : 0;

  return (
    <div dir="rtl" className="min-h-screen bg-[#0b0c10] pb-24 text-white lg:pb-12">
      {/* ── Single-row Top Header ── */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0b0c10]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold text-white sm:text-base">{data.channel.name}</h1>
            <p className="truncate text-[11px] text-white/45" dir="ltr">
              {data.clientCode}
              <span className="mx-1.5 text-white/25">·</span>
              <span dir="rtl">{TIER_LABEL[data.scope] || data.scope}</span>
            </p>
          </div>

          <nav aria-label="أقسام الواجهة" className="hidden items-center gap-1 rounded-xl border border-white/[0.08] bg-[#13151c] p-1 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition ${
                    active ? 'bg-white/12 text-white' : 'text-white/55 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => void loadPortal(true)}
            disabled={refreshing}
            aria-label="تحديث البيانات"
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#13151c] px-3 text-xs font-semibold text-white/75 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">تحديث</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 pt-6">
        {/* Toast feedback */}
        {notice && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
              notice.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-red-500/30 bg-red-500/10 text-red-200'
            }`}
          >
            <span>{notice.msg}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="إغلاق التنبيه" className="text-current/70 hover:text-current">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Quiet Summary Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#13151c] px-4 py-3.5">
            <div className="text-[11px] text-white/45">المتبقي اليوم</div>
            <div dir="ltr" className="mt-1 text-right font-mono text-2xl font-bold tabular-nums text-white">
              {data.usage.dailyRemaining}
              <span className="ml-1 text-xs font-normal text-white/35">/{data.usage.dailyPublishLimit}</span>
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-[#13151c] px-4 py-3.5">
            <div className="text-[11px] text-white/45">المتبقي هذا الشهر</div>
            <div dir="ltr" className="mt-1 text-right font-mono text-2xl font-bold tabular-nums text-white">
              {data.usage.monthlyRemaining}
              <span className="ml-1 text-xs font-normal text-white/35">/{data.usage.monthlyPublishLimit}</span>
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-[#13151c] px-4 py-3.5">
            <div className="text-[11px] text-white/45">عدد المقاطع</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">{data.clips.length}</div>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-[#13151c] px-4 py-3.5">
            <div className="text-[11px] text-white/45">حالة YouTube</div>
            <div className="mt-2 truncate text-sm font-semibold">
              {data.channel.youtubeConnected ? (
                <span className="text-emerald-400">{data.channel.ytChannelTitle || 'مربوطة'}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => setTab('channel')}
                  className="text-amber-300 underline-offset-4 hover:underline"
                >
                  اضغط للربط
                </button>
              )}
            </div>
          </div>
        </section>

        {/* ── Tab 1: Clips ── */}
        {tab === 'clips' && (
          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث في المقاطع..."
                  className="min-h-[42px] w-full rounded-xl border border-white/[0.08] bg-[#13151c] py-2 pr-9 pl-3 text-xs text-white placeholder:text-white/35 focus:border-[#b967ff] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-white/[0.08] bg-[#13151c] p-1">
                {([
                  ['all', 'الكل'],
                  ['approved', 'جاهزة'],
                  ['scheduled', 'مجدولة'],
                  ['published', 'منشورة'],
                  ['rejected', 'مرفوضة'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`min-h-[34px] whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition ${
                      filter === key ? 'bg-white/12 text-white' : 'text-white/50 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredClips.length === 0 ? (
              <div className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#13151c] px-6 py-14 text-center">
                <Film className="mx-auto h-9 w-9 text-white/25" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-white/85">
                    {data.clips.length === 0 ? 'لا توجد مقاطع بعد في حسابك' : 'لا توجد مقاطع مطابقة للبحث'}
                  </p>
                  <p className="text-xs text-white/45">
                    يمكنك وضع رابط فيديو أو رفع فيديو مباشرة من هاتفك لتحويله لـ Short عمودي.
                  </p>
                </div>
                {data.canImport && (
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setTab('import')}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-bold text-[#0b0c10] transition hover:bg-white/90"
                    >
                      <Link2 className="h-4 w-4" /> إضافة من رابط
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('upload')}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/10"
                    >
                      <UploadCloud className="h-4 w-4" /> رفع فيديو
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredClips.map((c) => {
                  const isBusy = busyClipId === c.id;
                  const isEditing = editingClipId === c.id;
                  const isScheduling = schedulingClipId === c.id;
                  const isPublished = Boolean(c.youtubeId);

                  return (
                    <article
                      key={c.id}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#13151c] p-4"
                    >
                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void runClipAction(c.id, async () => {
                              await postAction({
                                action: 'update-clip',
                                clipId: c.id,
                                title: editForm.title.trim(),
                                description: editForm.description.trim(),
                                hashtags: splitTagsInput(editForm.hashtags),
                              });
                              setEditingClipId(null);
                              showToast('تم حفظ تعديلات المقطع.');
                            });
                          }}
                          className="space-y-3"
                        >
                          <div className="space-y-1">
                            <label className="text-[11px] text-white/50">العنوان</label>
                            <input
                              required
                              maxLength={100}
                              value={editForm.title}
                              onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                              className="min-h-[40px] w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[#b967ff] focus:outline-none"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] text-white/50">الوصف</label>
                            <textarea
                              rows={2}
                              maxLength={4000}
                              value={editForm.description}
                              onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                              className="w-full resize-none rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[#b967ff] focus:outline-none"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] text-white/50">هاشتاغات</label>
                            <input
                              dir="ltr"
                              value={editForm.hashtags}
                              onChange={(e) => setEditForm({ ...editForm, hashtags: e.target.value })}
                              className="min-h-[40px] w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white focus:border-[#b967ff] focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingClipId(null)}
                              className="min-h-[38px] rounded-lg border border-white/10 px-3 text-xs text-white/70 hover:bg-white/5"
                            >
                              إلغاء
                            </button>
                            <button
                              type="submit"
                              disabled={isBusy}
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-white px-4 text-xs font-bold text-[#0b0c10] disabled:opacity-50"
                            >
                              {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} حفظ
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <h2 dir="auto" className="text-sm font-bold leading-snug text-white">{c.title}</h2>
                              {isPublished && (
                                <a
                                  href={`https://youtube.com/shorts/${c.youtubeId}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:underline"
                                >
                                  منشور <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-white/45">
                              <span
                                className={
                                  isPublished
                                    ? 'text-emerald-400'
                                    : c.status === 'approved'
                                      ? 'text-emerald-300'
                                      : c.status === 'rejected'
                                        ? 'text-red-300'
                                        : 'text-amber-300'
                                }
                              >
                                {isPublished ? 'منشور على YouTube' : CLIP_STATUS_LABEL[c.status] || c.status}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{c.mediaReady ? 'الفيديو جاهز' : 'بدون ملف فيديو'}</span>
                              {c.scheduledAt && !isPublished && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-white/65" dir="ltr">
                                    {c.scheduledAt.replace('T', ' ').slice(0, 16)} UTC
                                  </span>
                                </>
                              )}
                            </div>

                            {c.description && (
                              <p dir="auto" className="line-clamp-2 text-xs leading-relaxed text-white/55">{c.description}</p>
                            )}

                            {c.hashtags.length > 0 && (
                              <p className="truncate font-mono text-[11px] text-white/40" dir="ltr">
                                {c.hashtags.join(' ')}
                              </p>
                            )}
                          </div>

                          {/* Schedule inline panel */}
                          {isScheduling && !isPublished && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (!scheduleInput) return;
                                const iso = new Date(scheduleInput).toISOString();
                                void runClipAction(c.id, async () => {
                                  await postAction({ action: 'schedule-clip', clipId: c.id, at: iso });
                                  setSchedulingClipId(null);
                                  showToast('تمت جدولة المقطع بنجاح.');
                                });
                              }}
                              className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/35 p-2.5"
                            >
                              <input
                                type="datetime-local"
                                required
                                value={scheduleInput}
                                onChange={(e) => setScheduleInput(e.target.value)}
                                dir="ltr"
                                className="min-h-[38px] min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/50 px-2.5 font-mono text-xs text-white focus:border-[#b967ff] focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={isBusy}
                                className="min-h-[38px] rounded-lg bg-white px-3 text-xs font-bold text-[#0b0c10] disabled:opacity-50"
                              >
                                تأكيد الجدولة
                              </button>
                              <button
                                type="button"
                                onClick={() => setSchedulingClipId(null)}
                                className="min-h-[38px] rounded-lg px-2 text-xs text-white/55 hover:text-white"
                              >
                                إلغاء
                              </button>
                            </form>
                          )}

                          {/* Action row */}
                          {!isPublished && data.scope !== 'read' && (
                            <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-3">
                              {c.status !== 'approved' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void runClipAction(c.id, async () => {
                                      await postAction({ action: 'update-clip', clipId: c.id, status: 'approved' });
                                      showToast('تم اعتماد المقطع.');
                                    })
                                  }
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-45"
                                >
                                  <Check className="h-3.5 w-3.5" /> اعتماد
                                </button>
                              )}

                              {data.canPublish && c.status === 'approved' && c.mediaReady && (
                                <button
                                  type="button"
                                  disabled={isBusy || !data.channel.youtubeConnected}
                                  title={!data.channel.youtubeConnected ? 'اربط قناة YouTube أولاً من تبويب قناتي' : 'نشر على YouTube'}
                                  onClick={() =>
                                    void runClipAction(c.id, async () => {
                                      await postAction({ action: 'publish-now', clipId: c.id });
                                      showToast('تم نشر المقطع على قناتك بنجاح.');
                                    })
                                  }
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-white px-3 text-xs font-bold text-[#0b0c10] transition hover:bg-white/90 disabled:opacity-40"
                                >
                                  {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                                  نشر على YouTube
                                </button>
                              )}

                              {data.canSchedule && !c.scheduledAt && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setSchedulingClipId(c.id);
                                    setScheduleInput(toDatetimeLocalValue(null));
                                  }}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 px-2.5 text-xs font-semibold text-white/80 hover:bg-white/[0.06]"
                                >
                                  <CalendarClock className="h-3.5 w-3.5" /> جدولة
                                </button>
                              )}

                              {data.canSchedule && c.scheduledAt && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void runClipAction(c.id, async () => {
                                      await postAction({ action: 'cancel-schedule', clipId: c.id });
                                      showToast('تم إلغاء الجدولة.');
                                    })
                                  }
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-500/30 px-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/10"
                                >
                                  إلغاء الجدولة
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setEditingClipId(c.id);
                                  setEditForm({
                                    title: c.title,
                                    description: c.description || '',
                                    hashtags: c.hashtags.join(' '),
                                  });
                                }}
                                aria-label="تعديل المقطع"
                                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-white/10 text-white/65 hover:bg-white/[0.06] hover:text-white"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>

                              {c.status !== 'rejected' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void runClipAction(c.id, async () => {
                                      await postAction({ action: 'update-clip', clipId: c.id, status: 'rejected' });
                                      showToast('تم رفض المقطع.');
                                    })
                                  }
                                  className="inline-flex min-h-[36px] items-center rounded-lg border border-white/10 px-2.5 text-xs text-white/55 hover:bg-white/[0.06] hover:text-white"
                                >
                                  رفض
                                </button>
                              )}

                              {confirmDeleteId === c.id ? (
                                <div className="mr-auto flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void runClipAction(c.id, async () => {
                                        await postAction({ action: 'delete-clip', clipId: c.id });
                                        setConfirmDeleteId(null);
                                        showToast('تم حذف المقطع.');
                                      })
                                    }
                                    className="min-h-[36px] rounded-lg bg-red-500/20 px-2.5 text-xs font-bold text-red-200 hover:bg-red-500/30"
                                  >
                                    تأكيد الحذف
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="min-h-[36px] px-2 text-xs text-white/50"
                                  >
                                    تراجع
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(c.id)}
                                  aria-label="حذف المقطع"
                                  className="mr-auto inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-white/10 text-white/45 hover:border-red-500/30 hover:text-red-300"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ── Tab 2: Import from URL ── */}
        {tab === 'import' && (
          <section className="mx-auto max-w-2xl">
            <div className="space-y-5 rounded-2xl border border-white/[0.08] bg-[#13151c] p-5 sm:p-6">
              <div>
                <h2 className="text-base font-bold text-white">إنشاء Short من أي رابط فيديو أو ستريم</h2>
                <p className="mt-1 text-xs leading-relaxed text-white/50">
                  الصق رابط من YouTube أو Kick أو Twitch أو TikTok أو رابط مباشر MP4 / m3u8 وحدد المدة لي بغيتي.
                </p>
              </div>

              {!data.canImport ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
                  باقتك الحالية (قراءة فقط) لا تسمح بجلب الفيديوهات. تواصل مع المسؤول لترقية الباقة.
                </div>
              ) : (
                <form onSubmit={(e) => void handleImport(e)} className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="portal-url" className="block text-xs font-semibold text-white/75">
                      رابط الفيديو أو البث
                    </label>
                    <input
                      id="portal-url"
                      type="url"
                      required
                      dir="ltr"
                      disabled={importing}
                      value={importUrl}
                      onChange={(e) => setImportUrl(e.target.value)}
                      placeholder="https://..."
                      className="min-h-[44px] w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-2 rounded-xl border border-white/[0.08] bg-black/25 p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white/80">مدة الـ Short</span>
                      <span className="font-mono font-bold tabular-nums text-white">{importDuration}s</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5" dir="ltr">
                      {DURATION_PRESETS.map((d) => (
                        <button
                          key={d}
                          type="button"
                          disabled={importing}
                          onClick={() => setImportDuration(d)}
                          className={`min-h-[40px] rounded-lg border font-mono text-xs font-semibold transition ${
                            importDuration === d
                              ? 'border-[#b967ff] bg-[#b967ff]/20 text-white'
                              : 'border-white/10 bg-black/40 text-white/60 hover:text-white'
                          }`}
                        >
                          {d}s
                        </button>
                      ))}
                    </div>
                    <input
                      type="range"
                      dir="ltr"
                      min={15}
                      max={180}
                      step={5}
                      disabled={importing}
                      value={importDuration}
                      onChange={(e) => setImportDuration(Number(e.target.value))}
                      className="w-full accent-[#b967ff]"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1 sm:col-span-2">
                      <label htmlFor="portal-imp-title" className="block text-xs text-white/60">
                        العنوان (اختياري)
                      </label>
                      <input
                        id="portal-imp-title"
                        maxLength={100}
                        disabled={importing}
                        value={importTitle}
                        onChange={(e) => setImportTitle(e.target.value)}
                        placeholder="عنوان قصير وجذاب..."
                        className="min-h-[42px] w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="portal-imp-start" className="block text-xs text-white/60">
                        بداية القص (ث)
                      </label>
                      <input
                        id="portal-imp-start"
                        type="number"
                        min={0}
                        max={43200}
                        dir="ltr"
                        disabled={importing}
                        value={importStart}
                        onChange={(e) => setImportStart(Math.max(0, Number(e.target.value) || 0))}
                        className="min-h-[42px] w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white focus:border-[#b967ff] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="portal-imp-desc" className="block text-xs text-white/60">
                      الوصف (اختياري)
                    </label>
                    <textarea
                      id="portal-imp-desc"
                      rows={2}
                      maxLength={4000}
                      disabled={importing}
                      value={importDesc}
                      onChange={(e) => setImportDesc(e.target.value)}
                      placeholder="وصف مختصر يظهر أسفل الفيديو..."
                      className="w-full resize-none rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="portal-imp-tags" className="block text-xs text-white/60">
                      هاشتاغات
                    </label>
                    <input
                      id="portal-imp-tags"
                      dir="ltr"
                      disabled={importing}
                      value={importTags}
                      onChange={(e) => setImportTags(e.target.value)}
                      placeholder="#Shorts #Gaming"
                      className="min-h-[42px] w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={importing || !importUrl.trim()}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#0b0c10] transition hover:bg-white/90 disabled:opacity-45"
                  >
                    {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                    {importing ? 'جارٍ الجلب والتجهيز 9:16...' : 'جلب وتجهيز الـ Short'}
                  </button>
                </form>
              )}
            </div>
          </section>
        )}

        {/* ── Tab 3: Direct Upload ── */}
        {tab === 'upload' && (
          <section className="mx-auto max-w-2xl">
            <div className="space-y-5 rounded-2xl border border-white/[0.08] bg-[#13151c] p-5 sm:p-6">
              <div>
                <h2 className="text-base font-bold text-white">رفع فيديو من هاتفك أو حاسوبك</h2>
                <p className="mt-1 text-xs leading-relaxed text-white/50">
                  يُرفع الفيديو مباشرة داخل مساحة قناتك المعزولة ويُحوّل أوتوماتيكياً لصيغة عمودية 9:16.
                </p>
              </div>

              {!data.canImport ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
                  باقتك الحالية (قراءة فقط) لا تسمح برفع الفيديوهات. تواصل مع المسؤول لترقية الباقة.
                </div>
              ) : (
                <form onSubmit={handleUpload} className="space-y-4">
                  <label className="block cursor-pointer rounded-2xl border border-dashed border-white/20 bg-black/25 p-6 text-center transition hover:border-[#b967ff]/70">
                    <input
                      type="file"
                      accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/*"
                      className="sr-only"
                      disabled={uploading}
                      onChange={(e) => {
                        setUploadFile(e.target.files?.[0] ?? null);
                      }}
                    />
                    <UploadCloud className="mx-auto mb-2 h-8 w-8 text-white/40" />
                    {uploadFile ? (
                      <div className="space-y-0.5">
                        <p className="truncate text-xs font-bold text-white">{uploadFile.name}</p>
                        <p className="font-mono text-[11px] tabular-nums text-white/50">
                          {(uploadFile.size / (1024 * 1024)).toFixed(1)} MB
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-white/85">اضغط لاختيار ملف فيديو</p>
                        <p className="text-xs text-white/45">MP4 / MOV / WEBM — حتى 250MB</p>
                      </div>
                    )}
                  </label>

                  <div className="space-y-2 rounded-xl border border-white/[0.08] bg-black/25 p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white/80">مدة الـ Short</span>
                      <span className="font-mono font-bold tabular-nums text-white">{uploadDuration}s</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5" dir="ltr">
                      {DURATION_PRESETS.map((d) => (
                        <button
                          key={d}
                          type="button"
                          disabled={uploading}
                          onClick={() => setUploadDuration(d)}
                          className={`min-h-[40px] rounded-lg border font-mono text-xs font-semibold transition ${
                            uploadDuration === d
                              ? 'border-[#b967ff] bg-[#b967ff]/20 text-white'
                              : 'border-white/10 bg-black/40 text-white/60 hover:text-white'
                          }`}
                        >
                          {d}s
                        </button>
                      ))}
                    </div>
                    <input
                      type="range"
                      dir="ltr"
                      min={15}
                      max={180}
                      step={5}
                      disabled={uploading}
                      value={uploadDuration}
                      onChange={(e) => setUploadDuration(Number(e.target.value))}
                      className="w-full accent-[#b967ff]"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1 sm:col-span-2">
                      <label htmlFor="portal-up-title" className="block text-xs text-white/60">
                        العنوان (اختياري)
                      </label>
                      <input
                        id="portal-up-title"
                        maxLength={100}
                        disabled={uploading}
                        value={uploadTitle}
                        onChange={(e) => setUploadTitle(e.target.value)}
                        placeholder="عنوان قصير وجذاب..."
                        className="min-h-[42px] w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="portal-up-start" className="block text-xs text-white/60">
                        بداية القص (ث)
                      </label>
                      <input
                        id="portal-up-start"
                        type="number"
                        min={0}
                        max={43200}
                        dir="ltr"
                        disabled={uploading}
                        value={uploadStart}
                        onChange={(e) => setUploadStart(Math.max(0, Number(e.target.value) || 0))}
                        className="min-h-[42px] w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white focus:border-[#b967ff] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="portal-up-desc" className="block text-xs text-white/60">
                      الوصف (اختياري)
                    </label>
                    <textarea
                      id="portal-up-desc"
                      rows={2}
                      maxLength={4000}
                      disabled={uploading}
                      value={uploadDesc}
                      onChange={(e) => setUploadDesc(e.target.value)}
                      placeholder="وصف مختصر يظهر أسفل الفيديو..."
                      className="w-full resize-none rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="portal-up-tags" className="block text-xs text-white/60">
                      هاشتاغات
                    </label>
                    <input
                      id="portal-up-tags"
                      dir="ltr"
                      disabled={uploading}
                      value={uploadTags}
                      onChange={(e) => setUploadTags(e.target.value)}
                      placeholder="#Shorts #Gaming"
                      className="min-h-[42px] w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                    />
                  </div>

                  {uploading && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-white/75">
                        <span>{uploadStage}</span>
                        <span className="font-mono tabular-nums">{uploadPct}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full bg-[#b967ff] transition-all duration-200"
                          style={{ width: `${uploadPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={!uploadFile || uploading}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#0b0c10] transition hover:bg-white/90 disabled:opacity-40"
                  >
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                    {uploading ? 'جارٍ الرفع والمعالجة...' : 'رفع وتجهيز الـ Short'}
                  </button>
                </form>
              )}
            </div>
          </section>
        )}

        {/* ── Tab 4: Channel & Quotas ── */}
        {tab === 'channel' && (
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#13151c] p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">ربط قناة YouTube</h2>
                  <p className="mt-1 text-xs text-white/50">
                    اربط قناتك الخاصة مباشرة لنشر وجدولة Shorts بأمان.
                  </p>
                </div>
                {data.channel.youtubeConnected && (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                )}
              </div>

              <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-black/25 p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/50">الحالة</span>
                  <span className={data.channel.youtubeConnected ? 'font-semibold text-emerald-400' : 'text-amber-300'}>
                    {data.channel.youtubeConnected ? 'مربوطة وجاهزة' : 'غير مربوطة بعد'}
                  </span>
                </div>
                {data.channel.ytChannelTitle && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/50">اسم القناة</span>
                    <span className="font-semibold text-white">{data.channel.ytChannelTitle}</span>
                  </div>
                )}
                {data.channel.ytChannelId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/50">معرّف القناة</span>
                    <code className="font-mono text-[11px] text-white/70" dir="ltr">
                      {data.channel.ytChannelId}
                    </code>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/50">خصوصية النشر</span>
                  <span className="font-mono text-white/80" dir="ltr">{data.channel.ytPrivacy}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={connectingOAuth || !data.oauthReady}
                onClick={() => void handleOAuthConnect()}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#0b0c10] transition hover:bg-white/90 disabled:opacity-45"
              >
                {connectingOAuth ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                {data.channel.youtubeConnected ? 'إعادة ربط قناة YouTube عبر Google' : 'ربط قناة YouTube عبر Google'}
              </button>

              {!data.oauthReady && (
                <p className="text-[11px] text-amber-300/90">
                  إعدادات Google OAuth غير مكتملة حالياً على السيرفر. يمكنك استخدام خيار Refresh Token بالأسفل أو التواصل مع المسؤول.
                </p>
              )}

              <div className="border-t border-white/[0.06] pt-3">
                <button
                  type="button"
                  onClick={() => setShowManualToken((v) => !v)}
                  className="text-xs font-semibold text-white/55 hover:text-white"
                >
                  {showManualToken ? 'إخفاء الربط اليدوي' : 'الربط اليدوي عبر Refresh Token (اختياري)'}
                </button>
                {showManualToken && (
                  <form onSubmit={(e) => void handleManualConnect(e)} className="mt-3 space-y-2.5">
                    <input
                      type="password"
                      dir="ltr"
                      required
                      value={manualToken}
                      onChange={(e) => setManualToken(e.target.value)}
                      placeholder="1//0g..."
                      className="min-h-[42px] w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingManual || !manualToken.trim()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-4 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-45"
                    >
                      {savingManual && <Loader2 className="h-3.5 w-3.5 animate-spin" />} حفظ وربط القناة
                    </button>
                  </form>
                )}
              </div>
            </div>

            <div className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#13151c] p-5 sm:p-6">
              <div>
                <h2 className="text-base font-bold text-white">الاشتراك والحصة اليومية</h2>
                <p className="mt-1 text-xs text-white/50">
                  مساحتك مستقلة تماماً ولا يطّلع عليها أي مستخدم آخر.
                </p>
              </div>

              <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-black/25 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-white/50">رمز الحساب</span>
                  <code className="font-mono text-white" dir="ltr">{data.clientCode}</code>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-white/50">الباقة</span>
                  <span className="font-semibold text-white">{TIER_LABEL[data.scope] || data.scope}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-white/50">انتهاء الاشتراك</span>
                  <span className="font-mono tabular-nums text-white/80" dir="ltr">
                    {data.channel.expiresAt ? data.channel.expiresAt.slice(0, 10) : 'مفتوح'}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-white/60">النشر اليوم</span>
                    <span dir="ltr" className="font-mono tabular-nums text-white">
                      {data.usage.publishedToday} / {data.usage.dailyPublishLimit}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-emerald-400 transition-all" style={{ width: `${dayPct}%` }} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-white/60">النشر هذا الشهر</span>
                    <span dir="ltr" className="font-mono tabular-nums text-white">
                      {data.usage.publishedMonth} / {data.usage.monthlyPublishLimit}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-[#b967ff] transition-all" style={{ width: `${monthPct}%` }} />
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2 pt-2 text-[11px] leading-relaxed text-white/45">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>هذا الرابط خاص بك فقط. لا تشاركه مع أي شخص آخر.</span>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* ── Mobile Bottom Tab Bar (h-16, clean safe-area) ── */}
      <nav
        aria-label="التنقل السفلي"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.08] bg-[#0b0c10]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div className="grid h-16 grid-cols-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition ${
                  active ? 'text-white' : 'text-white/45'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'text-[#b967ff]' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
