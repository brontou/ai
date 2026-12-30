import crypto from "crypto";
import dns from "dns/promises";
import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { db } from "@/lib/db";
import { STORAGE_ROOT } from "@/lib/ffmpeg";
import { ensureYtDlp, execYtDlp } from "@/lib/ytdlp";
import { getSelfBaseUrl, hasBinary } from "@/lib/runtime";
import { getPersistentOAuthStateSecret, getSaasOAuthConfig } from "@/lib/saas-config";
import { logAudit } from "@/lib/saas-auth";
import {
  MAX_CLIENT_UPLOAD_BYTES,
  MAX_CLIENT_UPLOAD_MB,
  clampShortDuration,
  clampStartSec,
  isAllowedVideoUploadMeta,
  isDirectVideoFileUrl,
  isPrivateOrReservedIp,
  normalizeHashtags,
  signClientUploadToken,
  validatePublicMediaUrl,
  verifyClientUploadToken,
} from "@/lib/saas-media-core";

const execFileAsync = promisify(execFile);
const TENANTS_DIR = path.join(STORAGE_ROOT, "tenants");
const FFMPEG_TIMEOUT_MS = 180_000;
const DOWNLOAD_TIMEOUT_MS = 150_000;

function ensureSafeTenantDir(tenantId: string): string {
  const safeId = tenantId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) throw new Error("Invalid tenant identifier.");
  const baseResolved = path.resolve(TENANTS_DIR);
  const dir = path.resolve(TENANTS_DIR, safeId);
  if (!dir.startsWith(baseResolved + path.sep)) {
    throw new Error("Invalid tenant storage path.");
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function safeUnlink(filePath: string) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    /* ignore cleanup failure */
  }
}

/** Verify DNS resolution points ONLY to public IPs (defends against DNS rebinding SSRF). */
export async function assertPublicDnsResolution(hostname: string): Promise<void> {
  const cleanHost = hostname.replace(/^\[|\]$/g, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleanHost) || cleanHost.includes(":")) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new Error("Private or reserved IP addresses are not allowed.");
    }
    return;
  }
  let records: { address: string }[];
  try {
    records = await dns.lookup(cleanHost, { all: true, verbatim: true });
  } catch {
    throw new Error("Could not resolve media URL hostname.");
  }
  if (!records || records.length === 0) {
    throw new Error("Hostname did not resolve to any IP address.");
  }
  for (const r of records) {
    if (isPrivateOrReservedIp(r.address)) {
      throw new Error("Media URL resolves to a private or blocked IP address.");
    }
  }
}

interface MediaProbeInfo {
  durationSec: number;
  width: number;
  height: number;
  hasVideo: boolean;
  hasAudio: boolean;
}

async function probeVideoFile(filePath: string): Promise<MediaProbeInfo> {
  if (!hasBinary("ffprobe")) {
    throw new Error("أداة قراءة الفيديو (ffprobe) غير متوفرة حالياً في بيئة التشغيل المنشورة.");
  }
  let stdout = "";
  try {
    const res = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type,width,height",
        "-of",
        "json",
        filePath,
      ],
      { timeout: 25_000, maxBuffer: 4 * 1024 * 1024 }
    );
    stdout = res.stdout;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "EACCES") {
      throw new Error("أداة قراءة الفيديو (ffprobe) غير متوفرة حالياً في بيئة التشغيل المنشورة.");
    }
    throw err;
  }
  const parsed = JSON.parse(stdout || "{}") as {
    format?: { duration?: string };
    streams?: { codec_type?: string; width?: number; height?: number }[];
  };
  const vStream = (parsed.streams ?? []).find((s) => s.codec_type === "video");
  const aStream = (parsed.streams ?? []).find((s) => s.codec_type === "audio");
  const durationSec = Number(parsed.format?.duration ?? 0);
  return {
    durationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0,
    width: vStream?.width ?? 0,
    height: vStream?.height ?? 0,
    hasVideo: Boolean(vStream),
    hasAudio: Boolean(aStream),
  };
}

/**
 * Render a clean 9:16 vertical Short (1080x1920, H.264/AAC, faststart)
 * with blurred background fill for non-vertical videos.
 */
