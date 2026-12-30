import { db } from "@/lib/db";
import { jsonSecure, logAudit, requireAdminSession } from "@/lib/saas-auth";
import { buildTenantClientCode, sanitizeErrorMessage } from "@/lib/saas-crypto";
import { getUtcDateKeys, normalizeClientScope } from "@/lib/saas-mcp-core";
import { getActivePortalMap } from "@/lib/saas-portal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function toTenantDto(
  t: {
    id: string;
    name: string;
    clientEmail: string;
    notes: string;
    tier: string;
    status: string;
    dailyPublishLimit: number;
    monthlyPublishLimit: number;
    rateLimitPerMin: number;
    publishedToday: number;
    publishedMonth: number;
    lastDayKey: string;
    lastMonthKey: string;
    expiresAt: Date | null;
    ytChannelId: string;
    ytChannelTitle: string;
    ytPrivacy: string;
    ytRefreshTokenEnc: string;
    ytConnectedAt: Date | null;
    createdAt: Date;
    apiKeys?: { id: string; label: string; keyLast4: string; scope: string; revoked: boolean; requestCount: number; lastUsedAt: Date | null; expiresAt: Date | null }[];
    _count?: { clips: number; invites: number };
  },
  hasPortalLink = false
) {
  const { dayKey, monthKey } = getUtcDateKeys();
  const isExpired = Boolean(t.expiresAt && t.expiresAt.getTime() <= Date.now());
  const clientCode = buildTenantClientCode(t.name, t.id);
  return {
    id: t.id,
    clientCode,
    mcpPath: `/api/mcp/c/${clientCode}`,
    hasPortalLink,
    name: t.name,
    clientEmail: t.clientEmail,
    notes: t.notes,
    tier: t.tier,
    status: isExpired && t.status === "active" ? "expired" : t.status,
    dailyPublishLimit: t.dailyPublishLimit,
    monthlyPublishLimit: t.monthlyPublishLimit,
    rateLimitPerMin: t.rateLimitPerMin,
    publishedToday: t.lastDayKey === dayKey ? t.publishedToday : 0,
    publishedMonth: t.lastMonthKey === monthKey ? t.publishedMonth : 0,
    expiresAt: t.expiresAt?.toISOString() ?? null,
    ytConnected: Boolean(t.ytRefreshTokenEnc),
    ytChannelId: t.ytChannelId || null,
    ytChannelTitle: t.ytChannelTitle || null,
    ytPrivacy: t.ytPrivacy,
    ytConnectedAt: t.ytConnectedAt?.toISOString() ?? null,
    clipCount: t._count?.clips ?? 0,
    inviteCount: t._count?.invites ?? 0,
    apiKeys: (t.apiKeys ?? []).map((k) => ({
      id: k.id,
      label: k.label,
      keyLast4: k.keyLast4,
      scope: k.scope,
      revoked: k.revoked,
      requestCount: k.requestCount,
      lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
      expiresAt: k.expiresAt?.toISOString() ?? null,
    })),
    createdAt: t.createdAt.toISOString(),
  };
}

export async function GET(request: Request) {
  const guard = requireAdminSession(request);
  if (!guard.ok) return guard.response;

  try {
    const rows = await db.tenantChannel.findMany({
      include: {
        apiKeys: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            label: true,
            keyLast4: true,
            scope: true,
            revoked: true,
            requestCount: true,
            lastUsedAt: true,
            expiresAt: true,
          },
        },
        _count: {
          select: {
            clips: true,
            invites: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const summary = {
      total: rows.length,
      active: rows.filter((r) => r.status === "active" && (!r.expiresAt || r.expiresAt.getTime() > Date.now())).length,
      connected: rows.filter((r) => Boolean(r.ytRefreshTokenEnc)).length,
      activeKeys: rows.reduce((acc, r) => acc + r.apiKeys.filter((k) => !k.revoked).length, 0),
    };

    const portalSet = await getActivePortalMap(rows.map((r) => r.id));

    return jsonSecure({
      summary,
      tenants: rows.map((r) => toTenantDto(r, portalSet.has(r.id))),
    });
  } catch (err) {
    console.error("[admin-tenants] GET error:", err);
    return jsonSecure({ error: sanitizeErrorMessage(err) }, 500);
  }
}

export async function POST(request: Request) {
  const guard = requireAdminSession(request);
  if (!guard.ok) return guard.response;

  let body: {
    name?: string;
    clientEmail?: string;
    notes?: string;
    tier?: string;
    dailyPublishLimit?: number;
    monthlyPublishLimit?: number;
    rateLimitPerMin?: number;
    expiresInDays?: number | null;
    ytPrivacy?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonSecure({ error: "JSON غير صالح" }, 400);
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) return jsonSecure({ error: "اسم القناة أو الزبون مطلوب" }, 400);

  const tier = normalizeClientScope(body.tier);
  const dailyPublishLimit = Math.min(Math.max(Math.round(Number(body.dailyPublishLimit) || 3), 0), 50);
  const monthlyPublishLimit = Math.min(Math.max(Math.round(Number(body.monthlyPublishLimit) || 60), 0), 1500);
  const rateLimitPerMin = Math.min(Math.max(Math.round(Number(body.rateLimitPerMin) || 30), 5), 300);
  const ytPrivacy =
    body.ytPrivacy === "unlisted" || body.ytPrivacy === "private" ? body.ytPrivacy : "public";
  const expiresDays =
    body.expiresInDays === null || body.expiresInDays === undefined || Number(body.expiresInDays) <= 0
      ? null
      : Math.min(Math.round(Number(body.expiresInDays)), 3650);
  const expiresAt = expiresDays ? new Date(Date.now() + expiresDays * 86_400_000) : null;

  try {
    const created = await db.tenantChannel.create({
      data: {
        name,
        clientEmail: typeof body.clientEmail === "string" ? body.clientEmail.trim().slice(0, 120) : "",
        notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 400) : "",
        tier,
        status: "active",
        dailyPublishLimit,
        monthlyPublishLimit,
        rateLimitPerMin,
        ytPrivacy,
        expiresAt,
      },
      include: {
        apiKeys: true,
        _count: { select: { clips: true, invites: true } },
      },
    });

    await logAudit({
      actorType: "admin",
      tenantId: created.id,
      action: "tenant.create",
      target: created.name,
      outcome: "ok",
      ip: guard.ip,
      detail: `tier=${tier}, daily=${dailyPublishLimit}, monthly=${monthlyPublishLimit}`,
    });

    return jsonSecure({ ok: true, tenant: toTenantDto(created) }, 201);
  } catch (err) {
    console.error("[admin-tenants] POST error:", err);
    return jsonSecure({ error: sanitizeErrorMessage(err) }, 500);
  }
}
