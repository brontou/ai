'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Play,
  PlugZap,
  Power,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { NeonCard, SectionTitle } from './ui';

interface McpTool {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

interface McpResource {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

interface McpActivity {
  ts: string;
  method: string;
  target?: string;
  ok: boolean;
}

interface McpCapabilities {
  nodeVersion: string;
  isCloudRun: boolean;
  hasPython3: boolean;
  hasFfmpeg: boolean;
  browsEngine: 'node-native' | 'python-hybrid';
  storageWritable: boolean;
}

interface McpConfig {
  enabled: boolean;
  authSource: 'env' | 'db' | 'none';
  tokenConfigured: boolean;
  tokenLast4: string;
  endpointPath: string;
  protocolVersion: string;
  serverInfo: { name: string; version: string };
  tools: McpTool[];
  resources: McpResource[];
  prompts?: { name: string; description: string }[];
  recentCalls: McpActivity[];
  capabilities?: McpCapabilities;
}

export function McpSection({ notify }: { notify: (msg: string, kind?: 'ok' | 'err') => void }) {
  const [config, setConfig] = useState<McpConfig | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<'cursor' | 'curl'>('cursor');
  const [selectedTool, setSelectedTool] = useState<string>('get_schedule');
  const [toolArgs, setToolArgs] = useState<string>('{}');
  const [toolResult, setToolResult] = useState<{ ok: boolean; text: string } | null>(null);
  const origin = useSyncExternalStore(
    () => () => {},
    () => (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'),
    () => 'http://localhost:3000'
  );

  const safeReadJson = async <T,>(r: Response): Promise<T | null> => {
    const text = await r.text();
    if (!text) return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  };

  const loadConfig = useCallback(async () => {
    try {
      const r = await fetch('/api/mcp/config', { cache: 'no-store' });
      const d = await safeReadJson<McpConfig & { error?: string }>(r);
      if (!r.ok || !d || !Array.isArray(d.tools)) {
        if (!r.ok) {
          notify(d?.error || `تعذّر تحميل إعدادات MCP (HTTP ${r.status})`, 'err');
        }
        return;
      }
      setConfig(d);
    } catch {
      notify('تعذّر الاتصال بـ /api/mcp/config', 'err');
    } finally {
      setLoaded(true);
    }
  }, [notify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadConfig();
    }, 0);
    return () => clearTimeout(t);
  }, [loadConfig]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      notify('تنسخ للحافظة ✅');
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      notify('ماقدرتش ننسخ — انسخ يدوياً', 'err');
    }
  };

