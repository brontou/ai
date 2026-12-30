import crypto from "crypto";
import { db } from "@/lib/db";
import { getSelfBaseUrl } from "@/lib/runtime";
import {
  decryptSecret,
  encryptSecret,
  generateSecretSlug,
  isValidSecretSlug,
  maskSecret,
  normalizeRedirectUri,
} from "@/lib/saas-crypto";

/* ── Server-Side SaaS Platform Config (No Manual .env Editing Required) ──
 * Priority order:
 *   1) Environment variables (GOOGLE_OAUTH_*, DATA_ENCRYPTION_KEY, STUDIO_SECRET_PATH) when set
 *   2) Encrypted values saved via the authenticated Admin Settings tab
 *
 * Plaintext secrets are NEVER returned to the browser, NEVER written to a
 * local .env file, and stay strictly behind requireAdminSession().
 */

const KEY_ENC_MASTER = "saas_enc_key_v1";
const KEY_OAUTH_STATE_SECRET = "saas_oauth_state_secret_v1";
const KEY_OAUTH_CLIENT_ID = "saas_oauth_client_id";
const KEY_OAUTH_CLIENT_SECRET_ENC = "saas_oauth_client_secret_enc";
const KEY_OAUTH_REDIRECT_URI = "saas_oauth_redirect_uri";
const KEY_STUDIO_SECRET_SLUG = "saas_studio_secret_slug";

