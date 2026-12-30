import { NextResponse } from "next/server";
import { checkSlidingRateLimit, getClientIp, SECURITY_HEADERS } from "@/lib/saas-crypto";
import {
  inspectClientUploadToken,
  processClientUploadedVideo,
} from "@/lib/saas-media-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeJson(body: unknown, status = 200) {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow",
      ...SECURITY_HEADERS,
    },
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const ip = getClientIp(request);
  const rl = checkSlidingRateLimit(`cli_upl_get:${ip}`, 30, 60_000);
  if (!rl.allowed) return safeJson({ valid: false, error: "طلبات كثيرة — حاول بعد دقيقة." }, 429);

  const { token } = await context.params;
  const info = await inspectClientUploadToken(token);
  if (!info.valid) {
    return safeJson({ valid: false, error: info.error }, 404);
  }
  return safeJson({
    valid: true,
    channelName: info.channelName,
    defaultDurationSec: info.payload.defaultDurationSec,
    maxSizeMb: info.payload.maxSizeMb,
    suggestedTitle: info.payload.suggestedTitle || "",
    expiresAt: new Date(info.payload.exp).toISOString(),
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const ip = getClientIp(request);
  const rl = checkSlidingRateLimit(`cli_upl_post:${ip}`, 8, 10 * 60_000);
  if (!rl.allowed) return safeJson({ ok: false, error: "طلبات رفع كثيرة — انتظر قليلاً." }, 429);

  const { token } = await context.params;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return safeJson({ ok: false, error: "تعذرت قراءة ملف الفيديو المرفوع." }, 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return safeJson({ ok: false, error: "اختر ملف فيديو أولاً." }, 400);
  }

  const result = await processClientUploadedVideo({
    token,
    file,
    durationSec: form.get("durationSec"),
    startSec: form.get("startSec"),
    title: typeof form.get("title") === "string" ? String(form.get("title")) : undefined,
    description: typeof form.get("description") === "string" ? String(form.get("description")) : undefined,
    hashtags: typeof form.get("hashtags") === "string" ? String(form.get("hashtags")) : undefined,
    ip,
  });

  if (!result.ok) {
    return safeJson({ ok: false, error: result.error }, result.status);
  }
  return safeJson(result, 200);
}
