import crypto from "crypto";

/* ── Pure Security & Cryptography Core (Zero DB / Network Side Effects) ──
 * AES-256-GCM encryption at rest, scrypt password hashing, HMAC-SHA256
 * signed sessions & OAuth state tokens, SHA-256 key hashing, sliding-window
 * rate limiter, origin check, and error sanitization.
 */

const g = globalThis as typeof globalThis & {
  __saasEphemeralSessionSecret?: string;
  __saasEphemeralEncKey?: string;
  __saasEncWarned?: boolean;
  __saasRateBuckets?: Map<string, number[]>;
  __internalLoopbackToken?: string;
};

export const OWNER_COOKIE_NAME = "sv_sess";
export const INTERNAL_HEADER_NAME = "x-internal-loopback";

export const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export function getSessionSecret(): string {
  const env = (process.env.SESSION_SECRET ?? "").trim();
  if (env.length >= 16) return env;
  if (!g.__saasEphemeralSessionSecret) {
    g.__saasEphemeralSessionSecret = crypto.randomBytes(32).toString("hex");
  }
  return g.__saasEphemeralSessionSecret;
}

export function getEncryptionKeyRaw(): string {
  const env = (process.env.DATA_ENCRYPTION_KEY ?? "").trim();
  if (env.length >= 16) return env;
  if (!g.__saasEphemeralEncKey) {
    g.__saasEphemeralEncKey = crypto.randomBytes(32).toString("hex");
    if (!g.__saasEncWarned) {
      g.__saasEncWarned = true;
      console.warn("[saas-crypto] DATA_ENCRYPTION_KEY not set — using ephemeral in-memory key for this process. Set DATA_ENCRYPTION_KEY in .env for persistent encrypted OAuth tokens.");
    }
  }
  return g.__saasEphemeralEncKey;
}

function deriveAesKey(secret: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(secret)) {
    return Buffer.from(secret, "hex");
  }
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

