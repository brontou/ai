import assert from "node:assert/strict";
import test from "node:test";
import {
  OWNER_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  buildTenantClientCode,
  checkSlidingRateLimit,
  classifyRouteAccess,
  decryptSecret,
  encryptSecret,
  generateClientMcpKey,
  generateInviteToken,
  generatePortalToken,
  generateSecretSlug,
  getInternalLoopbackHeaders,
  hashPassword,
  isClientKeyPrefix,
  isPortalTokenPrefix,
  isValidInternalLoopback,
  isValidSecretSlug,
  mapGoogleOAuthError,
  normalizeRedirectUri,
  parseCookieValue,
  resolveSafePublicOrigin,
  sanitizeErrorMessage,
  sha256Hex,
  signHmacToken,
  signOAuthState,
  verifyHmacToken,
  verifyOAuthState,
  verifyPassword,
} from "../saas-crypto";
import {
  CLIENT_MCP_TOOLS,
  computeEffectiveScope,
  dispatchClientMcpMessage,
  evaluateClientAccess,
  getClientToolsForScope,
  isClientToolAllowed,
} from "../saas-mcp-core";

test("AES-256-GCM encrypt/decrypt roundtrip and tamper detection", () => {
  const key = "a".repeat(64);
  const secret = "1//0g_fake_refresh_token_for_unit_test_only";
  const enc1 = encryptSecret(secret, key);
  const enc2 = encryptSecret(secret, key);

  assert.ok(enc1.startsWith("v1:"));
  assert.notEqual(enc1, enc2, "random IV must produce distinct ciphertexts");
  assert.equal(decryptSecret(enc1, key), secret);
  assert.equal(decryptSecret(enc2, key), secret);

  // Wrong key must throw
  assert.throws(() => decryptSecret(enc1, "b".repeat(64)));
  // Tampered payload must throw
  assert.throws(() => decryptSecret(enc1.slice(0, -2) + "xx", key));
});

test("scrypt password hashing verifies correct password and rejects wrong one", () => {
  const { hash, salt } = hashPassword("StrongPass!2026");
  assert.equal(verifyPassword("StrongPass!2026", hash, salt), true);
  assert.equal(verifyPassword("WrongPass", hash, salt), false);
  assert.equal(verifyPassword("", hash, salt), false);
});

test("HMAC session and OAuth state tokens enforce signature and expiration", () => {
  const sec = "test-session-secret-0123456789";
  const now = Date.now();
  const tok = signHmacToken({ role: "admin" as const, exp: now + 60_000 }, sec);
  assert.equal(verifyHmacToken<{ role: string; exp: number }>(tok, sec, now)?.role, "admin");
  assert.equal(verifyHmacToken(tok, "wrong-secret-0123456789", now), null);
  assert.equal(verifyHmacToken(tok, sec, now + 120_000), null);

  const state = signOAuthState({ inviteId: "inv1", tenantId: "t1", nonce: "n1" }, 10_000, sec);
  const decoded = verifyOAuthState(state, sec, now);
  assert.equal(decoded?.inviteId, "inv1");
  assert.equal(decoded?.tenantId, "t1");
  assert.equal(verifyOAuthState(state, sec, now + 20_000), null);
});

test("key prefixes, SHA-256 hashing, and error sanitization", () => {
  const cli = generateClientMcpKey();
  const inv = generateInviteToken();
  assert.equal(isClientKeyPrefix(cli), true);
  assert.equal(isClientKeyPrefix("gta_mcp_12345"), false);
  assert.equal(inv.startsWith("inv_"), true);
  assert.equal(sha256Hex(cli).length, 64);

  assert.equal(
    sanitizeErrorMessage(new Error("Prisma SQLite failed with refresh_token=secret123"), "safe"),
    "safe"
  );
  assert.equal(
    sanitizeErrorMessage(new Error("Cannot edit published clip"), "safe"),
    "Cannot edit published clip"
  );
});

