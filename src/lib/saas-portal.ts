import { db } from "@/lib/db";
import { logAudit } from "@/lib/saas-auth";
import {
  buildTenantClientCode,
  checkSlidingRateLimit,
  generateInviteToken,
  generatePortalToken,
  isPortalTokenPrefix,
  safeEqualStr,
  sha256Hex,
} from "@/lib/saas-crypto";
import { type ClientScope, evaluateClientAccess, normalizeClientScope } from "@/lib/saas-mcp-core";

const CFG_PREFIX = "saas_portal_cfg:";
const IDX_PREFIX = "saas_portal_idx:";

interface PortalConfigRecord {
  hash: string;
  createdAt: string;
  revoked: boolean;
}

function cfgKey(tenantId: string): string {
  return `${CFG_PREFIX}${tenantId}`;
}

function idxKey(tokenHash: string): string {
  return `${IDX_PREFIX}${tokenHash}`;
}

export async function getActivePortalMap(tenantIds: string[]): Promise<Set<string>> {
  const active = new Set<string>();
  if (tenantIds.length === 0) return active;
  const rows = await db.setting.findMany({
    where: { key: { in: tenantIds.map(cfgKey) } },
  });
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value) as PortalConfigRecord;
      if (parsed && !parsed.revoked && parsed.hash) {
        active.add(row.key.slice(CFG_PREFIX.length));
      }
    } catch {
      /* ignore malformed entry */
    }
  }
  return active;
}

export async function createOrRotateClientPortalLink(
  tenantId: string,
  originHint?: string
): Promise<{
  ok: true;
  clientCode: string;
  portalPath: string;
  portalUrl: string;
  createdAt: string;
}> {
  const tenant = await db.tenantChannel.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true },
  });
  if (!tenant) {
    throw new Error("القناة غير موجودة.");
  }

  // Delete previous index entry if present so old links immediately die
  const prevRow = await db.setting.findUnique({ where: { key: cfgKey(tenant.id) } });
  if (prevRow) {
    try {
      const prev = JSON.parse(prevRow.value) as PortalConfigRecord;
      if (prev.hash) {
        await db.setting.deleteMany({ where: { key: idxKey(prev.hash) } });
      }
    } catch {
      /* ignore */
    }
  }

  const rawToken = generatePortalToken();
  const tokenHash = sha256Hex(rawToken);
  const createdAt = new Date().toISOString();
  const rec: PortalConfigRecord = { hash: tokenHash, createdAt, revoked: false };

  await db.$transaction([
    db.setting.upsert({
      where: { key: cfgKey(tenant.id) },
      create: { key: cfgKey(tenant.id), value: JSON.stringify(rec) },
      update: { value: JSON.stringify(rec) },
    }),
    db.setting.upsert({
      where: { key: idxKey(tokenHash) },
      create: { key: idxKey(tokenHash), value: tenant.id },
      update: { value: tenant.id },
    }),
  ]);

  const clientCode = buildTenantClientCode(tenant.name, tenant.id);
  const portalPath = `/portal/${clientCode}/${rawToken}`;
  const base = (originHint || "").replace(/\/+$/, "");
  return {
    ok: true,
    clientCode,
    portalPath,
    portalUrl: base ? `${base}${portalPath}` : portalPath,
    createdAt,
  };
}

export async function revokeClientPortalLink(tenantId: string): Promise<void> {
  const prevRow = await db.setting.findUnique({ where: { key: cfgKey(tenantId) } });
  if (!prevRow) return;
  try {
    const prev = JSON.parse(prevRow.value) as PortalConfigRecord;
    if (prev.hash) {
      await db.setting.deleteMany({ where: { key: idxKey(prev.hash) } });
    }
  } catch {
    /* ignore */
  }
  await db.setting.deleteMany({ where: { key: cfgKey(tenantId) } });
}

export interface AuthenticatedPortalContext {
  tenantId: string;
  tenantName: string;
  clientCode: string;
  scope: ClientScope;
  ip: string;
  actorId: string;
}

/**
 * Strictly authenticate a client Web Portal link (/portal/[code]/[token]).
 * Verifies prefix, SHA-256 hash in Setting, revocation state, active tenant status/expiry,
 * URL clientCode binding, and sliding-window rate limit.
 */
