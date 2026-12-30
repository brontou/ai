import crypto from "crypto";
import { signHmacToken, verifyHmacToken } from "./saas-crypto";

/* ── Pure Client Media Validation & Upload Token Helpers ───────────────
 * Zero DB / network / filesystem side effects — safe for unit tests.
 */

export const MAX_CLIENT_UPLOAD_MB = 250;
export const MAX_CLIENT_UPLOAD_BYTES = MAX_CLIENT_UPLOAD_MB * 1024 * 1024;
export const MIN_SHORT_DURATION_SEC = 15;
export const MAX_SHORT_DURATION_SEC = 180;
export const UPLOAD_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

const ALLOWED_VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v"]);

/** Check if an IPv4 or IPv6 literal belongs to loopback, private, link-local, or reserved space. */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = (ipRaw ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!ip) return true;

  // IPv6 checks
  if (ip.includes(":")) {
    if (ip === "::" || ip === "::1" || ip === "0:0:0:0:0:0:0:1") return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
    const v4Mapped = ip.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (v4Mapped) return isPrivateOrReservedIp(v4Mapped[1]);
    // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/i.test(ip)) return true;
    return false;
  }

  // IPv4 checks
  const parts = ip.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = nums;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local / Cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // Private 172.16.0.0/12
  if (a === 192 && b === 168) return true; // Private 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

/** Validate that a user-supplied URL is a safe public http(s) media URL (SSRF-guarded). */
export function validatePublicMediaUrl(
  raw: unknown
): { ok: true; url: string; hostname: string } | { ok: false; error: string } {
  const str = typeof raw === "string" ? raw.trim() : "";
  if (!str) return { ok: false, error: "URL is required." };
  if (str.length > 2048) return { ok: false, error: "URL is too long." };
  if (/[\s\r\n\0]/.test(str)) return { ok: false, error: "URL contains invalid whitespace or control characters." };

  let parsed: URL;
  try {
    parsed = new URL(str);
  } catch {
    return { ok: false, error: "Invalid URL format." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Only http:// and https:// URLs are allowed." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "URLs with embedded credentials are not allowed." };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return { ok: false, error: "Missing hostname in URL." };

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal" ||
    host === "metadata"
  ) {
    return { ok: false, error: "Private or local hostnames are not allowed." };
  }

  // Block raw decimal/hex/octal integer IP tricks (e.g. http://2130706433 or http://0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return { ok: false, error: "Numeric IP notation is not allowed." };
  }

  if (isPrivateOrReservedIp(host)) {
    return { ok: false, error: "Private or reserved IP addresses are not allowed." };
  }

  // Require at least one dot for domain names (unless it's a public IPv6 literal)
  if (!host.includes(".") && !host.includes(":")) {
    return { ok: false, error: "Hostname must be a valid public domain." };
  }

  return { ok: true, url: parsed.toString(), hostname: host };
}

/** Clamp requested Short duration to YouTube Shorts safe range (15–180s). */
export function clampShortDuration(raw: unknown, fallback = 60): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(MAX_SHORT_DURATION_SEC, Math.max(MIN_SHORT_DURATION_SEC, Math.round(n)));
}

/** Clamp optional trim start time (0–43200s = 12 hours). */
export function clampStartSec(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(43_200, Math.round(n * 10) / 10);
}

/** Check whether a URL points directly to a common downloadable video file extension. */
export function isDirectVideoFileUrl(urlStr: string): boolean {
  try {
    const pathname = new URL(urlStr).pathname.toLowerCase();
    return /\.(mp4|mov|webm|m4v)$/.test(pathname);
  } catch {
    return false;
  }
}

/** Validate uploaded video metadata from mobile browsers. */
export function isAllowedVideoUploadMeta(
  filename: string,
  mimeType: string,
  sizeBytes: number,
  maxMb = MAX_CLIENT_UPLOAD_MB
): { ok: true; ext: string } | { ok: false; error: string } {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: "ملف الفيديو فارغ." };
  }
  const maxBytes = maxMb * 1024 * 1024;
  if (sizeBytes > maxBytes) {
    return { ok: false, error: `حجم الفيديو أكبر من الحد المسموح (${maxMb}MB).` };
  }

  const lowerName = (filename || "").trim().toLowerCase();
  const dotIdx = lowerName.lastIndexOf(".");
  const rawExt = dotIdx >= 0 ? lowerName.slice(dotIdx) : "";
  const mime = (mimeType || "").trim().toLowerCase();

  let ext = rawExt;
  if (!ALLOWED_VIDEO_EXTS.has(ext)) {
    if (mime === "video/mp4") ext = ".mp4";
    else if (mime === "video/quicktime") ext = ".mov";
    else if (mime === "video/webm") ext = ".webm";
    else if (mime === "video/x-matroska") ext = ".mkv";
    else {
      return {
        ok: false,
        error: "صيغة الملف غير مدعومة. استعمل MP4 أو MOV أو WEBM أو MKV.",
      };
    }
  }

  if (mime && !mime.startsWith("video/") && mime !== "application/octet-stream") {
    return { ok: false, error: "الملف المرفوع ليس فيديو صالحاً." };
  }

  return { ok: true, ext };
}

/** Normalize optional hashtags list from MCP array or comma/space-separated text. */
export function normalizeHashtags(input: unknown): string[] {
  let list: string[] = [];
  if (Array.isArray(input)) {
    list = input.map((t) => String(t));
  } else if (typeof input === "string" && input.trim()) {
    list = input.split(/[,\s]+/);
  }
  return list
    .map((t) => t.trim().replace(/^#+/, ""))
    .filter((t) => t.length > 0 && t.length <= 40)
    .slice(0, 15)
    .map((t) => `#${t}`);
}

export interface ClientUploadTokenPayload {
  kind: "client_upload";
  tenantId: string;
  keyId: string;
  jti: string;
  defaultDurationSec: number;
  maxSizeMb: number;
  suggestedTitle: string;
  exp: number;
}

export function signClientUploadToken(
  payload: Omit<ClientUploadTokenPayload, "kind" | "jti" | "exp">,
  secret: string,
  ttlMs = UPLOAD_TOKEN_TTL_MS
): { token: string; jti: string; expiresAt: Date } {
  const jti = crypto.randomBytes(12).toString("hex");
  const expiresAt = new Date(Date.now() + ttlMs);
  const token = signHmacToken<ClientUploadTokenPayload>(
    {
      kind: "client_upload",
      tenantId: payload.tenantId,
      keyId: payload.keyId,
      jti,
      defaultDurationSec: clampShortDuration(payload.defaultDurationSec, 60),
      maxSizeMb: Math.min(Math.max(Math.round(payload.maxSizeMb || MAX_CLIENT_UPLOAD_MB), 10), MAX_CLIENT_UPLOAD_MB),
      suggestedTitle: (payload.suggestedTitle || "").trim().slice(0, 100),
      exp: expiresAt.getTime(),
    },
    secret
  );
  return { token, jti, expiresAt };
}

export function verifyClientUploadToken(
  token: string | null | undefined,
  secret: string,
  nowMs = Date.now()
): ClientUploadTokenPayload | null {
  const parsed = verifyHmacToken<ClientUploadTokenPayload>(token, secret, nowMs);
  if (
    !parsed ||
    parsed.kind !== "client_upload" ||
    !parsed.tenantId ||
    !parsed.jti ||
    !parsed.exp
  ) {
    return null;
  }
  return parsed;
}