async function renderVerticalShort(opts: {
  inputPath: string;
  outputPath: string;
  startSec: number;
  durationSec: number;
}): Promise<{ durationSec: number; sizeMb: number }> {
  const info = await probeVideoFile(opts.inputPath);
  if (!info.hasVideo) {
    throw new Error("الملف لا يحتوي على مسار فيديو صالح.");
  }

  const maxAvailable = info.durationSec > 0 ? Math.max(1, info.durationSec - Math.min(opts.startSec, Math.max(0, info.durationSec - 1))) : opts.durationSec;
  const start = info.durationSec > 0 && opts.startSec < info.durationSec - 1 ? opts.startSec : 0;
  const dur = Math.min(clampShortDuration(opts.durationSec, 60), Math.max(1, maxAvailable));

  const filterComplex =
    "[0:v]scale=180:320:force_original_aspect_ratio=increase,crop=180:320,boxblur=6:2,scale=720:1280[bg];" +
    "[0:v]scale=720:1280:force_original_aspect_ratio=decrease[fg];" +
    "[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]";

  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    ...(start > 0 ? ["-ss", start.toFixed(2)] : []),
    "-i",
    opts.inputPath,
    "-t",
    dur.toFixed(2),
    "-filter_complex",
    filterComplex,
    "-map",
    "[v]",
    ...(info.hasAudio ? ["-map", "0:a:0?", "-c:a", "aac", "-b:a", "96k", "-ar", "44100"] : ["-an"]),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "27",
    "-r",
    "30",
    "-movflags",
    "+faststart",
    opts.outputPath,
  ];

  if (!hasBinary("ffmpeg")) {
    throw new Error("أداة معالجة الفيديو (ffmpeg) غير متوفرة حالياً في بيئة التشغيل المنشورة.");
  }
  try {
    await execFileAsync("ffmpeg", args, { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "EACCES") {
      throw new Error("أداة معالجة الفيديو (ffmpeg) غير متوفرة حالياً في بيئة التشغيل المنشورة.");
    }
    throw err;
  }
  const stat = fs.statSync(opts.outputPath);
  if (stat.size < 1024) {
    throw new Error("فشل إخراج الفيديو النهائي.");
  }
  return {
    durationSec: Math.round(dur * 10) / 10,
    sizeMb: Math.round((stat.size / (1024 * 1024)) * 100) / 100,
  };
}

/** Stream a direct public video URL to disk with SSRF-checked redirect hops and byte cap. */
async function downloadDirectVideoWithLimit(
  initialUrl: string,
  destPath: string,
  maxBytes = MAX_CLIENT_UPLOAD_BYTES
): Promise<boolean> {
  let currentUrl = initialUrl;
  let res: Response | null = null;

  for (let hop = 0; hop < 5; hop++) {
    const check = validatePublicMediaUrl(currentUrl);
    if (!check.ok) throw new Error(check.error);
    await assertPublicDnsResolution(check.hostname);

    const attempt = await fetch(check.url, {
      redirect: "manual",
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      headers: { "User-Agent": "toolsmypro-media/1.0" },
    });

    if ([301, 302, 303, 307, 308].includes(attempt.status)) {
      const loc = attempt.headers.get("location");
      if (!loc) throw new Error("Redirect missing Location header.");
      currentUrl = new URL(loc, check.url).toString();
      continue;
    }

    res = attempt;
    break;
  }

  if (!res || !res.ok || !res.body) {
    return false;
  }
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (!ct.startsWith("video/") && ct !== "application/octet-stream") {
    return false;
  }
  const cl = Number(res.headers.get("content-length") || 0);
  if (cl > maxBytes) {
    throw new Error(`حجم الفيديو أكبر من الحد المسموح (${MAX_CLIENT_UPLOAD_MB}MB).`);
  }

  const writer = fs.createWriteStream(destPath);
  const reader = res.body.getReader();
  let received = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        reader.cancel().catch(() => undefined);
        throw new Error(`حجم الفيديو تجاوز الحد المسموح (${MAX_CLIENT_UPLOAD_MB}MB).`);
      }
      if (!writer.write(value)) {
        await new Promise<void>((resolve) => writer.once("drain", resolve));
      }
    }
    await new Promise<void>((resolve, reject) => {
      writer.end(() => resolve());
      writer.on("error", reject);
    });
    return received > 1024;
  } catch (err) {
    writer.destroy();
    safeUnlink(destPath);
    throw err;
  }
}

