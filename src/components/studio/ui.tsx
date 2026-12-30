'use client';

import { useEffect, useRef, useState } from 'react';
import {
  BrainCircuit,
  Clapperboard,
  Clock,
  Cloud,
  Crosshair,
  Download,
  Globe,
  LayoutDashboard,
  PlugZap,
  Send,
  Settings2,
  Shield,
  Sparkles,
  Upload,
  Youtube,
} from 'lucide-react';
import type { SectionId } from '@/types/studio';

export const NEON = {
  purple: '#b967ff',
  pink: '#ff2d78',
  orange: '#ff8c42',
};

export interface SectionDef {
  id: SectionId;
  label: string;
  icon: React.ElementType;
  group: 'main' | 'production' | 'automation' | 'system';
}

export const SECTIONS: SectionDef[] = [
  { id: 'dashboard', label: 'لوحة القيادة', icon: LayoutDashboard, group: 'main' },
  { id: 'import', label: 'جيب فيديوهات', icon: Upload, group: 'main' },
  { id: 'youtube', label: 'استيراد روابط', icon: Youtube, group: 'main' },
  { id: 'analysis', label: 'تحليل AI', icon: BrainCircuit, group: 'production' },
  { id: 'highlights', label: 'اللحظات المميزة', icon: Sparkles, group: 'production' },
  { id: 'studio', label: 'ستوديو Shorts', icon: Clapperboard, group: 'production' },
  { id: 'export', label: 'مركز التصدير', icon: Download, group: 'production' },
  { id: 'hunter', label: 'القنّاص الذكي', icon: Crosshair, group: 'automation' },
  { id: 'brows', label: 'متصفح البحث', icon: Globe, group: 'automation' },
  { id: 'schedule', label: 'جدولة النشر', icon: Clock, group: 'automation' },
  { id: 'mcp', label: 'MCP تحكم عن بعد', icon: PlugZap, group: 'automation' },
  { id: 'saas', label: 'إدارة الزبناء و MCP', icon: Shield, group: 'system' },
  { id: 'storage', label: 'التخزين السحابي', icon: Cloud, group: 'system' },
  { id: 'telegram', label: 'تيليجرام سحابي', icon: Send, group: 'system' },
  { id: 'settings', label: 'الإعدادات', icon: Settings2, group: 'system' },
];

export const SECTION_GROUPS: { id: SectionDef['group']; label: string }[] = [
  { id: 'main', label: 'الرئيسية' },
  { id: 'production', label: 'الإنتاج والمونتاج' },
  { id: 'automation', label: 'الأتمتة والبحث' },
  { id: 'system', label: 'التخزين والنظام' },
];

export function NeonCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-2xl border border-white/[0.08] bg-[#120d1f]/75 shadow-[0_10px_36px_rgba(0,0,0,0.32)] backdrop-blur-md transition-colors ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionTitle({
  icon: Icon,
  title,
  subtitle,
  action,
}: {
  icon: React.ElementType;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#b967ff] via-[#ff2d78] to-[#ff8c42] shadow-[0_0_20px_rgba(255,45,120,0.3)]">
            <Icon className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold tracking-wide text-white sm:text-xl">{title}</h2>
            <p className="text-xs text-white/50 sm:text-sm">{subtitle}</p>
          </div>
        </div>
        {action}
      </div>
      <div className="mt-3 h-px w-full bg-gradient-to-l from-transparent via-[#ff2d78]/40 to-transparent" />
    </div>
  );
}

/** Controlled input that auto-saves while you type (debounced). */
export function AutoSaveInput({
  value,
  onSave,
  placeholder,
  mono = false,
  type = 'text',
}: {
  value: string;
  onSave: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  type?: 'text' | 'password';
}) {
  const [draft, setDraft] = useState(value);
  const lastProp = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focused = useRef(false);

  // Sync external updates only when input isn't actively being edited.
  useEffect(() => {
    if (value !== lastProp.current) {
      lastProp.current = value;
      if (!focused.current) setDraft(value);
    }
  }, [value]);

  const change = (v: string) => {
    setDraft(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onSave(v), 600);
  };

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <input
      type={type}
      value={draft}
      dir={mono ? 'ltr' : undefined}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        if (draft !== lastProp.current) {
          if (timer.current) clearTimeout(timer.current);
          onSave(draft);
        }
      }}
      onChange={(e) => change(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (timer.current) clearTimeout(timer.current);
          onSave(draft);
          (e.target as HTMLInputElement).blur();
        }
      }}
      placeholder={placeholder}
      className={`w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-white/25 transition focus:border-[#ff5fa2] focus:outline-none ${mono ? 'font-mono text-xs' : ''}`}
    />
  );
}

export function ScoreRing({ score }: { score: number }) {
  const color = score >= 70 ? NEON.orange : score >= 45 ? NEON.pink : NEON.purple;
  return (
    <div
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white tabular-nums"
      style={{ background: `conic-gradient(${color} ${Math.max(0, Math.min(100, score))}%, rgba(255,255,255,0.08) 0%)` }}
    >
      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#171021]">
        {Math.round(score)}
      </div>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    imported: 'bg-white/10 text-white/70',
    processing: 'bg-[#ff8c42]/20 text-[#ff8c42] animate-pulse',
    analyzed: 'bg-[#b967ff]/20 text-[#cfa0ff]',
    failed: 'bg-red-500/20 text-red-300',
    pending: 'bg-yellow-500/15 text-yellow-300',
    approved: 'bg-emerald-500/20 text-emerald-300',
    rejected: 'bg-white/10 text-white/45',
    running: 'bg-[#ff8c42]/20 text-[#ff8c42]',
    completed: 'bg-emerald-500/20 text-emerald-300',
  };
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${map[status] ?? 'bg-white/10 text-white/60'}`}>
      {status}
    </span>
  );
}
