import crypto from "crypto";
import { db } from "@/lib/db";
import {
  buildTenantClientCode,
  getSessionSecret,
  mapGoogleOAuthError,
  sha256Hex,
  signOAuthState,
  verifyOAuthState,
} from "@/lib/saas-crypto";
import {
  encryptForSaas,
  getPersistentOAuthStateSecret,
  getSaasOAuthConfig,
} from "@/lib/saas-config";
import { logAudit } from "@/lib/saas-auth";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_CHANNELS_URL = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";
const GOOGLE_FETCH_TIMEOUT_MS = 12_000;
const IDEMPOTENT_RELOAD_WINDOW_MS = 10 * 60 * 1000;

export const CLIENT_YT_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
].join(" ");

export async function getValidInviteByToken(rawToken: string, expectedClientCode?: string) {
  const clean = (rawToken ?? "").trim();
  if (!clean.startsWith("inv_") || clean.length < 20) return null;
  const tokenHash = sha256Hex(clean);
  const invite = await db.oAuthInvite.findUnique({
    where: { tokenHash },
    include: {
      tenant: {
        select: {
          id: true,
          name: true,
          tier: true,
          status: true,
          dailyPublishLimit: true,
          monthlyPublishLimit: true,
          ytChannelId: true,
          ytChannelTitle: true,
          ytConnectedAt: true,
          expiresAt: true,
        },
      },
    },
  });
  if (!invite || invite.revoked || invite.usedAt) return null;
  if (invite.expiresAt.getTime() <= Date.now()) return null;
  if (invite.tenant.status !== "active") return null;

  const expected = (expectedClientCode ?? "").trim().toLowerCase();
  if (expected) {
    const actualCode = buildTenantClientCode(invite.tenant.name, invite.tenant.id);
    if (expected !== actualCode) return null;
  }

  return invite;
}

async function fetchChannelMeta(accessToken: string): Promise<{ id: string; title: string }> {
  try {
    const chRes = await fetch(GOOGLE_CHANNELS_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS),
    });
    if (chRes.ok) {
      const chJson = (await chRes.json()) as {
        items?: { id?: string; snippet?: { title?: string } }[];
      };
      const first = chJson.items?.[0];
      if (first) {
        return { id: (first.id ?? "").trim(), title: first.snippet?.title ?? "قناة يوتوب مرتبطة" };
      }
      console.warn("[saas-oauth] fetchChannelMeta: Google returned empty items list");
    } else {
      console.warn(`[saas-oauth] fetchChannelMeta failed: HTTP ${chRes.status}`);
    }
  } catch (err) {
    console.warn("[saas-oauth] fetchChannelMeta error:", err instanceof Error ? err.message : String(err));
  }
  return { id: "", title: "قناة يوتوب مرتبطة" };
}

async function findOtherTenantWithChannel(channelId: string, currentTenantId: string) {
  const cleanId = (channelId ?? "").trim();
  if (!cleanId) return null;
  return db.tenantChannel.findFirst({
    where: {
      ytChannelId: cleanId,
      NOT: { id: currentTenantId },
    },
    select: { id: true, name: true },
  });
}

export async function startClientOAuthFlow(
  rawToken: string,
  originHeader?: string,
  ip = "local",
  expectedClientCode?: string
): Promise<{ ok: true; authUrl: string } | { ok: false; status: number; error: string }> {
  const invite = await getValidInviteByToken(rawToken, expectedClientCode);
  if (!invite) {
    return { ok: false, status: 404, error: "رابط الربط غير صالح أو غير مطابق لهذا الحساب أو انتهت صلاحيته." };
  }

  const oauth = await getSaasOAuthConfig(originHeader);
  if (!oauth.configured) {
    return {
      ok: false,
      status: 503,
      error: "ربط Google بنقرة واحدة مازال ما تفعلش من إعدادات المنصة. يمكنك استعمال الربط السريع بالكود أو التواصل مع المسؤول.",
    };
  }

  const nonce = crypto.randomBytes(16).toString("hex");
  await db.oAuthInvite.update({
    where: { id: invite.id },
    data: { stateNonce: nonce },
  });

  const stateSecret = await getPersistentOAuthStateSecret();
  const state = signOAuthState(
    {
      inviteId: invite.id,
      tenantId: invite.tenantId,
      nonce,
    },
    15 * 60 * 1000,
    stateSecret
  );

  const params = new URLSearchParams({
    client_id: oauth.clientId,
    redirect_uri: oauth.redirectUri,
    response_type: "code",
    scope: CLIENT_YT_SCOPES,
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "false",
    state,
  });

  await logAudit({
    actorType: "oauth",
    tenantId: invite.tenantId,
    action: "oauth.start",
    target: invite.id,
    outcome: "ok",
    ip,
  });

  return { ok: true, authUrl: `${GOOGLE_AUTH_URL}?${params.toString()}` };
}

