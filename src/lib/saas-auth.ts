import crypto from "crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  OWNER_COOKIE_NAME,
  SECURITY_HEADERS,
  type SignedSessionPayload,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  checkSlidingRateLimit,
  getClientIp,
  hashPassword,
  isSameOriginMutation,
  parseCookieValue,
  safeEqualStr,
  sha256Hex,
  signHmacToken,
  verifyHmacToken,
  verifyPassword,
} from "@/lib/saas-crypto";

const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours in memory
const LOGIN_MAX_ATTEMPTS = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export function jsonSecure(body: unknown, status = 200): NextResponse {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...SECURITY_HEADERS,
    },
  });
}

export async function logAudit(entry: {
  actorType: "admin" | "client" | "oauth" | "system";
  actorId?: string;
  tenantId?: string | null;
  action: string;
  target?: string;
  outcome?: "ok" | "denied" | "error";
  ip?: string;
  detail?: string;
}): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actorType: entry.actorType,
        actorId: (entry.actorId ?? "").slice(0, 64),
        tenantId: entry.tenantId ?? null,
        action: entry.action.slice(0, 64),
        target: (entry.target ?? "").slice(0, 120),
        outcome: entry.outcome ?? "ok",
        ip: (entry.ip ?? "").slice(0, 64),
        detail: (entry.detail ?? "").slice(0, 240),
      },
    });
  } catch {
    /* audit log write failure should never crash main flow */
  }
}

export async function getAdminAuthStatus(): Promise<{
  configured: boolean;
  source: "env" | "db" | "none";
  envEncryptionConfigured: boolean;
  envOAuthConfigured: boolean;
}> {
  const envPass = (process.env.ADMIN_PASSWORD ?? "").trim();
  const envEncryptionConfigured = (process.env.DATA_ENCRYPTION_KEY ?? "").trim().length >= 16;
  const envOAuthConfigured = Boolean(
    (process.env.GOOGLE_OAUTH_CLIENT_ID ?? "").trim() &&
    (process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? "").trim()
  );

  if (envPass) {
    return { configured: true, source: "env", envEncryptionConfigured, envOAuthConfigured };
  }
  const row = await db.adminAuth.findUnique({ where: { id: "primary" }, select: { id: true } });
  return {
    configured: Boolean(row),
    source: row ? "db" : "none",
    envEncryptionConfigured,
    envOAuthConfigured,
  };
}

/**
 * One-time initial admin password claim — ONLY available when ADMIN_PASSWORD
 * is unset in env AND no DB credential exists yet. Atomically locks once set.
 */
export async function bootstrapAdminPassword(password: string, ip: string): Promise<{ ok: boolean; error?: string }> {
  const envPass = (process.env.ADMIN_PASSWORD ?? "").trim();
  if (envPass) {
    return { ok: false, error: "كلمة سر الأدمن مضبوطة مسبقاً في إعدادات البيئة (.env)" };
  }
  if (!password || password.length < 8) {
    return { ok: false, error: "خاص كلمة السر تكون فيها 8 حروف على الأقل" };
  }
  const existing = await db.adminAuth.findUnique({ where: { id: "primary" }, select: { id: true } });
  if (existing) {
    return { ok: false, error: "تم إعداد حساب الأدمن مسبقاً" };
  }
  const { hash, salt } = hashPassword(password);
  try {
    await db.adminAuth.create({
      data: { id: "primary", passwordHash: hash, passwordSalt: salt },
    });
  } catch {
    return { ok: false, error: "تم إعداد حساب الأدمن مسبقاً" };
  }
  await logAudit({
    actorType: "admin",
    action: "admin.bootstrap",
    outcome: "ok",
    ip,
    detail: "First-run admin password configured",
  });
  return { ok: true };
}

export async function verifyAdminCredentials(password: string): Promise<boolean> {
  const clean = password ?? "";
  if (!clean) return false;
  const envPass = (process.env.ADMIN_PASSWORD ?? "").trim();
  if (envPass) {
    return safeEqualStr(sha256Hex(clean), sha256Hex(envPass));
  }
  const row = await db.adminAuth.findUnique({ where: { id: "primary" } });
  if (!row) return false;
  return verifyPassword(clean, row.passwordHash, row.passwordSalt);
}

export function issueAdminSession(): { token: string; expiresAt: string } {
  const now = Date.now();
  const exp = now + ADMIN_SESSION_TTL_MS;
  const payload: SignedSessionPayload = {
    role: "admin",
    iat: now,
    exp,
    jti: crypto.randomBytes(12).toString("hex"),
  };
  return {
    token: signHmacToken(payload),
    expiresAt: new Date(exp).toISOString(),
  };
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; resetAtMs: number } {
  return checkSlidingRateLimit(`admin_login:${ip}`, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS);
}

export function extractAdminBearer(req: Request): string | null {
  const auth = req.headers.get("authorization")?.trim() ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const fromCookie = parseCookieValue(req.headers.get("cookie"), OWNER_COOKIE_NAME);
  return fromCookie || null;
}

export function verifyAdminRequestSession(req: Request): SignedSessionPayload | null {
  const token = extractAdminBearer(req);
  const session = verifyHmacToken<SignedSessionPayload>(token);
  if (!session || session.role !== "admin") return null;
  return session;
}

export function jsonSecureWithCookie(body: unknown, setCookie: string, status = 200): NextResponse {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Set-Cookie": setCookie,
      ...SECURITY_HEADERS,
    },
  });
}

export { buildSessionCookieHeader, buildClearSessionCookieHeader };

export function requireAdminSession(req: Request): { ok: true; session: SignedSessionPayload; ip: string } | { ok: false; response: NextResponse } {
  const ip = getClientIp(req);
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && !isSameOriginMutation(req)) {
    return { ok: false, response: jsonSecure({ error: "طلب مرفوض (مصدر غير موثوق)" }, 403) };
  }
  const session = verifyAdminRequestSession(req);
  if (!session) {
    return { ok: false, response: jsonSecure({ error: "غير مصرح — سجل دخول الأدمن أولاً" }, 401) };
  }
  return { ok: true, session, ip };
}