export async function importClientMediaFromUrl(opts: {
  tenantId: string;
  keyId: string;
  ip: string;
  url: string;
  durationSec?: unknown;
  startSec?: unknown;
  title?: string;
  description?: string;
  hashtags?: unknown;
}): Promise<{
  ok: true;
  clipId: string;
  title: string;
  durationSec: number;
  sizeMb: number;
  status: string;
  mediaReady: boolean;
}> {
  const checked = validatePublicMediaUrl(opts.url);
  if (!checked.ok) throw new Error(checked.error);
  await assertPublicDnsResolution(checked.hostname);

  const desiredDur = clampShortDuration(opts.durationSec, 60);
  const startSec = clampStartSec(opts.startSec);
  const tenantDir = ensureSafeTenantDir(opts.tenantId);
  const jobId = crypto.randomBytes(8).toString("hex");
  const rawTemplate = path.join(tenantDir, `raw_${jobId}.%(ext)s`);
  const directRawPath = path.join(tenantDir, `raw_${jobId}.mp4`);
  const outputPath = path.join(tenantDir, `url_${jobId}.mp4`);

  let downloadedPath = "";
  let fetchedTitle = "";

  try {
    // Fast path for direct MP4/MOV/WEBM links
    if (isDirectVideoFileUrl(checked.url)) {
      const ok = await downloadDirectVideoWithLimit(checked.url, directRawPath);
      if (ok) downloadedPath = directRawPath;
    }

    // Universal path: yt-dlp handles YouTube, Kick, Twitch, TikTok, IG, X, FB, HLS .m3u8, etc.
    if (!downloadedPath) {
      const ytdlp = await ensureYtDlp();
      if (!ytdlp) {
        throw new Error("أداة جلب الفيديو غير متوفرة حالياً في الخادم.");
      }

      const baseArgs = [
        "--no-simulate",
        "--no-playlist",
        "--no-warnings",
        "--no-progress",
        "--max-filesize",
        `${MAX_CLIENT_UPLOAD_MB}M`,
        "--socket-timeout",
        "25",
        "--retries",
        "2",
        "-f",
        "best[height<=1080][ext=mp4]/best[height<=1080]/best",
        "--merge-output-format",
        "mp4",
        "--print",
        "after_move:filepath",
        "--print",
        "before_dl:%(title)s",
        "-o",
        rawTemplate,
      ];

      const sectionEnd = Math.floor(startSec + desiredDur + 8);
      const sectionArgs = [
        "--download-sections",
        `*${Math.floor(startSec)}-${sectionEnd}`,
        ...baseArgs,
        "--",
        checked.url,
      ];

      const runDownload = async (dlArgs: string[]) => {
        const res = await execYtDlp(dlArgs, {
          timeout: DOWNLOAD_TIMEOUT_MS,
          includeImpersonate: true,
        });
        return res.stdout;
      };

      const findDownloadedFile = (stdoutText: string): { file: string; title: string } => {
        const lines = stdoutText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const maybePath = lines.find((l) => l.startsWith(tenantDir) && fs.existsSync(l));
        if (maybePath && fs.statSync(maybePath).size > 1024) {
          const idx = lines.indexOf(maybePath);
          return { file: maybePath, title: idx > 0 ? lines[0] : "" };
        }
        const found = fs
          .readdirSync(tenantDir)
          .find((f) => f.startsWith(`raw_${jobId}.`) && !f.endsWith(".part") && !f.endsWith(".ytdl"));
        if (found) {
          const full = path.join(tenantDir, found);
          if (fs.statSync(full).size > 1024) {
            return { file: full, title: lines[0] && !lines[0].startsWith("/") ? lines[0] : "" };
          }
        }
        return { file: "", title: lines[0] && !lines[0].startsWith("/") ? lines[0] : "" };
      };

      let lastErr: unknown = null;
      let stdout = "";
      try {
        stdout = await runDownload(sectionArgs);
        const pick = findDownloadedFile(stdout);
        downloadedPath = pick.file;
        fetchedTitle = pick.title;
      } catch (err) {
        lastErr = err;
      }

      // Fallback: full download (capped at MAX_CLIENT_UPLOAD_MB) when extractor doesn't support --download-sections
      if (!downloadedPath) {
        try {
          stdout = await runDownload([...baseArgs, "--", checked.url]);
          const pick = findDownloadedFile(stdout);
          downloadedPath = pick.file;
          if (!fetchedTitle) fetchedTitle = pick.title;
          lastErr = null;
        } catch (err) {
          lastErr = err;
        }
      }

      if (!downloadedPath && lastErr) {
        const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
        if (/Sign in to confirm|not a bot/i.test(msg)) {
          throw new Error("الموقع طلب تحقق أمني (bot-check) ورفض التحميل من السيرفر. يمكنك رفع الفيديو مباشرة من هاتفك عبر أداة client_create_upload_link.");
        }
        if (/File is larger than max-filesize/i.test(msg)) {
          throw new Error(`حجم الفيديو أكبر من الحد المسموح (${MAX_CLIENT_UPLOAD_MB}MB).`);
        }
        throw new Error("تعذّر تحميل الفيديو من هذا الرابط. تأكد أنه رابط عام ومدعوم أو ارفعه مباشرة من هاتفك.");
      }
    }

    if (!downloadedPath || !fs.existsSync(downloadedPath)) {
      throw new Error("تعذّر استخراج ملف الفيديو من الرابط. يمكنك رفعه مباشرة من هاتفك عبر client_create_upload_link.");
    }

    const rendered = await renderVerticalShort({
      inputPath: downloadedPath,
      outputPath,
      startSec,
      durationSec: desiredDur,
    });

    const finalTitle = (opts.title?.trim() || fetchedTitle.trim() || "Short Clip").slice(0, 100);
    const description = (opts.description?.trim() || "").slice(0, 4000);
    const hashtags = normalizeHashtags(opts.hashtags);
    if (!hashtags.some((h) => h.toLowerCase() === "#shorts")) hashtags.push("#Shorts");

    const clip = await db.tenantClip.create({
      data: {
        tenantId: opts.tenantId,
        title: finalTitle,
        description,
        hashtags: JSON.stringify(hashtags),
        sourceUrl: checked.url.slice(0, 400),
        storagePath: outputPath,
        status: "approved",
      },
    });

    await logAudit({
      actorType: "client",
      actorId: opts.keyId,
      tenantId: opts.tenantId,
      action: "clip.import_url",
      target: clip.id,
      outcome: "ok",
      ip: opts.ip,
      detail: `${rendered.durationSec}s (${rendered.sizeMb}MB)`,
    });

    return {
      ok: true,
      clipId: clip.id,
      title: clip.title,
      durationSec: rendered.durationSec,
      sizeMb: rendered.sizeMb,
      status: clip.status,
      mediaReady: true,
    };
  } catch (err) {
    safeUnlink(outputPath);
    throw err;
  } finally {
    // Always remove temporary raw downloads to keep storage clean
    if (downloadedPath) safeUnlink(downloadedPath);
    safeUnlink(directRawPath);
    try {
      for (const f of fs.readdirSync(tenantDir)) {
        if (f.startsWith(`raw_${jobId}.`)) safeUnlink(path.join(tenantDir, f));
      }
    } catch {
      /* ignore */
    }
  }
}

