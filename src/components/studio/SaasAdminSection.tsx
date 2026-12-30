'use client';

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { NeonCard, SectionTitle } from './ui';

type Tier = 'read' | 'schedule' | 'publish';
type TenantStatus = 'active' | 'suspended' | 'expired';

interface ApiKeyMeta {
  id: string;
  label: string;
  keyLast4: string;
  scope: Tier;
  revoked: boolean;
  requestCount: number;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

interface TenantRow {
  id: string;
  clientCode?: string;
  mcpPath?: string;
  name: string;
  clientEmail: string;
  notes: string;
  tier: Tier;
  status: TenantStatus;
  dailyPublishLimit: number;
  monthlyPublishLimit: number;
  rateLimitPerMin: number;
  publishedToday: number;
  publishedMonth: number;
  expiresAt: string | null;
  ytConnected: boolean;
  ytChannelId: string | null;
  ytChannelTitle: string | null;
  ytPrivacy: string;
  ytConnectedAt: string | null;
  clipCount: number;
  inviteCount: number;
  hasPortalLink?: boolean;
  apiKeys: ApiKeyMeta[];
  createdAt: string;
}

interface AuditEntry {
  id: string;
  actorType: string;
  tenantId: string | null;
  action: string;
  target: string;
  outcome: 'ok' | 'denied' | 'error';
  ip: string;
  detail: string;
  createdAt: string;
}

interface AuthStatus {
  configured: boolean;
  source: 'env' | 'db' | 'none';
  envEncryptionConfigured: boolean;
  envOAuthConfigured: boolean;
  authenticated: boolean;
}

interface PlatformConfig {
  encryptionSource: 'env' | 'db';
  encryptionReady: boolean;
  adminSource: 'env' | 'db' | 'none';
  oauthConfigured: boolean;
  oauthSource: 'env' | 'db' | 'none';
  oauthClientId: string;
  oauthClientSecretMasked: string;
  oauthRedirectUri: string;
  suggestedRedirectUri: string;
  studioSecretSlug: string;
  studioPathSource: 'env' | 'db';
  studioPathUrl: string;
}

const TIER_LABEL: Record<Tier, string> = {
  read: 'قراءة فقط',
  schedule: 'جدولة وإدارة',
  publish: 'نشر كامل',
};

const STATUS_LABEL: Record<TenantStatus, string> = {
  active: 'نشط',
  suspended: 'موقوف',
  expired: 'منتهي',
};

const STATUS_COLOR: Record<TenantStatus, string> = {
  active: 'text-emerald-400',
  suspended: 'text-amber-400',
  expired: 'text-red-400',
};

export function SaasAdminSection({ notify }: { notify: (msg: string, kind?: 'ok' | 'err') => void }) {
  // Authenticated via signed HttpOnly cookie (never stored in localStorage or JS memory)
  const [authenticated, setAuthenticated] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [tab, setTab] = useState<'tenants' | 'audit' | 'settings'>('tenants');
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, connected: 0, activeKeys: 0 });
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | Tier>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'ok' | 'denied' | 'error'>('all');

  const [platformConfig, setPlatformConfig] = useState<PlatformConfig | null>(null);
  const [oauthForm, setOauthForm] = useState({ clientId: '', clientSecret: '', redirectUri: '' });
  const [savingConfig, setSavingConfig] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);
  const [copiedStudioUrl, setCopiedStudioUrl] = useState(false);
  const [rotatingPath, setRotatingPath] = useState(false);
  const [newAdminPw, setNewAdminPw] = useState('');
  const [newAdminPw2, setNewAdminPw2] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  const [manualRefreshToken, setManualRefreshToken] = useState('');
  const [showManualConnect, setShowManualConnect] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    name: '',
    clientEmail: '',
    tier: 'schedule' as Tier,
    dailyPublishLimit: 3,
    monthlyPublishLimit: 60,
    rateLimitPerMin: 30,
    expiresInDays: 30,
    notes: '',
  });

  const [selectedTenant, setSelectedTenant] = useState<TenantRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // One-time secret reveal modal (never persisted in client storage)
  const [revealModal, setRevealModal] = useState<{
    kind: 'key' | 'invite' | 'portal';
    title: string;
    value: string;
    subtitle: string;
    shareMessage?: string;
    mcpUrl?: string;
    clientCode?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const origin = useSyncExternalStore(
    () => () => {},
    () => (typeof window !== 'undefined' ? window.location.origin : ''),
    () => ''
  );

  const authHeaders = useCallback((): Record<string, string> => {
    return { 'Content-Type': 'application/json' };
  }, []);

  const loadAuthStatus = useCallback(async () => {
    setAuthLoading(true);
    try {
      const r = await fetch('/api/admin/auth', {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: authHeaders(),
      });
      const d = (await r.json()) as AuthStatus;
      setAuthStatus(d);
      setAuthenticated(Boolean(d.authenticated));
    } catch {
      setAuthError('تعذّر التحقق من حالة الحماية.');
    } finally {
      setAuthLoading(false);
    }
  }, [authHeaders]);

  const loadTenants = useCallback(
    async () => {
      if (!authenticated) return;
      setLoadingData(true);
      try {
        const r = await fetch('/api/admin/tenants', {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: authHeaders(),
        });
        if (r.status === 401) {
          setAuthenticated(false);
          notify('انتهت جلسة الأدمن — عاود تسجيل الدخول', 'err');
          return;
        }
        const d = (await r.json()) as {
          summary?: typeof summary;
          tenants?: TenantRow[];
          error?: string;
        };
        if (!r.ok) throw new Error(d.error || 'تعذّر تحميل الزبناء');
        setTenants(d.tenants ?? []);
        if (d.summary) setSummary(d.summary);
        setSelectedTenant((prev) =>
          prev ? (d.tenants ?? []).find((x) => x.id === prev.id) ?? null : null
        );
      } catch (e) {
        notify((e as Error).message, 'err');
      } finally {
        setLoadingData(false);
      }
    },
    [authenticated, authHeaders, notify]
  );

  const loadAudit = useCallback(
    async () => {
      if (!authenticated) return;
      try {
        const q = outcomeFilter === 'all' ? '' : `?outcome=${outcomeFilter}`;
        const r = await fetch(`/api/admin/audit${q}`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: authHeaders(),
        });
        if (!r.ok) return;
        const d = (await r.json()) as { logs?: AuditEntry[] };
        setLogs(d.logs ?? []);
      } catch {
        /* ignore */
      }
    },
    [authenticated, authHeaders, outcomeFilter]
  );

  const loadConfig = useCallback(
    async () => {
      if (!authenticated) return;
      try {
        const r = await fetch('/api/admin/config', {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: authHeaders(),
        });
        if (!r.ok) return;
        const d = (await r.json()) as PlatformConfig;
        setPlatformConfig(d);
        setOauthForm({
          clientId: d.oauthClientId || '',
          clientSecret: '',
          redirectUri: d.oauthRedirectUri || d.suggestedRedirectUri || '',
        });
      } catch {
        /* ignore */
      }
    },
    [authenticated, authHeaders]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAuthStatus();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAuthStatus]);

  useEffect(() => {
    if (!authenticated) return;
    const t = setTimeout(() => {
      void loadTenants();
      void loadAudit();
      void loadConfig();
    }, 0);
    return () => clearTimeout(t);
  }, [authenticated, loadTenants, loadAudit, loadConfig]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const isBootstrap = authStatus?.source === 'none';
    if (isBootstrap && passwordInput !== confirmPassword) {
      setAuthError('كلمتي السر غير متطابقتين.');
      return;
    }
    setAuthBusy(true);
    try {
      const r = await fetch('/api/admin/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: isBootstrap ? 'bootstrap' : 'login',
          password: passwordInput,
        }),
      });
      const d = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) {
        setAuthError(d.error || 'فشل تسجيل الدخول');
        return;
      }
      setAuthenticated(true);
      setPasswordInput('');
      setConfirmPassword('');
      setAuthStatus((prev) => (prev ? { ...prev, configured: true, authenticated: true } : prev));
      notify(isBootstrap ? 'تم إعداد كلمة سر الأدمن وفتح اللوحة' : 'مرحباً بك في لوحة إدارة MCP');
    } catch {
      setAuthError('خطأ في الاتصال بالخادم');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(),
        body: JSON.stringify({ action: 'logout' }),
      });
    } catch {
      /* ignore */
    }
    setAuthenticated(false);
    setTenants([]);
    setLogs([]);
    setPlatformConfig(null);
    setRevealModal(null);
    setSelectedTenant(null);
    setManualRefreshToken('');
    setShowManualConnect(false);
  };

  const saveOAuthConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const r = await fetch('/api/admin/config', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: authHeaders(),
        body: JSON.stringify(oauthForm),
      });
      const d = (await r.json()) as { ok?: boolean; config?: PlatformConfig; error?: string };
      if (!r.ok) throw new Error(d.error || 'تعذّر حفظ الإعدادات');
      if (d.config) {
        setPlatformConfig(d.config);
        setOauthForm({
          clientId: d.config.oauthClientId || '',
          clientSecret: '',
          redirectUri: d.config.oauthRedirectUri || d.config.suggestedRedirectUri || '',
        });
      }
      notify('تم حفظ إعدادات Google OAuth مشفّرة على السيرفر');
      await loadAudit();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setSavingConfig(false);
    }
  };

  const rotateSecretPath = async () => {
    if (!window.confirm('هل أنت متأكد؟ الرابط السري القديم غيتوقف وغتحتاج تحفظ الرابط الجديد.')) return;
    setRotatingPath(true);
    try {
      const r = await fetch('/api/admin/config', {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(),
        body: JSON.stringify({ action: 'rotate-secret-path' }),
      });
      const d = (await r.json()) as { ok?: boolean; config?: PlatformConfig; error?: string };
      if (!r.ok || !d.config) throw new Error(d.error || 'تعذّر تغيير الرابط السري');
      setPlatformConfig(d.config);
      if (typeof window !== 'undefined' && d.config.studioSecretSlug) {
        window.history.replaceState(null, '', `/v/${d.config.studioSecretSlug}`);
      }
      notify('تم توليد رابط سري جديد — احتفظ بيه فالمفضلة');
      await loadAudit();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setRotatingPath(false);
    }
  };

  const changeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newAdminPw.length < 8) {
      notify('كلمة السر الجديدة خاص تكون فيها 8 حروف على الأقل', 'err');
      return;
    }
    if (newAdminPw !== newAdminPw2) {
      notify('كلمتي السر غير متطابقتين', 'err');
      return;
    }
    setSavingPw(true);
    try {
      const r = await fetch('/api/admin/config', {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(),
        body: JSON.stringify({ action: 'change-password', newPassword: newAdminPw }),
      });
      const d = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok) throw new Error(d.error || 'تعذّر تغيير كلمة السر');
      setNewAdminPw('');
      setNewAdminPw2('');
      notify('تم تحديث كلمة سر الأدمن بنجاح');
      await loadAudit();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setSavingPw(false);
    }
  };

  const createTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setCreating(true);
    try {
      const r = await fetch('/api/admin/tenants', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(form),
      });
      const d = (await r.json()) as { ok?: boolean; tenant?: TenantRow; error?: string };
      if (!r.ok) throw new Error(d.error || 'فشل إنشاء القناة');
      notify('تمت إضافة قناة الزبون بنجاح');
      setShowCreate(false);
      setForm({
        name: '',
        clientEmail: '',
        tier: 'schedule',
        dailyPublishLimit: 3,
        monthlyPublishLimit: 60,
        rateLimitPerMin: 30,
        expiresInDays: 30,
        notes: '',
      });
      await loadTenants();
      await loadAudit();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setCreating(false);
    }
  };

  const updateTenant = async (id: string, patch: Record<string, unknown>) => {
    setBusyId(id);
    try {
      const r = await fetch(`/api/admin/tenants/${id}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(patch),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(d.error || 'فشل التحديث');
      notify('تم تحديث بيانات الزبون');
      await loadTenants();
      await loadAudit();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusyId(null);
    }
  };

  const deleteTenant = async (t: TenantRow) => {
    if (!window.confirm(`هل أنت متأكد من حذف قناة "${t.name}" وجميع مفاتيحها وكليباتها المعزولة؟ (قناتك الأساسية لن تتأثر)`)) return;
    setBusyId(t.id);
    try {
      const r = await fetch(`/api/admin/tenants/${t.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(d.error || 'فشل الحذف');
      notify('تم حذف القناة المعزولة');
      setSelectedTenant(null);
      await loadTenants();
      await loadAudit();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusyId(null);
    }
  };

  const tenantAction = async (
    t: TenantRow,
    payload: Record<string, unknown>
  ) => {
    setBusyId(t.id);
    try {
      const r = await fetch(`/api/admin/tenants/${t.id}`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const d = (await r.json()) as {
        ok?: boolean;
        apiKey?: string;
        invitePath?: string;
        portalPath?: string;
        portalUrl?: string;
        clientCode?: string;
        mcpPath?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!r.ok) throw new Error(d.error || 'فشل تنفيذ الإجراء');

      const effectiveCode = d.clientCode || t.clientCode;
      const effectiveMcpPath = d.mcpPath || t.mcpPath || (effectiveCode ? `/api/mcp/c/${effectiveCode}` : '/api/mcp');
      const effectiveMcpUrl = `${origin}${effectiveMcpPath}`;

      if (d.apiKey) {
        setCopied(false);
        setRevealModal({
          kind: 'key',
          title: `مفتاح MCP جديد — ${t.name}`,
          value: d.apiKey,
          subtitle: 'انسخ المفتاح الآن. مرتبط بحساب هذا الزبون فقط ولن يظهر مجدداً.',
          mcpUrl: effectiveMcpUrl,
          clientCode: effectiveCode,
        });
      } else if (d.portalPath || d.portalUrl) {
        const fullPortalUrl = d.portalPath ? `${origin}${d.portalPath}` : (d.portalUrl || '');
        const shareMessage = [
          `سلام! هاهو رابط واجهتك الخاصة لإدارة قناتك "${t.name}" مباشرة من الهاتف أو الحاسوب بلا ما تحتاج MCP:`,
          fullPortalUrl,
          '',
          effectiveCode ? `رمز الحساب: ${effectiveCode}` : '',
          `الباقة: ${TIER_LABEL[t.tier]}`,
          `الحصة: ${t.dailyPublishLimit} فيديو/يوم · ${t.monthlyPublishLimit}/شهر`,
          'من خلال هاد الرابط تقدر تحط رابط فيديو أو ترفع فيديو من هاتفك وتنشره على قناتك مباشرة.',
          'مهم: احتفظ بالرابط لنفسك فقط وما تشاركوش مع أي شخص آخر.',
        ]
          .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
          .join('\n');
        setCopied(false);
        setCopiedShare(false);
        setRevealModal({
          kind: 'portal',
          title: `رابط واجهة العميل الخاصة — ${t.name}`,
          value: fullPortalUrl,
          subtitle: 'رابط خاص ومعزول لهذا الزبون فقط (يُخزّن مشفّراً ويمكن إلغاؤه أو تبديله في أي لحظة). انسخه الآن لأنه لن يظهر مجدداً.',
          shareMessage,
          clientCode: effectiveCode,
        });
      } else if (d.invitePath) {
        const fullUrl = `${origin}${d.invitePath}`;
        const shareMessage = [
          `سلام! هاهو رابط الربط الآمن والمخصص لقناتك "${t.name}":`,
          fullUrl,
          '',
          effectiveCode ? `رمز الحساب: ${effectiveCode}` : '',
          `رابط MCP المخصص: ${effectiveMcpUrl}`,
          `الباقة: ${TIER_LABEL[t.tier]}`,
          `الحصة: ${t.dailyPublishLimit} فيديو/يوم · ${t.monthlyPublishLimit}/شهر`,
          'مهم: اختار حساب Google وقناتك الخاصة فقط في شاشة الربط. الرابط صالح لمدة 24 ساعة ويُستعمل مرة واحدة فقط.',
        ]
          .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
          .join('\n');
        setCopied(false);
        setCopiedShare(false);
        setRevealModal({
          kind: 'invite',
          title: `رابط ربط يوتوب — ${t.name}`,
          value: fullUrl,
          subtitle: 'أرسل هذا الرابط المخصص للزبون ليربط قناته بنفسه. يُستعمل مرة واحدة فقط وينتهي بعد 24 ساعة.',
          shareMessage,
          mcpUrl: effectiveMcpUrl,
          clientCode: effectiveCode,
        });
      } else {
        if (payload.action === 'manual-connect') {
          setManualRefreshToken('');
          setShowManualConnect(false);
          notify('تم ربط قناة يوتوب وحفظ التوكن مشفّراً بنجاح');
        } else if (payload.action === 'revoke-portal-link') {
          notify('تم إلغاء رابط واجهة العميل فوراً');
        } else {
          notify('تم تنفيذ الإجراء بنجاح');
        }
      }

      await loadTenants();
      await loadAudit();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusyId(null);
    }
  };

  const copyText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      notify('تم النسخ للحافظة');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify('تعذّر النسخ التلقائي — انسخ يدوياً', 'err');
    }
  };

  const filteredTenants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenants.filter((t) => {
      if (tierFilter !== 'all' && t.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.clientEmail.toLowerCase().includes(q) ||
        (t.clientCode ?? '').toLowerCase().includes(q) ||
        (t.ytChannelId ?? '').toLowerCase().includes(q) ||
        (t.ytChannelTitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [tenants, search, tierFilter]);

  /* ── Loading Gate ── */
  if (authLoading) {
    return (
      <div className="flex items-center justify-center py-20 text-white/40">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  /* ── Admin Login / First-Run Setup Gate ── */
  if (!authenticated) {
    const isBootstrap = authStatus?.source === 'none';
    return (
      <div className="mx-auto max-w-md py-8">
        <NeonCard className="space-y-5 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                {isBootstrap ? 'إعداد كلمة سر الأدمن' : 'دخول إدارة الزبناء و MCP'}
              </h2>
              <p className="text-xs text-white/50">
                {isBootstrap
                  ? 'إعداد أولي لمرة واحدة — تُخزَّن كلمة السر مشفرة على السيرفر.'
                  : 'منطقة محمية ومعزولة تماماً عن قناتك الأساسية.'}
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="saas-admin-pw" className="text-xs font-semibold text-white/70">
                كلمة سر الأدمن
              </label>
              <input
                id="saas-admin-pw"
                type="password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                required
                minLength={isBootstrap ? 8 : 1}
                autoComplete={isBootstrap ? 'new-password' : 'current-password'}
                placeholder={isBootstrap ? '8 حروف على الأقل' : 'أدخل كلمة السر'}
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
              />
            </div>

            {isBootstrap && (
              <div className="space-y-1.5">
                <label htmlFor="saas-admin-pw2" className="text-xs font-semibold text-white/70">
                  تأكيد كلمة السر
                </label>
                <input
                  id="saas-admin-pw2"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="أعد كتابة كلمة السر"
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                />
              </div>
            )}

            {authError && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2.5 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50"
            >
              {authBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Shield className="h-4 w-4" />}
              {isBootstrap ? 'حفظ والدخول للوحة' : 'تسجيل الدخول'}
            </button>
          </form>

          <p className="border-t border-white/[0.06] pt-3 text-[11px] leading-relaxed text-white/40">
            بعد الدخول تقدر تضبط بيانات Google OAuth وتبدّل كلمة سر الأدمن مباشرة من تبويب{' '}
            <strong className="text-white/65">إعدادات المنصة والربط</strong> — كلشي كيتحفظ مشفّر تلقائياً على السيرفر بلا ما تحل ملف{' '}
            <code className="font-mono text-white/55">.env</code>.
          </p>
        </NeonCard>
      </div>
    );
  }

  /* ── Authenticated Admin SaaS Console ── */
  return (
    <div className="space-y-6">
      <SectionTitle
        icon={Shield}
        title="إدارة الزبناء و MCP"
        subtitle="منصة معزولة لبيع وصول MCP لعدة قنوات يوتوب بباقات وحصص وتشفير كامل"
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold text-white transition hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" /> إضافة زبون
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-white/70 transition hover:bg-white/5 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" /> خروج
            </button>
          </div>
        }
      />

      {/* Quiet Summary Strip (tabular-nums, no pill clutter) */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-white/10 bg-[#120d1f]/75 px-4 py-3.5">
          <div className="text-xs text-white/45">إجمالي القنوات</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">{summary.total}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#120d1f]/75 px-4 py-3.5">
          <div className="text-xs text-white/45">القنوات النشطة</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-400">{summary.active}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#120d1f]/75 px-4 py-3.5">
          <div className="text-xs text-white/45">مربوطة بيوتوب</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">{summary.connected}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#120d1f]/75 px-4 py-3.5">
          <div className="text-xs text-white/45">مفاتيح MCP نشطة</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">{summary.activeKeys}</div>
        </div>
      </div>

      {/* Platform readiness metadata (quiet inline text) */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/50">
        <span>
          تشفير التوكنات:{' '}
          <strong className="text-emerald-400">
            {(platformConfig?.encryptionSource ?? (authStatus?.envEncryptionConfigured ? 'env' : 'db')) === 'env'
              ? 'مفعّل (env)'
              : 'مفعّل تلقائياً (مشفّر بالسيرفر)'}
          </strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Google OAuth:{' '}
          <strong
            className={
              (platformConfig?.oauthConfigured ?? authStatus?.envOAuthConfigured)
                ? 'text-emerald-400'
                : 'text-amber-400'
            }
          >
            {(platformConfig?.oauthConfigured ?? authStatus?.envOAuthConfigured)
              ? 'جاهز للزبناء'
              : 'اضبطه من تبويب الإعدادات'}
          </strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>
          مصدر دخول الأدمن:{' '}
          <strong className="text-white/80">
            {(platformConfig?.adminSource ?? authStatus?.source) === 'env'
              ? 'متغير بيئة'
              : 'كلمة سر مشفرة'}
          </strong>
        </span>
      </div>

      {/* View Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-black/30 p-1">
          <button
            type="button"
            onClick={() => setTab('tenants')}
            className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-bold transition ${
              tab === 'tenants' ? 'bg-white/15 text-white' : 'text-white/55 hover:text-white'
            }`}
          >
            القنوات والزبناء
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('audit');
              void loadAudit();
            }}
            className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-bold transition ${
              tab === 'audit' ? 'bg-white/15 text-white' : 'text-white/55 hover:text-white'
            }`}
          >
            سجل التدقيق والأمان
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('settings');
              void loadConfig();
            }}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-bold transition ${
              tab === 'settings' ? 'bg-white/15 text-white' : 'text-white/55 hover:text-white'
            }`}
          >
            <Settings className="h-3.5 w-3.5" /> إعدادات المنصة والربط
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadTenants();
            void loadAudit();
            void loadConfig();
          }}
          className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/70 hover:bg-white/5 hover:text-white"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} /> تحديث
        </button>
      </div>

      {/* ── Tab 1: Tenants Table ── */}
      {tab === 'tenants' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث باسم الزبون أو البريد أو القناة..."
                className="w-full rounded-lg border border-white/10 bg-black/30 py-2 pr-9 pl-3 text-xs text-white placeholder:text-white/35 focus:border-[#b967ff] focus:outline-none"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/30 p-1">
              {(['all', 'read', 'schedule', 'publish'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTierFilter(k)}
                  className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-semibold transition ${
                    tierFilter === k ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white'
                  }`}
                >
                  {k === 'all' ? 'الكل' : TIER_LABEL[k]}
                </button>
              ))}
            </div>
          </div>

          <NeonCard className="overflow-hidden">
            {loadingData && tenants.length === 0 ? (
              <div className="space-y-2 p-5">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 animate-pulse rounded-lg bg-white/5" />
                ))}
              </div>
            ) : filteredTenants.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <p className="text-sm font-semibold text-white/70">لا توجد قنوات زبناء مطابقة حالياً</p>
                <p className="mt-1 text-xs text-white/40">
                  أضف أول زبون لتوليد رابط OAuth مستقل ومفتاح MCP معزول بباقة محددة.
                </p>
                <button
                  type="button"
                  onClick={() => setShowCreate(true)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/15"
                >
                  <Plus className="h-3.5 w-3.5" /> إضافة أول زبون
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-white/45">
                      <th className="px-4 py-3 font-semibold">القناة / الزبون</th>
                      <th className="px-4 py-3 font-semibold">الباقة</th>
                      <th className="px-4 py-3 font-semibold">حالة يوتوب</th>
                      <th className="px-4 py-3 font-semibold">استهلاك اليوم / الشهر</th>
                      <th className="px-4 py-3 font-semibold">الانتهاء</th>
                      <th className="px-4 py-3 font-semibold">الحالة</th>
                      <th className="px-4 py-3 font-semibold">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTenants.map((t) => (
                      <tr
                        key={t.id}
                        className="border-b border-white/[0.05] transition hover:bg-white/[0.03]"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-white">{t.name}</span>
                            {t.clientCode && (
                              <code className="font-mono text-[10px] text-white/45" dir="ltr">
                                {t.clientCode}
                              </code>
                            )}
                          </div>
                          <div className="text-[11px] text-white/45">
                            {t.clientEmail || 'بدون بريد'} · {t.apiKeys.filter((k) => !k.revoked).length} مفتاح نشط
                          </div>
                        </td>
                        <td className="px-4 py-3 text-white/80">{TIER_LABEL[t.tier]}</td>
                        <td className="px-4 py-3">
                          {t.ytConnected ? (
                            <div>
                              <div className="text-emerald-400">{t.ytChannelTitle || 'مربوطة'}</div>
                              {t.ytChannelId && (
                                <div className="font-mono text-[10px] text-white/40" dir="ltr">
                                  {t.ytChannelId}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-white/40">بانتظار الربط</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-white/80">
                          {t.publishedToday}/{t.dailyPublishLimit} · {t.publishedMonth}/{t.monthlyPublishLimit}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-white/55">
                          {t.expiresAt ? t.expiresAt.slice(0, 10) : 'مفتوح'}
                        </td>
                        <td className={`px-4 py-3 font-semibold ${STATUS_COLOR[t.status]}`}>
                          {STATUS_LABEL[t.status]}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => void tenantAction(t, { action: 'create-portal-link' })}
                              title="إنشاء أو تجديد رابط واجهة العميل الخاصة"
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#b967ff]/35 bg-[#b967ff]/10 px-2.5 py-1 text-[11px] font-semibold text-[#e1c2ff] hover:bg-[#b967ff]/20"
                            >
                              <Globe className="h-3 w-3" /> واجهة العميل
                            </button>
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => void tenantAction(t, { action: 'create-invite', ttlHours: 24 })}
                              title="إنشاء رابط ربط يوتوب"
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/80 hover:bg-white/10"
                            >
                              <Link2 className="h-3 w-3" /> رابط OAuth
                            </button>
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => void tenantAction(t, { action: 'generate-key', scope: t.tier, label: `${t.tier}-key` })}
                              title="توليد مفتاح MCP"
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/80 hover:bg-white/10"
                            >
                              <KeyRound className="h-3 w-3" /> مفتاح
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedTenant(t)}
                              className="whitespace-nowrap rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/15"
                            >
                              تفاصيل
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </NeonCard>
        </div>
      )}

      {/* ── Tab 2: Audit Log ── */}
      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/30 p-1">
            {(['all', 'ok', 'denied', 'error'] as const).map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => setOutcomeFilter(o)}
                className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-semibold transition ${
                  outcomeFilter === o ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white'
                }`}
              >
                {o === 'all' ? 'الكل' : o === 'ok' ? 'ناجح' : o === 'denied' ? 'مرفوض' : 'خطأ'}
              </button>
            ))}
          </div>

          <NeonCard className="overflow-hidden">
            {logs.length === 0 ? (
              <div className="py-12 text-center text-xs text-white/40">لا توجد أحداث مسجلة بعد.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-white/45">
                      <th className="px-4 py-2.5 font-semibold">الوقت (UTC)</th>
                      <th className="px-4 py-2.5 font-semibold">الفاعل</th>
                      <th className="px-4 py-2.5 font-semibold">الإجراء</th>
                      <th className="px-4 py-2.5 font-semibold">الهدف</th>
                      <th className="px-4 py-2.5 font-semibold">النتيجة</th>
                      <th className="px-4 py-2.5 font-semibold">IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((l) => (
                      <tr key={l.id} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                        <td className="px-4 py-2 font-mono tabular-nums text-white/55">
                          {l.createdAt.replace('T', ' ').slice(0, 19)}
                        </td>
                        <td className="px-4 py-2 text-white/75">{l.actorType}</td>
                        <td className="px-4 py-2 font-mono text-white" dir="ltr">{l.action}</td>
                        <td className="max-w-[220px] truncate px-4 py-2 text-white/60">{l.target || l.detail || '—'}</td>
                        <td
                          className={`px-4 py-2 font-semibold ${
                            l.outcome === 'ok'
                              ? 'text-emerald-400'
                              : l.outcome === 'denied'
                                ? 'text-amber-400'
                                : 'text-red-400'
                          }`}
                        >
                          {l.outcome === 'ok' ? 'ناجح' : l.outcome === 'denied' ? 'مرفوض' : 'خطأ'}
                        </td>
                        <td className="px-4 py-2 font-mono tabular-nums text-white/45" dir="ltr">{l.ip}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </NeonCard>
        </div>
      )}

      {/* ── Tab 3: Platform Settings & Encrypted Secrets ── */}
      {tab === 'settings' && (
        <div className="space-y-5">
          {/* Secret Studio URL Vault Card */}
          <NeonCard className="space-y-3 p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">رابط الاستوديو السري الخاص بك</h3>
                <p className="mt-1 text-xs leading-relaxed text-white/50">
                  هاد هو الرابط الوحيد لي كيحل لوحة التحكم ديالك. إلى شي زبون حيد <code className="font-mono">/connect/...</code> من رابط الدعوة كيشوف غير صفحة عامة خاوية. احتفظ بهاد الرابط فالمفضلة وما تصيفطو لتحد.
                </p>
              </div>
              {platformConfig?.studioPathSource !== 'env' && (
                <button
                  type="button"
                  disabled={rotatingPath}
                  onClick={() => void rotateSecretPath()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-45"
                >
                  {rotatingPath ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  توليد رابط سري جديد
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/40 p-3">
              <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs text-white" dir="ltr">
                {platformConfig?.studioPathUrl || `${origin}/v/${platformConfig?.studioSecretSlug ?? ''}`}
              </code>
              <button
                type="button"
                onClick={() => {
                  const url = platformConfig?.studioPathUrl || `${origin}/v/${platformConfig?.studioSecretSlug ?? ''}`;
                  void navigator.clipboard.writeText(url).then(() => {
                    setCopiedStudioUrl(true);
                    notify('تم نسخ الرابط السري للاستوديو');
                    setTimeout(() => setCopiedStudioUrl(false), 2000);
                  });
                }}
                className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30"
              >
                {copiedStudioUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                نسخ الرابط
              </button>
            </div>
          </NeonCard>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <NeonCard className="space-y-4 p-6">
            <div>
              <h3 className="text-sm font-bold text-white">إعدادات Google OAuth لقنوات الزبناء</h3>
              <p className="mt-1 text-xs leading-relaxed text-white/50">
                اكتب البيانات هنا مباشرة بلا ما تحل ملف <code className="font-mono">.env</code>. تُحفظ مشفّرة داخل قاعدة البيانات المعزولة ولا ترجع أبداً للمتصفح أو DevTools.
              </p>
            </div>

            {platformConfig?.oauthSource === 'env' && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                ملاحظة: متغيرات Google OAuth مضبوطة حالياً عبر البيئة (Secrets / .env) ولها الأولوية على الإعدادات المحفوظة هنا.
              </p>
            )}

            <form onSubmit={(e) => void saveOAuthConfig(e)} className="space-y-3.5">
              <div className="space-y-1">
                <label htmlFor="saas-oauth-cid" className="text-xs font-semibold text-white/75">
                  Google OAuth Client ID
                </label>
                <input
                  id="saas-oauth-cid"
                  type="text"
                  dir="ltr"
                  disabled={platformConfig?.oauthSource === 'env'}
                  value={oauthForm.clientId}
                  onChange={(e) => setOauthForm({ ...oauthForm, clientId: e.target.value })}
                  placeholder="1234567890-xxxx.apps.googleusercontent.com"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none disabled:opacity-50"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="saas-oauth-sec" className="text-xs font-semibold text-white/75">
                  Google OAuth Client Secret
                </label>
                <input
                  id="saas-oauth-sec"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  disabled={platformConfig?.oauthSource === 'env'}
                  value={oauthForm.clientSecret}
                  onChange={(e) => setOauthForm({ ...oauthForm, clientSecret: e.target.value })}
                  placeholder={
                    platformConfig?.oauthClientSecretMasked
                      ? `محفوظ (${platformConfig.oauthClientSecretMasked}) — خليه فارغ إلى ما بغيتي تبدلو`
                      : 'GOCSPX-...'
                  }
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none disabled:opacity-50"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="saas-oauth-redir" className="text-xs font-semibold text-white/75">
                  Redirect URI (حطو فـ Google Cloud Console)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="saas-oauth-redir"
                    type="text"
                    dir="ltr"
                    disabled={platformConfig?.oauthSource === 'env'}
                    value={oauthForm.redirectUri}
                    onChange={(e) => setOauthForm({ ...oauthForm, redirectUri: e.target.value })}
                    placeholder={platformConfig?.suggestedRedirectUri || `${origin}/api/oauth/callback`}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const target = oauthForm.redirectUri || platformConfig?.suggestedRedirectUri || `${origin}/api/oauth/callback`;
                      void navigator.clipboard.writeText(target).then(() => {
                        setCopiedUri(true);
                        notify('تم نسخ Redirect URI');
                        setTimeout(() => setCopiedUri(false), 2000);
                      });
                    }}
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white/80 hover:bg-white/10"
                  >
                    {copiedUri ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    نسخ
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-white/45">
                  الحالة:{' '}
                  <strong className={platformConfig?.oauthConfigured ? 'text-emerald-400' : 'text-amber-400'}>
                    {platformConfig?.oauthConfigured ? 'مربوط وجاهز' : 'غير مكتمل'}
                  </strong>
                </span>
                <button
                  type="submit"
                  disabled={savingConfig || platformConfig?.oauthSource === 'env'}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-45"
                >
                  {savingConfig && <Loader2 className="h-3.5 w-3.5 animate-spin" />} حفظ مشفّر
                </button>
              </div>
            </form>
          </NeonCard>

          <NeonCard className="space-y-4 p-6">
            <div>
              <h3 className="text-sm font-bold text-white">أمان المنصة وكلمة سر الأدمن</h3>
              <p className="mt-1 text-xs leading-relaxed text-white/50">
                هاد الإعدادات خاصة بلوحة الزبناء المعزولة فقط، وما كتبدل والو فإعدادات قناتك الأساسية.
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-white/10 bg-black/25 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-white/50">تشفير التوكنات (AES-256-GCM)</span>
                <span className="font-semibold text-emerald-400">
                  {platformConfig?.encryptionSource === 'env' ? 'مفتاح من البيئة' : 'مفتاح تلقائي مشفّر'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-white/50">مصدر كلمة سر الأدمن</span>
                <span className="font-semibold text-white/85">
                  {platformConfig?.adminSource === 'env' ? 'ADMIN_PASSWORD (env)' : 'مخزّنة مشفّرة (scrypt)'}
                </span>
              </div>
            </div>

            {platformConfig?.adminSource === 'env' ? (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                كلمة سر الأدمن مضبوطة عبر متغير البيئة ADMIN_PASSWORD — غيّرها من Secrets إلى بغيتي تبدّلها.
              </p>
            ) : (
              <form onSubmit={(e) => void changeAdminPassword(e)} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="saas-new-pw" className="text-xs font-semibold text-white/75">
                    كلمة سر جديدة
                  </label>
                  <input
                    id="saas-new-pw"
                    type="password"
                    minLength={8}
                    required
                    autoComplete="new-password"
                    value={newAdminPw}
                    onChange={(e) => setNewAdminPw(e.target.value)}
                    placeholder="8 حروف على الأقل"
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="saas-new-pw2" className="text-xs font-semibold text-white/75">
                    تأكيد كلمة السر الجديدة
                  </label>
                  <input
                    id="saas-new-pw2"
                    type="password"
                    minLength={8}
                    required
                    autoComplete="new-password"
                    value={newAdminPw2}
                    onChange={(e) => setNewAdminPw2(e.target.value)}
                    placeholder="أعد كتابة كلمة السر"
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingPw}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-45"
                  >
                    {savingPw && <Loader2 className="h-3.5 w-3.5 animate-spin" />} تحديث كلمة السر
                  </button>
                </div>
              </form>
            )}
          </NeonCard>
          </div>
        </div>
      )}

      {/* ── Create Tenant Modal ── */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => void createTenant(e)}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-white/10 bg-[#120d1f] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">إضافة قناة زبون جديدة</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="text-white/50 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-semibold text-white/70">اسم القناة / الزبون</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="مثال: قناة عميل الألعاب"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[#b967ff] focus:outline-none"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-semibold text-white/70">بريد الزبون (اختياري)</label>
                <input
                  type="email"
                  value={form.clientEmail}
                  onChange={(e) => setForm({ ...form, clientEmail: e.target.value })}
                  placeholder="client@example.com"
                  dir="ltr"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[#b967ff] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-white/70">الباقة والصلاحية</label>
                <select
                  value={form.tier}
                  onChange={(e) => setForm({ ...form, tier: e.target.value as Tier })}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[#b967ff] focus:outline-none"
                >
                  <option value="read">قراءة فقط (read)</option>
                  <option value="schedule">جدولة وإدارة (schedule)</option>
                  <option value="publish">نشر كامل (publish)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-white/70">مدة الاشتراك (أيام)</label>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  value={form.expiresInDays}
                  onChange={(e) => setForm({ ...form, expiresInDays: Number(e.target.value) })}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs tabular-nums text-white focus:border-[#b967ff] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-white/70">حد النشر اليومي</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={form.dailyPublishLimit}
                  onChange={(e) => setForm({ ...form, dailyPublishLimit: Number(e.target.value) })}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs tabular-nums text-white focus:border-[#b967ff] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-white/70">حد النشر الشهري</label>
                <input
                  type="number"
                  min={0}
                  max={1500}
                  value={form.monthlyPublishLimit}
                  onChange={(e) => setForm({ ...form, monthlyPublishLimit: Number(e.target.value) })}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs tabular-nums text-white focus:border-[#b967ff] focus:outline-none"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-semibold text-white/70">حد الطلبات في الدقيقة (Rate Limit)</label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={form.rateLimitPerMin}
                  onChange={(e) => setForm({ ...form, rateLimitPerMin: Number(e.target.value) })}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs tabular-nums text-white focus:border-[#b967ff] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-semibold text-white/70 hover:bg-white/5"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={creating}
                className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
              >
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />} إنشاء القناة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Tenant Details & Keys Drawer Modal ── */}
      {selectedTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[88vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-2xl border border-white/10 bg-[#120d1f] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-white">{selectedTenant.name}</h3>
                <p className="text-xs text-white/50">
                  {TIER_LABEL[selectedTenant.tier]} · {STATUS_LABEL[selectedTenant.status]} ·{' '}
                  {selectedTenant.ytConnected ? selectedTenant.ytChannelTitle || 'يوتوب مربوطة' : 'غير مربوطة بعد'}
                  {selectedTenant.ytChannelId ? (
                    <span className="mr-1.5 font-mono text-[11px] text-white/40" dir="ltr">
                      ({selectedTenant.ytChannelId})
                    </span>
                  ) : null}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedTenant(null)} className="text-white/50 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Dedicated Per-Client MCP Endpoint */}
            <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/30 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-white/55">رابط MCP المخصص لهذا الزبون فقط</span>
                {selectedTenant.clientCode && (
                  <code className="font-mono text-[11px] text-white/60" dir="ltr">
                    {selectedTenant.clientCode}
                  </code>
                )}
              </div>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 overflow-x-auto font-mono text-[11px] text-emerald-300" dir="ltr">
                  {`${origin}${selectedTenant.mcpPath || (selectedTenant.clientCode ? `/api/mcp/c/${selectedTenant.clientCode}` : '/api/mcp')}`}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    const url = `${origin}${selectedTenant.mcpPath || (selectedTenant.clientCode ? `/api/mcp/c/${selectedTenant.clientCode}` : '/api/mcp')}`;
                    void copyText(url);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/15"
                >
                  <Copy className="h-3 w-3" /> نسخ
                </button>
              </div>
            </div>

            {/* Dedicated Self-Service Web Portal Link */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#b967ff]/25 bg-[#b967ff]/5 p-3.5 text-xs">
              <div>
                <div className="font-semibold text-white">واجهة العميل الخاصة (بدون MCP)</div>
                <div className="mt-0.5 text-[11px] text-white/50">
                  {selectedTenant.hasPortalLink
                    ? 'يوجد رابط واجهة فعّال لهذا الزبون حالياً — تجديده يُلغي الرابط القديم فوراً.'
                    : 'لا يوجد رابط واجهة مفعّل بعد لهذا الزبون.'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyId === selectedTenant.id}
                  onClick={() => void tenantAction(selectedTenant, { action: 'create-portal-link' })}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#b967ff]/25 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#b967ff]/35 disabled:opacity-50"
                >
                  <Globe className="h-3.5 w-3.5" />
                  {selectedTenant.hasPortalLink ? 'تبديل الرابط' : 'توليد رابط الواجهة'}
                </button>
                {selectedTenant.hasPortalLink && (
                  <button
                    type="button"
                    disabled={busyId === selectedTenant.id}
                    onClick={() => void tenantAction(selectedTenant, { action: 'revoke-portal-link' })}
                    className="rounded-lg border border-red-500/30 px-2.5 py-1.5 text-[11px] font-semibold text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    إلغاء رابط الواجهة
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-y border-white/10 py-3">
              <button
                type="button"
                onClick={() =>
                  void updateTenant(selectedTenant.id, {
                    status: selectedTenant.status === 'active' ? 'suspended' : 'active',
                  })
                }
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10"
              >
                {selectedTenant.status === 'active' ? 'إيقاف مؤقت' : 'تفعيل القناة'}
              </button>
              <select
                value={selectedTenant.tier}
                onChange={(e) => void updateTenant(selectedTenant.id, { tier: e.target.value })}
                className="rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
              >
                <option value="read">قراءة فقط</option>
                <option value="schedule">جدولة وإدارة</option>
                <option value="publish">نشر كامل</option>
              </select>
              {selectedTenant.ytConnected && (
                <button
                  type="button"
                  onClick={() => void tenantAction(selectedTenant, { action: 'disconnect-youtube' })}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/10"
                >
                  <Unlink className="h-3.5 w-3.5" /> فك ربط يوتوب
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowManualConnect((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/85 hover:bg-white/10"
              >
                <Link2 className="h-3.5 w-3.5" /> ربط سريع بـ Refresh Token
              </button>
              <button
                type="button"
                onClick={() => void deleteTenant(selectedTenant)}
                className="mr-auto inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> حذف القناة
              </button>
            </div>

            {showManualConnect && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!manualRefreshToken.trim()) return;
                  void tenantAction(selectedTenant, {
                    action: 'manual-connect',
                    refreshToken: manualRefreshToken.trim(),
                  });
                }}
                className="space-y-2.5 rounded-xl border border-[#b967ff]/30 bg-black/35 p-4"
              >
                <div className="text-xs font-bold text-white">ربط مباشر لقناة الزبون عبر Refresh Token</div>
                <p className="text-[11px] leading-relaxed text-white/50">
                  إلى كان الزبون عطاك Refresh Token ديال قناتو، الصقو هنا. غادي يتحقق منو السيرفر مباشرة ويحفظو مشفّر بـ AES-256-GCM معزول على قناتك.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    dir="ltr"
                    required
                    value={manualRefreshToken}
                    onChange={(e) => setManualRefreshToken(e.target.value)}
                    placeholder="1//0g..."
                    className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-black/50 px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-[#b967ff] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busyId === selectedTenant.id || !manualRefreshToken.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#b967ff] to-[#ff2d78] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-45"
                  >
                    {busyId === selectedTenant.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />} حفظ وربط
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">مفاتيح MCP المعزولة</span>
                <button
                  type="button"
                  onClick={() =>
                    void tenantAction(selectedTenant, {
                      action: 'generate-key',
                      scope: selectedTenant.tier,
                      label: `${selectedTenant.tier}-key`,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1 text-[11px] font-bold text-white hover:bg-white/15"
                >
                  <KeyRound className="h-3 w-3" /> توليد مفتاح جديد
                </button>
              </div>
              {selectedTenant.apiKeys.length === 0 ? (
                <p className="text-xs text-white/40">لا توجد مفاتيح بعد لهذا الزبون.</p>
              ) : (
                <div className="divide-y divide-white/[0.06] rounded-xl border border-white/10 bg-black/25">
                  {selectedTenant.apiKeys.map((k) => (
                    <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                      <div className="font-mono" dir="ltr">
                        <span className="text-white">gta_cli_••••{k.keyLast4}</span>
                        <span className="mx-2 text-white/30">·</span>
                        <span className="text-white/55">{k.scope}</span>
                        <span className="mx-2 text-white/30">·</span>
                        <span className="tabular-nums text-white/55">{k.requestCount} req</span>
                      </div>
                      {k.revoked ? (
                        <span className="text-[11px] font-semibold text-red-400">ملغى</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void tenantAction(selectedTenant, { action: 'revoke-key', keyId: k.id })}
                          className="text-[11px] font-semibold text-red-300 hover:underline"
                        >
                          إلغاء فوري
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── One-time Secret / Invite Link Reveal Modal ── */}
      {revealModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-emerald-500/30 bg-[#120d1f] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">{revealModal.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-emerald-300/90">{revealModal.subtitle}</p>
              </div>
              <button type="button" onClick={() => setRevealModal(null)} className="text-white/50 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/50 p-3">
              <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs text-white" dir="ltr">
                {revealModal.value}
              </code>
              <button
                type="button"
                onClick={() => void copyText(revealModal.value)}
                className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                نسخ
              </button>
            </div>

            {revealModal.kind === 'key' && (
              <pre
                dir="ltr"
                className="overflow-x-auto rounded-xl border border-white/10 bg-black/40 p-3 font-mono text-[11px] text-white/75"
              >
{JSON.stringify(
  {
    mcpServers: {
      [`yt-${revealModal.clientCode || 'client'}`]: {
        url: revealModal.mcpUrl || `${origin}/api/mcp`,
        headers: { Authorization: `Bearer ${revealModal.value}` },
      },
    },
  },
  null,
  2
)}
              </pre>
            )}

            {(revealModal.kind === 'invite' || revealModal.kind === 'portal') && (
              <div className="flex flex-wrap items-center gap-2">
                {revealModal.shareMessage && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(revealModal.shareMessage!).then(() => {
                        setCopiedShare(true);
                        notify('تم نسخ رسالة الواتساب / تيليجرام الجاهزة');
                        setTimeout(() => setCopiedShare(false), 2000);
                      });
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500/20 px-4 py-2.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/30"
                  >
                    {copiedShare ? <Check className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />}
                    نسخ رسالة جاهزة للواتساب
                  </button>
                )}
                <a
                  href={revealModal.value}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-white/10"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> فتح الصفحة
                </a>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setRevealModal(null)}
                className="rounded-lg bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/15"
              >
                تم النسخ وإغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