export async function authenticatePortalRequest(
  rawCode: string,
  rawToken: string,
  ip: string
): Promise<
  | { ok: true; ctx: AuthenticatedPortalContext }
  | { ok: false; status: number; error: string }
> {
  const code = (rawCode ?? "").trim().toLowerCase();
  const token = (rawToken ?? "").trim();

  if (!code || !isPortalTokenPrefix(token) || token.length < 24) {
    return { ok: false, status: 404, error: "رابط الواجهة غير صالح أو منتهي الصلاحية." };
  }

  const ipRl = checkSlidingRateLimit(`portal_ip:${ip}`, 90, 60_000);
  if (!ipRl.allowed) {
    return { ok: false, status: 429, error: "طلبات كثيرة — حاول مرة أخرى بعد دقيقة." };
  }

  const tokenHash = sha256Hex(token);
  const idx = await db.setting.findUnique({ where: { key: idxKey(tokenHash) } });
  if (!idx || !idx.value) {
    return { ok: false, status: 404, error: "رابط الواجهة غير صالح أو تم إلغاؤه." };
  }

  const tenantId = idx.value;
  const [cfgRow, tenant] = await Promise.all([
    db.setting.findUnique({ where: { key: cfgKey(tenantId) } }),
    db.tenantChannel.findUnique({ where: { id: tenantId } }),
  ]);

  if (!cfgRow || !tenant) {
    return { ok: false, status: 404, error: "رابط الواجهة غير صالح أو تم حذف الحساب." };
  }

  let parsed: PortalConfigRecord | null = null;
  try {
    parsed = JSON.parse(cfgRow.value) as PortalConfigRecord;
  } catch {
    return { ok: false, status: 404, error: "رابط الواجهة غير صالح." };
  }

  if (!parsed || parsed.revoked || !safeEqualStr(parsed.hash, tokenHash)) {
    return { ok: false, status: 404, error: "تم إلغاء هذا الرابط. اطلب رابطاً جديداً من المسؤول." };
  }

  const expectedCode = buildTenantClientCode(tenant.name, tenant.id);
  if (code !== expectedCode) {
    await logAudit({
      actorType: "client",
      tenantId: tenant.id,
      action: "portal.code_mismatch",
      target: code.slice(0, 40),
      outcome: "denied",
      ip,
      detail: `Expected ${expectedCode}`,
    });
    return { ok: false, status: 403, error: "هذا الرابط غير مطابق لهذا الحساب." };
  }

  const access = evaluateClientAccess(
    {
      tenantStatus: tenant.status,
      tenantExpiresAt: tenant.expiresAt,
      keyRevoked: false,
      keyExpiresAt: null,
      dailyPublishLimit: tenant.dailyPublishLimit,
      monthlyPublishLimit: tenant.monthlyPublishLimit,
      publishedToday: tenant.publishedToday,
      publishedMonth: tenant.publishedMonth,
      lastDayKey: tenant.lastDayKey,
      lastMonthKey: tenant.lastMonthKey,
    },
    false
  );
  if (!access.ok) {
    return { ok: false, status: access.status, error: access.error };
  }

  const tenantRl = checkSlidingRateLimit(
    `portal_t:${tenant.id}`,
    Math.max(30, tenant.rateLimitPerMin || 45),
    60_000
  );
  if (!tenantRl.allowed) {
    return { ok: false, status: 429, error: "طلبات كثيرة — تمهّل قليلاً وحاول بعد لحظات." };
  }

  const scope = normalizeClientScope(tenant.tier);
  return {
    ok: true,
    ctx: {
      tenantId: tenant.id,
      tenantName: tenant.name,
      clientCode: expectedCode,
      scope,
      ip,
      actorId: `portal:${expectedCode}`,
    },
  };
}

/** Issue a single-use OAuth invite token strictly scoped to an authenticated portal tenant. */
export async function issuePortalOAuthInviteToken(tenantId: string): Promise<string> {
  const rawToken = generateInviteToken();
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 2 * 3_600_000); // 2h

  await db.oAuthInvite.updateMany({
    where: { tenantId, usedAt: null, revoked: false },
    data: { revoked: true },
  });
  await db.oAuthInvite.create({
    data: {
      tenantId,
      tokenHash,
      expiresAt,
    },
  });
  return rawToken;
}
