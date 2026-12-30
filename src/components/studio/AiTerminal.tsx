'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Terminal as TerminalIcon } from 'lucide-react';
import type { SysStatsT, TermLine } from '@/types/studio';
import { HELP_LINES, hasPayloadChanged, termColor } from '@/lib/studio-client';

export function AiTerminal({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const [lines, setLines] = useState<TermLine[]>([]);
  const [stats, setStats] = useState<SysStatsT | null>(null);
  const [cmd, setCmd] = useState('');
  const [hist, setHist] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [helped, setHelped] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSigRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const r = await fetch('/api/terminal');
      if (r.status === 401 || r.status === 403 || !r.ok) return;
      const d = (await r.json().catch(() => ({}))) as { lines?: TermLine[]; stats?: SysStatsT };
      const check = hasPayloadChanged(lastSigRef.current, {
        n: d.lines?.length ?? 0,
        last: d.lines?.[d.lines.length - 1]?.msg ?? '',
        cpu: d.stats?.cpuPercent ?? 0,
        mem: d.stats?.memPercent ?? 0,
        disk: d.stats?.disk?.percent ?? 0,
        procs: d.stats?.processes?.length ?? 0,
      });
      if (!check.changed) return;
      lastSigRef.current = check.sig;
      setLines(d.lines ?? []);
      setStats(d.stats ?? null);
    } catch {
      /* server restart — ignore */
    }
  }, []);

  useEffect(() => {
    if (!open) {
      // Closed drawer only refreshes lightly every 30s while visible
      const t = setInterval(() => void refresh(), 30000);
      const onVis = () => { if (!document.hidden) void refresh(); };
      document.addEventListener('visibilitychange', onVis);
      return () => {
        clearInterval(t);
        document.removeEventListener('visibilitychange', onVis);
      };
    }
    void refresh();
    const t = setInterval(() => void refresh(), 4000);
    const onVis = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refresh, open]);

  useEffect(() => {
    if (open && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [lines.length, open]);

  const send = useCallback(async (raw?: string) => {
    const c = (raw ?? cmd).trim();
    if (!c || busy) return;
    const full = c.startsWith('/') ? c : `/ai ${c}`;
    setCmd('');
    setBusy(true);
    setHistIdx(-1);
    setHist((h) => [full, ...h.filter((x) => x !== full)].slice(0, 40));
    try {
      const r = await fetch('/api/terminal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd: full }),
      });
      const d = (await r.json()) as { lines?: TermLine[]; stats?: SysStatsT; error?: string };
      if (d.lines) setLines(d.lines);
      if (d.stats) setStats(d.stats);
      lastSigRef.current = null;
      if (!r.ok && d.error) setLines((ls) => [...ls, { ts: '', stage: 'err', msg: d.error!, kind: 'err' }]);
    } catch (e) {
      setLines((ls) => [...ls, { ts: '', stage: 'err', msg: (e as Error).message, kind: 'err' }]);
    } finally {
      setBusy(false);
    }
  }, [cmd, busy]);

  useEffect(() => {
    if (open && !helped && lines.length === 0) {
      setHelped(true);
      void send('/help');
    }
  }, [open, helped, lines.length, send]);

  const last = lines.length ? lines[lines.length - 1] : null;
  const bar = (label: string, pct: number, color: string) => (
    <div>
      <div className="mb-1 flex justify-between text-[10px] text-white/50">
        <span>{label}</span>
        <span className={`${color} tabular-nums`}>{pct}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full rounded-full ${color}`}
          style={{ width: `${Math.min(pct, 100)}%`, backgroundColor: 'currentColor', opacity: 0.85 }}
        />
      </div>
    </div>
  );

  return (
    <div className="fixed inset-x-0 bottom-0 z-40" style={{ direction: 'ltr' }}>
      <div className="border-t border-white/10 bg-[#0b0714]/92 shadow-[0_-10px_40px_rgba(0,0,0,0.45)] backdrop-blur-xl">
        <button
          type="button"
          onClick={onToggle}
          className="mx-auto flex w-full max-w-[1600px] items-center gap-3 px-4 py-2 text-left transition hover:bg-white/[0.03]"
        >
          <span className="flex items-center gap-2 text-[11px] font-bold tracking-wider text-white/85">
            <span className={`h-2 w-2 rounded-full ${busy ? 'animate-ping bg-[#ff8c42]' : 'bg-emerald-400'}`} />
            <TerminalIcon className="h-3.5 w-3.5 text-[#ff5fa2]" />
            <span>TERMINAL</span>
          </span>
          <span className="hidden items-center gap-1.5 text-[10px] font-medium text-white/60 tabular-nums sm:flex">
            <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5">CPU {stats?.cpuPercent ?? '–'}%</span>
            <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5">RAM {stats?.memPercent ?? '–'}%</span>
            <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5">DISK {stats?.disk.percent ?? '–'}%</span>
            {stats && stats.processes.length > 0 && (
              <span className="rounded-md border border-[#ff8c42]/30 bg-[#ff8c42]/15 px-2 py-0.5 text-[#ff8c42]">
                {stats.processes.length} proc
              </span>
            )}
          </span>
          <span className="ml-auto hidden max-w-[42%] truncate font-mono text-[10px] text-white/45 md:block">
            {last ? (
              <span dir="ltr">$ {last.msg.slice(0, 72)}</span>
            ) : (
              <>
                <span dir="ltr" className="text-white/65">$ /help</span>
                {' — أو كتب أي سؤال لـ '}
                <span dir="ltr">Gemini</span>
              </>
            )}
          </span>
          <span className="ml-auto text-white/60 sm:ml-0">
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </span>
        </button>

        {open && (
          <div className="mx-auto grid max-w-[1600px] grid-cols-1 border-t border-white/10 md:grid-cols-[1fr_250px]">
            <div className="border-white/5 md:border-r">
              <div
                ref={bodyRef}
                className="h-[28vh] max-h-[300px] min-h-[170px] space-y-1 overflow-y-auto px-4 py-2.5 font-mono text-[11px] leading-relaxed"
              >
                {lines.length === 0 && (
                  <div className="text-white/40">
                    $ الترمينال واجد — كل عملية فالستوديو كتبان هنا مباشرة
                    <div className="mt-1 space-y-0.5 text-[#cfa0ff]">{HELP_LINES.map((h) => <div key={h}>{h}</div>)}</div>
                  </div>
                )}
                {lines.map((l, i) => (
                  <div key={`${l.ts}-${i}`} className="flex gap-2">
                    {l.ts && <span className="shrink-0 text-white/25">[{l.ts}]</span>}
                    <span className="shrink-0 text-[#b967ff]">[{l.stage}]</span>
                    <span className={termColor(l)}>{l.msg}</span>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 border-t border-white/10 bg-black/40 px-4 py-2">
                <span className="font-mono text-[11px] font-bold text-emerald-400">$</span>
                <input
                  ref={inputRef}
                  value={cmd}
                  onChange={(e) => setCmd(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void send();
                    else if (e.key === 'ArrowUp' && hist.length) {
                      const ni = Math.min(histIdx + 1, hist.length - 1);
                      setHistIdx(ni);
                      setCmd(hist[ni] ?? '');
                    } else if (e.key === 'ArrowDown' && histIdx >= 0) {
                      const ni = histIdx - 1;
                      setHistIdx(ni);
                      setCmd(ni >= 0 ? hist[ni] ?? '' : '');
                    }
                  }}
                  placeholder="كتب أمر (/help) ولا سؤال لـ Gemini..."
                  className="w-full bg-transparent font-mono text-[11px] text-white placeholder:text-white/30 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void send()}
                  disabled={busy}
                  className="shrink-0 rounded-md bg-[#ff2d78]/25 px-2.5 py-1 text-[10px] font-bold text-[#ff8ab6] transition hover:bg-[#ff2d78]/40 disabled:opacity-40"
                >
                  RUN
                </button>
                <button
                  type="button"
                  onClick={() => void send('/help')}
                  className="shrink-0 rounded-md bg-white/10 px-2.5 py-1 text-[10px] font-bold text-white/65 transition hover:bg-white/20"
                >
                  /help
                </button>
              </div>
            </div>

            <div className="hidden space-y-2.5 bg-black/25 px-4 py-3 md:block" style={{ direction: 'rtl' }}>
              <div className="text-[10px] font-bold uppercase tracking-widest text-white/40">موارد الجهاز</div>
              {bar('CPU', stats?.cpuPercent ?? 0, stats && stats.cpuPercent > 80 ? 'text-red-400' : 'text-emerald-400')}
              {bar('RAM', stats?.memPercent ?? 0, stats && stats.memPercent > 85 ? 'text-red-400' : 'text-[#b967ff]')}
              {bar('Disk', stats?.disk.percent ?? 0, stats && stats.disk.percent > 90 ? 'text-red-400' : 'text-[#ff8c42]')}
              <div className="space-y-0.5 text-[10px] text-white/45">
                <div dir="ltr" className="text-right tabular-nums">
                  {stats ? `${stats.memUsedMb}/${stats.memTotalMb} MB · free ${stats.disk.freeGb} GB` : '–'}
                </div>
                <div dir="ltr" className="text-right tabular-nums">
                  {stats ? `${stats.cores} cores · load ${stats.load1}` : '–'}
                </div>
                <div dir="ltr" className="text-right tabular-nums">
                  {stats ? `uptime ${Math.floor(stats.uptimeSec / 3600)}h ${Math.floor((stats.uptimeSec % 3600) / 60)}m` : '–'}
                </div>
                <div dir="ltr" className="truncate text-right">
                  {stats ? `${stats.platform} · Node ${stats.nodeVer}` : '–'}
                </div>
              </div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-white/40">العمليات</div>
              <div className="space-y-0.5 font-mono text-[9px] text-white/50" style={{ direction: 'ltr' }}>
                {stats && stats.processes.length > 0 ? (
                  stats.processes.slice(0, 4).map((p) => (
                    <div key={p.pid} className="truncate text-orange-300" title={p.cmd}>
                      [{p.pid}] {p.cmd}
                    </div>
                  ))
                ) : (
                  <div className="text-white/25">ماكاين — كلشي واقف</div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