  const toggleEnabled = async () => {
    if (!config) return;
    setBusy('toggle');
    try {
      const r = await fetch('/api/mcp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle', enabled: !config.enabled }),
      });
      const d = await safeReadJson<{ config?: McpConfig; error?: string }>(r);
      if (!r.ok || !d?.config) throw new Error(d?.error || `فشل تغيير الحالة (HTTP ${r.status})`);
      setConfig(d.config);
      notify(d.config.enabled ? 'MCP شعل ✅' : 'MCP توقف مؤقتاً');
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const generateToken = async () => {
    setBusy('token');
    try {
      const r = await fetch('/api/mcp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate-token' }),
      });
      const d = await safeReadJson<{ token?: string; config?: McpConfig; error?: string }>(r);
      if (!r.ok || !d?.token || !d.config) throw new Error(d?.error || `فشل توليد المفتاح (HTTP ${r.status})`);
      setFreshToken(d.token);
      setConfig(d.config);
      notify('تولّد مفتاح MCP جديد ✅ — انسخو دابا (كيبان مرة وحدة فقط)');
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const revokeToken = async () => {
    setBusy('revoke');
    try {
      const r = await fetch('/api/mcp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke-token' }),
      });
      const d = await safeReadJson<{ config?: McpConfig; error?: string }>(r);
      if (!r.ok || !d?.config) throw new Error(d?.error || `فشل إلغاء المفتاح (HTTP ${r.status})`);
      setFreshToken(null);
      setConfig(d.config);
      notify('تلغى مفتاح MCP وتوقف السيرفر');
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const runToolTest = async () => {
    let parsedArgs: Record<string, unknown> = {};
    try {
      const raw = toolArgs.trim() || '{}';
      const obj = JSON.parse(raw) as unknown;
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new Error('خاصك تدخل JSON object بحال {}');
      }
      parsedArgs = obj as Record<string, unknown>;
    } catch (e) {
      setToolResult({ ok: false, text: (e as Error).message });
      return;
    }

    setBusy('test');
    try {
      const r = await fetch('/api/mcp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test-tool', name: selectedTool, arguments: parsedArgs }),
      });
      const d = await safeReadJson<{ ok?: boolean; output?: unknown; error?: string; config?: McpConfig }>(r);
      if (d?.config) setConfig(d.config);
      if (!r.ok || !d) {
        setToolResult({ ok: false, text: d?.error || `فشل الاختبار (HTTP ${r.status})` });
        return;
      }
      setToolResult({ ok: true, text: JSON.stringify(d.output, null, 2) });
    } catch (e) {
      setToolResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const endpointUrl = `${origin}${config?.endpointPath ?? '/api/mcp'}`;
  const displayToken = freshToken ?? 'YOUR_MCP_TOKEN';

  const cursorSnippet = JSON.stringify(
    {
      mcpServers: {
        'gta6-vibes-studio': {
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${displayToken}`,
          },
        },
      },
    },
    null,
    2
  );

  const curlSnippet = `curl -X POST "${endpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${displayToken}" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_studio_status","arguments":{}}}'`;

  if (!loaded) {
    return (
      <div className="flex items-center justify-center py-16 text-white/40">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  const tools = config?.tools ?? [];
  const resources = config?.resources ?? [];
  const activeToolDef = tools.find((t) => t.name === selectedTool);

  return (
    <div className="space-y-6">
      <SectionTitle
        icon={PlugZap}
        title="MCP — تحكم عن بعد"
        subtitle="اربط الاستوديو مع Cursor أو Claude أو أي عميل MCP بمفتاح سري محمي وتشغيل وقتما بغيتي"
      />

      {/* Master Control + Auth Status */}
      <NeonCard className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-white">حالة سيرفر MCP</span>
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                  config?.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-white/50'
                }`}
              >
                {config?.enabled ? 'شاعل ومتاح' : 'واقف (مقفول)'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-[#b967ff]/30 bg-[#b967ff]/10 px-2 py-0.5 text-[11px] font-semibold text-[#e9d5ff]" dir="ltr">
                <ShieldCheck className="h-3 w-3" /> v{config?.serverInfo?.version ?? '2.0.0'} · {config?.tools?.length ?? 30} tools · {config?.prompts?.length ?? 3} prompts
              </span>
            </div>
            <div className="text-xs text-white/45">
              المصادقة: {config?.authSource === 'env'
                ? 'مربوط عبر MCP_API_TOKEN فالبيئة'
                : config?.authSource === 'db'
                  ? `مفتاح مشفّر (آخر 4 حروف: ••••${config.tokenLast4})`
                  : 'مازال ما تولّدش مفتاح بعد'}
            </div>
            {config?.capabilities && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px] font-mono text-white/60" dir="ltr">
                <span className="rounded bg-white/5 px-2 py-0.5">Node {config.capabilities.nodeVersion}</span>
                <span className={`rounded px-2 py-0.5 ${config.capabilities.browsEngine === 'node-native' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-cyan-500/15 text-cyan-300'}`}>
                  Brows: {config.capabilities.browsEngine}
                </span>
                <span className={`rounded px-2 py-0.5 ${config.capabilities.hasFfmpeg ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                  FFmpeg: {config.capabilities.hasFfmpeg ? 'ON' : 'OFF'}
                </span>
                <span className={`rounded px-2 py-0.5 ${config.capabilities.hasPython3 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-white/50'}`}>
                  Python3: {config.capabilities.hasPython3 ? 'ON' : 'Node fallback'}
                </span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void toggleEnabled()}
              disabled={busy === 'toggle'}
              className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                config?.enabled
                  ? 'bg-emerald-500/25 text-emerald-300 hover:bg-emerald-500/35'
                  : 'bg-gradient-to-r from-[#b967ff] to-[#ff2d78] text-white hover:opacity-90'
              }`}
            >
              {busy === 'toggle' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />}
              {config?.enabled ? 'إيقاف MCP' : 'تفعيل MCP'}
            </button>
            <button
              type="button"
              onClick={() => void generateToken()}
              disabled={busy === 'token' || config?.authSource === 'env'}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-bold text-white/80 hover:bg-white/10 disabled:opacity-40"
            >
              {busy === 'token' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
              {config?.tokenConfigured ? 'تدوير المفتاح' : 'توليد مفتاح'}
            </button>
            {config?.authSource === 'db' && (
              <button
                type="button"
                onClick={() => void revokeToken()}
                disabled={busy === 'revoke'}
                className="flex items-center gap-1.5 rounded-xl bg-red-500/15 px-3 py-2 text-xs font-bold text-red-400 hover:bg-red-500/25 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" /> إلغاء المفتاح
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadConfig()}
              aria-label="Refresh MCP status"
              className="rounded-xl border border-white/10 p-2 text-white/60 hover:bg-white/10 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* One-time generated token banner */}
        {freshToken && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3" data-testid="mcp-fresh-token">
            <div className="mb-1.5 text-xs font-bold text-emerald-300">
              المفتاح الجديد (انسخو دابا — كيتخزن غير الهاش SHA-256 ديالو وماغايبانش مرة أخرى)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded-lg bg-black/50 px-3 py-2 font-mono text-xs text-white" dir="ltr">
                {freshToken}
              </code>
              <button
                type="button"
                onClick={() => void copyText('token', freshToken)}
                className="flex items-center gap-1 rounded-lg bg-emerald-500/25 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/35"
              >
                {copiedKey === 'token' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} نسخ
              </button>
            </div>
          </div>
        )}

        {/* Endpoint URL */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5">
            <div className="text-xs font-semibold text-white/55">رابط MCP (Streamable HTTP)</div>
            <div className="flex items-center gap-2">
              <code className="font-mono text-xs text-[#ff8c42]" dir="ltr">{endpointUrl}</code>
              <button
                type="button"
                onClick={() => void copyText('url', endpointUrl)}
                className="rounded-lg bg-white/5 px-2 py-1 text-[11px] font-bold text-white/70 hover:bg-white/10"
              >
                {copiedKey === 'url' ? 'تنسخ' : 'نسخ'}
              </button>
            </div>
          </div>
          {origin.includes('ais-dev-') && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-200">
              تنبيه: رابط المعاينة (<code className="font-mono" dir="ltr">ais-dev-*</code>) محمي بصفحة <code className="font-mono" dir="ltr">Cookie check</code> من طرف منصة AI Studio نفسه. باش يخدم مع عملاء MCP الخارجيين بلا كوكيز، دير <strong>Publish</strong> واستعمل الرابط المنشور (<code className="font-mono" dir="ltr">/api/mcp</code> أو <code className="font-mono" dir="ltr">/mcp</code>) مع مفتاح Bearer فقط.
            </div>
          )}
        </div>
      </NeonCard>

      {/* Connection Snippets */}
      <NeonCard className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-bold text-white">إعدادات الربط السريع</div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSnippetTab('cursor')}
              className={`rounded-lg px-3 py-1 text-xs font-bold ${
                snippetTab === 'cursor' ? 'bg-[#b967ff]/25 text-white' : 'bg-white/5 text-white/50'
              }`}
            >
              JSON (Cursor / Claude)
            </button>
            <button
              type="button"
              onClick={() => setSnippetTab('curl')}
              className={`rounded-lg px-3 py-1 text-xs font-bold ${
                snippetTab === 'curl' ? 'bg-[#b967ff]/25 text-white' : 'bg-white/5 text-white/50'
              }`}
            >
              cURL
            </button>
            <button
              type="button"
              onClick={() => void copyText(snippetTab, snippetTab === 'cursor' ? cursorSnippet : curlSnippet)}
              className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1 text-xs font-bold text-white hover:bg-white/15"
            >
              {copiedKey === snippetTab ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} نسخ الكود
            </button>
          </div>
        </div>
        <pre
          dir="ltr"
          className="overflow-x-auto rounded-xl border border-white/10 bg-black/50 p-4 font-mono text-xs leading-relaxed text-emerald-200/90"
        >
          {snippetTab === 'cursor' ? cursorSnippet : curlSnippet}
        </pre>
      </NeonCard>

      {/* Live Tool Tester */}
      <NeonCard className="space-y-4 p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Wrench className="h-4 w-4 text-[#ff2d78]" /> تجربة الأدوات مباشرة ({tools.length})
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="space-y-1.5 md:col-span-1">
            <label htmlFor="mcp-tool-select" className="text-xs font-semibold text-white/60">الأداة</label>
            <select
              id="mcp-tool-select"
              value={selectedTool}
              onChange={(e) => {
                setSelectedTool(e.target.value);
                setToolArgs('{}');
                setToolResult(null);
              }}
              dir="ltr"
              className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 font-mono text-xs text-white focus:border-[#b967ff] focus:outline-none"
            >
              {tools.map((t) => (
                <option key={t.name} value={t.name}>{t.name}</option>
              ))}
            </select>
            {activeToolDef && (
              <p className="text-[11px] leading-relaxed text-white/45" dir="ltr">{activeToolDef.description}</p>
            )}
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <label htmlFor="mcp-tool-args" className="text-xs font-semibold text-white/60">المدخلات (JSON)</label>
            <div className="flex gap-2">
              <textarea
                id="mcp-tool-args"
                rows={3}
                value={toolArgs}
                onChange={(e) => setToolArgs(e.target.value)}
                dir="ltr"
                className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 font-mono text-xs text-white focus:border-[#b967ff] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void runToolTest()}
                disabled={busy === 'test'}
                className="flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-40"
              >
                {busy === 'test' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                تشغيل
              </button>
            </div>
          </div>
        </div>
        {toolResult && (
          <pre
            dir="ltr"
            data-testid="mcp-tool-result"
            className={`max-h-72 overflow-auto rounded-xl border p-3 font-mono text-[11px] leading-relaxed ${
              toolResult.ok
                ? 'border-emerald-500/25 bg-black/50 text-emerald-200'
                : 'border-red-500/25 bg-red-500/10 text-red-200'
            }`}
          >
            {toolResult.text}
          </pre>
        )}
      </NeonCard>

      {/* Catalog + Recent Activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <NeonCard className="p-5">
          <div className="mb-3 text-sm font-bold text-white">الأدوات والموارد المتاحة</div>
          <div className="space-y-2">
            {resources.map((r) => (
              <div key={r.uri} className="rounded-lg border border-white/5 bg-black/25 px-3 py-2" dir="ltr">
                <div className="font-mono text-xs font-bold text-[#ff8c42]">{r.uri}</div>
                <div className="text-[11px] text-white/45">{r.description}</div>
              </div>
            ))}
            <div className="mt-3 flex flex-wrap gap-1.5" dir="ltr">
              {tools.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => setSelectedTool(t.name)}
                  className={`rounded-md border px-2 py-1 font-mono text-[11px] transition ${
                    selectedTool === t.name
                      ? 'border-[#ff2d78]/60 bg-[#ff2d78]/15 text-white'
                      : 'border-white/10 bg-white/5 text-white/60 hover:text-white'
                  }`}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>
        </NeonCard>

        <NeonCard className="p-5">
          <div className="mb-3 text-sm font-bold text-white">آخر طلبات MCP</div>
          {(config?.recentCalls ?? []).length === 0 ? (
            <div className="py-6 text-center text-xs text-white/40">مازال ما وصل حتى طلب MCP فهاد الجلسة</div>
          ) : (
            <div className="space-y-1.5 font-mono text-[11px]" dir="ltr">
              {(config?.recentCalls ?? []).slice(0, 10).map((entry, idx) => (
                <div key={`${entry.ts}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-2.5 py-1.5">
                  <span className={entry.ok ? 'text-emerald-300' : 'text-red-300'}>
                    {entry.ok ? 'OK' : 'ERR'} · {entry.method}{entry.target ? ` (${entry.target})` : ''}
                  </span>
                  <span className="text-white/35">{entry.ts.slice(11, 19)}</span>
                </div>
              ))}
            </div>
          )}
        </NeonCard>
      </div>
    </div>
  );
}
