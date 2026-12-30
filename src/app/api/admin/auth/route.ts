import {
  bootstrapAdminPassword,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  checkLoginRateLimit,
  getAdminAuthStatus,
  issueAdminSession,
  jsonSecure,
  jsonSecureWithCookie,
  logAudit,
  verifyAdminCredentials,
  verifyAdminRequestSession,
} from "@/lib/saas-auth";
import { getClientIp, isSameOriginMutation } from "@/lib/saas-crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const status = await getAdminAuthStatus();
    const session = verifyAdminRequestSession(request);
    return jsonSecure({
      ...status,
      authenticated: Boolean(session),
      sessionExpiresAt: session?.exp ? new Date(session.exp).toISOString() : null,
    });
  } catch (err) {
    console.error("[admin-auth] GET error:", err);
    return jsonSecure({ error: "تعذّر التحقق من حالة الأمان" }, 500);
  }
}

export async function POST(request: Request) {
  if (!isSameOriginMutation(request)) {
    return jsonSecure({ error: "طلب مرفوض (مصدر غير موثوق)" }, 403);
  }
  const ip = getClientIp(request);

  let body: { action?: string; password?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonSecure({ error: "JSON غير صالح" }, 400);
  }

  try {
    if (body.action === "bootstrap") {
      const rl = checkLoginRateLimit(ip);
      if (!rl.allowed) return jsonSecure({ error: "محاولات كثيرة — حاول بعد 15 دقيقة" }, 429);
      const pw = typeof body.password === "string" ? body.password : "";
      const res = await bootstrapAdminPassword(pw, ip);
      if (!res.ok) return jsonSecure({ error: res.error }, 400);
      const session = issueAdminSession();
      return jsonSecureWithCookie(
        { ok: true, expiresAt: session.expiresAt, source: "db" },
        buildSessionCookieHeader(session.token)
      );
    }

    if (body.action === "login") {
      const rl = checkLoginRateLimit(ip);
      if (!rl.allowed) {
        await logAudit({
          actorType: "admin",
          action: "admin.login",
          outcome: "denied",
          ip,
          detail: "Rate limit exceeded",
        });
        return jsonSecure({ error: "تم تجاوز عدد المحاولات — انتظر 15 دقيقة" }, 429);
      }
      const pw = typeof body.password === "string" ? body.password : "";
      const valid = await verifyAdminCredentials(pw);
      if (!valid) {
        await logAudit({
          actorType: "admin",
          action: "admin.login",
          outcome: "denied",
          ip,
          detail: "Invalid password",
        });
        return jsonSecure({ error: "كلمة السر غير صحيحة" }, 401);
      }
      await logAudit({
        actorType: "admin",
        action: "admin.login",
        outcome: "ok",
        ip,
      });
      const session = issueAdminSession();
      return jsonSecureWithCookie(
        { ok: true, expiresAt: session.expiresAt },
        buildSessionCookieHeader(session.token)
      );
    }

    if (body.action === "logout") {
      await logAudit({ actorType: "admin", action: "admin.logout", outcome: "ok", ip });
      return jsonSecureWithCookie({ ok: true }, buildClearSessionCookieHeader());
    }

    return jsonSecure({ error: "إجراء غير معروف" }, 400);
  } catch (err) {
    console.error("[admin-auth] POST error:", err);
    return jsonSecure({ error: "خطأ داخلي أثناء المصادقة" }, 500);
  }
}