/** Generate a single-use, 30-minute phone upload link scoped strictly to one client tenant. */
export async function createClientUploadLink(opts: {
  tenantId: string;
  keyId: string;
  ip: string;
  defaultDurationSec?: unknown;
  title?: string;
  originHint?: string;
}): Promise<{
  ok: true;
  uploadUrl: string;
  expiresAt: string;
  defaultDurationSec: number;
  maxSizeMb: number;
}> {
  const secret = await getPersistentOAuthStateSecret();
  const dur = clampShortDuration(opts.defaultDurationSec, 60);
  const { token, jti, expiresAt } = signClientUploadToken(
    {
      tenantId: opts.tenantId,
      keyId: opts.keyId,
      defaultDurationSec: dur,
      maxSizeMb: MAX_CLIENT_UPLOAD_MB,
      suggestedTitle: opts.title ?? "",
    },
    secret
  );

  let base = opts.originHint || "";
  if (!base) {
    try {
      const oauth = await getSaasOAuthConfig();
      if (oauth.redirectUri) base = new URL(oauth.redirectUri).origin;
    } catch {
      /* ignore */
    }
  }
  if (!base) base = getSelfBaseUrl().replace(/\/$/, "");

  await logAudit({
    actorType: "client",
    actorId: opts.keyId,
    tenantId: opts.tenantId,
    action: "upload.link_created",
    target: `upl:${jti}`,
    outcome: "ok",
    ip: opts.ip,
    detail: `dur=${dur}s`,
  });

  return {
    ok: true,
    uploadUrl: `${base}/upload/${token}`,
    expiresAt: expiresAt.toISOString(),
    defaultDurationSec: dur,
    maxSizeMb: MAX_CLIENT_UPLOAD_MB,
  };
}