export function encryptSecret(plaintext: string, keyOverride?: string): string {
  const raw = (plaintext ?? "").trim();
  if (!raw) return "";
  const key = deriveAesKey(keyOverride ?? getEncryptionKeyRaw());
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(raw, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${ct.toString("base64url")}`;
}

export function decryptSecret(payload: string, keyOverride?: string): string {
  const raw = (payload ?? "").trim();
  if (!raw) return "";
  const parts = raw.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted token format");
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const key = deriveAesKey(keyOverride ?? getEncryptionKeyRaw());
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const ct = Buffer.from(ctB64, "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString("utf8");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function safeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashPassword(password: string, saltOverride?: string): { hash: string; salt: string } {
  const salt = saltOverride ?? crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return { hash: derived, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  if (!password || !expectedHash || !salt) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64).toString("hex");
    return safeEqualStr(derived, expectedHash);
  } catch {
    return false;
  }
}

export function generateClientMcpKey(): string {
  return `gta_cli_${crypto.randomBytes(24).toString("hex")}`;
}

export function generateInviteToken(): string {
  return `inv_${crypto.randomBytes(24).toString("hex")}`;
}

export function generatePortalToken(): string {
  return `ptl_${crypto.randomBytes(24).toString("hex")}`;
}

export function isPortalTokenPrefix(token: string | null | undefined): boolean {
  return (token ?? "").trim().startsWith("ptl_");
}

export interface SignedSessionPayload {
  role: "admin";
  exp: number; // unix ms
  iat: number; // unix ms
  jti: string;
}

export function signHmacToken<T extends { exp: number }>(payload: T, secretOverride?: string): string {
  const secret = secretOverride ?? getSessionSecret();
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body, "utf8").digest("base64url");
  return `${body}.${sig}`;
}

export function verifyHmacToken<T extends { exp: number }>(
  token: string | null | undefined,
  secretOverride?: string,
  nowMs = Date.now()
): T | null {
  const raw = (token ?? "").trim();
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const secret = secretOverride ?? getSessionSecret();
  const expectedSig = crypto.createHmac("sha256", secret).update(body, "utf8").digest("base64url");
  if (!safeEqualStr(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
    if (!parsed || typeof parsed.exp !== "number" || parsed.exp <= nowMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface OAuthStatePayload {
  inviteId: string;
  tenantId: string;
  nonce: string;
  exp: number;
}

export function signOAuthState(payload: Omit<OAuthStatePayload, "exp">, ttlMs = 15 * 60 * 1000, secret?: string): string {
  return signHmacToken<OAuthStatePayload>({ ...payload, exp: Date.now() + ttlMs }, secret);
}

export function verifyOAuthState(token: string | null | undefined, secret?: string, nowMs = Date.now()): OAuthStatePayload | null {
  const p = verifyHmacToken<OAuthStatePayload>(token, secret, nowMs);
  if (!p || !p.inviteId || !p.tenantId || !p.nonce) return null;
  return p;
}

export function isClientKeyPrefix(token: string | null | undefined): boolean {
  return (token ?? "").trim().startsWith("gta_cli_");
}

export function maskSecret(value: string): string {
  return value ? `••••${value.slice(-4)}` : "";
}

export function getClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  return realIp ? realIp.slice(0, 64) : "local";
}

export function checkSlidingRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
  nowMs = Date.now()
): { allowed: boolean; remaining: number; resetAtMs: number } {
  if (!g.__saasRateBuckets) g.__saasRateBuckets = new Map<string, number[]>();
  const map = g.__saasRateBuckets;

  // Periodic light pruning so memory never grows unbounded
  if (map.size > 5000) {
    for (const [k, stamps] of map.entries()) {
      const fresh = stamps.filter((t) => nowMs - t < windowMs);
      if (fresh.length === 0) map.delete(k);
      else map.set(k, fresh);
    }
  }

  const limit = Math.max(1, maxRequests);
  const cutoff = nowMs - windowMs;
  const stamps = (map.get(bucketKey) ?? []).filter((t) => t > cutoff);

  if (stamps.length >= limit) {
    map.set(bucketKey, stamps);
    return {
      allowed: false,
      remaining: 0,
      resetAtMs: (stamps[0] ?? nowMs) + windowMs,
    };
  }

  stamps.push(nowMs);
  map.set(bucketKey, stamps);
  return {
    allowed: true,
    remaining: Math.max(0, limit - stamps.length),
    resetAtMs: (stamps[0] ?? nowMs) + windowMs,
  };
}

export function isSameOriginMutation(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser / server-to-server call
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").trim().toLowerCase();
  if (!host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

export function sanitizeErrorMessage(err: unknown, fallback = "حدث خطأ غير متوقع في الخادم"): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (!raw) return fallback;
  // Strip any potential secrets, stack traces, or filesystem internals
  if (/stack|sqlite|prisma|client_secret|refresh_token|access_token|bearer\s+|gta_cli_|gta_mcp_|inv_|\/app\/|\/home\//i.test(raw)) {
    return fallback;
  }
  return raw.slice(0, 180);
}

/* ── Per-Process Internal Loopback Token (Never spoofable via Host/IP) ── */
export function getInternalLoopbackToken(): string {
  if (!g.__internalLoopbackToken) {
    g.__internalLoopbackToken = crypto.randomBytes(32).toString("hex");
  }
  return g.__internalLoopbackToken;
}

export function getInternalLoopbackHeaders(): Record<string, string> {
  return { [INTERNAL_HEADER_NAME]: getInternalLoopbackToken() };
}

export function isValidInternalLoopback(req: Request): boolean {
  const got = (req.headers.get(INTERNAL_HEADER_NAME) ?? "").trim();
  if (!got) return false;
  return safeEqualStr(got, getInternalLoopbackToken());
}

/* ── HttpOnly Owner Session Cookie Helpers ── */
export function parseCookieValue(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const raw of parts) {
    const idx = raw.indexOf("=");
    if (idx === -1) continue;
    const key = raw.slice(0, idx).trim();
    if (key === name) {
      const val = raw.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

export function buildSessionCookieHeader(token: string, maxAgeSec = 8 * 60 * 60): string {
  return `${OWNER_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`;
}

export function buildClearSessionCookieHeader(): string {
  return `${OWNER_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
}

/* ── Secret Studio Path Helpers ── */
export function isValidSecretSlug(input: string): boolean {
  return /^[a-zA-Z0-9_-]{16,64}$/.test((input ?? "").trim());
}

export function generateSecretSlug(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export type RouteAccessKind =
  | "static"
  | "root"
  | "public-info"
  | "client-connect"
  | "client-oauth-api"
  | "client-upload"
  | "client-upload-api"
  | "client-portal"
  | "client-portal-api"
  | "mcp-api"
  | "admin-auth-api"
  | "secret-studio"
  | "protected-api"
  | "protected-page";

/** Pure allowlist route classifier for centralized access control. */
export function classifyRouteAccess(pathname: string): RouteAccessKind {
  const p = (pathname || "/").split("?")[0];

  if (
    p.startsWith("/_next/") ||
    p === "/favicon.ico" ||
    p === "/robots.txt"
  ) {
    return "static";
  }

  if (p === "/") return "root";

  if (p === "/privacy" || p === "/terms") return "public-info";

  if (
    p === "/connect/result" ||
    /^\/connect\/[^/]+$/.test(p) ||
    /^\/connect\/c\/[^/]+\/[^/]+$/.test(p)
  ) {
    return "client-connect";
  }

  if (p === "/api/oauth/callback" || /^\/api\/oauth\/invite\/[^/]+$/.test(p)) {
    return "client-oauth-api";
  }

  if (/^\/upload\/[^/]+$/.test(p)) {
    return "client-upload";
  }

  if (/^\/api\/client-upload\/[^/]+$/.test(p)) {
    return "client-upload-api";
  }

  if (/^\/portal\/[^/]+\/[^/]+$/.test(p)) {
    return "client-portal";
  }

  if (/^\/api\/portal\/[^/]+\/[^/]+(?:\/upload)?$/.test(p)) {
    return "client-portal-api";
  }

  if (p === "/api/mcp" || /^\/api\/mcp\/c\/[^/]+$/.test(p)) return "mcp-api";

  if (p === "/api/admin/auth") return "admin-auth-api";

  if (/^\/v\/[^/]+(?:\/.*)?$/.test(p)) return "secret-studio";

  if (p.startsWith("/api/")) return "protected-api";

  return "protected-page";
}

/* ── Safe Public Origin & Google OAuth Error Helpers (Pure) ── */
export function resolveSafePublicOrigin(
  request: Request,
  fallbackOrigin?: string
): string {
  const safeFromHeader = (): string | null => {
    const rawHost = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
    const host = rawHost.split(",")[0]?.trim().toLowerCase() ?? "";
    if (!host || host.length > 255) return null;
    // Reject whitespace, credentials, path separators, or bind-all addresses
    if (/[\s@/\\?#'"]/.test(host)) return null;
    if (/^(0\.0\.0\.0|\[::\])(:\d+)?$/.test(host)) return null;
    if (!/^[a-z0-9.\-:\[\]]+$/.test(host)) return null;

    const rawProto = request.headers.get("x-forwarded-proto") || "";
    const protoCandidate = rawProto.split(",")[0]?.trim().toLowerCase();
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
    const proto =
      protoCandidate === "http" || protoCandidate === "https"
        ? protoCandidate
        : isLocal
          ? "http"
          : "https";
    return `${proto}://${host}`;
  };

  const fromHeaders = safeFromHeader();
  if (fromHeaders) return fromHeaders;

  if (fallbackOrigin) {
    try {
      const u = new URL(fallbackOrigin);
      if (u.protocol === "https:" || u.protocol === "http:") {
        return u.origin;
      }
    } catch {
      /* ignore invalid fallback */
    }
  }

  try {
    const u = new URL(request.url);
    if (
      (u.protocol === "https:" || u.protocol === "http:") &&
      !/^(0\.0\.0\.0|\[::\])$/.test(u.hostname)
    ) {
      return u.origin;
    }
  } catch {
    /* ignore */
  }
  return "";
}

export function normalizeRedirectUri(input: string): string {
  const raw = (input ?? "").trim();
  if (!raw) return "";
  return raw.replace(/\/+$/, "").slice(0, 300);
}

export function mapGoogleOAuthError(opts: {
  oauthError?: string | null;
  grantedScope?: string | null;
  missingRefreshToken?: boolean;
  networkError?: boolean;
}): { code: string; message: string } {
  if (opts.networkError) {
    return {
      code: "network_timeout",
      message: "تعذّر الاتصال بخوادم Google حالياً بسبب ضعف الشبكة أو تأخر الاستجابة. حاول مرة أخرى بعد لحظات.",
    };
  }
  const err = (opts.oauthError ?? "").trim().toLowerCase();
  if (err === "access_denied") {
    return {
      code: "access_denied",
      message: "تم إلغاء عملية الربط من طرف المستخدم.",
    };
  }
  if (err === "redirect_uri_mismatch") {
    return {
      code: "redirect_uri_mismatch",
      message: "رابط الرجوع (Redirect URI) غير مطابق لما هو مسجل في إعدادات Google Cloud.",
    };
  }
  if (err === "invalid_grant") {
    return {
      code: "invalid_grant",
      message: "انتهت صلاحية رمز التحقق أو استُعمل من قبل. افتح رابط الدعوة من جديد وحاول مرة أخرى.",
    };
  }
  if (err === "invalid_client" || err === "unauthorized_client") {
    return {
      code: "invalid_client",
      message: "بيانات تطبيق Google OAuth (Client ID أو Secret) غير صحيحة أو تغيرت.",
    };
  }
  if (opts.grantedScope !== undefined && opts.grantedScope !== null) {
    const scopes = opts.grantedScope.split(/\s+/).filter(Boolean);
    if (scopes.length > 0 && !scopes.includes("https://www.googleapis.com/auth/youtube.upload")) {
      return {
        code: "missing_upload_scope",
        message: "لم يتم تفعيل صلاحية «إدارة فيديوهات YouTube». أعد المحاولة واترك علامة ✓ مفعّلة بجانبها.",
      };
    }
  }
  if (opts.missingRefreshToken) {
    return {
      code: "missing_refresh_token",
      message: "لم ترسل Google صلاحية دائمة (Refresh Token). أزل التطبيق من أذونات حسابك في Google ثم أعد المحاولة.",
    };
  }
  return {
    code: "unknown_oauth_error",
    message: "تعذّر إكمال الربط مع Google. حاول مرة أخرى.",
  };
}

/**
 * Deterministic, URL-safe per-client identifier combining a sanitized ASCII name slug
 * with the last 4 characters of tenantId (e.g. "ahmed-8a3f", or "c-9b2e" for Arabic-only names).
 */
export function buildTenantClientCode(name: string, tenantId: string): string {
  const ascii = (name ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 18)
    .replace(/-+$/, "");
  const cleanId = (tenantId ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const suffix = (cleanId.slice(-4) || "0000").padStart(4, "0");
  return `${ascii || "c"}-${suffix}`;
}