test("sliding window rate limiter enforces per-key cap", () => {
  const bucket = `test_rl_${Date.now()}`;
  const t0 = 1_000_000;
  assert.equal(checkSlidingRateLimit(bucket, 2, 60_000, t0).allowed, true);
  assert.equal(checkSlidingRateLimit(bucket, 2, 60_000, t0 + 1000).allowed, true);
  assert.equal(checkSlidingRateLimit(bucket, 2, 60_000, t0 + 2000).allowed, false);
  assert.equal(checkSlidingRateLimit(bucket, 2, 60_000, t0 + 61_000).allowed, true);
});

test("client MCP scope matrix strictly isolates tiers and blocks owner tools", () => {
  assert.equal(computeEffectiveScope("read", "publish"), "read");
  assert.equal(computeEffectiveScope("publish", "schedule"), "schedule");
  assert.equal(computeEffectiveScope("publish", "publish"), "publish");

  const readTools = getClientToolsForScope("read").map((t) => t.name);
  assert.equal(readTools.includes("client_list_clips"), true);
  assert.equal(readTools.includes("client_schedule_clip"), false);
  assert.equal(readTools.includes("client_publish_clip_now"), false);

  assert.equal(isClientToolAllowed("schedule", "client_schedule_clip"), true);
  assert.equal(isClientToolAllowed("schedule", "client_publish_clip_now"), false);
  assert.equal(isClientToolAllowed("publish", "client_publish_clip_now"), true);

  // Owner tools must NEVER be accessible by client keys
  for (const ownerTool of [
    "stop_all_background",
    "update_studio_setting",
    "get_studio_settings",
    "publish_clip_now",
    "delete_video",
    "get_runtime_diagnostics",
  ]) {
    assert.equal(isClientToolAllowed("publish", ownerTool), false);
    assert.equal(CLIENT_MCP_TOOLS.some((t) => t.name === ownerTool), false);
  }
});

test("client quota, revocation, and expiry enforcement", () => {
  const now = new Date("2026-12-29T12:00:00.000Z");
  const base = {
    tenantStatus: "active",
    tenantExpiresAt: new Date("2027-01-29T12:00:00.000Z"),
    keyRevoked: false,
    keyExpiresAt: null,
    dailyPublishLimit: 2,
    monthlyPublishLimit: 5,
    publishedToday: 2,
    publishedMonth: 2,
    lastDayKey: "2026-12-29",
    lastMonthKey: "2026-12",
  };
  assert.equal(evaluateClientAccess(base, false, now).ok, true);
  assert.equal(evaluateClientAccess(base, true, now).ok, false); // daily cap hit

  // Next day resets daily counter automatically
  const tomorrow = new Date("2026-12-30T00:01:00.000Z");
  const res = evaluateClientAccess(base, true, tomorrow);
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.effectiveDayCount, 0);

  // Revoked or expired blocked
  assert.equal(evaluateClientAccess({ ...base, keyRevoked: true }, false, now).ok, false);
  assert.equal(evaluateClientAccess({ ...base, tenantStatus: "suspended" }, false, now).ok, false);
  assert.equal(
    evaluateClientAccess({ ...base, tenantExpiresAt: new Date("2026-12-01T00:00:00Z") }, false, now).ok,
    false
  );
});

test("client MCP JSON-RPC dispatcher enforces scope on direct tool calls", async () => {
  let called = "";
  const handlers = {
    callTool: async (name: string) => {
      called = name;
      return { ok: true };
    },
    readResource: async () => ({ ok: true }),
  };

  // Owner tool blocked directly
  const blockedOwner = await dispatchClientMcpMessage(
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "stop_all_background", arguments: {} } },
    "publish",
    handlers
  );
  assert.equal(blockedOwner?.error?.code, -32602);
  assert.equal(called, "");

  // Publish blocked on read scope
  const blockedScope = await dispatchClientMcpMessage(
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "client_publish_clip_now", arguments: { clipId: "c1" } } },
    "read",
    handlers
  );
  assert.equal(blockedScope?.error?.code, -32003);
  assert.equal(called, "");

  // Allowed read tool succeeds
  const allowed = await dispatchClientMcpMessage(
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "client_get_channel_info", arguments: {} } },
    "read",
    handlers
  );
  assert.equal(called, "client_get_channel_info");
  assert.equal((allowed?.result as { isError?: boolean })?.isError, false);
});

