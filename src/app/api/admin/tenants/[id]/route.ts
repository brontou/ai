import { db } from "@/lib/db";
import { jsonSecure, logAudit, requireAdminSession } from "@/lib/saas-auth";
import {
  buildTenantClientCode,
  generateClientMcpKey,
  generateInviteToken,
  resolveSafePublicOrigin,
  sanitizeErrorMessage,
  sha256Hex,
} from "@/lib/saas-crypto";
import { normalizeClientScope } from "@/lib/saas-mcp-core";
import { createOrRotateClientPortalLink, revokeClientPortalLink } from "@/lib/saas-portal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = requireAdminSession(request);
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  let body: {
    name?: string;
    clientEmail?: string;
    notes?: string;
    tier?: string;
    status?: string;
    dailyPublishLimit?: number;
    monthlyPublishLimit?: number;
    rateLimitPerMin?: number;
    expiresAt?: string | null;
    ytPrivacy?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonSecure({ error: "JSON غير صالح" }, 400);
  }

  try {
    const existing = await db.tenantChannel.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return jsonSecure({ error: "القناة غير موجودة" }, 404);

    const data: Record<string, unknown> = {};
    if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 80);
    if (typeof body.clientEmail === "string") data.clientEmail = body.clientEmail.trim().slice(0, 120);
    if (typeof body.notes === "string") data.notes = body.notes.trim().slice(0, 400);
    if (body.tier && ["read", "schedule", "publish"].includes(body.tier)) data.tier = body.tier;
    if (body.status && ["active", "suspended", "expired"].includes(body.status)) data.status = body.status;
    if (body.dailyPublishLimit !== undefined) {
      data.dailyPublishLimit = Math.min(Math.max(Math.round(Number(body.dailyPublishLimit) || 0), 0), 50);
    }
    if (body.monthlyPublishLimit !== undefined) {
      data.monthlyPublishLimit = Math.min(Math.max(Math.round(Number(body.monthlyPublishLimit) || 0), 0), 1500);
    }
    if (body.rateLimitPerMin !== undefined) {
      data.rateLimitPerMin = Math.min(Math.max(Math.round(Number(body.rateLimitPerMin) || 5), 5), 300);
    }
    if (body.ytPrivacy && ["public", "unlisted", "private"].includes(body.ytPrivacy)) {
      data.ytPrivacy = body.ytPrivacy;
    }
    if (body.expiresAt === null) {
      data.expiresAt = null;
    } else if (typeof body.expiresAt === "string" && body.expiresAt.trim()) {
      const dt = new Date(body.expiresAt);
      if (Number.isNaN(dt.getTime())) return jsonSecure({ error: "تاريخ الانتهاء غير صالح" }, 400);
      data.expiresAt = dt;
    }

    const updated = await db.tenantChannel.update({
      where: { id },
      data,
      select: {
        id: true,
        name: true,
        tier: true,
        status: true,
        dailyPublishLimit: true,
        monthlyPublishLimit: true,
        rateLimitPerMin: true,
        expiresAt: true,
      },
    });

    await logAudit({
      actorType: "admin",
      tenantId: id,
      action: "tenant.update",
      target: updated.name,
      outcome: "ok",
      ip: guard.ip,
      detail: JSON.stringify(Object.keys(data)),
    });

    return jsonSecure({ ok: true, tenant: updated });
  } catch (err) {
    console.error("[admin-tenant-id] PATCH error:", err);
    return jsonSecure({ error: sanitizeErrorMessage(err) }, 500);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = requireAdminSession(request);
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  try {
    const existing = await db.tenantChannel.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!existing) return jsonSecure({ error: "القناة غير موجودة" }, 404);
    await db.tenantChannel.delete({ where: { id } });
    await logAudit({
      actorType: "admin",
      action: "tenant.delete",
      target: existing.name,
      outcome: "ok",
      ip: guard.ip,
    });
    return jsonSecure({ ok: true, deletedId: id });
  } catch (err) {
    return jsonSecure({ error: sanitizeErrorMessage(err) }, 500);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = requireAdminSession(request);
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  let body: {
    action?: string;
    label?: string;
    scope?: string;
    expiresInDays?: number | null;
    keyId?: string;
    ttlHours?: number;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonSecure({ error: "JSON غير صالح" }, 400);
  }

  try {
    const tenant = await db.tenantChannel.findUnique({ where: { id } });
    if (!tenant) return jsonSecure({ error: "القناة غير موجودة" }, 404);

    if (body.action === "generate-key") {
      const plaintext = generateClientMcpKey();
      const keyHash = sha256Hex(plaintext);
      const keyLast4 = plaintext.slice(-4);
      const scope = normalizeClientScope(body.scope || tenant.tier);
      const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 60) : "MCP Key";
      const days =
        body.expiresInDays === null || body.expiresInDays === undefined || Number(body.expiresInDays) <= 0
          ? null
          : Math.min(Math.round(Number(body.expiresInDays)), 3650);
      const expiresAt = days ? new Date(Date.now() + days * 86_400_000) : tenant.expiresAt;

      const created = await db.tenantApiKey.create({
        data: {
          tenantId: tenant.id,
          label,
          keyHash,
          keyLast4,
          scope,
          expiresAt,
        },
        select: { id: true, label: true, keyLast4: true, scope: true, expiresAt: true },
      });

      await logAudit({
        actorType: "admin",
        tenantId: tenant.id,
        action: "key.create",
        target: `${label} (••••${keyLast4})`,
        outcome: "ok",
        ip: guard.ip,
        detail: `scope=${scope}`,
      });

      // Plaintext key returned EXACTLY ONCE — never persisted!
      return jsonSecure({ ok: true, apiKey: plaintext, keyMeta: created });
    }

    if (body.action === "revoke-key") {
      const keyId = typeof body.keyId === "string" ? body.keyId.trim() : "";
      if (!keyId) return jsonSecure({ error: "keyId مطلوب" }, 400);
      const key = await db.tenantApiKey.findFirst({ where: { id: keyId, tenantId: tenant.id } });
      if (!key) return jsonSecure({ error: "المفتاح غير موجود" }, 404);
      await db.tenantApiKey.update({ where: { id: key.id }, data: { revoked: true } });
      await logAudit({
        actorType: "admin",
        tenantId: tenant.id,
        action: "key.revoke",
        target: `••••${key.keyLast4}`,
        outcome: "ok",
        ip: guard.ip,
      });
      return jsonSecure({ ok: true });
    }

    if (body.action === "create-invite") {
      const rawToken = generateInviteToken();
      const tokenHash = sha256Hex(rawToken);
      const ttlHours = Math.min(Math.max(Math.round(Number(body.ttlHours) || 24), 1), 168);
      const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);

      // Revoke older unused invites for clean single-link hygiene
      await db.oAuthInvite.updateMany({
        where: { tenantId: tenant.id, usedAt: null, revoked: false },
        data: { revoked: true },
      });

      await db.oAuthInvite.create({
        data: {
          tenantId: tenant.id,
          tokenHash,
          expiresAt,
        },
      });

      await logAudit({
        actorType: "admin",
        tenantId: tenant.id,
        action: "oauth.invite_create",
        target: tenant.name,
        outcome: "ok",
        ip: guard.ip,
        detail: `ttl=${ttlHours}h`,
      });

      const clientCode = buildTenantClientCode(tenant.name, tenant.id);
      // Plaintext invite path returned EXACTLY ONCE — stored only as SHA-256 hash!
      return jsonSecure({
        ok: true,
        clientCode,
        mcpPath: `/api/mcp/c/${clientCode}`,
        invitePath: `/connect/c/${clientCode}/${rawToken}`,
        expiresAt: expiresAt.toISOString(),
      });
    }

    if (body.action === "disconnect-youtube") {
      await db.tenantChannel.update({
        where: { id: tenant.id },
        data: {
          ytChannelId: "",
          ytChannelTitle: "",
          ytAccessTokenEnc: "",
          ytRefreshTokenEnc: "",
          ytTokenExpiresAt: null,
          ytConnectedAt: null,
        },
      });
      await logAudit({
        actorType: "admin",
        tenantId: tenant.id,
        action: "oauth.disconnect",
        target: tenant.name,
        outcome: "ok",
        ip: guard.ip,
      });
      return jsonSecure({ ok: true });
    }

    if (body.action === "manual-connect") {
      const { connectTenantWithRefreshToken } = await import("@/lib/saas-oauth");
      const rt = typeof (body as { refreshToken?: string }).refreshToken === "string"
        ? (body as { refreshToken?: string }).refreshToken ?? ""
        : "";
      const res = await connectTenantWithRefreshToken({
        tenantId: tenant.id,
        refreshToken: rt,
        actorType: "admin",
        ip: guard.ip,
      });
      if (!res.ok) return jsonSecure({ error: res.error }, res.status);
      return jsonSecure({ ok: true, channelTitle: res.channelTitle });
    }

    if (body.action === "create-portal-link") {
      const origin = resolveSafePublicOrigin(request);
      const created = await createOrRotateClientPortalLink(tenant.id, origin);
      await logAudit({
        actorType: "admin",
        tenantId: tenant.id,
        action: "portal.link_create",
        target: created.clientCode,
        outcome: "ok",
        ip: guard.ip,
      });
      return jsonSecure({
        ok: true,
        clientCode: created.clientCode,
        portalPath: created.portalPath,
        portalUrl: created.portalUrl,
        mcpPath: `/api/mcp/c/${created.clientCode}`,
      });
    }

    if (body.action === "revoke-portal-link") {
      await revokeClientPortalLink(tenant.id);
      await logAudit({
        actorType: "admin",
        tenantId: tenant.id,
        action: "portal.link_revoke",
        target: tenant.name,
        outcome: "ok",
        ip: guard.ip,
      });
      return jsonSecure({ ok: true });
    }

    return jsonSecure({ error: "إجراء غير معروف" }, 400);
  } catch (err) {
    console.error("[admin-tenant-id] POST error:", err);
    return jsonSecure({ error: sanitizeErrorMessage(err) }, 500);
  }
}