export async function inspectClientUploadToken(token: string) {
  const secret = await getPersistentOAuthStateSecret();
  const payload = verifyClientUploadToken(token, secret);
  if (!payload) {
    return { valid: false as const, error: "رابط الرفع غير صالح أو انتهت صلاحيته." };
  }
  const [tenant, consumed] = await Promise.all([
    db.tenantChannel.findUnique({
      where: { id: payload.tenantId },
      select: { id: true, name: true, status: true },
    }),
    db.auditLog.findFirst({
      where: { action: "upload.complete", target: `upl:${payload.jti}` },
      select: { id: true },
    }),
  ]);
  if (!tenant || tenant.status !== "active") {
    return { valid: false as const, error: "الحساب غير نشط." };
  }
  if (consumed) {
    return { valid: false as const, error: "تم استعمال هذا الرابط مسبقاً. اطلب رابط رفع جديد من الـ MCP." };
  }
  return {
    valid: true as const,
    payload,
    channelName: tenant.name,
  };
}

export async function processClientUploadedVideo(opts: {
  token: string;
  file: File;
  durationSec?: unknown;
  startSec?: unknown;
  title?: string;
  description?: string;
  hashtags?: unknown;
  ip: string;
}): Promise<
  | {
      ok: true;
      clipId: string;
      title: string;
      durationSec: number;
      sizeMb: number;
    }
  | { ok: false; status: number; error: string }
> {
  const check = await inspectClientUploadToken(opts.token);
  if (!check.valid) {
    return { ok: false, status: 404, error: check.error };
  }
  const { payload } = check;

  const metaCheck = isAllowedVideoUploadMeta(
    opts.file.name || "video.mp4",
    opts.file.type || "",
    opts.file.size,
    payload.maxSizeMb
  );
  if (!metaCheck.ok) {
    return { ok: false, status: 400, error: metaCheck.error };
  }

  const tenantDir = ensureSafeTenantDir(payload.tenantId);
  const jobId = crypto.randomBytes(8).toString("hex");
  const rawPath = path.join(tenantDir, `upl_raw_${jobId}${metaCheck.ext}`);
  const outputPath = path.join(tenantDir, `upl_${jobId}.mp4`);

  try {
    const buf = Buffer.from(await opts.file.arrayBuffer());
    fs.writeFileSync(rawPath, buf);

    const desiredDur = clampShortDuration(opts.durationSec, payload.defaultDurationSec);
    const startSec = clampStartSec(opts.startSec);

    const rendered = await renderVerticalShort({
      inputPath: rawPath,
      outputPath,
      startSec,
      durationSec: desiredDur,
    });

    const fallbackTitle = payload.suggestedTitle || opts.file.name.replace(/\.[^.]+$/, "") || "Uploaded Short";
    const finalTitle = (opts.title?.trim() || fallbackTitle).slice(0, 100);
    const description = (opts.description?.trim() || "").slice(0, 4000);
    const hashtags = normalizeHashtags(opts.hashtags);
    if (!hashtags.some((h) => h.toLowerCase() === "#shorts")) hashtags.push("#Shorts");

    const clip = await db.tenantClip.create({
      data: {
        tenantId: payload.tenantId,
        title: finalTitle,
        description,
        hashtags: JSON.stringify(hashtags),
        sourceUrl: "",
        storagePath: outputPath,
        status: "approved",
      },
    });

    // Mark upload token single-use via AuditLog (zero extra Prisma schema migration)
    await logAudit({
      actorType: "client",
      actorId: payload.keyId,
      tenantId: payload.tenantId,
      action: "upload.complete",
      target: `upl:${payload.jti}`,
      outcome: "ok",
      ip: opts.ip,
      detail: `clip=${clip.id} ${rendered.durationSec}s (${rendered.sizeMb}MB)`,
    });

    return {
      ok: true,
      clipId: clip.id,
      title: clip.title,
      durationSec: rendered.durationSec,
      sizeMb: rendered.sizeMb,
    };
  } catch (err) {
    safeUnlink(outputPath);
    return {
      ok: false,
      status: 400,
      error: err instanceof Error ? err.message : "تعذرت معالجة الفيديو المرفوع.",
    };
  } finally {
    safeUnlink(rawPath);
  }
}

