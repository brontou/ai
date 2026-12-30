import assert from "node:assert/strict";
import test from "node:test";
import { classifyRouteAccess } from "../saas-crypto";
import {
  CLIENT_MCP_TOOLS,
  isClientToolAllowed,
} from "../saas-mcp-core";
import {
  clampShortDuration,
  clampStartSec,
  isAllowedVideoUploadMeta,
  isDirectVideoFileUrl,
  isPrivateOrReservedIp,
  normalizeHashtags,
  signClientUploadToken,
  validatePublicMediaUrl,
  verifyClientUploadToken,
} from "../saas-media-core";

test("SSRF guard blocks private, loopback, metadata, credentialed, and non-http URLs", () => {
  assert.equal(validatePublicMediaUrl("https://kick.com/yassplaystv/videos/abc123").ok, true);
  assert.equal(validatePublicMediaUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ").ok, true);
  assert.equal(validatePublicMediaUrl("https://cdn.example.com/clip.mp4").ok, true);

  for (const bad of [
    "",
    "file:///etc/passwd",
    "ftp://example.com/video.mp4",
    "http://localhost:3000/api/settings",
    "http://127.0.0.1/secret",
    "http://0.0.0.0:3000/",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.1/video.mp4",
    "http://192.168.1.10/cam.mp4",
    "http://172.16.0.5/internal.mp4",
    "http://metadata.google.internal/",
    "http://user:pass@example.com/video.mp4",
    "http://2130706433/video.mp4",
    "http://0x7f000001/video.mp4",
    "http://[::1]/secret",
    "http://internal/video.mp4",
  ]) {
    assert.equal(validatePublicMediaUrl(bad).ok, false, `Expected blocked: ${bad}`);
  }

  assert.equal(isPrivateOrReservedIp("::ffff:127.0.0.1"), true);
  assert.equal(isPrivateOrReservedIp("100.64.0.1"), true);
  assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);
});

test("Short duration, start offset, direct media check, and hashtag helpers clamp safely", () => {
  assert.equal(clampShortDuration(5), 15);
  assert.equal(clampShortDuration(90), 90);
  assert.equal(clampShortDuration(999), 180);
  assert.equal(clampShortDuration(undefined, 60), 60);

  assert.equal(clampStartSec(-10), 0);
  assert.equal(clampStartSec(42.37), 42.4);
  assert.equal(clampStartSec(999999), 43200);

  assert.equal(isDirectVideoFileUrl("https://cdn.example.com/a/b.mp4?token=1"), true);
  assert.equal(isDirectVideoFileUrl("https://kick.com/yassplaystv/videos/123"), false);

  assert.deepEqual(normalizeHashtags(["gta6", "#Shorts", ""]), ["#gta6", "#Shorts"]);
  assert.deepEqual(normalizeHashtags("gaming, #viral shorts"), ["#gaming", "#viral", "#shorts"]);
});

test("mobile video upload validation enforces extension, MIME, and max size", () => {
  assert.equal(isAllowedVideoUploadMeta("clip.mov", "video/quicktime", 5 * 1024 * 1024).ok, true);
  assert.equal(isAllowedVideoUploadMeta("clip.mp4", "", 1024).ok, true);
  assert.equal(isAllowedVideoUploadMeta("malware.exe", "application/x-msdownload", 1024).ok, false);
  assert.equal(isAllowedVideoUploadMeta("fake.mp4", "text/html", 1024).ok, false);
  assert.equal(isAllowedVideoUploadMeta("huge.mp4", "video/mp4", 300 * 1024 * 1024, 250).ok, false);
  assert.equal(isAllowedVideoUploadMeta("empty.mp4", "video/mp4", 0).ok, false);
});

test("upload HMAC token enforces signature, kind, and expiry", () => {
  const secret = "test-upload-secret-0123456789abcdef";
  const now = Date.now();
  const { token, jti } = signClientUploadToken(
    {
      tenantId: "t_123",
      keyId: "k_456",
      defaultDurationSec: 90,
      maxSizeMb: 250,
      suggestedTitle: "My Short",
    },
    secret,
    60_000
  );
  const ok = verifyClientUploadToken(token, secret, now);
  assert.equal(ok?.tenantId, "t_123");
  assert.equal(ok?.jti, jti);
  assert.equal(ok?.defaultDurationSec, 90);
  assert.equal(verifyClientUploadToken(token, "wrong-secret-0123456789abcdef", now), null);
  assert.equal(verifyClientUploadToken(token, secret, now + 120_000), null);
});

test("new client MCP tools and upload routes enforce proper scopes and isolation", () => {
  assert.equal(classifyRouteAccess("/upload/tok_abc"), "client-upload");
  assert.equal(classifyRouteAccess("/api/client-upload/tok_abc"), "client-upload-api");
  assert.equal(CLIENT_MCP_TOOLS.some((t) => t.name === "client_import_url_clip"), true);
  assert.equal(CLIENT_MCP_TOOLS.some((t) => t.name === "client_create_upload_link"), true);

  assert.equal(isClientToolAllowed("read", "client_import_url_clip"), false);
  assert.equal(isClientToolAllowed("read", "client_create_upload_link"), false);
  assert.equal(isClientToolAllowed("schedule", "client_import_url_clip"), true);
  assert.equal(isClientToolAllowed("schedule", "client_create_upload_link"), true);
  assert.equal(isClientToolAllowed("publish", "client_import_url_clip"), true);
  assert.equal(isClientToolAllowed("publish", "client_create_upload_link"), true);
});
