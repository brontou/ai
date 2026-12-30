import { NextResponse } from "next/server";
import {
  buildTenantClientCode,
  checkSlidingRateLimit,
  getClientIp,
  resolveSafePublicOrigin,
  SECURITY_HEADERS,
} from "@/lib/saas-crypto";
import { getSaasOAuthConfig } from "@/lib/saas-config";
import {
  connectTenantWithRefreshToken,
  getValidInviteByToken,
  startClientOAuthFlow,
} from "@/lib/saas-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeJson(body: unknown, status = 200) {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...SECURITY_HEADERS },
  });
}

function inferOrigin(request: Request): string | undefined {
  return resolveSafePublicOrigin(request) || undefined;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const ip = getClientIp(request);
  const rl = checkSlidingRateLimit(`oauth_inv_get:${ip}`, 30, 60_000);
  if (!rl.allowed) return safeJson({ error: "طلبات كثيرة — حاول بعد دقيقة" }, 429);

  const { token } = await context.params;
  const reqUrl = new URL(request.url);
  const clientCodeParam = reqUrl.searchParams.get("c") || undefined;
  const invite = await getValidInviteByToken(token, clientCodeParam);
  if (!invite) {
    return safeJson({ valid: false, error: "رابط الربط غير صالح أو غير مطابق لهذا الحساب أو منتهي الصلاحية." }, 404);
  }
  const clientCode = buildTenantClientCode(invite.tenant.name, invite.tenant.id);
  const oauth = await getSaasOAuthConfig(inferOrigin(request));
  return safeJson({
    valid: true,
    clientCode,
    channelName: invite.tenant.name,
    tier: invite.tenant.tier,
    dailyPublishLimit: invite.tenant.dailyPublishLimit,
    monthlyPublishLimit: invite.tenant.monthlyPublishLimit,
    inviteExpiresAt: invite.expiresAt.toISOString(),
    alreadyConnected: Boolean(invite.tenant.ytConnectedAt),
    ytChannelTitle: invite.tenant.ytChannelTitle || null,
    oauthReady: oauth.configured,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const ip = getClientIp(request);
  const rl = checkSlidingRateLimit(`oauth_inv_post:${ip}`, 10, 60_000);
  if (!rl.allowed) return safeJson({ error: "طلبات كثيرة — حاول بعد دقيقة" }, 429);

  const { token } = await context.params;
  const origin = inferOrigin(request);

  const reqUrl = new URL(request.url);
  let body: { mode?: string; refreshToken?: string; clientCode?: string } = {};
  try {
    const raw = await request.text();
    if (raw) body = JSON.parse(raw) as typeof body;
  } catch {
    body = {};
  }
  const clientCodeParam = (body.clientCode || reqUrl.searchParams.get("c") || "").trim() || undefined;

  /* Practical alternative: direct encrypted Refresh Token connection */
  if (body.mode === "manual") {
    const invite = await getValidInviteByToken(token, clientCodeParam);
    if (!invite) {
      return safeJson({ error: "رابط الربط غير صالح أو غير مطابق لهذا الحساب أو منتهي الصلاحية." }, 404);
    }
    const res = await connectTenantWithRefreshToken({
      tenantId: invite.tenantId,
      inviteId: invite.id,
      refreshToken: String(body.refreshToken ?? ""),
      actorType: "oauth",
      originHeader: origin,
      ip,
    });
    if (!res.ok) return safeJson({ error: res.error }, res.status);
    return safeJson({ ok: true, channelTitle: res.channelTitle });
  }

  /* Default: 1-click Google OAuth */
  const result = await startClientOAuthFlow(token, origin, ip, clientCodeParam);
  if (!result.ok) {
    return safeJson({ error: result.error }, result.status);
  }
  return safeJson({ ok: true, authUrl: result.authUrl });
}
