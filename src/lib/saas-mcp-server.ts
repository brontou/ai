import fs from "fs";
import path from "path";
import { db } from "@/lib/db";
import { STORAGE_ROOT } from "@/lib/ffmpeg";
import { publishShortCreds } from "@/lib/youtubePublish";
import {
  checkSlidingRateLimit,
  sha256Hex,
} from "@/lib/saas-crypto";
import { decryptForSaas, getSaasOAuthConfig } from "@/lib/saas-config";
import {
  type ClientScope,
  computeEffectiveScope,
  evaluateClientAccess,
  getUtcDateKeys,
} from "@/lib/saas-mcp-core";
import { logAudit } from "@/lib/saas-auth";
import { createClientUploadLink, importClientMediaFromUrl } from "@/lib/saas-media-server";

export interface AuthenticatedClientContext {
  tenantId: string;
  keyId: string;
  keyLast4: string;
  scope: ClientScope;
  ip: string;
}

function parseTags(raw: string | null | undefined): string[] {
  try {
    const arr = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(arr) ? arr.map(String).filter(Boolean).slice(0, 15) : [];
  } catch {
    return [];
  }
}

function isSafeStoragePath(filePath: string): boolean {
  if (!filePath) return false;
  const resolvedBase = path.resolve(STORAGE_ROOT);
  const resolvedTarget = path.resolve(filePath);
  return resolvedTarget.startsWith(resolvedBase + path.sep) && fs.existsSync(resolvedTarget);
}

/**
 * Authenticate a paying client MCP key (gta_cli_*).
 * Checks SHA-256 hash, key revocation/expiry, tenant status/expiry,
 * and per-key sliding-window rate limit.
 */
export async function authorizeClientMcpKey(
  rawToken: string,
  ip: string
): Promise<
  | { ok: true; ctx: AuthenticatedClientContext }
  | { ok: false; status: number; error: string }
> {
  const keyHash = sha256Hex(rawToken.trim());
  const key = await db.tenantApiKey.findUnique({
    where: { keyHash },
    include: { tenant: true },
  });
  if (!key) {
    await logAudit({
      actorType: "client",
      action: "mcp.auth",
      outcome: "denied",
      ip,
      detail: "Unknown client key",
    });
    return { ok: false, status: 401, error: "Invalid client MCP API key." };
  }

  const access = evaluateClientAccess(
    {
      tenantStatus: key.tenant.status,
      tenantExpiresAt: key.tenant.expiresAt,
      keyRevoked: key.revoked,
      keyExpiresAt: key.expiresAt,
      dailyPublishLimit: key.tenant.dailyPublishLimit,
      monthlyPublishLimit: key.tenant.monthlyPublishLimit,
      publishedToday: key.tenant.publishedToday,
      publishedMonth: key.tenant.publishedMonth,
      lastDayKey: key.tenant.lastDayKey,
      lastMonthKey: key.tenant.lastMonthKey,
    },
    false
  );
  if (!access.ok) {
    await logAudit({
      actorType: "client",
      actorId: key.id,
      tenantId: key.tenantId,
      action: "mcp.auth",
      outcome: "denied",
      ip,
      detail: access.error,
    });
    return access;
  }

  const rl = checkSlidingRateLimit(
    `cli_key:${key.id}`,
    key.tenant.rateLimitPerMin || 30,
    60_000
  );
  if (!rl.allowed) {
    await logAudit({
      actorType: "client",
      actorId: key.id,
      tenantId: key.tenantId,
      action: "rate.limit",
      outcome: "denied",
      ip,
      detail: `Exceeded ${key.tenant.rateLimitPerMin}/min`,
    });
    return { ok: false, status: 429, error: "Rate limit exceeded. Please slow down." };
  }

  await db.tenantApiKey.update({
    where: { id: key.id },
    data: {
      requestCount: { increment: 1 },
      lastUsedAt: new Date(),
      lastIp: ip.slice(0, 64),
    },
  });

  const scope = computeEffectiveScope(key.tenant.tier, key.scope);
  return {
    ok: true,
    ctx: {
      tenantId: key.tenantId,
      keyId: key.id,
      keyLast4: key.keyLast4,
      scope,
      ip,
    },
  };
}

