'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { CheckCircle2, Film, Loader2, ShieldCheck, UploadCloud } from 'lucide-react';

interface UploadMeta {
  valid: boolean;
  channelName?: string;
  defaultDurationSec?: number;
  maxSizeMb?: number;
  suggestedTitle?: string;
  expiresAt?: string;
  error?: string;
}

interface UploadResult {
  ok: true;
  clipId: string;
  title: string;
  durationSec: number;
  sizeMb: number;
}

const DURATION_PRESETS = [30, 60, 90, 120, 180];

export default function ClientUploadPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';

  const [meta, setMeta] = useState<UploadMeta | null>(null);
  const [loading, setLoading] = useState(true);

  const [file, setFile] = useState<File | null>(null);
  const [durationSec, setDurationSec] = useState(60);
  const [startSec, setStartSec] = useState(0);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [hashtags, setHashtags] = useState('#Shorts');

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    (async () => {
      try {
        const r = await fetch(`/api/client-upload/${encodeURIComponent(token)}`, {
          cache: 'no-store',
        });
        const d = (await r.json()) as UploadMeta;
        if (!active) return;
        setMeta(d);
        if (d.valid) {
          setDurationSec(d.defaultDurationSec ?? 60);
          if (d.suggestedTitle) setTitle(d.suggestedTitle);
        }
      } catch {
        if (active) setMeta({ valid: false, error: 'تعذّر التحقق من رابط الرفع.' });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || uploading) return;
    const maxMb = meta?.maxSizeMb ?? 250;
    if (file.size > maxMb * 1024 * 1024) {
      setErr(`حجم الفيديو أكبر من الحد المسموح (${maxMb}MB).`);
      return;
    }

    setErr(null);
    setUploading(true);
    setProgress(0);
    setStageLabel('جارٍ رفع الفيديو...');

    const fd = new FormData();
    fd.append('file', file);
    fd.append('durationSec', String(durationSec));
    fd.append('startSec', String(startSec || 0));
    fd.append('title', title.trim());
    fd.append('description', description.trim());
    fd.append('hashtags', hashtags.trim());

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/client-upload/${encodeURIComponent(token)}`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        setProgress(pct);
        if (pct >= 99) setStageLabel('جارٍ تجهيز Short عمودي 9:16...');
      }
    };
    xhr.onload = () => {
      setUploading(false);
      try {
        const d = JSON.parse(xhr.responseText || '{}') as UploadResult & { error?: string };
        if (xhr.status >= 200 && xhr.status < 300 && d.ok) {
          setProgress(100);
          setResult(d);
          return;
        }
        setErr(d.error || 'تعذّر رفع الفيديو أو معالجته.');
      } catch {
        setErr('حدث خطأ غير متوقع أثناء الرفع.');
      }
    };
    xhr.onerror = () => {
      setUploading(false);
      setErr('انقطع الاتصال أثناء رفع الفيديو. حاول مرة أخرى.');
    };
    xhr.send(fd);
  };

  return (
    <main dir="rtl" className="flex min-h-screen items-center justify-center bg-[#0a0714] px-4 py-10 text-white">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-white/10 bg-[#120d1f] p-6 shadow-2xl sm:p-7">
        <header className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#b967ff]/15 text-[#c888ff]">
            <UploadCloud className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-white">رفع فيديو Short</h1>
            <p className="text-xs text-white/50">رابط آمن ومؤقت مخصص لقناتك فقط</p>
          </div>
        </header>

        {loading ? (
          <div className="flex items-center justify-center py-12 text-white/40">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : result ? (
          <div className="space-y-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center">
            <CheckCircle2 className="mx-auto h-11 w-11 text-emerald-400" />
            <div className="space-y-1">
              <h2 className="text-base font-bold text-white">تم تجهيز الفيديو بنجاح</h2>
              <p className="text-xs leading-relaxed text-emerald-100/80">
                «{result.title}» — {result.durationSec} ثانية ({result.sizeMb} MB) جاهز للنشر أو الجدولة عبر MCP.
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white/85" dir="ltr">
              clipId: {result.clipId}
            </div>
            <p className="text-[11px] text-white/50">يمكنك إغلاق هذه الصفحة الآن والرجوع لمحادثة MCP لنشره أو جدولته.</p>
          </div>
        ) : !meta?.valid ? (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            {meta?.error || 'رابط الرفع غير صالح أو منتهي الصلاحية.'}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-xs">
              <span className="text-white/50">القناة</span>
              <span className="font-bold text-white">{meta.channelName}</span>
            </div>

            {err && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {err}
              </p>
            )}

            <label className="block cursor-pointer rounded-xl border border-dashed border-white/20 bg-black/25 p-5 text-center transition hover:border-[#b967ff]/60">
              <input
                type="file"
                accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/*"
                className="sr-only"
                disabled={uploading}
                onChange={(e) => {
                  const picked = e.target.files?.[0] ?? null;
                  setFile(picked);
                  setErr(null);
                }}
              />
              <Film className="mx-auto mb-2 h-7 w-7 text-white/45" />
              {file ? (
                <div className="space-y-0.5">
                  <p className="truncate text-xs font-bold text-white">{file.name}</p>
                  <p className="font-mono text-[11px] tabular-nums text-white/50">
                    {(file.size / (1024 * 1024)).toFixed(1)} MB
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-white/85">اضغط لاختيار فيديو من هاتفك</p>
                  <p className="text-[11px] text-white/45">
                    MP4 / MOV / WEBM — حتى {meta.maxSizeMb ?? 250}MB
                  </p>
                </div>
              )}
            </label>

            <div className="space-y-2 rounded-xl border border-white/10 bg-black/25 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white/80">مدة الـ Short</span>
                <span className="font-mono font-bold tabular-nums text-[#d6a4ff]">{durationSec}s</span>
              </div>
              <div className="grid grid-cols-5 gap-1.5" dir="ltr">
                {DURATION_PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    disabled={uploading}
                    onClick={() => setDurationSec(d)}
                    className={`rounded-lg border px-2 py-1.5 font-mono text-[11px] font-semibold transition ${
                      durationSec === d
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
                min={15}
                max={180}
                step={5}
                disabled={uploading}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="w-full accent-[#b967ff]"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2 space-y-1">
                <label className="block text-[11px] text-white/55">عنوان الفيديو</label>
                <input
                  type="text"
                  maxLength={100}
                  disabled={uploading}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="عنوان قصير وجذاب..."
                  className="w-full rounded-lg border border-white/10 bg-black/45 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] text-white/55">بداية القص (ث)</label>
                <input
                  type="number"
                  min={0}
                  max={43200}
                  disabled={uploading}
                  value={startSec}
                  onChange={(e) => setStartSec(Math.max(0, Number(e.target.value) || 0))}
                  dir="ltr"
                  className="w-full rounded-lg border border-white/10 bg-black/45 px-3 py-2 font-mono text-xs text-white focus:border-[#b967ff] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-white/55">الوصف (اختياري)</label>
              <textarea
                rows={2}
                maxLength={4000}
                disabled={uploading}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="وصف مختصر يظهر أسفل الفيديو..."
                className="w-full resize-none rounded-lg border border-white/10 bg-black/45 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-white/55">هاشتاغات</label>
              <input
                type="text"
                disabled={uploading}
                value={hashtags}
                onChange={(e) => setHashtags(e.target.value)}
                dir="ltr"
                placeholder="#Shorts #Gaming"
                className="w-full rounded-lg border border-white/10 bg-black/45 px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
              />
            </div>

            {uploading && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-white/70">
                  <span>{stageLabel}</span>
                  <span className="font-mono tabular-nums">{progress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-gradient-to-r from-[#b967ff] to-[#ff2d78] transition-all duration-200"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={!file || uploading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-3 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-40"
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
              {uploading ? 'جارٍ المعالجة...' : 'رفع وتجهيز الـ Short'}
            </button>

            <div className="flex items-start gap-2 text-[11px] leading-relaxed text-white/45">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>يُحفظ الفيديو داخل مساحة قناتك المعزولة فقط ويُحوَّل أوتوماتيكياً لصيغة عمودية 9:16.</span>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
