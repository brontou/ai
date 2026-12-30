import { NextResponse } from "next/server";
import { MCP_TOOLS } from "@/lib/mcp-core";
import {
  executeMcpTool,
  getMcpConfigState,
  logMcpActivity,
  revokeMcpToken,
  rotateMcpToken,
  setMcpEnabled,
} from "@/lib/mcp-server";

import { SECURITY_HEADERS, isSameOriginMutation } from "@/lib/saas-crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const config = await getMcpConfigState();
    return NextResponse.json(config, { headers: SECURITY_HEADERS });
  } catch (err) {
    console.error("[mcp-config] GET error:", err);
    return NextResponse.json(
      { error: "تعذّر تحميل إعدادات MCP من قاعدة البيانات" },
      { status: 500, headers: SECURITY_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  if (!isSameOriginMutation(request)) {
    return NextResponse.json({ error: "طلب مرفوض (مصدر غير موثوق)" }, { status: 403, headers: SECURITY_HEADERS });
  }
  let body: { action?: string; enabled?: boolean; name?: string; arguments?: Record<string, unknown> };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "JSON غير صالح" }, { status: 400, headers: SECURITY_HEADERS });
  }

  try {
    if (body.action === "toggle") {
      const config = await setMcpEnabled(Boolean(body.enabled));
      return NextResponse.json({ ok: true, config }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body.action === "generate-token") {
      const { token, config } = await rotateMcpToken();
      return NextResponse.json(
        { ok: true, token, config },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (body.action === "revoke-token") {
      const config = await revokeMcpToken();
      return NextResponse.json({ ok: true, config }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body.action === "test-tool") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const exists = MCP_TOOLS.some((t) => t.name === name);
      if (!exists) {
        return NextResponse.json({ error: `الأداة غير موجودة: ${name}` }, { status: 400 });
      }
      const args =
        body.arguments && typeof body.arguments === "object" && !Array.isArray(body.arguments)
          ? body.arguments
          : {};
      try {
        const output = await executeMcpTool(name, args);
        logMcpActivity({ method: "ui-test", target: name, ok: true });
        return NextResponse.json({ ok: true, output, config: await getMcpConfigState() });
      } catch (err) {
        const message = (err as Error).message || "فشل تشغيل الأداة";
        logMcpActivity({ method: "ui-test", target: name, ok: false });
        return NextResponse.json({ error: message, config: await getMcpConfigState() }, { status: 400 });
      }
    }

    return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  } catch (err) {
    console.error("[mcp-config] POST error:", err);
    return NextResponse.json(
      { error: "خطأ داخلي فالسيرفر أثناء تحديث إعدادات MCP" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