export async function completeClientOAuthCallback(
  code: string,
  stateToken: string,
  originHeader?: string,
  ip = "local"
): Promise<{ ok: true; channelTitle: string; alreadyCompleted?: boolean } | { ok: false; error: string }> {
  const persistentSecret = await getPersistentOAuthStateSecret();
  // Try persistent secret first; fall back to process session secret for in-flight links from before upgrade
  const payload =
    verifyOAuthState(stateToken, persistentSecret) ||
    verifyOAuthState(stateToken, getSessionSecret());

  if (!payload) {
    await logAudit({
      actorType: "oauth",
      action: "oauth.callback",
      outcome: "denied",
      ip,
      detail: "Invalid or expired OAuth state",
    });
    return { ok: false, error: "انتهت صلاحية جلسة الربط أو الرمز غير صالح." };
  }

  const invite = await db.oAuthInvite.findUnique({
    where: { id: payload.inviteId },
    include: {
      tenant: {
        select: { id: true, status: true, ytChannelTitle: true, ytConnectedAt: true },
      },
    },
  });

  // Idempotent reload: if Safari/network retried immediately after a successful connect, show success instead of a scary error
  if (
    invite &&
    !invite.revoked &&
    invite.usedAt &&
    invite.tenantId === payload.tenantId &&
    invite.tenant.ytConnectedAt &&
    Date.now() - invite.usedAt.getTime() <= IDEMPOTENT_RELOAD_WINDOW_MS
  ) {
    return {
      ok: true,
      alreadyCompleted: true,
      channelTitle: invite.tenant.ytChannelTitle || "قناة يوتوب مرتبطة",
    };
  }

  if (
    !invite ||
    invite.revoked ||
    invite.usedAt ||
    invite.tenantId !== payload.tenantId ||
    invite.tenant.status !== "active" ||
    !invite.stateNonce ||
    invite.stateNonce !== payload.nonce ||
    invite.expiresAt.getTime() <= Date.now()
  ) {
    await logAudit({
      actorType: "oauth",
      tenantId: payload.tenantId,
      action: "oauth.callback",
      outcome: "denied",
      ip,
      detail: "Invite nonce mismatch or already consumed",
    });
    return { ok: false, error: "تم استعمال هذا الرابط مسبقاً أو لم يعد صالحاً." };
  }

  const oauth = await getSaasOAuthConfig(originHeader);
  if (!oauth.configured) {
    return { ok: false, error: "إعدادات Google OAuth غير مكتملة في الخادم." };
  }

  let tokenRes: Response;
  try {
    tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS),
      body: new URLSearchParams({
        code,
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        redirect_uri: oauth.redirectUri,
        grant_type: "authorization_code",
      }),
    });
  } catch {
    const mapped = mapGoogleOAuthError({ networkError: true });
    await logAudit({
      actorType: "oauth",
      tenantId: invite.tenantId,
      action: "oauth.callback",
      outcome: "error",
      ip,
      detail: `Token exchange ${mapped.code}`,
    });
    return { ok: false, error: mapped.message };
  }

  const tokenData = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    const mapped = mapGoogleOAuthError({ oauthError: tokenData.error });
    await logAudit({
      actorType: "oauth",
      tenantId: invite.tenantId,
      action: "oauth.callback",
      outcome: "error",
      ip,
      detail: `Token exchange failed: ${mapped.code}`,
    });
    return { ok: false, error: mapped.message };
  }

  if (tokenData.scope) {
    const scopeCheck = mapGoogleOAuthError({ grantedScope: tokenData.scope });
    if (scopeCheck.code === "missing_upload_scope") {
      await logAudit({
        actorType: "oauth",
        tenantId: invite.tenantId,
        action: "oauth.callback",
        outcome: "denied",
        ip,
        detail: "Missing youtube.upload scope",
      });
      return { ok: false, error: scopeCheck.message };
    }
  }

  if (!tokenData.refresh_token) {
    const mapped = mapGoogleOAuthError({ missingRefreshToken: true });
    await logAudit({
      actorType: "oauth",
      tenantId: invite.tenantId,
      action: "oauth.callback",
      outcome: "error",
      ip,
      detail: mapped.code,
    });
    return { ok: false, error: mapped.message };
  }

  const ch = await fetchChannelMeta(tokenData.access_token);
  const duplicate = await findOtherTenantWithChannel(ch.id, invite.tenantId);
  if (duplicate) {
    await logAudit({
      actorType: "oauth",
      tenantId: invite.tenantId,
      action: "oauth.connect",
      target: ch.id,
      outcome: "denied",
      ip,
      detail: `Duplicate ytChannelId already linked to tenant ${duplicate.id}`,
    });
    return {
      ok: false,
      error: `قناة يوتوب "${ch.title}" مرتبطة مسبقاً بحساب زبون آخر. تأكد من اختيار حساب Google وقناتك الخاصة فقط، أو اطلب فك الربط من الحساب السابق أولاً.`,
    };
  }

  const encAccess = await encryptForSaas(tokenData.access_token);
  const encRefresh = await encryptForSaas(tokenData.refresh_token);
  const expiresAt = tokenData.expires_in
    ? new Date(Date.now() + tokenData.expires_in * 1000)
    : null;

  await db.$transaction([
    db.tenantChannel.update({
      where: { id: invite.tenantId },
      data: {
        ytChannelId: ch.id,
        ytChannelTitle: ch.title,
        ytAccessTokenEnc: encAccess,
        ytRefreshTokenEnc: encRefresh,
        ytTokenExpiresAt: expiresAt,
        ytConnectedAt: new Date(),
      },
    }),
    db.oAuthInvite.update({
      where: { id: invite.id },
      data: {
        usedAt: new Date(),
        stateNonce: "",
      },
    }),
  ]);

  await logAudit({
    actorType: "oauth",
    tenantId: invite.tenantId,
    action: "oauth.connect",
    target: ch.id || ch.title,
    outcome: "ok",
    ip,
  });

  return { ok: true, channelTitle: ch.title };
}