test("fail-closed route classifier isolates owner pages and APIs from client routes", () => {
  assert.equal(classifyRouteAccess("/"), "root");
  assert.equal(classifyRouteAccess("/privacy"), "public-info");
  assert.equal(classifyRouteAccess("/terms"), "public-info");
  assert.equal(classifyRouteAccess("/connect/inv_abc123"), "client-connect");
  assert.equal(classifyRouteAccess("/connect/c/ahmed-8a3f/inv_abc123"), "client-connect");
  assert.equal(classifyRouteAccess("/connect/result"), "client-connect");
  assert.equal(classifyRouteAccess("/api/oauth/invite/inv_abc123"), "client-oauth-api");
  assert.equal(classifyRouteAccess("/api/oauth/callback"), "client-oauth-api");
  assert.equal(classifyRouteAccess("/api/mcp"), "mcp-api");
  assert.equal(classifyRouteAccess("/api/mcp/c/ahmed-8a3f"), "mcp-api");
  assert.equal(classifyRouteAccess("/api/admin/auth"), "admin-auth-api");
  assert.equal(classifyRouteAccess("/v/abcDEF1234567890_xyz"), "secret-studio");
  assert.equal(classifyRouteAccess("/_next/static/chunk.js"), "static");

  // All owner APIs and sub-pages must default to protected
  assert.equal(classifyRouteAccess("/api/settings"), "protected-api");
  assert.equal(classifyRouteAccess("/api/videos"), "protected-api");
  assert.equal(classifyRouteAccess("/api/admin/tenants"), "protected-api");
  assert.equal(classifyRouteAccess("/api/admin/config"), "protected-api");
  assert.equal(classifyRouteAccess("/api/clips/c1/publish"), "protected-api");
  assert.equal(classifyRouteAccess("/learning"), "protected-page");
  assert.equal(classifyRouteAccess("/romance"), "protected-page");
  assert.equal(classifyRouteAccess("/mcp"), "protected-page");
  assert.equal(classifyRouteAccess("/anything-else"), "protected-page");
});

test("HttpOnly cookie builders, secret slugs, and internal loopback token", () => {
  const cookie = buildSessionCookieHeader("tok.sig", 3600);
  assert.ok(cookie.includes(`${OWNER_COOKIE_NAME}=tok.sig`));
  assert.ok(cookie.includes("HttpOnly"));
  assert.ok(cookie.includes("Secure"));
  assert.ok(cookie.includes("SameSite=None"));
  assert.ok(cookie.includes("Partitioned"));

  const cleared = buildClearSessionCookieHeader();
  assert.ok(cleared.includes("Max-Age=0"));

  assert.equal(parseCookieValue(`other=1; ${OWNER_COOKIE_NAME}=hello%2Eworld; x=2`, OWNER_COOKIE_NAME), "hello.world");
  assert.equal(parseCookieValue("other=1", OWNER_COOKIE_NAME), null);

  const slug = generateSecretSlug();
  assert.equal(isValidSecretSlug(slug), true);
  assert.equal(isValidSecretSlug("short"), false);
  assert.equal(isValidSecretSlug("bad/slash/in/slug/123456"), false);

  const validReq = new Request("http://127.0.0.1:3000/api/youtube/import", {
    headers: getInternalLoopbackHeaders(),
  });
  const forgedReq = new Request("http://127.0.0.1:3000/api/youtube/import", {
    headers: { "x-internal-loopback": "wrong" },
  });
  assert.equal(isValidInternalLoopback(validReq), true);
  assert.equal(isValidInternalLoopback(forgedReq), false);
});

