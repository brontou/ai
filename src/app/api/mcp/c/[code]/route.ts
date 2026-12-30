import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { MCP_PROTOCOL_VERSION, extractBearerToken } from "@/lib/mcp-core";
import { logMcpActivity } from "@/lib/mcp-server";
import { logAudit } from "@/lib/saas-auth";
import {
  SECURITY_HEADERS,
  buildTenantClientCode,
  getClientIp,
  isClientKeyPrefix,
} from "@/lib/saas-crypto";
import { dispatchClientMcpMessage } from "@/lib/saas-mcp-core";
import {
  authorizeClientMcpKey,
  executeClientResource,
  executeClientTool,
} from "@/lib/saas-mcp-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const JSON_HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=utf-8",
  ...SECURITY_HEADERS,
};

function jsonResponse(body: unknown, status = 200) {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS,
  });
}

/**
 * GET /api/mcp/c/[code] — Neutral discovery metadata for a client-bound MCP endpoint.
 */
export async function GET() {
  return jsonResponse({
    server: "mcp-gateway",
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: "streamable-http",
    auth: "bearer-only",
    clientBound: true,
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: "GET, POST, OPTIONS",
      ...SECURITY_HEADERS,
    },
  });
}

/**
 * POST /api/mcp/c/[code] — Strictly tenant-bound MCP endpoint.
 * Rejects owner master keys (must use /api/mcp) and rejects any gta_cli_* key
 * whose tenant clientCode does not match the [code] segment (403 Forbidden).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const requestedCode = (code ?? "").trim().toLowerCase();
    const ip = getClientIp(request);
    const token = extractBearerToken({
      authorization: request.headers.get("authorization"),
      xMcpToken: request.headers.get("x-mcp-token"),
    });

    if (!requestedCode || !isClientKeyPrefix(token)) {
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32001, message: "Client MCP API key required for this endpoint." },
        },
        401
      );
    }

    const cliAuth = await authorizeClientMcpKey(token as string, ip);
    if (!cliAuth.ok) {
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32001, message: cliAuth.error },
        },
        cliAuth.status
      );
    }

    const tenant = await db.tenantChannel.findUnique({
      where: { id: cliAuth.ctx.tenantId },
      select: { id: true, name: true },
    });
    if (!tenant) {
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32001, message: "Channel not found." },
        },
        401
      );
    }

    const expectedCode = buildTenantClientCode(tenant.name, tenant.id);
    if (requestedCode !== expectedCode) {
      await logAudit({
        actorType: "client",
        actorId: cliAuth.ctx.keyId,
        tenantId: tenant.id,
        action: "mcp.tenant_mismatch",
        target: requestedCode.slice(0, 40),
        outcome: "denied",
        ip,
        detail: `Key belongs to ${expectedCode}`,
      });
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32003,
            message: "Forbidden: this MCP key is not bound to this client endpoint.",
          },
        },
        403
      );
    }

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse(
        { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: invalid JSON" } },
        400
      );
    }

    const cliHandlers = {
      callTool: (name: string, args: Record<string, unknown>) =>
        executeClientTool(cliAuth.ctx, name, args),
      readResource: (uri: string) => executeClientResource(cliAuth.ctx, uri),
      onLog: (entry: { method: string; target?: string; ok: boolean }) =>
        logMcpActivity({ method: `cli:${entry.method}`, target: entry.target, ok: entry.ok }),
    };

    if (Array.isArray(payload)) {
      const responses = [];
      for (const item of payload.slice(0, 15)) {
        const res = await dispatchClientMcpMessage(item, cliAuth.ctx.scope, cliHandlers);
        if (res) responses.push(res);
      }
      if (responses.length === 0) return new NextResponse(null, { status: 202, headers: SECURITY_HEADERS });
      return jsonResponse(responses, 200);
    }

    const response = await dispatchClientMcpMessage(payload, cliAuth.ctx.scope, cliHandlers);
    if (!response) return new NextResponse(null, { status: 202, headers: SECURITY_HEADERS });
    return jsonResponse(response, 200);
  } catch (err) {
    console.error("[mcp-client-bound] POST error:", err);
    return jsonResponse(
      { jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal MCP server error" } },
      500
    );
  }
}