async function readChannelInfo(tenantId: string, scope: ClientScope) {
  const t = await db.tenantChannel.findUnique({ where: { id: tenantId } });
  if (!t) throw new Error("Channel not found.");
  return {
    name: t.name,
    tier: t.tier,
    effectiveScope: scope,
    status: t.status,
    youtubeConnected: Boolean(t.ytRefreshTokenEnc),
    ytChannelTitle: t.ytChannelTitle || null,
    ytPrivacy: t.ytPrivacy,
    expiresAt: t.expiresAt?.toISOString() ?? null,
  };
}

async function readUsage(tenantId: string) {
  const t = await db.tenantChannel.findUnique({ where: { id: tenantId } });
  if (!t) throw new Error("Channel not found.");
  const { dayKey, monthKey } = getUtcDateKeys();
  const usedToday = t.lastDayKey === dayKey ? t.publishedToday : 0;
  const usedMonth = t.lastMonthKey === monthKey ? t.publishedMonth : 0;
  return {
    dayKey,
    monthKey,
    publishedToday: usedToday,
    dailyPublishLimit: t.dailyPublishLimit,
    dailyRemaining: Math.max(0, t.dailyPublishLimit - usedToday),
    publishedMonth: usedMonth,
    monthlyPublishLimit: t.monthlyPublishLimit,
    monthlyRemaining: Math.max(0, t.monthlyPublishLimit - usedMonth),
    rateLimitPerMin: t.rateLimitPerMin,
  };
}