test("resolveSafePublicOrigin handles multi-hop proxy headers and rejects invalid hosts", () => {
  const proxyReq = new Request("http://0.0.0.0:3000/api/oauth/callback", {
    headers: {
      "x-forwarded-host": "gta-6-vibes-ai-studiou.ai.studio, internal.run.app",
      "x-forwarded-proto": "https, http",
    },
  });
  assert.equal(
    resolveSafePublicOrigin(proxyReq),
    "https://gta-6-vibes-ai-studiou.ai.studio"
  );

  const badHostReq = new Request("http://0.0.0.0:3000/api/oauth/callback", {
    headers: {
      "x-forwarded-host": "evil.com@good.com/path",
    },
  });
  assert.equal(
    resolveSafePublicOrigin(badHostReq, "https://fallback.example.com"),
    "https://fallback.example.com"
  );

  const bindAllReq = new Request("http://0.0.0.0:3000/api/oauth/callback", {
    headers: { host: "0.0.0.0:3000" },
  });
  assert.equal(
    resolveSafePublicOrigin(bindAllReq, "https://gta-6-vibes-ai-studiou.ai.studio"),
    "https://gta-6-vibes-ai-studiou.ai.studio"
  );
  assert.equal(resolveSafePublicOrigin(bindAllReq), "");

  const localReq = new Request("http://localhost:3000/api/oauth/callback", {
    headers: { host: "localhost:3000" },
  });
  assert.equal(resolveSafePublicOrigin(localReq), "http://localhost:3000");
});

test("normalizeRedirectUri and mapGoogleOAuthError handle common OAuth failure modes", () => {
  assert.equal(
    normalizeRedirectUri("  https://example.com/api/oauth/callback///  "),
    "https://example.com/api/oauth/callback"
  );
  assert.equal(mapGoogleOAuthError({ networkError: true }).code, "network_timeout");
  assert.equal(mapGoogleOAuthError({ oauthError: "access_denied" }).code, "access_denied");
  assert.equal(mapGoogleOAuthError({ oauthError: "redirect_uri_mismatch" }).code, "redirect_uri_mismatch");
  assert.equal(mapGoogleOAuthError({ oauthError: "invalid_grant" }).code, "invalid_grant");
  assert.equal(mapGoogleOAuthError({ oauthError: "invalid_client" }).code, "invalid_client");
  assert.equal(
    mapGoogleOAuthError({ grantedScope: "https://www.googleapis.com/auth/youtube.readonly" }).code,
    "missing_upload_scope"
  );
  assert.equal(
    mapGoogleOAuthError({
      grantedScope: "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload",
    }).code,
    "unknown_oauth_error"
  );
  assert.equal(mapGoogleOAuthError({ missingRefreshToken: true }).code, "missing_refresh_token");
});

test("buildTenantClientCode generates distinct URL-safe codes per client", () => {
  const c1 = buildTenantClientCode("Ahmed Stories", "cm9xyz12348a3f");
  const c2 = buildTenantClientCode("Ahmed Stories", "cm9xyz12349b2e");
  const cArabic = buildTenantClientCode("قصص أطفال", "cm9xyz1234abcd");

  assert.equal(c1, "ahmed-stories-8a3f");
  assert.equal(c2, "ahmed-stories-9b2e");
  assert.notEqual(c1, c2);
  assert.equal(cArabic, "c-abcd");
  assert.match(c1, /^[a-z0-9-]+$/);
  assert.match(cArabic, /^[a-z0-9-]+$/);
});

test("portal token generation, prefix validation, and route classifier rules", () => {
  const ptok = generatePortalToken();
  assert.equal(isPortalTokenPrefix(ptok), true);
  assert.equal(ptok.startsWith("ptl_"), true);
  assert.ok(ptok.length >= 32);
  assert.equal(isPortalTokenPrefix("inv_abc123"), false);
  assert.equal(isPortalTokenPrefix("gta_cli_abc123"), false);

  assert.equal(classifyRouteAccess("/portal/ahmed-8a3f/ptl_abc123"), "client-portal");
  assert.equal(classifyRouteAccess("/api/portal/ahmed-8a3f/ptl_abc123"), "client-portal-api");
  assert.equal(classifyRouteAccess("/api/portal/ahmed-8a3f/ptl_abc123/upload"), "client-portal-api");

  // Malformed deeper paths must fail closed (protected)
  assert.equal(classifyRouteAccess("/portal/ahmed-8a3f/ptl_abc123/extra"), "protected-page");
  assert.equal(classifyRouteAccess("/api/portal/ahmed-8a3f/ptl_abc123/other"), "protected-api");
  assert.equal(classifyRouteAccess("/api/portal/only-one"), "protected-api");
});
