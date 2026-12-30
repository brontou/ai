'use client';

import { useEffect, useState } from 'react';
import { Download, Globe, Loader2 } from 'lucide-react';
import type { BrowsHuntT, SettingsT } from '@/types/studio';
import { safeJson } from '@/lib/studio-client';
import { NeonCard, SectionTitle } from './ui';

export function BrowsSection({
  settings,
  notify,
}: {
  settings: SettingsT | null;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}) {
  const [browsQuery, setBrowsQuery] = useState(settings?.browsQuery || 'gta 6 gameplay');
  const [browsBusy, setBrowsBusy] = useState(false);
  const [browsRes, setBrowsRes] = useState<BrowsHuntT | null>(null);
  const [browsImporting, setBrowsImporting] = useState<string | null>(null);
  const [browsAt, setBrowsAt] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const r = await fetch('/api/brows');
        if (!r.ok || dead) return;
        const d = (await safeJson(r)) as {
          busy?: boolean;
          last?: { at: string; query: string; result: BrowsHuntT } | null;
        };
        if (d.last?.result && !dead) {
          setBrowsRes(d.last.result);
          setBrowsAt(d.last.at);
          if (d.last.query) setBrowsQuery(d.last.query);
        }
        if (d.busy && !dead) setBrowsBusy(true);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      dead = true;
    };
  }, []);

  const browsHuntNow = async () => {
    setBrowsBusy(true);
    setBrowsRes(null);
    notify('🌐 Brows كيقلب فـ Kick وYouTube على محتوى GTA VI…');
    try {
      const r = await fetch('/api/brows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'hunt', query: browsQuery }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل البحث'));
      setBrowsRes({ ...((d.result as BrowsHuntT) ?? {}), query: String(d.query ?? browsQuery), at: String(d.at ?? '') });
      setBrowsAt(typeof d.at === 'string' ? d.at : null);
      notify('🌐 Brows لقا نتائج — شوفهم تحت');
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setBrowsBusy(false);
    }
  };

  const browsImport = async (url: string) => {
    setBrowsImporting(url);
    try {
      const r = await fetch('/api/brows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'import', url }),
      });
      const d = await safeJson(r);
      if (!r.ok) throw new Error(String(d.error ?? 'فشل الاستيراد'));
      notify('📥 تحمّل وبدى التحليل — بوابة GTA غادي تحقق المحتوى');
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setBrowsImporting(null);
    }
  };

  const gtaChannels = browsRes?.kick_channels?.filter((c) => c.gta6) ?? [];

  return (
    <div className="space-y-6">
      <SectionTitle
        icon={Globe}
        title="متصفح البحث — Brows"
        subtitle="البحث الذكي فـ Kick و YouTube باستعمال Kick API · yt-dlp · Chromium"
      />

      <NeonCard className="p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white/90">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#42c8ff]/15">
              <Globe className="h-4 w-4 text-[#42c8ff]" />
            </span>
            بحث جديد عن محتوى GTA VI
          </h3>
          {browsBusy && (
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#42c8ff]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> كيقلب فالمواقع…
            </span>
          )}
          {!browsBusy && browsAt && (
            <span className="text-[11px] text-white/40">آخر بحث: {new Date(browsAt).toLocaleString('fr-MA')}</span>
          )}
        </div>
        <p className="mb-4 text-xs leading-relaxed text-white/50">
          كيجيب قنوات و <span dir="ltr">VODs</span> حقيقية من <span dir="ltr">Kick</span> ونتائج <span dir="ltr">YouTube</span> — كل استيراد كيدوز من بوابة تحقق <span dir="ltr">GTA</span> قبل أي معالجة ولا نشر.
        </p>
        <div className="flex flex-wrap gap-2 sm:flex-nowrap">
          <input
            value={browsQuery}
            onChange={(e) => setBrowsQuery(e.target.value)}
            placeholder="gta 6 gameplay"
            dir="ltr"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && browsQuery.trim() && !browsBusy) void browsHuntNow();
            }}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-white/25 focus:border-[#42c8ff]/60 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void browsHuntNow()}
            disabled={browsBusy || !browsQuery.trim()}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#42c8ff] to-[#b967ff] px-5 py-2.5 text-sm font-bold text-white shadow-[0_0_20px_rgba(66,200,255,0.25)] disabled:opacity-40"
          >
            {browsBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />} بحث
          </button>
        </div>
      </NeonCard>

      {browsRes && (
        <div className="grid gap-5 lg:grid-cols-2">
          {(browsRes.kick_vods?.length ?? 0) > 0 && (
            <NeonCard className="p-5">
              <h3 className="mb-3 text-xs font-bold text-white/70">🎬 VODs GTA VI من Kick</h3>
              <div className="space-y-2">
                {browsRes.kick_vods!.map((v) => (
                  <div
                    key={v.url}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-black/30 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">{v.title || v.url}</div>
                      <div dir="ltr" className="text-right text-[10px] text-[#42c8ff]">
                        kick/{v.channel}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void browsImport(v.url)}
                      disabled={browsImporting !== null}
                      className="flex shrink-0 items-center gap-1 rounded-lg bg-[#42c8ff]/20 px-3 py-1.5 text-[10px] font-bold text-[#42c8ff] hover:bg-[#42c8ff]/30 disabled:opacity-40"
                    >
                      {browsImporting === v.url ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />} استيراد
                    </button>
                  </div>
                ))}
              </div>
            </NeonCard>
          )}
          {(browsRes.youtube?.length ?? 0) > 0 && (
            <NeonCard className="p-5">
              <h3 className="mb-3 text-xs font-bold text-white/70">▶️ نتائج YouTube</h3>
              <div className="space-y-2">
                {browsRes.youtube!.map((v) => (
                  <div
                    key={v.url}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-black/30 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">{v.title}</div>
                      <div dir="ltr" className="truncate text-right text-[10px] text-white/40">
                        {v.url}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void browsImport(v.url)}
                      disabled={browsImporting !== null}
                      className="flex shrink-0 items-center gap-1 rounded-lg bg-[#ff2d78]/20 px-3 py-1.5 text-[10px] font-bold text-[#ff5fa2] hover:bg-[#ff2d78]/30 disabled:opacity-40"
                    >
                      {browsImporting === v.url ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />} استيراد
                    </button>
                  </div>
                ))}
              </div>
            </NeonCard>
          )}
          {gtaChannels.length > 0 && (
            <NeonCard className="p-5 lg:col-span-2">
              <h3 className="mb-3 text-xs font-bold text-white/70">👥 قنوات GTA VI حية على Kick ({gtaChannels.length})</h3>
              <div className="flex flex-wrap gap-2">
                {gtaChannels.map((c) => (
                  <a
                    key={c.channel}
                    href={c.kickUrl}
                    target="_blank"
                    rel="noreferrer"
                    dir="ltr"
                    className="rounded-lg border border-[#42c8ff]/30 bg-[#42c8ff]/10 px-3 py-1.5 text-[11px] font-bold text-[#42c8ff] transition hover:bg-[#42c8ff]/20"
                    title={c.cardText}
                  >
                    kick/{c.channel}
                  </a>
                ))}
              </div>
            </NeonCard>
          )}
          {(browsRes.kick_vods?.length ?? 0) === 0 && (browsRes.youtube?.length ?? 0) === 0 && gtaChannels.length === 0 && (
            <NeonCard className="p-8 text-center lg:col-span-2">
              <p className="text-sm text-white/45">
                آخر بحث ما جابش نتائج — جرب كلمة أخرى (مثلاً <span dir="ltr" className="font-mono text-white/70">gta 6 gameplay</span>).
              </p>
            </NeonCard>
          )}
        </div>
      )}

      {!browsRes && !browsBusy && (
        <NeonCard className="p-8 text-center">
          <Globe className="mx-auto mb-3 h-8 w-8 text-white/20" />
          <p className="text-sm text-white/45">مازال ماكاينش بحث — دخّل كلمة البحث فوق وكليكي بحث.</p>
        </NeonCard>
      )}
    </div>
  );
}