/**
 * Practical manual connection flow (works via invite link OR admin panel).
 * Verifies the pasted refresh_token directly with Google when OAuth Client
 * ID/Secret are configured, then encrypts and stores it with AES-256-GCM.
 */
export async function connectTenantWithRefreshToken(opts: {
  tenantId: string;
  refreshToken: string;
  inviteId?: string;
  actorType: "oauth" | "admin";
  originHeader?: string;
  ip?: string;
}): Promise<{ ok: true; channelTitle: string } | { ok: false; status: number; error: string }> {
  const rt = (opts.refreshToken ?? "").trim();
  if (rt.length < 20 || rt.length > 600) {
    return { ok: false, status: 400, error: "صيغة Refresh Token غير صالحة." };
  }

  let channelId = "";
  let channelTitle = "قناة يوتوب مرتبطة";
  let encAccess = "";
  let expiresAt: Date | null = null;

  const oauth = await getSaasOAuthConfig(opts.originHeader);
  if (oauth.configured) {
    let tokenRes: Response;
    try {
      tokenRes = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        signal: AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS),
        body: new URLSearchParams({
          client_id: oauth.clientId,
          client_secret: oauth.clientSecret,
          refresh_token: rt,
          grant_type: "refresh_token",
        }),
      });
    } catch {
      const mapped = mapGoogleOAuthError({ networkError: true });
      return { ok: false, status: 502, error: mapped.message };
    }
    const data = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!tokenRes.ok || !data.access_token) {
      await logAudit({
        actorType: opts.actorType,
        tenantId: opts.tenantId,
        action: "oauth.manual_connect",
        outcome: "denied",
        ip: opts.ip ?? "local",
        detail: "Google rejected refresh_token",
      });
      return {
        ok: false,
        status: 400,
        error: "Google رفض هذا الـ Refresh Token. تأكد أنه صادر لنفس تطبيق OAuth وصالح.",
      };
    }
    const ch = await fetchChannelMeta(data.access_token);
    const duplicate = await findOtherTenantWithChannel(ch.id, opts.tenantId);
    if (duplicate) {
      await logAudit({
        actorType: opts.actorType,
        tenantId: opts.tenantId,
        action: "oauth.manual_connect",
        target: ch.id,
        outcome: "denied",
        ip: opts.ip ?? "local",
        detail: `Duplicate ytChannelId already linked to tenant ${duplicate.id}`,
      });
      return {
        ok: false,
        status: 409,
        error: `قناة يوتوب "${ch.title}" مرتبطة مسبقاً بحساب زبون آخر. لا يمكن ربط نفس القناة بحسابين مختلفين.`,
      };
    }
    channelId = ch.id;
    channelTitle = ch.title;
    encAccess = await encryptForSaas(data.access_token);
    expiresAt = data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null;
  }

  const encRefresh = await encryptForSaas(rt);

  if (opts.inviteId) {
    await db.$transaction([
      db.tenantChannel.update({
        where: { id: opts.tenantId },
        data: {
          ytChannelId: channelId,
          ytChannelTitle: channelTitle,
          ytAccessTokenEnc: encAccess,
          ytRefreshTokenEnc: encRefresh,
          ytTokenExpiresAt: expiresAt,
          ytConnectedAt: new Date(),
        },
      }),
      db.oAuthInvite.update({
        where: { id: opts.inviteId },
        data: { usedAt: new Date(), stateNonce: "" },
      }),
    ]);
  } else {
    await db.tenantChannel.update({
      where: { id: opts.tenantId },
      data: {
        ytChannelId: channelId,
        ytChannelTitle: channelTitle,
        ytAccessTokenEnc: encAccess,
        ytRefreshTokenEnc: encRefresh,
        ytTokenExpiresAt: expiresAt,
        ytConnectedAt: new Date(),
      },
    });
  }

  await logAudit({
    actorType: opts.actorType,
    tenantId: opts.tenantId,
    action: "oauth.manual_connect",
    target: channelId || channelTitle,
    outcome: "ok",
    ip: opts.ip ?? "local",
  });

  return { ok: true, channelTitle };
}
