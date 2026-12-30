import { NextResponse } from "next/server";
import {
  checkSlidingRateLimit,
  getClientIp,
  mapGoogleOAuthError,
  resolveSafePublicOrigin,
  SECURITY_HEADERS,
} from "@/lib/saas-crypto";
import { getSaasOAuthConfig } from "@/lib/saas-config";
import { completeClientOAuthCallback } from "@/lib/saas-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirectResult(base: string, params: Record<string, string>) {
  const qs = new URLSearchParams(params).toString();
  const target = base ? `${base}/connect/result?${qs}` : `/connect/result?${qs}`;
  const res = NextResponse.redirect(target, 303);
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.headers.set(k, v));
  return res;
}

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const rl = checkSlidingRateLimit(`oauth_cb:${ip}`, 20, 60_000);
  const url = new URL(request.url);

  let fallbackOrigin: string | undefined;
  try {
    const oauth = await getSaasOAuthConfig();
    if (oauth.redirectUri) {
      fallbackOrigin = new URL(oauth.redirectUri).origin;
    }
  } catch {
    /* ignore */
  }
  const base = resolveSafePublicOrigin(request, fallbackOrigin);

  if (!rl.allowed) {
    return redirectResult(base, { status: "error", msg: "طلبات كثيرة، حاول لاحقاً" });
  }

  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    const mapped = mapGoogleOAuthError({ oauthError });
    return redirectResult(base, { status: "error", msg: mapped.message });
  }

  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  if (!code || !state) {
    return redirectResult(base, { status: "error", msg: "معطيات الربط ناقصة" });
  }

  try {
    const result = await completeClientOAuthCallback(code, state, base || undefined, ip);
    if (!result.ok) {
      return redirectResult(base, { status: "error", msg: result.error });
    }
    return redirectResult(base, { status: "ok", channel: result.channelTitle });
  } catch {
    return redirectResult(base, {
      status: "error",
      msg: "حدث خطأ مؤقت أثناء إكمال الربط. أعد المحاولة بعد لحظات.",
    });
  }
}
