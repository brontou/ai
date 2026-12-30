import { NextResponse } from "next/server";
import { SECURITY_HEADERS, checkSlidingRateLimit, getClientIp } from "@/lib/saas-crypto";
import { isClientToolAllowed } from "@/lib/saas-mcp-core";
import { processDirectTenantUpload } from "@/lib/saas-media-server";
import { authenticatePortalRequest } from "@/lib/saas-portal";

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

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string; token: string }> }
) {
  const { code, token } = await context.params;
  const ip = getClientIp(request);

  const auth = await authenticatePortalRequest(code, token, ip);
  if (!auth.ok) {
    return safeJson({ ok: false, error: auth.error }, auth.status);
  }

  if (!isClientToolAllowed(auth.ctx.scope, "client_create_upload_link")) {
    return safeJson({ ok: false, error: "باقتك الحالية (قراءة فقط) لا تسمح برفع الفيديوهات." }, 403);
  }

  const rl = checkSlidingRateLimit(`portal_upl:${auth.ctx.tenantId}`, 5, 10 * 60_000);
  if (!rl.allowed) {
    return safeJson({ ok: false, error: "تم بلوغ حد الرفع المؤقت (5 فيديوهات كل 10 دقائق)." }, 429);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return safeJson({ ok: false, error: "بيانات الرفع غير صالحة." }, 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return safeJson({ ok: false, error: "اختر ملف فيديو أولاً." }, 400);
  }

  const res = await processDirectTenantUpload({
    tenantId: auth.ctx.tenantId,
    actorId: auth.ctx.actorId,
    file,
    durationSec: formData.get("durationSec"),
    startSec: formData.get("startSec"),
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? ""),
    hashtags: String(formData.get("hashtags") ?? ""),
    ip,
  });

  if (!res.ok) {
    return safeJson({ ok: false, error: res.error }, res.status);
  }
  return safeJson(res, 200);
}
