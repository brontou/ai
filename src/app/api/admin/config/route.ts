import { db } from "@/lib/db";
import { jsonSecure, logAudit, requireAdminSession } from "@/lib/saas-auth";
import {
  getSaasConfigSummary,
  rotateOwnerStudioSecretSlug,
  saveSaasOAuthConfig,
} from "@/lib/saas-config";
import { hashPassword, sanitizeErrorMessage } from "@/lib/saas-crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function inferOrigin(request: Request): string | undefined {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") || "https";
  return host ? `${proto}://${host}` : undefined;
}

/** GET — masked platform settings summary only (never returns raw secrets). */
export async function GET(request: Request) {
  const guard = requireAdminSession(request);
  if (!guard.ok) return guard.response;

  try {
    const summary = await getSaasConfigSummary(inferOrigin(request));
    return jsonSecure(summary);
  } catch (err) {
    console.error("[admin-config] GET error:", err);
    return jsonSecure({ error: sanitizeErrorMessage(err) }, 500);
  }
}

/** PUT — save Google OAuth credentials securely encrypted inside the server DB. */
export async function PUT(request: Request) {
  const guard = requireAdminSession(request);
  if (!guard.ok) return guard.response;

  let body: { clientId?: string; clientSecret?: string; redirectUri?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonSecure({ error: "JSON غير صالح" }, 400);
  }

  try {
    const saved = await saveSaasOAuthConfig(body);
    if (!saved.ok) return jsonSecure({ error: saved.error }, 400);

    await logAudit({
      actorType: "admin",
      action: "platform.oauth_config_save",
      outcome: "ok",
      ip: guard.ip,
      detail: body.clientSecret && !body.clientSecret.startsWith("••••") ? "updated secret + config" : "updated config",
    });

    const summary = await getSaasConfigSummary(inferOrigin(request));
    return jsonSecure({ ok: true, config: summary });
  } catch (err) {
    console.error("[admin-config] PUT error:", err);
    return jsonSecure({ error: sanitizeErrorMessage(err) }, 500);
  }
}

/** POST — change Admin password or rotate secret studio URL path. */
export async function POST(request: Request) {
  const guard = requireAdminSession(request);
  if (!guard.ok) return guard.response;

  let body: { action?: string; newPassword?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonSecure({ error: "JSON غير صالح" }, 400);
  }

  if (body.action === "change-password") {
    if ((process.env.ADMIN_PASSWORD ?? "").trim()) {
      return jsonSecure(
        { error: "كلمة السر مضبوطة حالياً عبر متغير البيئة ADMIN_PASSWORD." },
        400
      );
    }
    const pw = typeof body.newPassword === "string" ? body.newPassword : "";
    if (pw.length < 8) {
      return jsonSecure({ error: "كلمة السر الجديدة خاص تكون فيها 8 حروف على الأقل." }, 400);
    }
    const { hash, salt } = hashPassword(pw);
    await db.adminAuth.upsert({
      where: { id: "primary" },
      update: { passwordHash: hash, passwordSalt: salt },
      create: { id: "primary", passwordHash: hash, passwordSalt: salt },
    });
    await logAudit({
      actorType: "admin",
      action: "admin.password_change",
      outcome: "ok",
      ip: guard.ip,
    });
    return jsonSecure({ ok: true });
  }

  if (body.action === "rotate-secret-path") {
    const res = await rotateOwnerStudioSecretSlug();
    if (!res.ok) return jsonSecure({ error: res.error }, 400);
    await logAudit({
      actorType: "admin",
      action: "platform.secret_path_rotate",
      outcome: "ok",
      ip: guard.ip,
    });
    const summary = await getSaasConfigSummary(inferOrigin(request));
    return jsonSecure({ ok: true, config: summary });
  }

  return jsonSecure({ error: "إجراء غير معروف" }, 400);
}
