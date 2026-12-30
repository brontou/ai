import type { TermLine } from '@/types/studio';

/** Safely parse a job's stagesLog (string | array | garbage) into renderable entries. */
export function parseStages(raw: unknown): { stage: string; message: string; ts: string; progress: number }[] {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) return [];
    return arr.map((x) =>
      typeof x === 'string'
        ? { stage: '', message: x, ts: '', progress: 0 }
        : {
            stage: String(x?.stage ?? ''),
            message: String(x?.message ?? ''),
            ts: String(x?.ts ?? ''),
            progress: Number(x?.progress ?? 0),
          }
    );
  } catch {
    return [];
  }
}

/** Safe JSON parse — the preview proxy can return HTML error pages on big uploads. */
export async function safeJson(r: Response): Promise<Record<string, unknown>> {
  try {
    return (await r.json()) as Record<string, unknown>;
  } catch {
    return { error: 'السيرفر رد جواب ماشي JSON — غالباً الملف كبير بزاف ولا الصفحة وقفات. عاود جرب ولا صغر الفيديو.' };
  }
}

export function fmt(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const m = Math.floor(safe / 60);
  const s = Math.round(safe % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Format large minute totals cleanly with LTR digit grouping. */
export function formatMinutes(totalMinutes: number): string {
  const n = Number.isFinite(totalMinutes) && totalMinutes > 0 ? Math.round(totalMinutes) : 0;
  return `${n.toLocaleString('en-US')} min`;
}

/** Stable JSON signature for skipping redundant React state updates during polling. */
export function jsonSignature(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(Date.now());
  }
}

/** Returns true only when the next payload differs from the last seen signature. */
export function hasPayloadChanged(lastSig: string | null, nextValue: unknown): { changed: boolean; sig: string } {
  const sig = jsonSignature(nextValue);
  return { changed: lastSig !== sig, sig };
}

export function termColor(line: TermLine): string {
  if (line.kind === 'err') return 'text-red-400';
  if (line.kind === 'ok') return 'text-emerald-400';
  if (line.kind === 'warn') return 'text-yellow-400';
  if (line.kind === 'cmd') return 'text-[#ff2d78] font-bold';
  const m = `${line.msg} ${line.stage}`.toLowerCase();
  if (/error|failed|فشل/.test(m)) return 'text-red-400';
  if (/gemini|glm|ai|metadata|score|reason|cloud|☁️/.test(m)) return 'text-[#ff5fa2]';
  if (/download|youtube|yt-dlp|hunt|صيد/.test(m)) return 'text-yellow-400';
  if (/publish|تنشر|youtu\.be/.test(m)) return 'text-emerald-400';
  if (/chunk|scene|frame|cut|render|extract|upload/i.test(m)) return 'text-[#ff8c42]';
  return 'text-white/65';
}

export const HELP_LINES = [
  '/help — الأوامر · /status — حالة كاملة · /sys — CPU/RAM/Disk',
  '/ps — بروصيسوس · /jobs — جوبات · /videos — مكتبة · /clips — كليبات',
  '/hunt — القنّاص · /hunt-now — صيد دابا · /boost — Boost · /kill — ☠️',
  '/ai <سؤال> — هدر مع Gemini · /settings — إعدادات · /logs 30 · /clear',
];