export async function executeClientTool(
  ctx: AuthenticatedClientContext,
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  const { tenantId } = ctx;

  switch (name) {
    case "client_get_channel_info":
      return readChannelInfo(tenantId, ctx.scope);

    case "client_get_usage":
      return readUsage(tenantId);

    case "client_list_clips": {
      const limit = Math.min(Math.max(Math.round(Number(args.limit) || 20), 1), 50);
      const status =
        typeof args.status === "string" && ["pending", "approved", "rejected"].includes(args.status)
          ? args.status
          : undefined;
      const rows = await db.tenantClip.findMany({
        where: {
          tenantId,
          ...(status ? { status } : {}),
          ...(args.onlyUnpublished ? { youtubeId: null } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: limit,
      });
      return {
        count: rows.length,
        clips: rows.map((c) => ({
          id: c.id,
          title: c.title,
          status: c.status,
          hashtags: parseTags(c.hashtags),
          scheduledAt: c.scheduledAt?.toISOString() ?? null,
          youtubeId: c.youtubeId,
          publishedAt: c.publishedAt?.toISOString() ?? null,
          mediaReady: isSafeStoragePath(c.storagePath),
        })),
      };
    }

    case "client_get_clip": {
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");
      const c = await db.tenantClip.findFirst({ where: { id: clipId, tenantId } });
      if (!c) throw new Error("Clip not found.");
      return {
        id: c.id,
        title: c.title,
        description: c.description,
        hashtags: parseTags(c.hashtags),
        sourceUrl: c.sourceUrl || null,
        status: c.status,
        scheduledAt: c.scheduledAt?.toISOString() ?? null,
        youtubeId: c.youtubeId,
        publishedAt: c.publishedAt?.toISOString() ?? null,
        mediaReady: isSafeStoragePath(c.storagePath),
      };
    }

    case "client_create_clip": {
      const title = typeof args.title === "string" ? args.title.trim().slice(0, 100) : "";
      if (!title) throw new Error("title is required.");
      const description = typeof args.description === "string" ? args.description.trim().slice(0, 4000) : "";
      const tags = Array.isArray(args.hashtags)
        ? args.hashtags.map((t) => String(t).trim()).filter(Boolean).slice(0, 15)
        : [];
      const rawUrl = typeof args.sourceUrl === "string" ? args.sourceUrl.trim() : "";
      const sourceUrl = /^https:\/\//i.test(rawUrl) ? rawUrl.slice(0, 400) : "";

      const clip = await db.tenantClip.create({
        data: {
          tenantId,
          title,
          description,
          hashtags: JSON.stringify(tags),
          sourceUrl,
          status: "pending",
        },
      });
      await logAudit({
        actorType: "client",
        actorId: ctx.keyId,
        tenantId,
        action: "clip.create",
        target: clip.id,
        ip: ctx.ip,
      });
      return { ok: true, id: clip.id, title: clip.title, status: clip.status };
    }

    case "client_update_clip": {
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");
      const existing = await db.tenantClip.findFirst({ where: { id: clipId, tenantId } });
      if (!existing) throw new Error("Clip not found.");
      if (existing.youtubeId) throw new Error("Cannot edit an already-published clip.");

      const data: Record<string, unknown> = {};
      if (typeof args.title === "string") data.title = args.title.trim().slice(0, 100);
      if (typeof args.description === "string") data.description = args.description.trim().slice(0, 4000);
      if (Array.isArray(args.hashtags)) {
        data.hashtags = JSON.stringify(
          args.hashtags.map((t) => String(t).trim()).filter(Boolean).slice(0, 15)
        );
      }
      if (typeof args.status === "string" && ["pending", "approved", "rejected"].includes(args.status)) {
        data.status = args.status;
        if (args.status !== "approved") data.scheduledAt = null;
      }
      if (Object.keys(data).length === 0) throw new Error("No valid fields to update.");

      const updated = await db.tenantClip.update({ where: { id: existing.id }, data });
      await logAudit({
        actorType: "client",
        actorId: ctx.keyId,
        tenantId,
        action: "clip.update",
        target: updated.id,
        ip: ctx.ip,
      });
      return { ok: true, id: updated.id, title: updated.title, status: updated.status };
    }

    case "client_schedule_clip": {
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      const atStr = typeof args.at === "string" ? args.at.trim() : "";
      if (!clipId || !atStr) throw new Error("clipId and future ISO timestamp 'at' are required.");
      const at = new Date(atStr);
      if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() - 60_000) {
        throw new Error("Scheduled time must be a valid future ISO UTC timestamp.");
      }
      const existing = await db.tenantClip.findFirst({ where: { id: clipId, tenantId } });
      if (!existing) throw new Error("Clip not found.");
      if (existing.youtubeId) throw new Error("Clip is already published.");

      const updated = await db.tenantClip.update({
        where: { id: existing.id },
        data: { scheduledAt: at, status: "approved" },
      });
      await logAudit({
        actorType: "client",
        actorId: ctx.keyId,
        tenantId,
        action: "clip.schedule",
        target: updated.id,
        ip: ctx.ip,
        detail: at.toISOString(),
      });
      return { ok: true, id: updated.id, scheduledAt: updated.scheduledAt?.toISOString() ?? null };
    }

    case "client_cancel_schedule": {
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");
      const existing = await db.tenantClip.findFirst({ where: { id: clipId, tenantId } });
      if (!existing) throw new Error("Clip not found.");
      await db.tenantClip.update({ where: { id: existing.id }, data: { scheduledAt: null } });
      return { ok: true, id: existing.id, cancelled: true };
    }

    case "client_delete_clip": {
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");
      const existing = await db.tenantClip.findFirst({ where: { id: clipId, tenantId } });
      if (!existing) throw new Error("Clip not found.");
      if (existing.youtubeId) throw new Error("Cannot delete an already-published clip.");
      await db.tenantClip.delete({ where: { id: existing.id } });
      await logAudit({
        actorType: "client",
        actorId: ctx.keyId,
        tenantId,
        action: "clip.delete",
        target: clipId,
        ip: ctx.ip,
      });
      return { ok: true, deletedClipId: clipId };
    }

    case "client_import_url_clip": {
      const rl = checkSlidingRateLimit(`cli_url_imp:${tenantId}`, 4, 10 * 60_000);
      if (!rl.allowed) {
        throw new Error("URL import limit reached (max 4 per 10 minutes). Please wait a bit.");
      }
      const rawUrl = typeof args.url === "string" ? args.url.trim() : "";
      if (!rawUrl) throw new Error("url is required.");
      return await importClientMediaFromUrl({
        tenantId,
        keyId: ctx.keyId,
        ip: ctx.ip,
        url: rawUrl,
        durationSec: args.durationSec,
        startSec: args.startSec,
        title: typeof args.title === "string" ? args.title : undefined,
        description: typeof args.description === "string" ? args.description : undefined,
        hashtags: args.hashtags,
      });
    }

    case "client_create_upload_link": {
      const rl = checkSlidingRateLimit(`cli_upl_link:${tenantId}`, 10, 10 * 60_000);
      if (!rl.allowed) {
        throw new Error("Upload link limit reached. Please wait a few minutes.");
      }
      return await createClientUploadLink({
        tenantId,
        keyId: ctx.keyId,
        ip: ctx.ip,
        defaultDurationSec: args.defaultDurationSec,
        title: typeof args.title === "string" ? args.title : undefined,
      });
    }

    case "client_publish_clip_now": {
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");

      const [tenant, clip] = await Promise.all([
        db.tenantChannel.findUnique({ where: { id: tenantId } }),
        db.tenantClip.findFirst({ where: { id: clipId, tenantId } }),
      ]);
      if (!tenant) throw new Error("Channel not found.");
      if (!clip) throw new Error("Clip not found.");
      if (clip.youtubeId) throw new Error(`Already published: https://www.youtube.com/shorts/${clip.youtubeId}`);
      if (clip.status !== "approved") throw new Error("Clip must be approved before publishing.");

      const quota = evaluateClientAccess(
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
        true
      );
      if (!quota.ok) throw new Error(quota.error);

      if (!tenant.ytRefreshTokenEnc) {
        throw new Error("YouTube channel is not connected yet. Complete the OAuth invite link first.");
      }
      if (!isSafeStoragePath(clip.storagePath)) {
        throw new Error("Clip media file is not attached on the server yet.");
      }

      const oauth = await getSaasOAuthConfig();
      if (!oauth.configured) {
        throw new Error("Google OAuth credentials are not configured yet (set them in Admin → Platform Settings).");
      }

      const refreshToken = await decryptForSaas(tenant.ytRefreshTokenEnc);
      const { youtubeId } = await publishShortCreds(
        { clientId: oauth.clientId, clientSecret: oauth.clientSecret, refreshToken },
        {
          filePath: path.resolve(clip.storagePath),
          title: clip.title || "YouTube Short #Shorts",
          description: clip.description || "",
          tags: parseTags(clip.hashtags).map((t) => t.replace(/^#/, "")),
          privacy: (["public", "unlisted", "private"].includes(tenant.ytPrivacy)
            ? tenant.ytPrivacy
            : "public") as "public" | "unlisted" | "private",
        }
      );

      await db.$transaction([
        db.tenantClip.update({
          where: { id: clip.id },
          data: { youtubeId, publishedAt: new Date(), scheduledAt: null },
        }),
        db.tenantChannel.update({
          where: { id: tenant.id },
          data: {
            publishedToday: quota.effectiveDayCount + 1,
            publishedMonth: quota.effectiveMonthCount + 1,
            lastDayKey: quota.dayKey,
            lastMonthKey: quota.monthKey,
          },
        }),
      ]);

      await logAudit({
        actorType: "client",
        actorId: ctx.keyId,
        tenantId,
        action: "clip.publish",
        target: youtubeId,
        ip: ctx.ip,
      });

      return {
        ok: true,
        clipId: clip.id,
        youtubeId,
        url: `https://www.youtube.com/shorts/${youtubeId}`,
      };
    }

    default:
      throw new Error("Tool not available.");
  }
}

export async function executeClientResource(
  ctx: AuthenticatedClientContext,
  uri: string
): Promise<unknown> {
  if (uri === "channel://info") return readChannelInfo(ctx.tenantId, ctx.scope);
  if (uri === "channel://usage") return readUsage(ctx.tenantId);
  throw new Error("Resource not found.");
}