async function readSettingMap(keys: string[]): Promise<Record<string, string>> {
  const rows = await db.setting.findMany({ where: { key: { in: keys } } });
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

async function upsertSetting(key: string, value: string): Promise<void> {
  await db.setting.upsert({
    where: { key },
    update: { value },
    create: { key, value },
  });
}

/**
 * Returns the persistent AES-256 encryption key:
 * prefers DATA_ENCRYPTION_KEY from env; otherwise loads/initializes a
 * server-side key in SQLite so saved client tokens survive restarts
 * without requiring manual .env editing.
 */
export async function getPersistentEncryptionKey(): Promise<{ key: string; source: "env" | "db" }> {
  const envKey = (process.env.DATA_ENCRYPTION_KEY ?? "").trim();
  if (envKey.length >= 16) return { key: envKey, source: "env" };

  const existing = await db.setting.findUnique({ where: { key: KEY_ENC_MASTER } });
  if (existing?.value && existing.value.length >= 32) {
    return { key: existing.value, source: "db" };
  }
  const generated = crypto.randomBytes(32).toString("hex");
  await upsertSetting(KEY_ENC_MASTER, generated);
  return { key: generated, source: "db" };
}

/**
 * Persistent HMAC signing secret for OAuth `state` tokens so in-flight
 * Google OAuth redirects survive Cloud Run restarts or instance scaling.
 */
export async function getPersistentOAuthStateSecret(): Promise<string> {
  const envSecret = (process.env.SESSION_SECRET ?? "").trim();
  if (envSecret.length >= 16) return envSecret;

  const existing = await db.setting.findUnique({ where: { key: KEY_OAUTH_STATE_SECRET } });
  if (existing?.value && existing.value.length >= 32) {
    return existing.value;
  }
  const generated = crypto.randomBytes(32).toString("hex");
  await upsertSetting(KEY_OAUTH_STATE_SECRET, generated);
  return generated;
}

export async function encryptForSaas(plaintext: string): Promise<string> {
  const { key } = await getPersistentEncryptionKey();
  return encryptSecret(plaintext, key);
}

export async function decryptForSaas(ciphertext: string): Promise<string> {
  const { key } = await getPersistentEncryptionKey();
  return decryptSecret(ciphertext, key);
}

export async function getSaasOAuthConfig(fallbackOrigin?: string): Promise<{
  configured: boolean;
  source: "env" | "db" | "none";
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}> {
  const envId = (process.env.GOOGLE_OAUTH_CLIENT_ID ?? "").trim();
  const envSec = (process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? "").trim();
  const envRedir = (process.env.GOOGLE_OAUTH_REDIRECT_URI ?? "").trim();

  const base = (fallbackOrigin || getSelfBaseUrl()).replace(/\/$/, "");
  const defaultRedirect = `${base}/api/oauth/callback`;

  if (envId && envSec) {
    return {
      configured: true,
      source: "env",
      clientId: envId,
      clientSecret: envSec,
      redirectUri: envRedir || defaultRedirect,
    };
  }

  const map = await readSettingMap([
    KEY_OAUTH_CLIENT_ID,
    KEY_OAUTH_CLIENT_SECRET_ENC,
    KEY_OAUTH_REDIRECT_URI,
  ]);
  const clientId = (map[KEY_OAUTH_CLIENT_ID] ?? "").trim();
  let clientSecret = "";
  if (map[KEY_OAUTH_CLIENT_SECRET_ENC]) {
    try {
      clientSecret = await decryptForSaas(map[KEY_OAUTH_CLIENT_SECRET_ENC]);
    } catch {
      clientSecret = "";
    }
  }
  const redirectUri = normalizeRedirectUri(
    (map[KEY_OAUTH_REDIRECT_URI] ?? "").trim() || envRedir || defaultRedirect
  );

  return {
    configured: Boolean(clientId && clientSecret),
    source: clientId && clientSecret ? "db" : "none",
    clientId,
    clientSecret,
    redirectUri,
  };
}

/** Persistent secret URL slug for the owner's private studio (never exposed on public routes). */
export async function getOwnerStudioSecretSlug(): Promise<{ slug: string; source: "env" | "db" }> {
  const envRaw = (process.env.STUDIO_SECRET_PATH ?? "").trim().replace(/^\/+|\/+$/g, "");
  const cleanedEnv = envRaw.startsWith("v/") ? envRaw.slice(2) : envRaw;
  if (cleanedEnv && isValidSecretSlug(cleanedEnv)) {
    return { slug: cleanedEnv, source: "env" };
  }

  const existing = await db.setting.findUnique({ where: { key: KEY_STUDIO_SECRET_SLUG } });
  if (existing?.value && isValidSecretSlug(existing.value)) {
    return { slug: existing.value, source: "db" };
  }

  const generated = generateSecretSlug();
  await upsertSetting(KEY_STUDIO_SECRET_SLUG, generated);
  return { slug: generated, source: "db" };
}

export async function rotateOwnerStudioSecretSlug(): Promise<
  { ok: true; slug: string } | { ok: false; error: string }
> {
  const envRaw = (process.env.STUDIO_SECRET_PATH ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (envRaw) {
    return {
      ok: false,
      error: "المسار السري مضبوط حالياً عبر متغير البيئة STUDIO_SECRET_PATH.",
    };
  }
  const slug = generateSecretSlug();
  await upsertSetting(KEY_STUDIO_SECRET_SLUG, slug);
  return { ok: true, slug };
}

/** Safe DTO for the Admin Settings UI — NEVER includes raw secrets. */
export async function getSaasConfigSummary(fallbackOrigin?: string) {
  const [enc, oauth, studio] = await Promise.all([
    getPersistentEncryptionKey(),
    getSaasOAuthConfig(fallbackOrigin),
    getOwnerStudioSecretSlug(),
  ]);
  const envAdmin = Boolean((process.env.ADMIN_PASSWORD ?? "").trim());
  const dbAdmin = !envAdmin
    ? Boolean(await db.adminAuth.findUnique({ where: { id: "primary" }, select: { id: true } }))
    : false;

  const base = (fallbackOrigin || getSelfBaseUrl()).replace(/\/$/, "");
  return {
    encryptionSource: enc.source,
    encryptionReady: true,
    adminSource: envAdmin ? "env" : dbAdmin ? "db" : "none",
    oauthConfigured: oauth.configured,
    oauthSource: oauth.source,
    // Public OAuth Client ID (not secret) — masked if empty
    oauthClientId: oauth.clientId,
    oauthClientSecretMasked: oauth.clientSecret ? maskSecret(oauth.clientSecret) : "",
    oauthRedirectUri: oauth.redirectUri,
    suggestedRedirectUri: `${base}/api/oauth/callback`,
    studioSecretSlug: studio.slug,
    studioPathSource: studio.source,
    studioPathUrl: `${base}/v/${studio.slug}`,
  };
}

export async function saveSaasOAuthConfig(input: {
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const envId = (process.env.GOOGLE_OAUTH_CLIENT_ID ?? "").trim();
  const envSec = (process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? "").trim();
  if (envId && envSec) {
    return {
      ok: false,
      error: "إعدادات Google OAuth مضبوطة حالياً عبر متغيرات البيئة (.env / Secrets) ولها الأولوية.",
    };
  }

  if (typeof input.clientId === "string") {
    const cleanId = input.clientId.trim().slice(0, 200);
    await upsertSetting(KEY_OAUTH_CLIENT_ID, cleanId);
  }
  if (typeof input.clientSecret === "string") {
    const cleanSec = input.clientSecret.trim();
    // Ignore empty or masked placeholder inputs so existing secret is preserved
    if (cleanSec && !cleanSec.startsWith("••••")) {
      if (cleanSec.length < 8 || cleanSec.length > 300) {
        return { ok: false, error: "Client Secret غير صالح." };
      }
      const enc = await encryptForSaas(cleanSec);
      await upsertSetting(KEY_OAUTH_CLIENT_SECRET_ENC, enc);
    }
  }
  if (typeof input.redirectUri === "string") {
    const cleanUri = normalizeRedirectUri(input.redirectUri);
    if (cleanUri && !/^https?:\/\//i.test(cleanUri)) {
      return { ok: false, error: "رابط الرجوع (Redirect URI) خاص يبدأ بـ https:// أو http://" };
    }
    await upsertSetting(KEY_OAUTH_REDIRECT_URI, cleanUri);
  }
  return { ok: true };
}