/**
 * Direct video upload for an authenticated client Web Portal session (no single-use token needed).
 * Strictly isolated inside storage/tenants/<tenantId>/ with 15-180s vertical 9:16 FFmpeg rendering.
 */
export async function processDirectTenantUpload(opts: {
  tenantId: string;
  actorId: string;
  file: File;
  durationSec?: unknown;
  startSec?: unknown;
  title?: string;
  description?: string;
  hashtags?: unknown;
  ip: string;
}): Promise<
  | { ok: true; clipId: string; title: string; durationSec: number; sizeMb: number }
  | { ok: false; status: number; error: string }
> {
  const metaCheck = isAllowedVideoUploadMeta(
    opts.file.name || "video.mp4",
    opts.file.type || "",
    opts.file.size,
    MAX_CLIENT_UPLOAD_MB
  );
  if (!metaCheck.ok) {
    return { ok: false, status: 400, error: metaCheck.error };
  }

  const tenantDir = ensureSafeTenantDir(opts.tenantId);
  const jobId = crypto.randomBytes(8).toString("hex");
  const rawPath = path.join(tenantDir, `ptl_raw_${jobId}${metaCheck.ext}`);
  const outputPath = path.join(tenantDir, `ptl_${jobId}.mp4`);

  try {
    const buf = Buffer.from(await opts.file.arrayBuffer());
    fs.writeFileSync(rawPath, buf);

    const desiredDur = clampShortDuration(opts.durationSec, 60);
    const startSec = clampStartSec(opts.startSec);

    const rendered = await renderVerticalShort({
      inputPath: rawPath,
      outputPath,
      startSec,
      durationSec: desiredDur,
    });

    const fallbackTitle = opts.file.name.replace(/\.[^.]+$/, "") || "Uploaded Short";
    const finalTitle = (opts.title?.trim() || fallbackTitle).slice(0, 100);
    const description = (opts.description?.trim() || "").slice(0, 4000);
    const hashtags = normalizeHashtags(opts.hashtags);
    if (!hashtags.some((h) => h.toLowerCase() === "#shorts")) hashtags.push("#Shorts");

    const clip = await db.tenantClip.create({
      data: {
        tenantId: opts.tenantId,
        title: finalTitle,
        description,
        hashtags: JSON.stringify(hashtags),
        sourceUrl: "",
        storagePath: outputPath,
        status: "approved",
      },
    });

    await logAudit({
      actorType: "client",
      actorId: opts.actorId,
      tenantId: opts.tenantId,
      action: "portal.upload",
      target: clip.id,
      outcome: "ok",
      ip: opts.ip,
      detail: `${rendered.durationSec}s (${rendered.sizeMb}MB)`,
    });

    return {
      ok: true,
      clipId: clip.id,
      title: clip.title,
      durationSec: rendered.durationSec,
      sizeMb: rendered.sizeMb,
    };
  } catch (err) {
    safeUnlink(outputPath);
    return {
      ok: false,
      status: 400,
      error: err instanceof Error ? err.message : "تعذرت معالجة الفيديو المرفوع.",
    };
  } finally {
    safeUnlink(rawPath);
  }
}

