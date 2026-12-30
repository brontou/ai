import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { STORAGE_ROOT } from "@/lib/ffmpeg";
import {
  SECURITY_HEADERS,
  checkSlidingRateLimit,
  getClientIp,
  resolveSafePublicOrigin,
  sanitizeErrorMessage,
} from "@/lib/saas-crypto";
import { getSaasOAuthConfig } from "@/lib/saas-config";
import { isClientToolAllowed } from "@/lib/saas-mcp-core";
import { executeClientTool } from "@/lib/saas-mcp-server";
import {
  connectTenantWithRefreshToken,
  startClientOAuthFlow,
} from "@/lib/saas-oauth";
import {
  authenticatePortalRequest,
  issuePortalOAuthInviteToken,
} from "@/lib/saas-portal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeJson(body: unknown, status = 200) {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow",
      ...SECURITY_HEADERS,
    },
  });
}

function inferOrigin(request: Request): string | undefined {
  return resolveSafePublicOrigin(request) || undefined;
}

function parseTags(raw: string | null | undefined): string[] {
  try {
    const arr = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(arr) ? arr.map(String).filter(Boolean).slice(0, 15) : [];
  } catch {
    return [];
  }
}

function hasSafeMedia(filePath: string): boolean {
  if (!filePath) return false;
  const resolvedBase = path.resolve(STORAGE_ROOT);
  const resolvedTarget = path.resolve(filePath);
  return resolvedTarget.startsWith(resolvedBase + path.sep) && fs.existsSync(resolvedTarget);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string; token: string }> }
) {
  const { code, token } = await context.params;
  const ip = getClientIp(request);

  const auth = await authenticatePortalRequest(code, token, ip);
  if (!auth.ok) {
    return safeJson({ ok: false, error: auth.error }, auth.status);
  }

  const { ctx } = auth;
  const toolCtx = {
    tenantId: ctx.tenantId,
    keyId: ctx.actorId,
    keyLast4: "prtl",
    scope: ctx.scope,
    ip: ctx.ip,
  };

  try {
    const [tenant, usage, clipRows, oauth] = await Promise.all([
      db.tenantChannel.findUnique({
        where: { id: ctx.tenantId },
        select: {
          name: true,
          tier: true,
          status: true,
          ytChannelId: true,
          ytChannelTitle: true,
          ytPrivacy: true,
          ytRefreshTokenEnc: true,
          ytConnectedAt: true,
          expiresAt: true,
        },
      }),
      executeClientTool(toolCtx, "client_get_usage", {}),
      db.tenantClip.findMany({
        where: { tenantId: ctx.tenantId },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      getSaasOAuthConfig(inferOrigin(request)),
    ]);

    if (!tenant) return safeJson({ ok: false, error: "الحساب غير موجود." }, 404);

    return safeJson({
      ok: true,
      clientCode: ctx.clientCode,
      scope: ctx.scope,
      oauthReady: oauth.configured,
      canImport: isClientToolAllowed(ctx.scope, "client_import_url_clip"),
      canSchedule: isClientToolAllowed(ctx.scope, "client_schedule_clip"),
      canPublish: isClientToolAllowed(ctx.scope, "client_publish_clip_now"),
      channel: {
        name: tenant.name,
        tier: tenant.tier,
        status: tenant.status,
        youtubeConnected: Boolean(tenant.ytRefreshTokenEnc),
        ytChannelId: tenant.ytChannelId || null,
        ytChannelTitle: tenant.ytChannelTitle || null,
        ytPrivacy: tenant.ytPrivacy,
        ytConnectedAt: tenant.ytConnectedAt?.toISOString() ?? null,
        expiresAt: tenant.expiresAt?.toISOString() ?? null,
      },
      usage,
      clips: clipRows.map((c) => ({
        id: c.id,
        title: c.title,
        description: c.description || "",
        sourceUrl: c.sourceUrl || null,
        status: c.status,
        hashtags: parseTags(c.hashtags),
        scheduledAt: c.scheduledAt?.toISOString() ?? null,
        youtubeId: c.youtubeId,
        publishedAt: c.publishedAt?.toISOString() ?? null,
        mediaReady: hasSafeMedia(c.storagePath),
      })),
    });
  } catch (err) {
    return safeJson({ ok: false, error: sanitizeErrorMessage(err) }, 500);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string; token: string }> }
) {
  const { code, token } = await context.params;
  const ip = getClientIp(request);

  const auth = await authenticatePortalRequest(code, token, ip);
  if (!auth.ok) {
    return safeJson({ ok: false, error: auth.error }, auth.status);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return safeJson({ ok: false, error: "JSON غير صالح" }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";
  const { ctx } = auth;
  const toolCtx = {
    tenantId: ctx.tenantId,
    keyId: ctx.actorId,
    keyLast4: "prtl",
    scope: ctx.scope,
    ip: ctx.ip,
  };
  const origin = inferOrigin(request);

  const requireTool = (toolName: string) => isClientToolAllowed(ctx.scope, toolName);

  try {
    switch (action) {
      case "connect-youtube-oauth": {
        const rl = checkSlidingRateLimit(`portal_oauth:${ctx.tenantId}`, 6, 10 * 60_000);
        if (!rl.allowed) return safeJson({ ok: false, error: "محاولات كثيرة — انتظر بضع دقائق." }, 429);
        const inviteRaw = await issuePortalOAuthInviteToken(ctx.tenantId);
        const flow = await startClientOAuthFlow(inviteRaw, origin, ip, ctx.clientCode);
        if (!flow.ok) return safeJson({ ok: false, error: flow.error }, flow.status);
        return safeJson({ ok: true, authUrl: flow.authUrl });
      }

      case "connect-youtube-manual": {
        const rl = checkSlidingRateLimit(`portal_man_oauth:${ctx.tenantId}`, 6, 10 * 60_000);
        if (!rl.allowed) return safeJson({ ok: false, error: "محاولات كثيرة — انتظر بضع دقائق." }, 429);
        const res = await connectTenantWithRefreshToken({
          tenantId: ctx.tenantId,
          refreshToken: String(body.refreshToken ?? ""),
          actorType: "oauth",
          originHeader: origin,
          ip,
        });
        if (!res.ok) return safeJson({ ok: false, error: res.error }, res.status);
        return safeJson({ ok: true, channelTitle: res.channelTitle });
      }

      case "import-url": {
        if (!requireTool("client_import_url_clip")) {
          return safeJson({ ok: false, error: "باقتك الحالية (قراءة فقط) لا تسمح بجلب الفيديوهات." }, 403);
        }
        const res = await executeClientTool(toolCtx, "client_import_url_clip", {
          url: body.url,
          durationSec: body.durationSec,
          startSec: body.startSec,
          title: body.title,
          description: body.description,
          hashtags: body.hashtags,
        });
        return safeJson({ ok: true, result: res });
      }

      case "create-clip": {
        if (!requireTool("client_create_clip")) {
          return safeJson({ ok: false, error: "باقتك الحالية لا تسمح بإضافة المقاطع." }, 403);
        }
        const res = await executeClientTool(toolCtx, "client_create_clip", {
          title: body.title,
          description: body.description,
          hashtags: body.hashtags,
          sourceUrl: body.sourceUrl,
        });
        return safeJson({ ok: true, result: res });
      }

      case "update-clip": {
        if (!requireTool("client_update_clip")) {
          return safeJson({ ok: false, error: "باقتك الحالية لا تسمح بتعديل المقاطع." }, 403);
        }
        const res = await executeClientTool(toolCtx, "client_update_clip", {
          clipId: body.clipId,
          title: body.title,
          description: body.description,
          hashtags: body.hashtags,
          status: body.status,
        });
        return safeJson({ ok: true, result: res });
      }

      case "schedule-clip": {
        if (!requireTool("client_schedule_clip")) {
          return safeJson({ ok: false, error: "باقتك الحالية لا تسمح بالجدولة." }, 403);
        }
        const res = await executeClientTool(toolCtx, "client_schedule_clip", {
          clipId: body.clipId,
          at: body.at,
        });
        return safeJson({ ok: true, result: res });
      }

      case "cancel-schedule": {
        if (!requireTool("client_cancel_schedule")) {
          return safeJson({ ok: false, error: "باقتك الحالية لا تسمح بإلغاء الجدولة." }, 403);
        }
        const res = await executeClientTool(toolCtx, "client_cancel_schedule", {
          clipId: body.clipId,
        });
        return safeJson({ ok: true, result: res });
      }

      case "delete-clip": {
        if (!requireTool("client_delete_clip")) {
          return safeJson({ ok: false, error: "باقتك الحالية لا تسمح بحذف المقاطع." }, 403);
        }
        const res = await executeClientTool(toolCtx, "client_delete_clip", {
          clipId: body.clipId,
        });
        return safeJson({ ok: true, result: res });
      }

      case "publish-now": {
        if (!requireTool("client_publish_clip_now")) {
          return safeJson({ ok: false, error: "باقتك الحالية لا تشمل النشر المباشر على يوتوب." }, 403);
        }
        const res = await executeClientTool(toolCtx, "client_publish_clip_now", {
          clipId: body.clipId,
        });
        return safeJson({ ok: true, result: res });
      }

      default:
        return safeJson({ ok: false, error: "إجراء غير معروف." }, 400);
    }
  } catch (err) {
    return safeJson({ ok: false, error: sanitizeErrorMessage(err) }, 400);
  }
}
